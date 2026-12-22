import type { Locator } from "@playwright/test";
import type { ClockFold, LiveMessage } from "@praxis/domain";
import {
  agentTab,
  callContextTool,
  closeSettings,
  conversationOfOwn,
  drawn,
  expect,
  heard,
  holdAgentMessages,
  holdCleared,
  holdFailedRuns,
  installedApp,
  makeContext,
  onPhone,
  openSettings,
  showTab,
  switchTo,
  test,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// The Agent tab, the phone's and the side panel's, carries its dot while something in the
// Conversation is unseen: a Brief or a Review unread, the server's to say, or an answer, or a failed
// Run's Notice, come while the tab was not shown, the screen's alone, gone once it is shown and
// dropped by a switch of Context (section 8.5, ADR 0029). Each journey has a Context of its own, so
// what comes to it is its own.

/** The tab carries its dot, said in words with its name. */
async function carriesTheDot(tab: Locator) {
  await expect(tab).toHaveAccessibleName("Agent, unread");
  await expect(tab.locator(".unread-mark")).toBeVisible();
}

/** The tab carries nothing, drawn or said. */
async function carriesNothing(tab: Locator) {
  await expect(tab).toHaveAccessibleName(/^Agent$/);
  await expect(tab.locator(".unread-mark")).toHaveCount(0);
}

test("an answer come while Attention is shown puts the dot on the Agent tab, named in words, until the tab is shown", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Unseen");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: Out of sight ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  const tab = agentTab(page);
  await carriesNothing(tab);

  agent.release();
  // Read out through the screen's one region, whichever tab is shown.
  await expect(heard(page, `The Agent answered: Out of sight ${tag}.`)).toBeVisible();
  await carriesTheDot(tab);

  // Gone once the tab is shown, and not back with Attention shown again.
  await tab.click();
  await expect(conversation.getByText(`Out of sight ${tag}.`, { exact: true })).toBeVisible();
  await carriesNothing(tab);
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  await carriesNothing(tab);
});

test("on a phone, an answer come while the Journal is shown puts the dot on the Agent tab, until the tab is shown", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Wider, the Journal has no tab.");
  const { tag, open } = await conversationOfOwn(page, testInfo, "Behind the Journal");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: Out of sight ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  // From the Agent's tab straight to the Journal's, which leaves the side panel's on the Agent.
  await showTab(page, testInfo, "Journal");
  await expect(conversation).toBeHidden();
  const tab = agentTab(page);
  await carriesNothing(tab);

  agent.release();
  await expect(heard(page, `The Agent answered: Out of sight ${tag}.`)).toBeVisible();
  await carriesTheDot(tab);
  await tab.click();
  await expect(conversation.getByText(`Out of sight ${tag}.`, { exact: true })).toBeVisible();
  await carriesNothing(tab);
});

test("an answer not yet seen keeps its dot across 720px, either way, and seen at one width is seen at the other", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Turned");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: Before the turn ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  agent.release();
  await expect(heard(page, `The Agent answered: Before the turn ${tag}.`)).toBeVisible();
  await carriesTheDot(agentTab(page));

  const own = page.viewportSize();
  if (!own) throw new Error("The window has a width");
  const across = onPhone(testInfo) ? { width: 1024, height: 900 } : { width: 412, height: 839 };
  await page.setViewportSize(across);
  await carriesTheDot(agentTab(page));
  await page.setViewportSize(own);
  await carriesTheDot(agentTab(page));

  await page.setViewportSize(across);
  await agentTab(page).click();
  await expect(conversation.getByText(`Before the turn ${tag}.`, { exact: true })).toBeVisible();
  await carriesNothing(agentTab(page));
  await page.setViewportSize(own);
  await carriesNothing(agentTab(page));
});

