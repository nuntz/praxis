import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  type CallRecord,
  type MessagesPage,
  SIGN_OF_LIFE_EVERY,
  SIGN_OF_LIFE_LAPSE,
  SILENCE_ENDS_CALL,
  SPOKEN_PART,
} from "@praxis/domain";
import {
  boxOf,
  callContextTool,
  capStandIn,
  drawn,
  drawnAsPill,
  expect,
  heard,
  holdAgentMessages,
  holdMessages,
  holdNext,
  test as journey,
  lastShown,
  makeContext,
  onPhone,
  routeOnce,
  showTab,
  timesSaid,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// A Call (section 6, ADR 0021): the person speaks with the Agent, on a voice provider faked on the
// Device with scripted text and no sound (e2e/voice-fake.ts). There is one Call at a time for the
// Deployment, so each journey holds the Call for the whole of it (e2e/one-call.ts), as no other
// journey's start may end its own, and makes a Context of its own, as its Messages are counted.

const test = journey.extend<{ theCall: undefined }>({
  theCall: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads which fixtures it takes from it.
    async ({}, use, testInfo) => {
      const release = await holdTheCall(testInfo);
      try {
        await use(undefined);
      } finally {
        release();
      }
    },
    { auto: true },
  ],
});

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

/** A Context of this journey's own, shown, with its Conversation in view: on a phone, by its tab. */
async function inContext(page: Page, testInfo: TestInfo, name: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const context = await makeContext(page, {
    name: `${name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  return { tag, id: context.id, name: `${name} ${tag}`, conversation };
}

/** The Call button in the Conversation's header, which starts a Call in the Context named. */
function callButton(conversation: Locator, name: string) {
  return conversation.getByRole("button", {
    name: `Start a Call with the Agent in ${name}`,
    exact: true,
  });
}

/**
 * Why the Call button cannot be pressed, in words on the screen, as a sighted person on a touch
 * screen reads it, with no tooltip to hover for: more than read out by a screen reader.
 */
async function reasonShown(conversation: Locator, reason: string) {
  const words = conversation.getByText(reason, { exact: true });
  await expect(words).toBeVisible();
  const box = await words.boundingBox();
  if (!box) throw new Error(`"${reason}" is not shown`);
  // Words hidden but for a screen reader take a pixel.
  expect(box.width).toBeGreaterThan(1);
  expect(box.height).toBeGreaterThan(1);
}

/**
 * Why a Call ended, by some of its words: shown in the Conversation's foot, and said once through
 * the screen's one region (section 8.11). The Notice shown.
 */
async function endSaid(page: Page, conversation: Locator, words: string): Promise<Locator> {
  const notice = conversation.getByText(words);
  await expect(notice).toBeVisible();
  await expect(heard(page, new RegExp(words))).toBeVisible();
  return notice;
}

/** Start a Call from the Conversation, once the object has set it up. */
async function startCall(page: Page, conversation: Locator, name: string) {
  const started = page.waitForResponse(/\/tools\/start_call$/);
  await callButton(conversation, name).click();
  expect((await (await started).json()).ok).toBe(true);
  const controls = conversation.getByRole("region", { name: `Call in ${name}`, exact: true });
  await expect(controls).toBeVisible();
  return controls;
}

test("the person speaks in a Call, the Agent records it as their Entry and its answer is given to be spoken", async ({
  page,
}, testInfo) => {
  // The time so far is the Device's to count, so its clock is moved on.
  await page.clock.install();
  const voice = await fakeVoice(page);
  const { tag, id, name, conversation } = await inContext(page, testInfo, "Call");
  const controls = await startCall(page, conversation, name);
  // Wherever the press left the focus, it is never lost to the page as the Call button goes.
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  // The header says so, with the time so far, and the Call button is gone from it.
  const header = conversation.getByText(`On a Call in ${name}`, { exact: true });
  await expect(header).toBeVisible();
  await expect(heard(page, `On a Call in ${name}`)).toBeVisible();
  const timer = conversation.getByRole("timer");
  await expect(timer).toHaveText(/^00:0\d$/);
  await page.clock.fastForward("01:05");
  await expect(timer).toHaveText(/^01:0\d$/);
  await expect(callButton(conversation, name)).toHaveCount(0);
  // The composer gives way to the Call's controls.
  await expect(
    conversation.getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true }),
  ).toHaveCount(0);

  const words = `Buy oat milk ${tag}`;
  const handover = await voice.say(`Record: ${words}`);

  // The person's Message is the text of what they said, marked as spoken, and the Agent's answer
  // is spoken.
  const list = conversation.getByRole("list", { name: "Messages" });
  const messages = list.getByTestId("message");
  await expect(messages.first()).toContainText(`Record: ${words}`);
  await expect(messages.first().getByText("Spoken", { exact: true })).toBeVisible();
  await expect(messages.last()).toContainText("Recorded.");
  await expect(messages.last().getByText("Spoken", { exact: true })).toHaveCount(0);
  await expect.poll(voice.spoken).toEqual([{ delegation_id: handover, content: "Recorded." }]);
  // Mute and End are where the composer was, under the Messages.
  const listBox = await list.boundingBox();
  const controlsBox = await controls.boundingBox();
  if (!listBox || !controlsBox)
    throw new Error("The Messages or the Call's controls are not shown.");
  expect(controlsBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height);

  // The Entry holds what they said, as theirs, with no mark that it was spoken.
  const { items } = await callContextTool(page, id, "list_entries", {});
  expect(items).toEqual([
    expect.objectContaining({ words, author: { kind: "person" }, through_conversation: true }),
  ]);
  expect(JSON.stringify(items)).not.toMatch(/spoken/i);

  // Mute turns the microphone off, and on again; the Call goes on.
  const mute = controls.getByRole("button", { name: "Mute", exact: true });
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  expect(await voice.microphoneOn()).toBe(false);
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  expect(await voice.microphoneOn()).toBe(true);

  // The tap ends it at the provider, and the Device says it heard the session close.
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await controls.getByRole("button", { name: "End Call", exact: true }).click();
  expect((await (await ended).json()).value.call).toMatchObject({
    ended: "hung_up",
    provider_reason: "close_requested",
    end_heard_by: "device",
  });
  await expect(
    conversation.getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true }),
  ).toBeVisible();
  // The header is the Conversation's again, with its Call button.
  await expect(header).toHaveCount(0);
  await expect(callButton(conversation, name)).toBeEnabled();
  // The Device sent the provider the Agent's answer and the end of the Call, and nothing else.
  expect((await voice.sent()).map(({ type }) => type)).toEqual([
    "session.commentary.append",
    "session.close",
  ]);
  expect(await voice.faults()).toEqual([]);
});

/**
 * Have the screen read the Conversation as `list_messages` would answer with these: the journeys'
 * Worker has a voice key and an Agent for every Context, so one with neither is told it has none.
 * The seam tests reach `no_key` for real.
 */
async function messagesSay(page: Page, say: Partial<Pick<MessagesPage, "agent" | "voice">>) {
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, ...say } } });
  });
}

test("without a voice key, or without an Agent, the Conversation offers no Call", async ({
  page,
}, testInfo) => {
  await messagesSay(page, { voice: "no_key" });
  const { name, conversation } = await inContext(page, testInfo, "No voice");
  // Read: the composer shows once the Conversation says there is an Agent.
  await expect(
    conversation.getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true }),
  ).toBeVisible();
  await expect(callButton(conversation, name)).toHaveCount(0);

  await page.unrouteAll();
  await messagesSay(page, { agent: "no_key" });
  await page.reload();
  await showTab(page, testInfo, "Agent");
  await expect(
    conversation.getByText(
      "There is no Agent here: this Deployment's configuration gives no key for its model. The Journal works as ever.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(callButton(conversation, name)).toHaveCount(0);
});

test("with the network cut, the Call button is shown but cannot be pressed, and says Calls need the network", async ({
  page,
}, testInfo) => {
  const { name, conversation } = await inContext(page, testInfo, "Offline");
  const button = callButton(conversation, name);
  await expect(button).toBeEnabled();

  await page.context().setOffline(true);

  await expect(button).toBeVisible();
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription("Calls need the network.");
  await reasonShown(conversation, "Calls need the network.");
});

test("at the cap, the Call button is shown but cannot be pressed, and says the cap stops it", async ({
  page,
}, testInfo) => {
  // The shared Deployment is never at the cap, so this screen is told it is.
  await capStandIn(page);
  const { name, conversation } = await inContext(page, testInfo, "Capped");
  await expect(conversation.getByText(/This month's spend has reached its cap/)).toBeVisible();

  const button = callButton(conversation, name);
  await expect(button).toBeVisible();
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription(
    "No Call can start: this month's spend reached its cap.",
  );
  await reasonShown(conversation, "No Call can start: this month's spend reached its cap.");
});

test("what the voice model answers by itself is not kept, and the next Message holds everything said since", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Small talk");
  await startCall(page, conversation, name);

  await voice.smallTalk(`Hello there ${tag}.`);
  await voice.say(`What is due today ${tag}?`);

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toContainText(`Hello there ${tag}. What is due today ${tag}?`);

  // Talking over the Agent stops nothing: no event goes to the provider, and its Message stays.
  await expect.poll(async () => (await voice.spoken()).length).toBe(1);
  await voice.smallTalk("Wait, stop");
  await expect(messages).toHaveCount(2);
  await expect(messages.last()).toContainText("Noted.");
  expect((await voice.sent()).map(({ type }) => type)).toEqual(["session.commentary.append"]);
  expect(await voice.faults()).toEqual([]);
});

test("a long answer is given to be spoken in parts the provider takes, split at its sentences", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Long answer");
  await startCall(page, conversation, name);
  const sentences = Array.from(
    { length: 40 },
    (_, at) => `Task ${at + 1} of ${tag} is due on Friday and waits on the landlord.`,
  );

  await voice.say(`Say: ${sentences.join(" ")}`);

  await expect.poll(async () => (await voice.spoken()).length).toBeGreaterThan(1);
  const parts = (await voice.spoken()).map(({ content }) => content);
  for (const part of parts) {
    expect(part.length).toBeLessThanOrEqual(SPOKEN_PART);
    expect(part).toMatch(/\.$/);
  }
  expect(parts.join(" ")).toBe(sentences.join(" "));
  expect(await voice.faults()).toEqual([]);
});

test("the provider ending a Call by its safety filter ends it with a Notice, which is not a Message", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Filtered");
  await startCall(page, conversation, name);

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await voice.end("content");

  expect((await (await ended).json()).value.call).toMatchObject({
    ended: "provider_ended",
    provider_reason: "content",
    end_heard_by: "device",
  });
  await endSaid(page, conversation, "safety filter ended it");
  await expect(
    conversation.getByRole("list", { name: "Messages" }).getByTestId("message"),
  ).toHaveCount(0);
  expect(await voice.sent()).toEqual([]);
});

test("a connection lost ends the Call with a Notice, and the object closes the session itself", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Lost");
  await startCall(page, conversation, name);

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await voice.drop();

  expect((await (await ended).json()).value.call).toMatchObject({
    ended: "lost",
    provider_reason: "close_requested",
    end_heard_by: "object",
  });
  await endSaid(page, conversation, "connection to the voice provider was lost");
  await expect(callButton(conversation, name)).toBeEnabled();
});

test("starting a Call elsewhere ends this one: the object ends it at the provider, and the Device's sign of life finds it ended", async ({
  page,
}, testInfo) => {
  await page.clock.install();
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Replaced");
  await startCall(page, conversation, name);

  // Another Call, in another Context, as another Device starts one.
  const other = await makeContext(page, {
    name: `Elsewhere ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  const elsewhere = await callContextTool(page, other.id, "start_call", {
    offer: "v=0\r\ns=elsewhere\r\n",
  });
  const alive = page.waitForResponse(/\/tools\/note_call_alive$/);
  await page.clock.fastForward(SIGN_OF_LIFE_EVERY);

  expect((await (await alive).json()).value.call).toMatchObject({
    ended: "replaced",
    end_heard_by: "object",
  });
  await endSaid(page, conversation, "another Call was started");
  await expect(callButton(conversation, name)).toBeEnabled();
  // The object ended the session itself: the Device sent the provider nothing.
  expect(await voice.sent()).toEqual([]);
  await callContextTool(page, other.id, "end_call", {
    call: elsewhere.call.id,
    ended: "hung_up",
    provider_end: null,
  });
});

test("about two minutes in which nothing is said end the Call, with a Notice", async ({
  page,
}, testInfo) => {
  await page.clock.install();
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Silence");
  await startCall(page, conversation, name);
  await voice.say(`What is due ${tag}?`);
  await expect.poll(async () => (await voice.spoken()).length).toBe(1);

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await page.clock.fastForward(SILENCE_ENDS_CALL + SIGN_OF_LIFE_EVERY);

  expect((await (await ended).json()).value.call).toMatchObject({
    ended: "silence",
    provider_reason: "close_requested",
    end_heard_by: "device",
  });
  await endSaid(page, conversation, "two minutes in which nothing was said");
  expect((await voice.sent()).map(({ type }) => type)).toEqual([
    "session.commentary.append",
    "session.close",
  ]);
});

test("a Call keeps the Device's screen from locking by itself until the Call ends", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Awake");
  expect(await voice.awake()).toBe(false);
  const controls = await startCall(page, conversation, name);
  await expect.poll(() => voice.awake()).toBe(true);

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await controls.getByRole("button", { name: "End Call", exact: true }).click();
  await ended;
  await expect.poll(() => voice.awake()).toBe(false);
});

