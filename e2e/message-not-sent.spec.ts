import type { Page } from "@playwright/test";
import type { LiveMessage } from "@praxis/domain";
import { answered } from "./coming-back.ts";
import { madeUnheard, REASON, refuse, UNREACHED, unreached } from "./entry-page-kept.ts";
import {
  callContextTool,
  drawn,
  expect,
  heard,
  holdNext,
  onPhone,
  openEntryPage,
  openJournal,
  routeOnce,
  showTab,
  switchTo,
  test,
  timesSaid,
} from "./fixtures.ts";
import {
  anotherTab,
  endedAway,
  listOf,
  MAYBE,
  named,
  REFUSED,
  saidNowhere,
  sentHeld,
  toAgent,
  WORDS,
} from "./message-kept.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// A Message not sent is its Context's to say (section 8.5): on the Conversation's problem line, on
// the Agent tab while it is not shown, and once through the screen's region.

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

test("what is said of a Message not sent stays through further switches and the draft changed, said and marked once, until a Message is accepted", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Kept line");
  const { composer, line, send, leave, back } = screen;
  await endedAway(page, screen, refuse);
  await anotherTab(page, testInfo, screen);
  const spoken = await timesSaid(page, REFUSED);
  await back();
  await expect(heard(page, REFUSED)).toBeVisible();
  await named(screen, "Agent, Message not sent");
  await screen.tab.click();
  await expect(line).toHaveText(REFUSED);
  await named(screen, "Agent");

  await composer.fill("Something else");
  await expect(line).toHaveText(REFUSED);
  await composer.fill("");
  await expect(line).toHaveText(REFUSED);

  await anotherTab(page, testInfo, screen);
  await leave();
  await expect(heard(page, /Your Message/)).toHaveCount(0);
  await back();
  await named(screen, "Agent");
  await expect(heard(page, /Your Message/)).toHaveCount(0);
  await showTab(page, testInfo, "Agent");
  await expect(line).toHaveText(REFUSED);
  expect(await spoken()).toBe(1);

  await send("Say: Something else");
  await expect(line).toHaveCount(0);
});

for (const { how, ends, says } of [
  { how: "refused", ends: refuse, says: REFUSED },
  { how: "never reached", ends: unreached, says: `${MAYBE} ${UNREACHED}` },
]) {
  test(`with a Message ${how}, the Conversation that cannot be read on coming back leaves its line, said once`, async ({
    page,
  }, testInfo) => {
    const screen = await toAgent(page, testInfo, "Unread back");
    await endedAway(page, screen, ends);
    const notRead = "Made up for the journey: not read.";
    await routeOnce(page, listOf(screen.id), (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: notRead } } }),
    );
    const spoken = await timesSaid(page, says);
    await screen.back();
    await expect(screen.line).toHaveText(says);
    await expect(screen.conversation.getByText(notRead)).toHaveCount(0);
    await expect(heard(page, says)).toBeVisible();
    expect(await spoken()).toBe(1);
  });
}

test("a Message refused before the switch, said by its reason alone, is said by name on coming back, and not read out again", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Before");
  const call = await sentHeld(page, screen, refuse);
  await answered(page, "send_message", call);
  await expect(screen.line).toHaveText(REASON);
  await expect(heard(page, REASON)).toBeVisible();
  const spoken = await timesSaid(page, new RegExp(REASON));
  await screen.leave();
  await saidNowhere(page, screen);
  await screen.back();
  await expect(screen.line).toHaveText(REFUSED);
  await expect(heard(page, new RegExp(REASON))).toHaveCount(0);
  expect(await spoken()).toBe(0);
});