test("on a phone turned sideways and back in Settings, which shows no Conversation, an answer not yet seen keeps its dot, and one come meanwhile sets it", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Wider, the Journal has no tab.");
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "In Settings");
  // Shown once the Conversation is first read: what comes sooner is that read's, not an arrival.
  const { composer } = await open();
  await expect(composer).toBeVisible();
  // The Journal's tab leaves the side panel's on the Agent, which sideways would be shown.
  await showTab(page, testInfo, "Journal");
  const answered = async (words: string) => {
    await callContextTool(page, id, "send_message", { words: `Say: ${words} ${tag}.` });
    await expect(heard(page, `The Agent answered: ${words} ${tag}.`)).toBeVisible();
  };
  const own = page.viewportSize();
  if (!own) throw new Error("The window has a width");
  // Turned, once the screen has drawn the width's layout: the sections beside the one shown are
  // sideways' alone, and Settings left sooner would be left at the width before.
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  const turnSideways = async () => {
    await page.setViewportSize({ width: own.height, height: own.width });
    await expect(sections).toBeVisible();
  };
  const turnUpright = async () => {
    await page.setViewportSize(own);
    await expect(sections).toBeHidden();
  };
  const tab = agentTab(page);

  await answered("Before Settings");
  await carriesTheDot(tab);
  await openSettings(page, "Devices");
  await turnSideways();
  await turnUpright();
  await closeSettings(page);
  await carriesTheDot(tab);
  await tab.click();
  await carriesNothing(tab);

  await showTab(page, testInfo, "Journal");
  await openSettings(page, "Devices");
  await turnSideways();
  await answered("In Settings");
  await turnUpright();
  await closeSettings(page);
  await carriesTheDot(tab);
});

test("on a phone, an answer come in Settings keeps its dot when a launch leaves Settings for the Journal, though the Agent's tab was left shown", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Wider, the Journal has no tab.");
  const launch = await installedApp(page);
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Launched");
  const { composer, conversation } = await open();
  await expect(composer).toBeVisible();
  await openSettings(page, "Devices");
  await callContextTool(page, id, "send_message", { words: `Say: In Settings ${tag}.` });
  await expect(heard(page, `The Agent answered: In Settings ${tag}.`)).toBeVisible();
  await launch("/new-entry");
  await expect(page.getByRole("region", { name: "Journal", exact: true })).toBeVisible();
  await expect(conversation).toBeHidden();
  await carriesTheDot(agentTab(page));
});

test("an answer come while the live channel was down, as on a phone asleep, puts the dot on the Agent tab once it is read, and one already seen never does", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Asleep");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: While asleep ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  const tab = agentTab(page);
  await carriesNothing(tab);
  await agent.lose();
  await carriesTheDot(tab);
  await tab.click();
  await expect(conversation.getByText(`While asleep ${tag}.`, { exact: true })).toBeVisible();
  await carriesNothing(tab);

  // Read again as the channel joins again, and first as the screen opens, it is no news.
  await showTab(page, testInfo, "Attention");
  await agent.lose();
  await drawn(page);
  await carriesNothing(tab);
  const read = page.waitForResponse(/\/tools\/list_messages$/);
  await page.reload();
  await read;
  // The column is hidden, so its words are found on the page.
  await expect(page.getByText(`While asleep ${tag}.`, { exact: true })).toBeAttached();
  await carriesNothing(tab);
});

test("a failed Run's Notice come while the live channel was down puts the dot on the Agent tab once it is read", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Failed asleep");
  const failures = await holdFailedRuns(page);
  const { send } = await open();
  await send(`Unreachable once: is the van booked ${tag}`);
  await expect.poll(failures.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  const tab = agentTab(page);
  await carriesNothing(tab);
  await failures.lose();
  await carriesTheDot(tab);
});

test("the Conversation cleared drops the dot for an answer not yet seen, heard at once or once the live channel joins again", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cleared");
  const clearing = await holdCleared(page);
  const { composer } = await open();
  await expect(composer).toBeVisible();
  await showTab(page, testInfo, "Attention");
  const tab = agentTab(page);
  for (const heardBy of [() => clearing.release(), () => clearing.lose()]) {
    const words = `Soon gone ${tag} ${crypto.randomUUID().slice(0, 8)}.`;
    await callContextTool(page, id, "send_message", { words: `Say: ${words}` });
    await expect(heard(page, `The Agent answered: ${words}`)).toBeVisible();
    await carriesTheDot(tab);
    await callContextTool(page, id, "clear_conversation", { up_to: new Date().toISOString() });
    await expect.poll(clearing.held).toBe(1);
    await heardBy();
    await carriesNothing(tab);
  }
});