test("when the Device releases its screen during a Call while Praxis is shown, the Call keeps it awake again", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Awake again");
  const controls = await startCall(page, conversation, name);
  await expect.poll(() => voice.awake()).toBe(true);

  await voice.releaseScreen();

  await expect.poll(() => voice.awake()).toBe(true);
  await expect(controls).toBeVisible();
});

test("a Call ended while the Device is still asked to keep its screen awake lets it sleep once answered", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Answered late");
  await voice.delayScreen();
  const controls = await startCall(page, conversation, name);

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await controls.getByRole("button", { name: "End Call", exact: true }).click();
  await ended;
  await voice.answerScreen();

  await expect.poll(() => voice.grantedScreen()).toBe(1);
  await expect.poll(() => voice.awake()).toBe(false);
});

test("a Device that cannot keep its screen awake has its Call all the same", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page, { keepsScreenAwake: false });
  const { tag, name, conversation } = await inContext(page, testInfo, "Not held");
  await startCall(page, conversation, name);

  await voice.say(`What is due ${tag}?`);

  await expect.poll(async () => (await voice.spoken()).length).toBe(1);
  expect(await voice.faults()).toEqual([]);
});

test("leaving Praxis ends the Call at the provider", async ({ page }, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Left");
  await startCall(page, conversation, name);

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  // The tab hidden, as when the screen is locked or another app is opened.
  await voice.hide(true);

  expect((await (await ended).json()).value.call).toMatchObject({
    ended: "left",
    end_heard_by: "device",
  });
  expect((await voice.sent()).map(({ type }) => type)).toEqual(["session.close"]);
  await voice.hide(false);
  await endSaid(page, conversation, "ended when Praxis was left");
});

