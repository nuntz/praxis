import type { Locator, Page, Route } from "@playwright/test";
import { capInTheWay, type Message, type MessagesPage } from "@praxis/domain";
import {
  callContextTool,
  capStandIn,
  conversationOfOwn,
  drawn,
  expect,
  heard,
  holdCall,
  holdMessages,
  holdNext,
  leaveByDone,
  openEntryPage,
  openJournal,
  openSettings,
  routeOnce,
  runsIn,
  sentTo,
  showTab,
  test,
  timesSaid,
} from "./fixtures.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

// A Message whose answer is lost on the way back (section 8.2): the screen knows its own by the key
// it sent it with, once the live channel brings it or a page holding it is read, and takes its words
// out of the composer; sent again before that, unchanged, it is made once. Each journey has a
// Context of its own, so the Messages and the Runs it counts are its own.

const UNREACHED = "Praxis could not be reached: this needs the network.";
const SEND = /\/tools\/send_message$/;
const LIST = /\/tools\/list_messages$/;

/** The next Message sent is made, and its answer lost on the way back, once `until` settles. */
function loseNextAnswer(page: Page, until: () => Promise<unknown> = async () => {}) {
  return routeOnce(page, SEND, async (route) => {
    await route.fetch();
    await until();
    await route.abort();
  });
}

/** The next Message sent never reaches Praxis, so none is made. */
function loseNextSend(page: Page) {
  return routeOnce(page, SEND, (route) => route.abort());
}

/** The person's Messages in the Context as the server holds them, newest first. */
async function madeIn(page: Page, id: string) {
  const { items } = (await callContextTool(page, id, "list_messages", {})) as MessagesPage;
  return items.flatMap((message) => (message.from === "person" ? [message] : []));
}

/** Wait until every Run in the Context has ended, as a Clear needs. */
async function runsEnded(page: Page, id: string) {
  await expect
    .poll(async () => (await runsIn(page, id)).every(({ ended }) => ended !== null))
    .toBe(true);
}

/** The Conversation cleared from another Device, whatever this screen was shown of it. */
function clearElsewhere(page: Page, id: string) {
  return callContextTool(page, id, "clear_conversation", { up_to: new Date().toISOString() });
}

/**
 * More than a page was said elsewhere: the newest page, as the screen reads it from now on, holds
 * two other Messages, and the page before it is the Conversation as the server holds it.
 */
async function moreSaidSince(page: Page, tag: string) {
  const newest: Message[] = [
    {
      id: `answered-${tag}`,
      from: "agent",
      words: `Said since ${tag}`,
      run: { id: `run-${tag}`, calls: [], ended: "answered", cost: 0 },
      answers: `asked-${tag}`,
      clock: null,
    },
    {
      id: `asked-${tag}`,
      from: "person",
      words: `Asked elsewhere ${tag}`,
      at: new Date(Date.now() + 60_000).toISOString(),
      spoken: false,
      key: null,
      notice: null,
    },
  ];
  await page.route(LIST, async (route) => {
    const earlier = route.request().postData()?.includes("cursor") ?? false;
    const answer = await route.fetch({ postData: "{}" });
    const { value } = (await answer.json()) as { value: MessagesPage };
    await route.fulfill({
      response: answer,
      json: { ok: true, value: earlier ? value : { ...value, items: newest, next_cursor: "1" } },
    });
  });
}

/** Where the caret stands in a field. */
const caretIn = (field: Locator) =>
  field.evaluate((element) => (element as HTMLTextAreaElement).selectionStart);

test("a Message made whose answer is lost shows once, and its words leave the composer with no press", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Answer lost");
  const { conversation, composer, messages, send } = await open();
  // The Message is shown before its call fails, as the live channel is the quicker.
  await loseNextAnswer(page, () => expect(messages).toHaveCount(2));
  const words = `Say: The paint is due on Friday ${tag}`;
  await send(words);

  await expect(composer).toHaveValue("");
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toContainText(words);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toHaveCount(0);
  expect(await runsIn(page, id)).toHaveLength(1);
});