test("a Message with no answer waits for the Conversation to be read before anything is said of it, and with the focus in an Entry's page by then, is read out once the person leaves the page", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "In a page");
  const { record } = await callContextTool(page, screen.id, "record_entry", { words: "The hall" });
  await endedAway(page, screen, unreached);
  await anotherTab(page, testInfo, screen);
  const read = await holdNext(page, listOf(screen.id));
  await switchTo(page, screen.name);
  await read.asked();
  await drawn(page);
  await saidNowhere(page, screen);

  const { journal } = await openJournal(page, testInfo);
  const row = journal.locator(`[id="entry-${record.id}"]`);
  const { field, back } = await openEntryPage(page, row, testInfo);
  await expect(field).toBeFocused();
  await read.release();
  await expect(screen.line).toHaveText(`${MAYBE} ${UNREACHED}`);
  await drawn(page);
  const region = page.locator("p[aria-live]");
  await expect(region.filter({ hasText: MAYBE })).toHaveCount(0);
  await back.click();
  await expect(heard(page, `${MAYBE} ${UNREACHED}`)).toBeVisible();
});

test("a Message refused with the focus in an Entry's page, and the Context left before the page was, is read out on coming back", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Unheard");
  const { record } = await callContextTool(page, screen.id, "record_entry", { words: "The hall" });
  const call = await sentHeld(page, screen, refuse);
  const { journal } = await openJournal(page, testInfo);
  const row = journal.locator(`[id="entry-${record.id}"]`);
  const { field } = await openEntryPage(page, row, testInfo);
  await expect(field).toBeFocused();
  await answered(page, "send_message", call);
  // The tap leaves the focus in the page until the Context has gone, as the switcher would not.
  await screen.tapElsewhere();
  await expect(heard(page, new RegExp(REASON))).toHaveCount(0);
  await screen.back();
  await expect(heard(page, REFUSED)).toBeVisible();
});

test("on the Agent tab, a Message not sent while another is shown carries the dot and its words with no switch, read out by its reason alone, until the tab is shown", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "No switch");
  for (const { ends, why, name } of [
    { ends: refuse, why: REASON, name: "Agent, Message not sent" },
    { ends: unreached, why: UNREACHED, name: "Agent, Message may not have been sent" },
  ]) {
    await showTab(page, testInfo, "Agent");
    const call = await sentHeld(page, screen, ends);
    await anotherTab(page, testInfo, screen);
    await named(screen, "Agent");
    await answered(page, "send_message", call);
    await expect(heard(page, why)).toBeVisible();
    await named(screen, name);
    await screen.tab.click();
    await named(screen, "Agent");
    await expect(screen.line).toHaveText(why);
    // Seen, it is not marked again.
    await anotherTab(page, testInfo, screen);
    await named(screen, "Agent");
  }
});

test("a dot not yet seen for a Message not sent is there on coming back, and a Notification's tap for another Context does not count it as seen", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Still marked");
  const call = await sentHeld(page, screen, refuse);
  await anotherTab(page, testInfo, screen);
  await answered(page, "send_message", call);
  await named(screen, "Agent, Message not sent");
  await screen.tapElsewhere();
  await expect(screen.other).toBeVisible();
  await named(screen, "Agent");
  await anotherTab(page, testInfo, screen);
  await screen.back();
  await named(screen, "Agent, Message not sent");
  // Read out as it came, before the switch.
  await expect(heard(page, new RegExp(REASON))).toHaveCount(0);
});

test("from 1800px, where the Conversation is always in view, a Message not sent has its line and no dot", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone is never so wide.");
  await page.setViewportSize({ width: 1800, height: 900 });
  const screen = await toAgent(page, testInfo, "Wide");
  await endedAway(page, screen, refuse);
  await screen.back();
  await expect(screen.line).toHaveText(REFUSED);
  await expect(page.locator(".unread-mark").filter({ visible: true })).toHaveCount(0);
  // Seen there, it is not marked once the window is narrower.
  await page.setViewportSize({ width: 1280, height: 800 });
  await anotherTab(page, testInfo, screen);
  await expect(page.getByRole("button", { name: /Message not sent/ })).toHaveCount(0);
});