test("a failed Run's Notice come while Attention is shown puts the dot on the Agent tab, until the tab is shown", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Failed");
  const failures = await holdFailedRuns(page);
  const { conversation, send } = await open();
  await send(`Unreachable once: is the van booked ${tag}`);
  await expect.poll(failures.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  const tab = agentTab(page);
  await carriesNothing(tab);

  failures.release();
  await expect(
    heard(
      page,
      "The model could not be reached, so the Agent did not answer. Your Message is kept.",
    ),
  ).toBeVisible();
  await carriesTheDot(tab);

  await tab.click();
  await expect(
    conversation.getByRole("list", { name: "Messages" }).getByText(/could not be reached/),
  ).toBeVisible();
  await carriesNothing(tab);
});

test("the Agent tab names the Brief and the Review unread, whether or not an answer is unseen too, and says unread for the answer alone", async ({
  page,
}, testInfo) => {
  // A Brief and a Review come at their minutes on the clock: brought here by the live channel.
  let toScreen: ((message: LiveMessage) => void) | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    toScreen = (message) => socket.send(JSON.stringify(message));
  });
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Named");
  // Shown once the Conversation is first read, which replaces what was brought before it.
  const { conversation, composer } = await open();
  await expect(composer).toBeVisible();
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  const tab = agentTab(page);
  await carriesNothing(tab);
  await expect.poll(() => toScreen !== undefined).toBe(true);
  const comes = (kind: ClockFold["kind"], read: boolean) =>
    toScreen?.({
      kind: "message",
      message: {
        id: `${kind}-${tag}`,
        from: "agent",
        words: `One errand waits ${tag}.`,
        run: { id: `run-${kind}-${tag}`, calls: [], ended: "answered", cost: 0 },
        answers: null,
        clock: { kind, taken: new Date().toISOString(), read, finished_since: 0 },
      },
    });

  comes("brief", false);
  await expect(tab).toHaveAccessibleName("Agent Brief unread");
  comes("review", false);
  await expect(tab).toHaveAccessibleName("Agent Brief and Review unread");
  // Shown on another Device, the Brief is read here too.
  comes("brief", true);
  await expect(tab).toHaveAccessibleName("Agent Review unread");

  await callContextTool(page, id, "send_message", { words: `Say: Beside the Review ${tag}.` });
  await expect(heard(page, `The Agent answered: Beside the Review ${tag}.`)).toBeVisible();
  await expect(tab).toHaveAccessibleName("Agent Review unread");
  await expect(tab.locator(".unread-mark")).toBeVisible();
  comes("review", true);
  await carriesTheDot(tab);
});

test("a switch of Context drops the dot for an answer not yet seen", async ({ page }, testInfo) => {
  const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  const { tag, name, open } = await conversationOfOwn(page, testInfo, "Left");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: Before the switch ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  agent.release();
  await expect(heard(page, `The Agent answered: Before the switch ${tag}.`)).toBeVisible();
  const tab = agentTab(page);
  await carriesTheDot(tab);

  // Attention stays shown through the switch, and the dot goes, the way back too.
  await switchTo(page, elsewhere);
  await expect(conversation).toBeHidden();
  await carriesNothing(tab);
  await switchTo(page, name);
  await expect(conversation).toBeHidden();
  await carriesNothing(tab);
});

test("an answer come in a Call while Attention is shown names the Agent tab unread and on a Call", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    await fakeVoice(page);
    const { tag, id, name, open } = await conversationOfOwn(page, testInfo, "Talking");
    const { conversation } = await open();
    const started = page.waitForResponse(/\/tools\/start_call$/);
    await conversation
      .getByRole("button", { name: `Start a Call with the Agent in ${name}` })
      .click();
    expect((await (await started).json()).ok).toBe(true);
    await expect(conversation.getByRole("region", { name: `Call in ${name}` })).toBeVisible();
    await showTab(page, testInfo, "Attention");
    const tab = agentTab(page);
    await expect(tab).toHaveAccessibleName("Agent, on a Call");

    // Typed on another Device in the same Context, as the composer here gives way to the Call.
    await callContextTool(page, id, "send_message", { words: `Say: Written only ${tag}.` });
    await expect(tab).toHaveAccessibleName("Agent, unread, on a Call");
    await expect(tab.locator(".unread-mark")).toBeVisible();
    await expect(tab.locator(".call-mark")).toBeVisible();
    await tab.click();
    await expect(conversation.getByText(`Written only ${tag}.`, { exact: true })).toBeVisible();
    await expect(tab).toHaveAccessibleName("Agent, on a Call");
  } finally {
    release();
  }
});
