import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  conversationOfOwn,
  expect,
  heard,
  holdAgentMessages,
  holdFailedRuns,
  makeContext,
  onPhone,
  showTab,
  switchTo,
  test,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// The side panel's Agent tab carries its dot while something in the Conversation is unseen: a
// Brief or a Review unread, the server's to say (e2e/side-panel.spec.ts), or an answer, or a failed
// Run's Notice, come while the tab was not shown, the screen's alone, gone once it is shown and
// dropped by a switch of Context (section 8.5, ADR 0029). On a phone the dot keeps its meaning.
// Each journey has a Context of its own, so what comes to it is its own.

/**
 * The Agent tab: the side panel's, of the column shown, from 720px to 1799px; the phone's below.
 * Its name begins with "Agent", and goes on with its marks.
 */
function agentTab(page: Page, testInfo: TestInfo): Locator {
  const tabs = page.getByRole("navigation", { name: onPhone(testInfo) ? "Tabs" : "Side panel" });
  return tabs.getByRole("button", { name: /^Agent/ });
}

/** The tab carries its dot, said in words with its name. */
async function carriesTheDot(tab: Locator) {
  await expect(tab).toHaveAccessibleName(/^Agent ?, unread$/);
  await expect(tab.locator(".unread-mark")).toBeVisible();
}

/** The tab carries nothing, drawn or said. */
async function carriesNothing(tab: Locator) {
  await expect(tab).toHaveAccessibleName(/^Agent$/);
  await expect(tab.locator(".unread-mark")).toHaveCount(0);
}

test("an answer come while Attention is shown puts the dot on the Agent tab, named in words, until the tab is shown; on a phone, none", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Unseen");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: Out of sight ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  const tab = agentTab(page, testInfo);
  await carriesNothing(tab);

  agent.release();
  // Read out through the screen's one region, whichever tab is shown.
  await expect(heard(page, `The Agent answered: Out of sight ${tag}.`)).toBeVisible();
  if (onPhone(testInfo)) return carriesNothing(tab);
  await carriesTheDot(tab);

  // Gone once the tab is shown, and not back with Attention shown again.
  await tab.click();
  await expect(conversation.getByText(`Out of sight ${tag}.`, { exact: true })).toBeVisible();
  await carriesNothing(tab);
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  await carriesNothing(tab);
});

test("a failed Run's Notice come while Attention is shown puts the dot on the Agent tab, until the tab is shown; on a phone, none", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Failed");
  const failures = await holdFailedRuns(page);
  const { conversation, send } = await open();
  await send(`Unreachable once: is the van booked ${tag}`);
  await expect.poll(failures.held).toBe(1);
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
  const tab = agentTab(page, testInfo);
  await carriesNothing(tab);

  failures.release();
  await expect(
    heard(
      page,
      "The model could not be reached, so the Agent did not answer. Your Message is kept.",
    ),
  ).toBeVisible();
  if (onPhone(testInfo)) return carriesNothing(tab);
  await carriesTheDot(tab);

  await tab.click();
  await expect(
    conversation.getByRole("list", { name: "Messages" }).getByText(/could not be reached/),
  ).toBeVisible();
  await carriesNothing(tab);
});

test("a switch of Context drops the dot for an answer not yet seen", async ({ page }, testInfo) => {
  test.skip(onPhone(testInfo), "The phone's dot keeps its meaning.");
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
  const tab = agentTab(page, testInfo);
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
  test.skip(onPhone(testInfo), "The phone's dot keeps its meaning.");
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
    const tab = agentTab(page, testInfo);
    await expect(tab).toHaveAccessibleName(/^Agent ?, on a Call$/);

    // Typed on another Device in the same Context, as the composer here gives way to the Call.
    await callContextTool(page, id, "send_message", { words: `Say: Written only ${tag}.` });
    await expect(tab).toHaveAccessibleName(/^Agent ?, unread, on a Call$/);
    await expect(tab.locator(".unread-mark")).toBeVisible();
    await expect(tab.locator(".call-mark")).toBeVisible();
    await tab.click();
    await expect(conversation.getByText(`Written only ${tag}.`, { exact: true })).toBeVisible();
    await expect(tab).toHaveAccessibleName(/^Agent ?, on a Call$/);
  } finally {
    release();
  }
});