test("a Call ended with no network keeps its end until the network is back, and is recorded as left, for its own time", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Offline");
  await startCall(page, conversation, name);
  let unsent = 0;
  page.on("requestfailed", (request) => {
    if (request.url().endsWith("/tools/end_call")) unsent += 1;
  });

  // The network gone is leaving Praxis: the Device ends the Call, and its end cannot be sent.
  await page.context().setOffline(true);
  await endSaid(page, conversation, "ended when Praxis was left");
  await expect(conversation.getByRole("region", { name: `Call in ${name}` })).toHaveCount(0);
  await expect.poll(() => unsent).toBeGreaterThan(0);

  // Back online, the end kept is sent: the object records it as the Device saw it, not as a
  // Device gone silent, and counts the Call only until then.
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await page.context().setOffline(false);
  const record = (await (await ended).json()).value.call;
  expect(record).toMatchObject({ ended: "left", end_heard_by: "device" });
  expect(record.seconds).toBeLessThan(45);
  await endSaid(page, conversation, "ended when Praxis was left");
  expect(await voice.faults()).toEqual([]);
});

test("a Call ended with no network for longer than the object waits for a sign of life is recorded as left once the network is back, for its own time", async ({
  page,
}, testInfo) => {
  // The object's alarm goes by its own clock, which the journey cannot move on: it waits for it,
  // on top of its time, which runs from when it held the Call.
  testInfo.setTimeout(testInfo.timeout + SIGN_OF_LIFE_LAPSE + 30_000);
  const voice = await fakeVoice(page);
  const { id, name, conversation } = await inContext(page, testInfo, "Long gone");
  const setUp = page.waitForResponse(/\/tools\/start_call$/);
  await startCall(page, conversation, name);
  const call: string = (await (await setUp).json()).value.call.id;

  await page.context().setOffline(true);
  await endSaid(page, conversation, "ended when Praxis was left");
  // Heard from no more, the object ends the Call by its alarm, as a Device gone silent, counted to
  // then. Read once, as a sign of life would keep a Call going.
  await new Promise((later) => setTimeout(later, SIGN_OF_LIFE_LAPSE + 15_000));
  const byAlarm = (await callContextTool(page, id, "note_call_alive", { call })).call;
  expect(byAlarm).toMatchObject({ ended: "no_sign_of_life" });
  expect(byAlarm.seconds).toBeGreaterThanOrEqual(45);

  // Back online, the end kept is sent: the record says the Call ended when Praxis was left, then,
  // and counts it until then.
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await page.context().setOffline(false);
  const record = (await (await ended).json()).value.call;
  expect(record).toMatchObject({ id: call, ended: "left" });
  expect(record.seconds).toBeLessThan(15);
  expect(record.cost).toBeLessThan(byAlarm.cost);
  await endSaid(page, conversation, "ended when Praxis was left");
  expect(await voice.faults()).toEqual([]);
});

