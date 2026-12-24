import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Behaviour is tested at the tool seam, and SPEC section 13 names the few things that have direct
// tests besides; ADR 0015 names the domain package's again. This holds every direct test file to
// a row here giving the words section 13 names it by, and those words to being in each place
// that names them, so a new direct test changes the spec and the ADR with it.

const repo = join(import.meta.dir, "..");

/** Where a directory's direct tests are named: a file, and how the line naming them starts. */
type NamedAt = { file: string; line: string };

const SPEC = "SPEC.md";
const ADR =
  "docs/adr/0015-behaviour-is-tested-at-the-tool-seam-and-one-oracle-checks-every-writes-effects.md";

/** Each directory of direct tests: where they are named, and each file by the words naming it. */
const directTests: Record<string, { namedAt: NamedAt[]; files: Record<string, string> }> = {
  "packages/domain/test": {
    namedAt: [
      { file: SPEC, line: "- `bun test` for the pure domain package." },
      { file: ADR, line: "- The pure domain package keeps direct tests only" },
    ],
    files: {
      "task-state.test.ts": "a Task's derived state and its reason",
      "recurrence.test.ts": "Recurrence dates",
      "tools.test.ts": "the shapes an Entry's words can take on the way in",
      "inline-task.test.ts": "parsing an Inline Task",
      "typed-link.test.ts": "what the person types to link something",
      "follow-edit.test.ts": "following an anchor, or a place, through a change to the words",
      "compare-words.test.ts": "comparing the words now with those a tap brings",
      "markdown.test.ts":
        "what the Markdown renderer lets through: the set, the addresses and when an image loads",
    },
  },
  "apps/pwa/test": {
    namedAt: [{ file: SPEC, line: "- `bun test` for the PWA" }],
    files: {
      "tokens.test.ts": "every text pairing the design system names is at least 4.5:1",
      "live.test.ts": "the screen's end of the live channel",
      "stored.test.ts": "what the screen stores for a later load",
      "search-groups.test.ts": "how what a search found is grouped by kind",
      "typing-pause.test.ts": "how search waits for a pause in typing",
      "short-day.test.ts": "how a day is said short",
      "day-names.test.ts": "how a dated day is named",
      "change-words.test.ts": "how Changes says what happened",
      "above-keyboard.test.ts": "what of a column is shown above a phone's keyboard",
      "draft.test.ts": "where Entries refused come back into the Journal's composer",
      "focus-keeper.test.ts":
        "where the focus goes in Attention's list as a read, a page shut, an undo, a finish or a late refusal gone changes it",
      "late-words.test.ts": "what a late refusal says and whether it offers Try again",
      "release-watch.test.ts": "the release watch",
      "composer-keys.test.ts":
        "whether Escape in a composer's field leaves it for the composer's box",
      "followed-read.test.ts": "how a view's read is followed",
      "latest-read.test.ts": "which answer of a read wins",
    },
  },
};

/** What is unnamed: a test with no row, a row for no test, or words missing from a line. */
function unnamed(
  directory: string,
  tests: string[],
  rows: Record<string, string>,
  lines: { at: NamedAt; text: string | undefined }[],
): string[] {
  const table = "lint/direct-tests.test.ts";
  return [
    ...tests
      .filter((file) => !(file in rows))
      .map(
        (file) =>
          `${directory}/${file} is a direct test no row names: test it at the tool seam, or add a row to ${table} and its words to SPEC section 13 and ADR 0015`,
      ),
    ...Object.keys(rows)
      .filter((file) => !tests.includes(file))
      .map((file) => `${directory}/${file} is a row in ${table} for no test: remove it`),
    ...lines.flatMap(({ at, text }) => {
      if (text === undefined) return [`${at.file} has no line starting "${at.line}"`];
      return Object.entries(rows)
        .filter(([, words]) => !text.includes(words))
        .map(([file, words]) => `${at.file} does not name ${file}: "${words}"`);
    }),
  ];
}

function lineOf(at: NamedAt): string | undefined {
  return readFileSync(join(repo, at.file), "utf8")
    .split("\n")
    .find((line) => line.startsWith(at.line));
}

describe("the direct-test guard", () => {
  for (const [directory, { namedAt, files }] of Object.entries(directTests)) {
    test(`every direct test in ${directory} is named by SPEC section 13 and each place naming it`, () => {
      const tests = readdirSync(join(repo, directory)).filter((file) => file.endsWith(".test.ts"));
      const lines = namedAt.map((at) => ({ at, text: lineOf(at) }));

      expect(unnamed(directory, tests, files, lines)).toEqual([]);
    });
  }

  test("fails a test with no row, a row for no test, and words a line leaves out", () => {
    const spec = { file: "SPEC.md", line: "- Direct tests" };
    const adr = { file: "ADR.md", line: "- Also" };

    expect(
      unnamed(
        "test",
        ["kept.test.ts", "new.test.ts"],
        { "kept.test.ts": "kept words", "gone.test.ts": "gone words" },
        [
          { at: spec, text: "- Direct tests: kept words, gone words" },
          { at: adr, text: "- Also: gone words" },
          { at: { file: "OTHER.md", line: "- Missing" }, text: undefined },
        ],
      ),
    ).toEqual([
      expect.stringMatching(/^test\/new\.test\.ts is a direct test no row names: /),
      expect.stringMatching(/^test\/gone\.test\.ts is a row .* for no test/),
      'ADR.md does not name kept.test.ts: "kept words"',
      'OTHER.md has no line starting "- Missing"',
    ]);
  });
});