test("brought by the live channel after its call failed, a Message takes out only the words sent, the caret, the focus and the column where they were, and the Agent is said to be at work once", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Found");
  const { conversation, composer, messages, send } = await open();
  // An answer longer than the column, so there is somewhere to scroll up to.
  const lines = Array.from({ length: 60 }, (_, at) => `Line ${at + 1} ${tag}`);
  await send(`Say: ${lines.join("\n\n")}`);
  await expect(messages).toHaveCount(2);
  const live = await holdMessages(page);
  await page.reload();
  await showTab(page, testInfo, "Agent");
  await expect(messages).toHaveCount(2);
  await loseNextAnswer(page);
  const words = `Say: Sand the door ${tag}`;
  await send(words);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();
  await expect(composer).toHaveValue(words);

  // Typed on both sides of the words sent, the caret left after "Ask".
  await composer.evaluate((field) => (field as HTMLTextAreaElement).setSelectionRange(0, 0));
  await composer.pressSequentially("First: ");
  await composer.press("ControlOrMeta+End");
  await composer.press("Shift+Enter");
  await composer.pressSequentially("Ask about the bikes");
  for (let back = 0; back < " about the bikes".length; back++) await composer.press("ArrowLeft");
  const typed = await composer.inputValue();
  expect(typed).toBe(`First: ${words}\nAsk about the bikes`);
  expect(await caretIn(composer)).toBe(typed.indexOf(" about the bikes"));
  const column = messages.first().locator("xpath=ancestor::*[contains(@class,'peer-body')]");
  await column.evaluate((scroller) => {
    scroller.scrollTop = 40;
  });
  await drawn(page);
  const working = await timesSaid(page, "Agent working");

  await expect.poll(live.held).toBe(2);
  live.release(1);
  await expect(composer).toHaveValue("First: \nAsk about the bikes");
  await expect(problem).toHaveCount(0);
  await expect(composer).toBeFocused();
  expect(await caretIn(composer)).toBe("First: \nAsk".length);
  await drawn(page);
  expect(await column.evaluate((scroller) => scroller.scrollTop)).toBe(40);
  await expect(heard(page, "Agent working")).toBeVisible();
  live.release();
  await expect(messages).toHaveCount(4);
  expect(await working()).toBe(1);
});

test("with the network lost as its answer was, a Message is found once the network is back and the newest page is read", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Network lost");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  await loseNextAnswer(page, () => page.context().setOffline(true));
  const words = `Say: Order the hinges ${tag}`;
  await send(words);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  await expect(messages).toHaveCount(0);

  // The live channel dropped too, with what it was bringing.
  const readAfresh = live.lose();
  await page.context().setOffline(false);
  await readAfresh;
  await expect(composer).toHaveValue("");
  await expect(messages.first()).toContainText(words);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toHaveCount(0);
  expect(await runsIn(page, id)).toHaveLength(1);
});

test("words sent with no answer and typed into since stay, changed, once their Message is found", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Typed into");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  await loseNextAnswer(page);
  await send(`Say: Book the ferry ${tag}`);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();
  const changed = `Say: Book the early ferry ${tag}`;
  await composer.fill(changed);

  await expect.poll(live.held).toBe(2);
  live.release();
  await expect(messages).toHaveCount(2);
  await expect(problem).toHaveCount(0);
  await expect(composer).toHaveValue(changed);
});

test("words sent with no answer, typed into and put back as they were, are the words sent, and leave once their Message is found", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Put back");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  await loseNextAnswer(page);
  const words = `Say: Book the ferry ${tag}`;
  await send(words);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();
  await composer.evaluate((field) => (field as HTMLTextAreaElement).setSelectionRange(8, 8));
  await composer.pressSequentially("s");
  await expect(composer).not.toHaveValue(words);
  await composer.press("Backspace");
  await expect(composer).toHaveValue(words);

  await expect.poll(live.held).toBe(2);
  live.release();
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue("");
});

test("a Message never made keeps its words and its problem, and Send pressed again makes it once", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Never made");
  const { conversation, composer, messages, send, sendButton } = await open();
  const sent = sentTo(page, "send_message");
  await loseNextSend(page);
  const words = `Say: Water the ferns ${tag}`;
  await send(words);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();

  // The same words from another window are another Message: they take none of these out.
  await callContextTool(page, id, "send_message", { words, key: crypto.randomUUID() });
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue(words);
  await expect(problem).toBeVisible();

  await sendButton.click();
  await expect(composer).toHaveValue("");
  await expect(problem).toHaveCount(0);
  await expect(messages).toHaveCount(4);
  expect(sent).toEqual([
    { words, key: expect.any(String) },
    { words, key: sent[0]?.key },
  ]);
  expect(await runsIn(page, id)).toHaveLength(2);
});