test("when a Run fails in a Call, the voice says so and the usual Notice sits under the Message", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Failing");
  await startCall(page, conversation, name);

  const handover = await voice.say(`Unreachable once: ${tag}`);

  const said = "The model could not be reached, so the Agent did not answer. Your Message is kept.";
  await expect.poll(voice.spoken).toEqual([{ delegation_id: handover, content: said }]);
  const message = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(message).toHaveCount(1);
  await expect(message.getByText(/could not be reached/)).toBeVisible();
  // The voice said it: the screen's region does not say it again.
  await expect(heard(page, /could not be reached/)).toHaveCount(0);
  expect(await voice.faults()).toEqual([]);
});

test("when a spoken Message is refused in a Call, the voice says why and the screen's region does not", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Turned away");
  await startCall(page, conversation, name);
  const words = `Made up for the journey: not sent ${tag}.`;
  await routeOnce(page, /\/tools\/send_message$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: words } } }),
  );

  const handover = await voice.say(`Say: Turned away ${tag}`);

  await expect.poll(voice.spoken).toEqual([{ delegation_id: handover, content: words }]);
  await expect(conversation.getByText(words, { exact: true })).toBeVisible();
  await expect(heard(page, words)).toHaveCount(0);
  expect(await voice.faults()).toEqual([]);
});

