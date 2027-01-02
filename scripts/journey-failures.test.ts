import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { failureOf, failuresIn, grouped, redOnRetry, slowSteps } from "./journey-failures";

/** The head of an `error-context.md` as Playwright writes it (as seen in the runs under load). */
function errorContext(location: string, error: string): string {
  return [
    "# Instructions",
    "",
    "- Following Playwright test failed.",
    "",
    "# Test info",
    "",
    "- Name: held-changes.spec.ts >> the Agent's change to the person's words waits for their tap",
    `- Location: ${location}`,
    "",
    "# Error details",
    "",
    "```",
    error,
    "",
    "Locator: getByTestId('held-before')",
    "```",
  ].join("\n");
}

test("a failure is read from its folder's name and its error context", () => {
  const failure = failureOf(
    "held-changes-the-Agent-s-c-c014b-or-their-tap-which-makes-it-phone-repeat5",
    errorContext(
      "e2e/held-changes.spec.ts:31:1",
      "Error: expect(locator).toHaveText(expected) failed",
    ),
  );
  expect(failure).toEqual({
    location: "e2e/held-changes.spec.ts:31:1",
    name: "held-changes.spec.ts >> the Agent's change to the person's words waits for their tap",
    project: "phone",
    repeat: 5,
    retry: 0,
    error: "Error: expect(locator).toHaveText(expected) failed",
  });
});

test("a folder with no repeat in its name is the first repeat", () => {
  const failure = failureOf("spend-the-person-sets-the-desktop", errorContext("a", "b"));
  expect(failure).toMatchObject({ project: "desktop", repeat: 0 });
});

test("a failure on its retry is read from its folder's name", () => {
  const failure = failureOf(
    "attention-on-a-320px-83c28-no-row-phone-retry1",
    errorContext("a", "b"),
  );
  expect(failure).toMatchObject({ project: "phone", repeat: 0, retry: 1 });
  const repeated = failureOf("spend-desktop-repeat2-retry1", errorContext("a", "b"));
  expect(repeated).toMatchObject({ project: "desktop", repeat: 2, retry: 1 });
});

test("a run's failures are found in its own folder and in each shard's folder inside it", () => {
  const run = mkdtempSync(join(tmpdir(), "journey-failures-"));
  try {
    for (const [folder, location] of [
      ["spend-desktop", "e2e/spend.spec.ts:11:1"],
      ["playwright-traces-1/links-phone", "e2e/links.spec.ts:3:1"],
      ["playwright-traces-3/search-phone-retry1", "e2e/search.spec.ts:123:1"],
    ] as const) {
      mkdirSync(join(run, folder), { recursive: true });
      writeFileSync(join(run, folder, "error-context.md"), errorContext(location, "Test timeout"));
    }
    const found = failuresIn(run).map(({ location, project, retry }) => ({
      location,
      project,
      retry,
    }));
    expect(found.sort((a, b) => a.location.localeCompare(b.location))).toEqual([
      { location: "e2e/links.spec.ts:3:1", project: "phone", retry: 0 },
      { location: "e2e/search.spec.ts:123:1", project: "phone", retry: 1 },
      { location: "e2e/spend.spec.ts:11:1", project: "desktop", retry: 0 },
    ]);
  } finally {
    rmSync(run, { recursive: true });
  }
});

test("the journeys red on their retry are listed once each, those that passed on it left out", () => {
  const moved = "Error: expect(received).toEqual(expected) // deep equality";
  const failures = [
    failureOf("attention-83c28-desktop", errorContext("e2e/attention.spec.ts:825:1", moved)),
    failureOf("attention-83c28-desktop-retry1", errorContext("e2e/attention.spec.ts:825:1", moved)),
    failureOf("attention-83c28-phone-retry1", errorContext("e2e/attention.spec.ts:825:1", moved)),
    failureOf("search-4f1a2-phone", errorContext("e2e/search.spec.ts:123:1", "Test timeout")),
  ];
  expect(redOnRetry(failures)).toBe(`- \`e2e/attention.spec.ts:825:1\` (desktop, phone): ${moved}`);
});

test("a setup that failed on its retry in every shard is listed with its project once", () => {
  const setup = failureOf(
    "first-context.setup.ts-setup-retry1",
    errorContext("e2e/first-context.setup.ts:5:1", "Test timeout"),
  );
  expect(redOnRetry([setup, setup, setup])).toBe(
    "- `e2e/first-context.setup.ts:5:1` (setup): Test timeout",
  );
});

test("a red run with no journey red on its retry says no trace shows one", () => {
  expect(redOnRetry([failureOf("search-phone", errorContext("a", "b"))])).toMatch(
    /^No trace shows a journey that failed on its retry: .*its traces were not kept\.$/,
  );
});

test("failures are grouped by journey and first error, the largest group first", () => {
  const timeout = 'Tearing down "accessible" exceeded the test timeout of 30000ms.';
  const failures = [
    failureOf("spend-desktop-repeat2", errorContext("e2e/spend.spec.ts:11:1", timeout)),
    failureOf("links-phone-repeat3", errorContext("e2e/links.spec.ts:3:1", "Test timeout")),
    failureOf("spend-phone-repeat1", errorContext("e2e/spend.spec.ts:11:1", timeout)),
  ];
  expect(grouped(failures)).toEqual([
    { key: `e2e/spend.spec.ts:11:1  ${timeout}`, repeats: ["desktop:2", "phone:1"] },
    { key: "e2e/links.spec.ts:3:1  Test timeout", repeats: ["phone:3"] },
  ]);
});

test("a trace's slow actions are those that took the least given or never ended, each once", () => {
  const lines = [
    { type: "before", callId: "a", startTime: 1000, title: "goto", params: { url: "/" } },
    {
      type: "before",
      class: "Test",
      method: "pw:api",
      callId: "t",
      startTime: 1000,
      title: "Navigate",
    },
    { type: "after", callId: "t", endTime: 3400 },
    { type: "after", callId: "a", endTime: 3400 },
    { type: "before", callId: "b", startTime: 3500, title: "click", params: { selector: "x" } },
    { type: "after", callId: "b", endTime: 3600 },
    { type: "before", callId: "c", startTime: 4000, title: "reload" },
    "not json",
  ].map((line) => (typeof line === "string" ? line : JSON.stringify(line)));
  expect(slowSteps(lines, 800)).toEqual([
    { at: 0, took: 2400, title: "goto", target: "/" },
    { at: 3000, took: null, title: "reload", target: "" },
  ]);
});