test("Send pressed again before the Message is found makes no second one and no second Run", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Pressed again");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send, sendButton } = await open();
  await loseNextAnswer(page);
  const words = `Say: When is the paint due? ${tag}`;
  await send(words);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();

  await sendButton.click();
  await expect(composer).toHaveValue("");
  await expect(problem).toHaveCount(0);
  await expect(messages.filter({ hasText: words })).toHaveCount(1);
  await expect.poll(live.held).toBe(2);
  live.release();
  await expect(messages).toHaveCount(2);
  expect(await madeIn(page, id)).toMatchObject([{ words }]);
  expect(await runsIn(page, id)).toHaveLength(1);
});

test("the words changed before Send is pressed again are a new Message, beside the first", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Changed");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  await loseNextAnswer(page);
  const first = `Say: Fix the gate ${tag}`;
  await send(first);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();

  const second = `${first} and the latch`;
  await send(second);
  await expect(composer).toHaveValue("");
  await expect.poll(live.held).toBe(4);
  live.release();
  await expect(messages).toHaveCount(4);
  const made = await madeIn(page, id);
  expect(made.map(({ words }) => words)).toEqual([second, first]);
  expect(made[0]?.key).not.toBe(made[1]?.key);
});

test("the words changed and sent again with no answer either, the Message found takes the problem of both away", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Changed, lost");
  const { conversation, composer, messages, send } = await open();
  await loseNextSend(page);
  await send(`Say: Fix the gate ${tag}`);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();

  // The second is shown before its call fails, so nothing new is said of it.
  await loseNextAnswer(page, () => expect(messages).toHaveCount(2));
  await send(`Say: Fix the gate and the latch ${tag}`);
  await expect(composer).toHaveValue("");
  await expect(problem).toHaveCount(0);
});

test("Send pressed again once more than a page was said elsewhere takes the words out, and does not show the Message as the newest", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Further back");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send, sendButton } = await open();
  await loseNextAnswer(page);
  await send(`Say: Long ago ${tag}`);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();
  await expect.poll(live.held).toBe(2);
  await moreSaidSince(page, tag);
  await live.lose();
  await expect(messages).toHaveCount(2);
  const working = await timesSaid(page, /^Agent working/);

  await sendButton.click();
  await expect(composer).toHaveValue("");
  await expect(problem).toHaveCount(0);
  await drawn(page);
  await expect(messages).toHaveCount(2);
  await expect(messages.last()).toContainText(`Said since ${tag}`);
  expect(await working()).toBe(0);
});

test("a Message further back than the newest page is found as the earlier page holding it is shown", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Found further back");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  await loseNextAnswer(page);
  const words = `Say: Sweep the yard ${tag}`;
  await send(words);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();
  await expect.poll(live.held).toBe(2);
  await moreSaidSince(page, tag);
  await live.lose();
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue(words);

  await conversation.getByRole("button", { name: "Show earlier Messages", exact: true }).click();
  await expect(messages).toHaveCount(4);
  await expect(messages.first()).toContainText(words);
  await expect(composer).toHaveValue("");
  await expect(problem).toHaveCount(0);
});

for (const { read, shows } of [
  { read: true, shows: "its answer under it, and no Agent at work" },
  { read: false, shows: "the Message, though the newest page cannot be read" },
]) {
  test(`Send pressed again once the Message was answered unseen shows ${shows}`, async ({
    page,
  }, testInfo) => {
    const { tag, id, open } = await conversationOfOwn(page, testInfo, "Answered unseen");
    const live = await holdMessages(page);
    const { conversation, composer, messages, send, sendButton } = await open();
    await loseNextAnswer(page);
    const words = `Say: Water the ferns ${tag}`;
    await send(words);
    await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();
    await expect.poll(live.held).toBe(2);
    await runsEnded(page, id);
    // Both are lost with the live channel, and the newest page is not read as it joins again.
    const unread = (route: Route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not read." } } });
    if (read) await routeOnce(page, LIST, unread);
    else await page.route(LIST, unread);
    await live.lose();
    await expect(messages).toHaveCount(0);
    const working = await timesSaid(page, /^Agent working/);

    await sendButton.click();
    await expect(composer).toHaveValue("");
    await expect(messages).toHaveCount(read ? 2 : 1);
    await expect(messages.first()).toContainText(words);
    if (!read) return;
    await drawn(page);
    expect(await working()).toBe(0);
  });
}

test("Send pressed again once a later Message was brought and the first was not shows both, each in its place", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Between");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send, sendButton } = await open();
  await loseNextAnswer(page);
  const words = `Say: First ${tag}`;
  await send(words);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();
  await expect.poll(live.held).toBe(2);
  // Lost with the live channel, and the newest page not read as it joins again.
  await routeOnce(page, /\/tools\/list_messages$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not read." } } }),
  );
  await live.lose();
  await callContextTool(page, id, "send_message", { words: `Say: Later ${tag}` });
  await expect.poll(live.held).toBe(2);
  live.release();
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue(words);

  await sendButton.click();
  await expect(composer).toHaveValue("");
  await expect(messages).toHaveCount(4);
  await expect(messages.first()).toContainText(words);
  expect(await runsIn(page, id)).toHaveLength(2);
});

