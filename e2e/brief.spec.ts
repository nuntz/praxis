import type { Page, Request } from "@playwright/test";
import type { AgentMessage, LiveMessage, MessagesPage } from "@praxis/domain";
import { accepted, boxOf, contextWith, expect, onPhone, showTab, test } from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

// A Brief in the Conversation and on the Agent tab (section 8.5). A Brief comes at its minute on
// the clock, which can be most of two away, so the Brief these journeys show is written here: the
// newest page's route gives it, or the live channel brings it. What it says of itself is the
// screen's to draw from what the server answers. Each journey has a Context of its own.

/** A Brief, taken an hour ago, with how many of the Tasks it names have been finished since. */
function brief(tag: string, read: boolean, finished_since: number): AgentMessage {
  return {
    id: `brief-${tag}`,
    from: "agent",
    words: `Two errands wait ${tag}.`,
    run: { id: `run-brief-${tag}`, calls: [], ended: "answered", cost: 0 },
    answers: null,
    clock: {
      kind: "brief",
      taken: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      read,
      finished_since,
    },
  };
}

/** Whether a call is the screen's read of the newest page, which names no cursor. */
function readsNewest(request: Request): boolean {
  return (
    /\/tools\/list_messages$/.test(request.url()) && request.postDataJSON().cursor === undefined
  );
}

/** Stand in for `list_messages`: every page holds only the Brief `shown()` gives at the time. */
async function briefShown(page: Page, shown: () => AgentMessage) {
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { ...value, items: [shown()], next_cursor: null } },
    });
  });
}

test("a Brief says so once Tasks it names have been finished since, and a Task finished while it is shown brings it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const [plumber, parcel] = [`Pay the plumber ${tag}`, `Post the parcel ${tag}`];
  await contextWith(page, testInfo, [plumber, parcel]);
  // The count is the server's: each Task finished from here on is one more of those it names.
  let finished = 0;
  await page.route(/\/tools\/finish_task$/, async (route) => {
    finished += 1;
    await route.continue();
  });
  await briefShown(page, () => brief(tag, true, finished));

  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const taken = conversation.getByText(/^Brief, taken /);
  await expect(taken).toBeVisible();
  await expect(taken).not.toContainText("finished since");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  for (const [title, says] of [
    [plumber, "A Task it names has been finished since."],
    [parcel, "2 Tasks it names have been finished since."],
  ] as const) {
    await showTab(page, testInfo, "Attention");
    // A change to a Task reads the newest page again while a Brief is shown.
    const readAgain = page.waitForRequest(readsNewest);
    await accepted(page, "finish_task", () =>
      attention.getByRole("checkbox", { name: title, exact: true }).check(),
    );
    await readAgain;
    await showTab(page, testInfo, "Agent");
    await expect(taken).toHaveText(
      new RegExp(`^Brief, taken [^.]+\\. ${says.replace(".", "\\.")}$`),
    );
  }
});

test("on a phone the Agent tab carries the unread dot and the Call's mark at once, each at its own shoulder, and is named with both", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone has the tabs.");
  const release = await holdTheCall(testInfo);
  try {
    await fakeVoice(page);
    const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
    // The Brief is brought by the live channel once the Call goes, as the clock's would be.
    let toScreen: ((message: LiveMessage) => void) | undefined;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      socket.connectToServer();
      toScreen = (message) => socket.send(JSON.stringify(message));
    });
    await contextWith(page, testInfo, [`Water the plants ${tag}`]);
    await page.goto("/");
    await showTab(page, testInfo, "Agent");
    const conversation = page.getByRole("region", { name: "Conversation" });
    const started = page.waitForResponse(/\/tools\/start_call$/);
    await conversation.getByRole("button", { name: /^Start a Call with the Agent in / }).click();
    expect((await (await started).json()).ok).toBe(true);
    await expect(conversation.getByRole("region", { name: /^Call in / })).toBeVisible();

    // Behind its tab the Conversation leaves the Brief unread.
    await showTab(page, testInfo, "Attention");
    toScreen?.({ kind: "message", message: brief(tag, false, 0) });
    const agent = page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("button", { name: /^Agent/ });
    await expect(agent).toHaveAccessibleName("Agent Brief unread, on a Call");

    // The dot at the icon's one shoulder, the Call's mark at its other, and neither over the other.
    const icon = await boxOf(agent.locator("svg").first());
    const dot = await boxOf(agent.locator(".unread-mark"));
    const mark = await boxOf(agent.locator(".call-mark"));
    const middle = icon.x + icon.width / 2;
    expect(dot.x).toBeGreaterThanOrEqual(middle);
    expect(mark.x + mark.width).toBeLessThanOrEqual(middle);
    const apart =
      dot.x >= mark.x + mark.width ||
      mark.x >= dot.x + dot.width ||
      dot.y >= mark.y + mark.height ||
      mark.y >= dot.y + dot.height;
    expect(apart).toBe(true);
  } finally {
    release();
  }
});