test("a Message with no answer, said and marked on coming back, then found, is said and marked no more, and its words leave the composer", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Found later");
  const { composer, line, back, messages } = screen;
  await endedAway(page, screen, madeUnheard);
  await anotherTab(page, testInfo, screen);
  // The first read on coming back does not hold it yet, as one that answers from before.
  await routeOnce(page, listOf(screen.id), async (route) => {
    const answer = await route.fetch();
    const { value } = await answer.json();
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, items: [] } } });
  });
  let channel: { close: () => Promise<void> } | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  await back();
  await named(screen, "Agent, Message may not have been sent");
  await expect(heard(page, `${MAYBE} ${UNREACHED}`)).toBeVisible();

  const read = page.waitForResponse(listOf(screen.id));
  await channel?.close();
  await read;
  // The answer that read brings is unread, and the Message is said no more.
  await named(screen, "Agent, unread");
  await expect(heard(page, new RegExp(MAYBE))).toHaveCount(0);
  await showTab(page, testInfo, "Agent");
  await expect(composer).toHaveValue("");
  await expect(line).toHaveCount(0);
  await expect(messages.filter({ hasText: WORDS })).toHaveCount(1);
});

for (const { how, ends, stays } of [
  { how: "refused stays through", ends: refuse, stays: true },
  { how: "left with no answer goes with", ends: unreached, stays: false },
]) {
  test(`what is said of a Message ${how} the Conversation cleared`, async ({ page }, testInfo) => {
    const screen = await toAgent(page, testInfo, "Cleared");
    const { conversation, line, composer } = screen;
    // Something to clear.
    await callContextTool(page, screen.id, "send_message", { words: "Say: Before the Clear" });
    await expect(screen.messages).toHaveCount(2);
    await endedAway(page, screen, ends);
    await screen.back();
    await expect(line).toBeVisible();
    await callContextTool(page, screen.id, "clear_conversation", {
      up_to: new Date().toISOString(),
    });
    await expect(conversation.getByText(/^Nothing said to the Agent in /)).toBeVisible();
    await drawn(page);
    await expect(line).toHaveCount(stays ? 1 : 0);
    await expect(composer).toHaveValue(WORDS);
  });
}

/** Bring a Brief or a Review, unread, on the live channel: at their minutes on the clock else. */
async function clockStandIn(page: Page) {
  let toScreen: ((message: LiveMessage) => void) | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    toScreen = (message) => socket.send(JSON.stringify(message));
  });
  return (kind: "brief" | "review") =>
    toScreen?.({
      kind: "message",
      message: {
        id: kind,
        from: "agent",
        words: "One errand waits.",
        run: { id: `run-${kind}`, calls: [], ended: "answered", cost: 0 },
        answers: null,
        clock: { kind, taken: new Date().toISOString(), read: false, finished_since: 0 },
      },
    });
}

test("the Agent tab's name says what is unread, then the Message not sent, then the Call", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    await fakeVoice(page);
    const comes = await clockStandIn(page);
    const screen = await toAgent(page, testInfo, "Named");
    const refusal = await sentHeld(page, screen, refuse);
    await anotherTab(page, testInfo, screen);
    await answered(page, "send_message", refusal);
    await named(screen, "Agent, Message not sent");
    await callContextTool(page, screen.id, "send_message", { words: "Say: Beside it" });
    await named(screen, "Agent, unread, Message not sent");

    await showTab(page, testInfo, "Agent");
    const lost = await sentHeld(page, screen, unreached);
    await anotherTab(page, testInfo, screen);
    await answered(page, "send_message", lost);
    comes("brief");
    await named(screen, "Agent Brief unread, Message may not have been sent");

    // Refused in a Call started while it was on its way.
    await showTab(page, testInfo, "Agent");
    const inCall = await sentHeld(page, screen, refuse, "Say: In the Call");
    await screen.conversation
      .getByRole("button", { name: `Start a Call with the Agent in ${screen.name}` })
      .click();
    await expect(
      screen.conversation.getByRole("region", { name: `Call in ${screen.name}` }),
    ).toBeVisible();
    await anotherTab(page, testInfo, screen);
    comes("brief");
    comes("review");
    await answered(page, "send_message", inCall);
    await named(screen, "Agent Brief and Review unread, Message not sent, on a Call");
  } finally {
    release();
  }
});