test("the same words sent twice in earnest, both answered, are two Messages", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "In earnest");
  const { composer, messages, send } = await open();
  const words = `Say: And again ${tag}`;
  for (const shown of [2, 4]) {
    await send(words);
    await expect(messages).toHaveCount(shown);
    await expect(composer).toHaveValue("");
  }
  const made = await madeIn(page, id);
  expect(made.map((message) => message.words)).toEqual([words, words]);
  expect(made[0]?.key).toEqual(expect.any(String));
  expect(made[0]?.key).not.toBe(made[1]?.key);
});

/**
 * Stand in for the cap, which the shared Deployment never reaches: while `capped` holds each
 * Message is refused as the object refuses it, and a key once refused is refused again after, as
 * the object remembers it (`apps/worker/test/conversation.test.ts`). The first refusal is lost on
 * the way back.
 */
async function refusedAtCapUnheard(page: Page) {
  const cap = { capped: true };
  const refused = new Set<unknown>();
  await page.route(SEND, async (route: Route) => {
    const { key } = route.request().postDataJSON() as { key?: string };
    if (!cap.capped && !refused.has(key)) return route.continue();
    const first = refused.size === 0;
    refused.add(key);
    if (first) return route.abort();
    await route.fulfill({
      json: {
        ok: false,
        error: { code: "refused", message: "At the cap.", in_the_way: [capInTheWay(10)] },
      },
    });
  });
  return cap;
}

test("refused at the cap with the answer lost, and the cap raised since, one press sends the Message, once", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cap raised");
  const { conversation, composer, messages, send, sendButton } = await open();
  const cap = await refusedAtCapUnheard(page);
  const sent = sentTo(page, "send_message");
  const words = `Say: Under the cap again ${tag}`;
  await send(words);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();

  cap.capped = false;
  await sendButton.click();
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue("");
  await expect(problem).toHaveCount(0);
  expect(await madeIn(page, id)).toMatchObject([{ words }]);
  // The key kept, whose refusal was the first's, then a new one.
  const keys = sent.map(({ key }) => key);
  expect(keys).toEqual([keys[0], keys[0], expect.any(String)]);
  expect(keys[2]).not.toBe(keys[0]);
});

test("refused at the cap with the answer lost, and refused again, the cap's Notice alone says it and the words wait", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cap standing");
  const spend = await capStandIn(page, false);
  const { conversation, composer, send, sendButton } = await open();
  await refusedAtCapUnheard(page);
  const words = `Say: Over the cap ${tag}`;
  await send(words);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();

  spend.reached = true;
  await sendButton.click();
  await expect(conversation.getByTestId("spend-notice")).toBeVisible();
  await expect(composer).toHaveCount(0);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toHaveCount(0);
  await expect(conversation.getByText("At the cap.", { exact: true })).toHaveCount(0);
  expect(await madeIn(page, id)).toEqual([]);

  spend.reached = false;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(composer).toHaveValue(words);
});

for (const from of ["this Device's settings", "another Device"] as const) {
  test(`the Conversation cleared from ${from} before the Message is found, its words are a plain draft, sent as a new Message`, async ({
    page,
  }, testInfo) => {
    const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cleared");
    const live = await holdMessages(page);
    const { conversation, composer, messages, send, sendButton } = await open();
    const sent = sentTo(page, "send_message");
    await loseNextAnswer(page);
    const words = `Say: Paint the shed ${tag}`;
    await send(words);
    const problem = conversation.getByText(UNREACHED, { exact: true });
    await expect(problem).toBeVisible();
    await expect.poll(live.held).toBe(2);
    await runsEnded(page, id);
    const [before] = await madeIn(page, id);

    if (from === "another Device") {
      await composer.focus();
      const said = await timesSaid(page, /\S/);
      await clearElsewhere(page, id);
      await expect(problem).toHaveCount(0);
      await expect(composer).toBeFocused();
      expect(await said()).toBe(0);
    } else {
      const settings = await openSettings(page, "Conversation and search");
      await settings.getByRole("button", { name: "Clear the Conversation", exact: true }).click();
      const cleared = page.waitForResponse(/\/tools\/clear_conversation$/);
      await leaveByDone(page);
      expect(await (await cleared).json()).toMatchObject({ ok: true });
      await showTab(page, testInfo, "Agent");
      await expect(problem).toHaveCount(0);
    }
    await expect(composer).toHaveValue(words);
    expect(await madeIn(page, id)).toEqual([]);

    await sendButton.click();
    await expect(composer).toHaveValue("");
    await expect(messages).toHaveCount(1);
    const made = await madeIn(page, id);
    expect(made).toMatchObject([{ words }]);
    expect(made[0]?.id).not.toBe(before?.id);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.key).not.toBe(sent[0]?.key);
  });
}