test("a Message typed elsewhere during a Call is answered in writing only", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, id, name, conversation } = await inContext(page, testInfo, "Typed");
  await startCall(page, conversation, name);

  // Typed on another Device in the same Context, as the composer here gives way to the Call.
  await callContextTool(page, id, "send_message", { words: `Say: Written only ${tag}.` });

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages.last()).toContainText(`Written only ${tag}.`);
  await voice.say(`What is due ${tag}?`);
  await expect.poll(async () => (await voice.spoken()).length).toBe(1);
  expect((await voice.spoken()).map(({ content }) => content)).toEqual(["Noted."]);
});

test("from the keyboard, starting a Call gives Mute the focus and ending it gives the focus back to the Call button", async ({
  page,
}, testInfo) => {
  await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Keyboard");

  // Reached by the keyboard, as a person tabbing through the header does.
  await callButton(conversation, name).focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(callButton(conversation, name)).toBeFocused();
  const started = page.waitForResponse(/\/tools\/start_call$/);
  await page.keyboard.press("Enter");
  expect((await (await started).json()).ok).toBe(true);
  const controls = conversation.getByRole("region", { name: `Call in ${name}`, exact: true });
  await expect(controls.getByRole("button", { name: "Mute", exact: true })).toBeFocused();

  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await page.keyboard.press("Tab");
  await expect(controls.getByRole("button", { name: "End Call", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  expect((await (await ended).json()).value.call).toMatchObject({ ended: "hung_up" });
  await expect(callButton(conversation, name)).toBeFocused();
});

test("a click on Call that gave the Call button the focus hands it to Mute", async ({
  page,
}, testInfo) => {
  await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Clicked");
  const controls = await startCall(page, conversation, name);
  await expect(controls.getByRole("button", { name: "Mute", exact: true })).toBeFocused();
});

test("the composer's draft comes back with it once the Call ends, and nothing of it was sent", async ({
  page,
}, testInfo) => {
  await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Draft");
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const draft = `Say: Ask about the ferry ${tag}`;
  await composer.fill(draft);

  const controls = await startCall(page, conversation, name);
  await expect(composer).toHaveCount(0);
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await controls.getByRole("button", { name: "End Call", exact: true }).click();
  await ended;
  await expect(composer).toHaveValue(draft);
  await expect(
    conversation.getByRole("list", { name: "Messages" }).getByTestId("message"),
  ).toHaveCount(0);
});

test("while a Call is set up, the Call button says it is starting, at full strength, and ignores a press", async ({
  page,
}, testInfo) => {
  await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Starting");
  const starts: string[] = [];
  page.on("request", (request) => {
    if (/\/tools\/start_call$/.test(request.url())) starts.push(request.url());
  });
  const setUp = await holdNext(page, /\/tools\/start_call$/);
  await callButton(conversation, name).click();
  await setUp.asked();
  const starting = conversation.getByRole("button", {
    name: `Starting a Call with the Agent in ${name}`,
    exact: true,
  });
  await expect(starting).toHaveText("Starting…");
  await expect(starting).toHaveAttribute("aria-busy", "true");
  // Busy, not unavailable: drawn as a Call that can start is, never at the half strength of one
  // that cannot, which would read as broken.
  await expect(starting).not.toHaveAttribute("aria-disabled");
  await expect(starting).toHaveCSS("opacity", "1");
  await starting.click();
  await setUp.release();
  await expect(
    conversation.getByRole("region", { name: `Call in ${name}`, exact: true }),
  ).toBeVisible();
  expect(starts).toHaveLength(1);
});

test("through a Run, the Call bar says how many times the Agent has used a tool so far, as the Conversation does", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const agent = await holdAgentMessages(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Tools in a Call");
  await startCall(page, conversation, name);

  await voice.say(`Look twice: Nothing due ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  const list = conversation.getByRole("list", { name: "Messages" });
  await expect(list.getByText("Agent working · 2 tool uses so far", { exact: true })).toBeVisible();
  // Ends on the count, so the screen's check runs on it; the Conversation's journey releases the
  // answer, and the bar's giving way to it is the next journey's.
  await expect(
    conversation.getByText(/^\d\d:\d\d · Agent working · 2 tool uses so far$/),
  ).toBeVisible();
});

test("the Call bar says the Agent is at work from a handover to its answer, and says when the microphone is off", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const agent = await holdAgentMessages(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "What holds");
  const controls = await startCall(page, conversation, name);

  // Two handovers wait: answered the first, the Agent is still at work on the second.
  await voice.say(`Record: Oars ${tag}`);
  // Its one call made, and its answer held, the bar says so.
  await expect(
    conversation.getByText(/^\d\d:\d\d · Agent working · 1 tool use so far$/),
  ).toBeVisible();
  await voice.say(`Say: Life jackets ${tag}`);
  await expect.poll(agent.held).toBe(2);
  agent.release(1);
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(3);
  await expect(conversation.getByText(/^\d\d:\d\d · Agent working$/)).toBeVisible();
  agent.release();
  await expect(
    conversation.getByText(/^\d\d:\d\d · what you say is kept as Messages$/),
  ).toBeVisible();

  // Mute keeps its name; muted, the bar says so in words.
  const mute = controls.getByRole("button", { name: "Mute", exact: true });
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  expect(await voice.microphoneOn()).toBe(false);
  await expect(conversation.getByText(/^\d\d:\d\d · Muted$/)).toBeVisible();
});

test("muted while the Agent is at work, the Call bar says both, with the tool uses so far", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const agent = await holdAgentMessages(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Muted at work");
  const controls = await startCall(page, conversation, name);
  const mute = controls.getByRole("button", { name: "Mute", exact: true });
  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(conversation.getByText(/^\d\d:\d\d · Muted$/)).toBeVisible();

  // Its one call made, and its answer held, the bar says the microphone is off and the count.
  await voice.say(`Record: Oars ${tag}`);
  await expect(
    conversation.getByText(/^\d\d:\d\d · Muted · Agent working · 1 tool use so far$/),
  ).toBeVisible();
  // Answered the first, the Agent is at work on the second, with no call ended yet.
  await voice.say(`Say: Life jackets ${tag}`);
  await expect.poll(agent.held).toBe(2);
  agent.release(1);
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(3);
  await expect(conversation.getByText(/^\d\d:\d\d · Muted · Agent working$/)).toBeVisible();
  // The time is still a timer, not read out as it changes.
  await expect(conversation.getByRole("timer")).toHaveText(/^\d\d:\d\d$/);

  await mute.click();
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  await expect(conversation.getByText(/^\d\d:\d\d · Agent working$/)).toBeVisible();
  agent.release();
  await expect(
    conversation.getByText(/^\d\d:\d\d · what you say is kept as Messages$/),
  ).toBeVisible();
});

test("while a Call goes on, the Context switcher says that switching ends it", async ({
  page,
}, testInfo) => {
  await fakeVoice(page);
  const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  const { name, conversation } = await inContext(page, testInfo, "Warned");
  await startCall(page, conversation, name);

  await page.getByRole("button", { name: /^Context: / }).click();
  const contexts = page.getByRole("menu", { name: "Contexts" });
  await expect(contexts.getByText("Switching ends the Call.", { exact: true })).toBeVisible();
  await expect(
    contexts.getByRole("menuitemradio", { name: elsewhere, exact: true }),
  ).toHaveAccessibleDescription("Switching ends the Call.");
  // The current one, which switches nothing, is not.
  await expect(
    contexts.getByRole("menuitemradio", { name, exact: true, checked: true }),
  ).toHaveAccessibleDescription("");
});

test("switching to another Context during a Call ends it, as switched", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  const { name, conversation } = await inContext(page, testInfo, "Switching");
  await startCall(page, conversation, name);

  const switcher = page.getByRole("button", { name: /^Context: / });
  const contexts = page.getByRole("menu", { name: "Contexts" });
  await switcher.click();
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await contexts.getByRole("menuitemradio", { name: elsewhere, exact: true }).click();
  expect((await (await ended).json()).value.call).toMatchObject({ ended: "switched" });
  expect(await voice.faults()).toEqual([]);
  // With no Call going any more, the switcher no longer warns.
  await switcher.click();
  await expect(contexts.getByText("Switching ends the Call.", { exact: true })).toHaveCount(0);
});

test("switching to another Context while a Call is set up ends it once it is, as switched", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  const { name, conversation } = await inContext(page, testInfo, "Switching early");
  const setUp = await holdNext(page, /\/tools\/start_call$/);
  await callButton(conversation, name).click();
  await setUp.asked();

  await page.getByRole("button", { name: /^Context: / }).click();
  await page
    .getByRole("menu", { name: "Contexts" })
    .getByRole("menuitemradio", { name: elsewhere, exact: true })
    .click();
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await setUp.release();
  expect((await (await ended).json()).value.call).toMatchObject({ ended: "switched" });
  expect(await voice.faults()).toEqual([]);
});

test("a Call going is said in Settings, which leads back to it, and on a phone on the Agent tab", async ({
  page,
}, testInfo) => {
  await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Going on");
  await startCall(page, conversation, name);
  const controls = conversation.getByRole("region", { name: `Call in ${name}`, exact: true });

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const onACall = page.getByRole("button", { name: "On a Call", exact: true });
  await drawnAsPill(onACall, testInfo, "On a Call");
  await expect(onACall.locator(".call-dot")).toHaveCSS("box-shadow", "none");
  // As wide as its words, so a press past them is not on it (DESIGN.md, The Call bar).
  expect((await boxOf(onACall)).width).toBeLessThan(160);
  await onACall.click();
  await expect(controls).toBeVisible();

  if (onPhone(testInfo)) {
    // On another tab the Agent's says a Call goes on, with no space before the comma.
    await showTab(page, testInfo, "Journal");
    const columns = page.getByRole("navigation", { name: "Tabs" });
    await expect(
      columns.getByRole("button", { name: "Agent, on a Call", exact: true }),
    ).toBeVisible();
  } else {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(onACall).toBeVisible();
  }
});

test("a Call's ending Notice stays with no network, and goes once the next Message is sent", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Ended");
  await startCall(page, conversation, name);
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await voice.end("content");
  await ended;
  const notice = await endSaid(page, conversation, "safety filter ended it");

  await page.context().setOffline(true);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  await expect(notice).toBeVisible();

  await page.context().setOffline(false);
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(`Say: Back again ${tag}.`);
  const sent = page.waitForResponse(/\/tools\/send_message$/);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  expect((await (await sent).json()).ok).toBe(true);
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages.first()).toContainText(`Back again ${tag}`);
  await expect(notice).toHaveCount(0);
});

/**
 * From now, what the screen says as a Call ends: once it has, that the Conversation's foot shows
 * `words`, the whole of its Notice, and that the screen's one region said them once (section 8.11).
 * The Notice shown.
 */
async function endToSay(page: Page, words: string) {
  const said = await timesSaid(page, words);
  return async (conversation: Locator): Promise<Locator> => {
    const notice = conversation.getByText(words, { exact: true });
    await expect(notice).toBeVisible();
    await expect(heard(page, words)).toBeVisible();
    await drawn(page);
    expect(await said()).toBe(1);
    return notice;
  };
}

/**
 * The object's answer to the next sign of life says it has ended the Call, `ended`, as it does at
 * the cap, or when it heard nothing from this Device for 45 seconds: the journeys' Worker does
 * neither on cue, as the shared Deployment is never at the cap and the Device sends its signs of
 * life on time. The clock is moved on to that sign of life.
 */
async function objectEnds(page: Page, ended: "cap_reached" | "no_sign_of_life") {
  await routeOnce(page, /\/tools\/note_call_alive$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: { call: CallRecord } };
    const call: CallRecord = { ...value.call, ended, end_heard_by: "object" };
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, call } } });
  });
  const alive = page.waitForResponse(/\/tools\/note_call_alive$/);
  await page.clock.fastForward(SIGN_OF_LIFE_EVERY);
  expect((await (await alive).json()).value.call).toMatchObject({ ended });
}

test("a Call the object ended at the cap says so, once, and the cap's Notice that takes the composer's place is not said again", async ({
  page,
}, testInfo) => {
  await page.clock.install();
  // The shared Deployment is never at the cap, so this screen is told it reached it with the Call.
  const cap = await capStandIn(page, false);
  await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Capped Call");
  await startCall(page, conversation, name);

  const capWords = /^This month's spend has reached its cap/;
  const capSaid = await timesSaid(page, capWords);
  const ends = await endToSay(page, "The Call ended: this month's spend reached its cap.");
  cap.reached = true;
  await objectEnds(page, "cap_reached");

  await ends(conversation);
  await expect(conversation.getByTestId("spend-notice")).toHaveText(capWords);
  await expect(heard(page, capWords)).toHaveCount(0);
  expect(await capSaid()).toBe(0);
});

test("a Call the object ended as it heard nothing from this Device says so, once", async ({
  page,
}, testInfo) => {
  await page.clock.install();
  await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Unheard");
  await startCall(page, conversation, name);

  const ends = await endToSay(
    page,
    "The Call ended: Praxis heard nothing from this Device for 45 seconds.",
  );
  await objectEnds(page, "no_sign_of_life");

  await ends(conversation);
  await expect(callButton(conversation, name)).toBeEnabled();
});

for (const { reason, words, named } of [
  {
    reason: "expired",
    words: "The Call ended: it reached the voice provider's two-hour limit.",
    named: "at its two-hour limit",
  },
  {
    reason: "remote_hangup",
    words: "The Call ended: the voice provider ended it.",
    named: "for any other reason",
  },
]) {
  test(`the provider ending a Call ${named} says so, once`, async ({ page }, testInfo) => {
    const voice = await fakeVoice(page);
    const { name, conversation } = await inContext(page, testInfo, "Provider");
    await startCall(page, conversation, name);

    const ends = await endToSay(page, words);
    const ended = page.waitForResponse(/\/tools\/end_call$/);
    await voice.end(reason);

    expect((await (await ended).json()).value.call).toMatchObject({
      ended: "provider_ended",
      provider_reason: reason,
      end_heard_by: "device",
    });
    await ends(conversation);
    expect(await voice.faults()).toEqual([]);
  });
}

test("a Call ended by the person's tap, or by a switch of Context, leaves no Notice and is said to have ended by nothing", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  const { name, conversation } = await inContext(page, testInfo, "Ended quietly");
  const ending = /^The Call ended/;

  // The tap.
  const controls = await startCall(page, conversation, name);
  const saidOnTap = await timesSaid(page, /\S/);
  const hungUp = page.waitForResponse(/\/tools\/end_call$/);
  await controls.getByRole("button", { name: "End Call", exact: true }).click();
  expect((await (await hungUp).json()).value.call).toMatchObject({ ended: "hung_up" });
  await expect(callButton(conversation, name)).toBeEnabled();
  await drawn(page);
  await expect(conversation.getByText(ending)).toHaveCount(0);
  expect(await saidOnTap()).toBe(0);

  // The switch.
  await startCall(page, conversation, name);
  const saidOnSwitch = await timesSaid(page, /\S/);
  await page.getByRole("button", { name: /^Context: / }).click();
  const switched = page.waitForResponse(/\/tools\/end_call$/);
  await page
    .getByRole("menu", { name: "Contexts" })
    .getByRole("menuitemradio", { name: elsewhere, exact: true })
    .click();
  expect((await (await switched).json()).value.call).toMatchObject({ ended: "switched" });
  await expect(callButton(conversation, elsewhere)).toBeEnabled();
  await drawn(page);
  await expect(page.getByText(ending)).toHaveCount(0);
  expect(await saidOnSwitch()).toBe(0);
  expect(await voice.faults()).toEqual([]);
});

test("a Call's ending Notice goes once a Message sent and left with no answer is found", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Sent after");
  await startCall(page, conversation, name);
  const ends = await endToSay(page, "The Call ended: the voice provider ended it.");
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await voice.end("remote_hangup");
  await ended;
  const notice = await ends(conversation);

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await routeOnce(page, /\/tools\/send_message$/, async (route) => {
    await route.fetch();
    await expect(messages).toHaveCount(2);
    await route.abort();
  });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  await composer.fill(`Say: By hand then ${tag}`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await expect(composer).toHaveValue("");
  await expect(notice).toHaveCount(0);
  expect(await voice.faults()).toEqual([]);
});

test("a Call's ending Notice stays as a Message sent before that Call is found", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const live = await holdMessages(page);
  const { tag, name, conversation } = await inContext(page, testInfo, "Sent before");
  await routeOnce(page, /\/tools\/send_message$/, async (route) => {
    await route.fetch();
    await route.abort();
  });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const words = `Say: Before the Call ${tag}`;
  await composer.fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await expect(conversation.getByText(/^Praxis could not be reached/)).toBeVisible();
  await expect.poll(live.held).toBe(2);

  await startCall(page, conversation, name);
  const ends = await endToSay(page, "The Call ended: the voice provider ended it.");
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await voice.end("remote_hangup");
  await ended;
  const notice = await ends(conversation);
  await expect(composer).toHaveValue(words);

  live.release();
  await expect(composer).toHaveValue("");
  await drawn(page);
  await expect(notice).toBeVisible();
  expect(await voice.faults()).toEqual([]);
});

test("a Call's ending Notice goes once the next Call starts, and is not said again", async ({
  page,
}, testInfo) => {
  const voice = await fakeVoice(page);
  const { name, conversation } = await inContext(page, testInfo, "Called again");
  await startCall(page, conversation, name);
  const words = "The Call ended: the voice provider ended it.";
  const ends = await endToSay(page, words);
  const ended = page.waitForResponse(/\/tools\/end_call$/);
  await voice.end("remote_hangup");
  await ended;
  const notice = await ends(conversation);

  const saidAgain = await timesSaid(page, words);
  const controls = await startCall(page, conversation, name);
  await expect(notice).toHaveCount(0);
  // Nor does the tap that ends this one bring it back.
  const hungUp = page.waitForResponse(/\/tools\/end_call$/);
  await controls.getByRole("button", { name: "End Call", exact: true }).click();
  await hungUp;
  await expect(callButton(conversation, name)).toBeEnabled();
  await drawn(page);
  await expect(notice).toHaveCount(0);
  expect(await saidAgain()).toBe(0);
});