test("the Conversation cleared elsewhere with no network here, Send pressed once it is back makes one Message in the new one", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cleared unheard");
  const live = await holdMessages(page, { clears: true });
  const { conversation, composer, messages, send, sendButton } = await open();
  await loseNextAnswer(page, () => page.context().setOffline(true));
  const words = `Say: Sweep the yard ${tag}`;
  await send(words);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  await runsEnded(page, id);
  const [before] = await madeIn(page, id);
  await clearElsewhere(page, id);

  const readAfresh = live.lose();
  await page.context().setOffline(false);
  await readAfresh;
  // Not told of the Clear, the screen says the send had no answer, as it still may be there.
  await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();
  await expect(composer).toHaveValue(words);
  await expect(messages).toHaveCount(0);

  await sendButton.click();
  await expect(composer).toHaveValue("");
  await expect(messages.filter({ hasText: words })).toHaveCount(1);
  const made = await madeIn(page, id);
  expect(made).toMatchObject([{ words }]);
  expect(made[0]?.id).not.toBe(before?.id);
  await expect.poll(live.held).toBeGreaterThan(1);
  live.release();
  await expect(messages).toHaveCount(2);
});

test("a Message on its way as the Conversation is cleared is in the new one, and is found there though its answer is lost", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Sent through a Clear");
  const { conversation, composer, messages, send } = await open();
  await send(`Say: Before ${tag}`);
  await expect(messages).toHaveCount(2);
  await runsEnded(page, id);
  const out = await holdCall(page, SEND, async (route) => {
    await route.fetch();
    await route.abort();
  });
  const words = `Say: Since ${tag}`;
  await send(words);
  await out.asked();
  await clearElsewhere(page, id);
  await expect(messages).toHaveCount(0);

  out.letGo();
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toContainText(words);
  await expect(composer).toHaveValue("");
  await expect(conversation.getByText(UNREACHED, { exact: true })).toHaveCount(0);
});

test("a Message on its way as the Conversation is cleared, brought before its answer, takes its words out though the newest page is not read", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Answered through a Clear");
  const { composer, messages, send } = await open();
  await send(`Say: Before ${tag}`);
  await expect(messages).toHaveCount(2);
  await runsEnded(page, id);
  const out = await holdCall(page, SEND, async (route) => {
    const answer = await route.fetch();
    await expect(messages).toHaveCount(2);
    await route.fulfill({ response: answer });
  });
  const words = `Say: Since ${tag}`;
  await send(words);
  await out.asked();
  const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
  await clearElsewhere(page, id);
  await readAfresh;
  await expect(messages).toHaveCount(0);

  await page.route(/\/tools\/list_messages$/, (route) => route.abort());
  out.letGo();
  await expect(composer).toHaveValue("");
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toContainText(words);
});

test("the Conversation cleared as a Message's answer is on its way back shows nothing of the cleared Message, and its words stay as a draft", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cleared under it");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send, sendButton } = await open();
  await loseNextAnswer(page);
  const words = `Say: Rake the leaves ${tag}`;
  await send(words);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();
  await expect.poll(live.held).toBe(2);
  await runsEnded(page, id);
  // Answered with the first send's Message, and held there as the Conversation is cleared.
  const answer = await holdNext(page, SEND);
  await sendButton.click();
  await answer.served();
  const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
  await clearElsewhere(page, id);
  await readAfresh;

  await answer.release();
  await expect(problem).toHaveCount(0);
  await expect(sendButton).toBeEnabled();
  await expect(composer).toHaveValue(words);
  await expect(messages).toHaveCount(0);
  await sendButton.click();
  await expect(composer).toHaveValue("");
  await expect(messages.filter({ hasText: words })).toHaveCount(1);
  expect(await madeIn(page, id)).toMatchObject([{ words }]);
});

test("a Message found leaves a problem shown since in the same words, as of a Run that could not be tried again", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Same words");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  await send(`Unreachable once: are you there ${tag}`);
  // The Message, and again with its Notice.
  await expect.poll(live.held).toBe(2);
  live.release();
  const again = messages.getByRole("button", { name: "Try again", exact: true });
  await expect(again).toBeVisible();
  await loseNextAnswer(page);
  await send(`Say: Oil the hinges ${tag}`);
  const problem = conversation.getByText(UNREACHED, { exact: true });
  await expect(problem).toBeVisible();
  await expect.poll(live.held).toBe(2);

  await routeOnce(page, /\/tools\/retry_run$/, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/tools/retry_run"),
  );
  await again.click();
  await failed;
  await drawn(page);
  live.release();
  await expect(messages).toHaveCount(3);
  await expect(composer).toHaveValue("");
  await expect(problem).toBeVisible();
});

test("a Message found takes away its own send's problem, and no other shown since", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Another problem");
  const { conversation, composer, messages, send } = await open();
  await send(`Unreachable once: is the hall free ${tag}`);
  const tryAgain = conversation.getByRole("button", { name: "Try again", exact: true });
  await expect(tryAgain).toBeVisible();
  const live = await holdMessages(page);
  await page.reload();
  await showTab(page, testInfo, "Agent");
  await expect(tryAgain).toBeVisible();
  await loseNextAnswer(page);
  const words = `Say: Oil the hinges ${tag}`;
  await send(words);
  await expect(conversation.getByText(UNREACHED, { exact: true })).toBeVisible();
  const refusal = `Not tried again ${tag}.`;
  await routeOnce(page, /\/tools\/retry_run$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: refusal } } }),
  );
  await tryAgain.click();
  await expect(conversation.getByText(refusal, { exact: true })).toBeVisible();

  await live.lose();
  await expect(messages.filter({ hasText: words })).toHaveCount(1);
  await expect(composer).toHaveValue("");
  await expect(conversation.getByText(refusal, { exact: true })).toBeVisible();
});

test("a read of the Conversation that fails leaves the problem of a Message with no answer, and one that holds the Message ends it", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Read in vain");
  const live = await holdMessages(page);
  const { conversation, composer, messages, send } = await open();
  const problem = conversation.getByText(UNREACHED, { exact: true });
  const words = `Say: Oil the hinges ${tag}`;
  await loseNextAnswer(page);
  await send(words);
  await expect(problem).toBeVisible();
  const refusal = `Not read ${tag}.`;
  await routeOnce(page, LIST, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: refusal } } }),
  );
  await live.lose();
  await drawn(page);
  await expect(problem).toBeVisible();
  await expect(composer).toHaveValue(words);

  await live.lose();
  await expect(messages.filter({ hasText: words })).toHaveCount(1);
  await expect(problem).toHaveCount(0);
  await expect(composer).toHaveValue("");
});

test("a Message found while an Entry's page is shown, or another tab, takes no focus", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Out of view");
  const live = await holdMessages(page);
  const entryWords = `Paint for the shed ${tag}`;
  await callContextTool(page, id, "record_entry", { words: entryWords });
  const { conversation, send } = await open();
  // Found behind a phone's tab too, where no role is.
  const composer = page.locator("#new-message");
  const unreached = page.locator("#conversation").getByText(UNREACHED, { exact: true });

  await loseNextAnswer(page);
  await send(`Say: Under the page ${tag}`);
  await expect(unreached).toBeVisible();
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: entryWords });
  const { field, back } = await openEntryPage(page, entry, testInfo);
  await expect.poll(live.held).toBe(2);
  live.release();
  await expect(composer).toHaveValue("");
  await expect(unreached).toHaveCount(0);
  await expect(field).toBeFocused();
  await back.click();
  await showTab(page, testInfo, "Agent");

  await loseNextAnswer(page);
  await send(`Say: Behind the tab ${tag}`);
  await expect(unreached).toBeVisible();
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  await expect.poll(live.held).toBe(2);
  const holding = await page.evaluateHandle(() => document.activeElement);
  live.release();
  await expect(composer).toHaveValue("");
  await expect(unreached).toHaveCount(0);
  await expect(conversation).toBeHidden();
  expect(await holding.evaluate((held) => held === document.activeElement)).toBe(true);
});
