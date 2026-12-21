import type { Locator, Page, TestInfo } from "@playwright/test";
import type { LiveMessage } from "@praxis/domain";
import {
  boxOf,
  callContextTool,
  contextMenu,
  contextWith,
  conversationOfOwn,
  expect,
  holdAgentMessages,
  MUTED,
  makeContext,
  onPhone,
  opensPage,
  switcherOf,
  switchTo,
  test,
  todayOf,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// From 720px to 1799px the main screen is the Journal beside one side panel, which shows Attention
// or the Conversation, chosen by two tabs at its head; from 1800px the three columns stand side by
// side, as on a desktop before (section 8.1, ADR 0029). The desktop's Device sets each width.

/** What sits inside a panel, and the current tab. */
const INSET = "rgb(244, 245, 248)";
/** Words. */
const INK = "rgb(26, 29, 35)";

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** The side panel's two tabs, at its head. */
const sideTabs = (page: Page) => page.getByRole("navigation", { name: "Side panel" });
const sideTab = (page: Page, tab: "Attention" | "Agent") =>
  sideTabs(page).getByRole("button", { name: new RegExp(`^${tab}`) });

test.beforeEach(({ page: _ }, testInfo) => {
  test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
});

test("at 1280px the Journal stands beside the side panel, which opens on Attention, its tabs drawn as the phone's", async ({
  page,
}) => {
  await page.goto("/");
  const journal = column(page, "Journal");
  const attention = column(page, "Attention");
  await expect(journal).toBeVisible();
  await expect(attention).toBeVisible();
  await expect(column(page, "Conversation")).toBeHidden();

  // The Journal on the left, the side panel 420px on the right, 20px from it and the window's edge.
  const shown = await boxOf(journal);
  const side = await boxOf(attention);
  expect(side.width).toBe(420);
  expect(shown.x).toBe(20);
  expect(side.x).toBe(shown.x + shown.width + 20);
  expect(side.x + side.width).toBe(1280 - 20);

  // No button for Attention in the top bar, and no phone's tabs: the side panel's tab is it.
  await expect(page.getByRole("banner").getByRole("button", { name: /^Attention/ })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Tabs" })).toBeHidden();

  // Two buttons, not a tablist: the one shown is current, on inset in ink at 700; the other muted.
  const [current, other] = [sideTab(page, "Attention"), sideTab(page, "Agent")];
  await expect(sideTabs(page).getByRole("tab")).toHaveCount(0);
  await expect(current).toHaveAttribute("aria-current", "true");
  await expect(other).not.toHaveAttribute("aria-current");
  await expect(current).toHaveCSS("background-color", INSET);
  await expect(current).toHaveCSS("color", INK);
  await expect(current).toHaveCSS("font-weight", "700");
  await expect(other).toHaveCSS("color", MUTED);
  await expect(current).toHaveAttribute("title", "Attention (a)");
  await expect(other).toHaveAttribute("title", "Agent (m)");
  for (const tab of [current, other]) expect((await boxOf(tab)).height).toBe(40);
  // One pill, with no shadow, at the panel's head on its 28px inset, where its title was.
  await expect(sideTabs(page)).toHaveCSS("box-shadow", "none");
  const pill = await boxOf(sideTabs(page));
  expect(pill.x).toBe(side.x + 28);
  expect(pill.y).toBeLessThan(side.y + 28);

  // The title stays a heading for a screen reader, drawn nothing.
  const heading = attention.getByRole("heading", { name: "Attention", exact: true });
  await expect(heading).toBeAttached();
  expect((await boxOf(heading)).width).toBeLessThanOrEqual(1);
});

test("at 768px the side panel is 360px and the Journal 366px, today's spacing between them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/");
  const journal = await boxOf(column(page, "Journal"));
  const side = await boxOf(column(page, "Attention"));
  expect(side.width).toBe(360);
  expect(journal.width).toBe(366);
  expect(journal.x).toBe(14);
  expect(side.x).toBe(journal.x + journal.width + 14);
  await sideTab(page, "Agent").click();
  expect((await boxOf(column(page, "Conversation"))).width).toBe(360);
  await expect(sideTab(page, "Agent")).toHaveAttribute("aria-current", "true");
});

test("from 1800px Attention, the Journal and the Conversation stand side by side, 420px, flexible and 420px, 20px apart, with no tabs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/");
  const boxes = [];
  for (const name of ["Attention", "Journal", "Conversation"]) {
    await expect(column(page, name)).toBeVisible();
    boxes.push(await boxOf(column(page, name)));
  }
  const [attention, journal, conversation] = boxes;
  if (!attention || !journal || !conversation) throw new Error("The three columns are measured");
  expect(attention.width).toBe(420);
  expect(conversation.width).toBe(420);
  expect(attention.x).toBe(20);
  expect(journal.x).toBe(attention.x + attention.width + 20);
  expect(conversation.x).toBe(journal.x + journal.width + 20);
  expect(conversation.x + conversation.width).toBe(1800 - 20);
  await expect(sideTabs(page)).toBeHidden();
  // Attention's title is drawn, and `a` focuses it, as on a desktop before.
  const heading = column(page, "Attention").getByRole("heading", { name: "Attention" });
  await expect(heading).toBeVisible();
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
});

test("a tab pressed keeps the focus, the Agent pressed again does nothing, and each column keeps its page and its draft", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Return the drill ${tag}`;
  await contextWith(page, testInfo, [title, `Sharpen the saw ${tag}`]);
  await page.goto("/");
  const attention = column(page, "Attention");
  const conversation = column(page, "Conversation");

  // A Task's page open over Attention covers the side panel below its tabs, which stay live.
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const taskPage = page.getByRole("dialog", { name: title });
  await expect(taskPage).toBeVisible();
  const tabs = await boxOf(sideTabs(page));
  expect((await boxOf(taskPage)).y).toBeGreaterThanOrEqual(tabs.y + tabs.height - 4);

  // By keyboard, the Agent's tab shows the Conversation and keeps the focus.
  await sideTab(page, "Agent").focus();
  await page.keyboard.press("Enter");
  await expect(conversation).toBeVisible();
  await expect(attention).toBeHidden();
  await expect(sideTab(page, "Agent")).toBeFocused();
  await expect(sideTab(page, "Agent")).toHaveAttribute("aria-current", "true");
  // Pressed again while shown, it does nothing.
  await page.keyboard.press("Enter");
  await expect(conversation).toBeVisible();
  await expect(sideTab(page, "Agent")).toBeFocused();

  // A half-typed Message waits in the composer while Attention is shown.
  const composer = conversation.getByRole("textbox", { name: /^Message the Agent in / });
  await composer.fill(`Half a thought ${tag}`);
  await sideTab(page, "Attention").focus();
  await page.keyboard.press("Enter");
  await expect(sideTab(page, "Attention")).toBeFocused();
  await expect(taskPage).toBeVisible();
  await sideTab(page, "Agent").click();
  await expect(composer).toHaveValue(`Half a thought ${tag}`);

  // The Attention tab pressed while shown goes back to its list, as on a phone.
  await sideTab(page, "Attention").click();
  await expect(taskPage).toBeVisible();
  await sideTab(page, "Attention").click();
  await expect(taskPage).toBeHidden();
  await expect(attention.getByRole("button", { name: opensPage(title) })).toBeVisible();
});

test("a shows the Attention tab and focuses it, named with its count, Down enters the rows, and m shows the Agent's composer", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id, tasks } = await contextWith(page, testInfo, [`Pay the rent ${tag}`]);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: await todayOf(page, id),
  });
  await page.goto("/");
  const attention = column(page, "Attention");
  const row = attention.getByRole("button", { name: opensPage(`Pay the rent ${tag}`) });
  await expect(row).toBeVisible();

  await page.keyboard.press("m");
  const composer = column(page, "Conversation").getByRole("textbox", {
    name: /^Message the Agent in /,
  });
  await expect(composer).toBeFocused();
  await expect(sideTab(page, "Agent")).toHaveAttribute("aria-current", "true");

  await composer.press("Escape");
  await page.keyboard.press("a");
  const tab = sideTab(page, "Attention");
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAccessibleName("Attention 1 to act on");
  await expect(tab).toHaveAttribute("aria-keyshortcuts", "a");
  await page.keyboard.press("ArrowDown");
  await expect(row).toBeFocused();

  // The skip links lead where the keys do: there is no "Open Attention".
  await expect(page.getByRole("link", { name: "Open Attention" })).toHaveCount(0);
  await sideTab(page, "Agent").click();
  await page.getByRole("link", { name: "Skip to Attention" }).focus();
  await page.keyboard.press("Enter");
  await expect(tab).toBeFocused();
  await expect(attention).toBeVisible();
});

test("crossing 1800px and 720px, the panel that holds the focus is shown", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/");
  const composer = column(page, "Conversation").getByRole("textbox", {
    name: /^Message the Agent in /,
  });
  await expect(composer).toBeVisible();
  await page.keyboard.press("m");
  await expect(composer).toBeFocused();

  // Below 1800px the side panel shows the Agent, the composer still holding the caret.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(sideTab(page, "Agent")).toHaveAttribute("aria-current", "true");
  await expect(composer).toBeFocused();

  // On a phone's width the Agent's tab is the one shown, and back past 720px the side panel's.
  await page.setViewportSize({ width: 600, height: 900 });
  const phoneTabs = page.getByRole("navigation", { name: "Tabs" });
  await expect(phoneTabs.getByRole("button", { name: /^Agent/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(composer).toBeFocused();
  await composer.press("Escape");
  await page.keyboard.press("a");
  await expect(column(page, "Attention").getByRole("heading", { name: "Attention" })).toBeFocused();
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(column(page, "Attention")).toBeVisible();
  await expect(column(page, "Conversation")).toBeHidden();
  await expect(sideTab(page, "Attention")).toHaveAttribute("aria-current", "true");
});

test("the tab shown stays through a switch of Context", async ({ page }, testInfo) => {
  const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  await page.goto("/");
  await sideTab(page, "Agent").click();
  await switchTo(page, elsewhere);
  await expect(column(page, "Conversation")).toBeVisible();
  await expect(sideTab(page, "Agent")).toHaveAttribute("aria-current", "true");
});

test("while Attention is shown, Agent working stays in the Conversation", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Behind");
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await sideTab(page, "Agent").click();
  await send(`Say: noted ${tag}`);
  await expect.poll(agent.held).toBe(1);
  await sideTab(page, "Attention").click();
  await expect(conversation).toBeHidden();
  await sideTab(page, "Agent").click();
  await expect(conversation.getByText("Agent working", { exact: true })).toBeVisible();
  agent.release();
  await expect(conversation.getByText("Agent working", { exact: true })).toBeHidden();
});

test("the Agent tab carries the unread dot for a Brief come while Attention is shown, named in words", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  let toScreen: ((message: LiveMessage) => void) | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    toScreen = (message) => socket.send(JSON.stringify(message));
  });
  await contextWith(page, testInfo, [`Water the plants ${tag}`]);
  await page.goto("/");
  await expect(column(page, "Attention")).toBeVisible();
  await expect.poll(() => toScreen !== undefined).toBe(true);
  toScreen?.({
    kind: "message",
    message: {
      id: `brief-${tag}`,
      from: "agent",
      words: `One errand waits ${tag}.`,
      run: { id: `run-brief-${tag}`, calls: [], ended: "answered", cost: 0 },
      answers: null,
      clock: { kind: "brief", taken: new Date().toISOString(), read: false, finished_since: 0 },
    },
  });
  const agentTab = sideTab(page, "Agent");
  await expect(agentTab).toHaveAccessibleName(/^Agent ?, unread$/);
  await expect(agentTab.locator(".unread-mark")).toBeVisible();
});

/** A Context of this journey's own with a Call going on in it, its Conversation shown. */
async function onACall(page: Page, testInfo: TestInfo): Promise<{ name: string; bar: Locator }> {
  await fakeVoice(page);
  const { name, open } = await conversationOfOwn(page, testInfo, "Talking");
  const { conversation } = await open();
  await sideTab(page, "Agent").click();
  const started = page.waitForResponse(/\/tools\/start_call$/);
  await conversation
    .getByRole("button", { name: `Start a Call with the Agent in ${name}` })
    .click();
  expect((await (await started).json()).ok).toBe(true);
  await expect(conversation.getByRole("region", { name: `Call in ${name}` })).toBeVisible();
  return { name, bar: conversation.getByText(`On a Call in ${name}`) };
}

test("while Attention is shown a Call goes on, the Agent tab says so and the switcher that switching ends it", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
    await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
    const { bar } = await onACall(page, testInfo);
    // The Call's bar sits on the head line, after the tabs.
    const tabs = await boxOf(sideTabs(page));
    const shownBar = await boxOf(bar);
    expect(shownBar.x).toBeGreaterThan(tabs.x + tabs.width);
    expect(shownBar.y).toBeLessThan(tabs.y + tabs.height);

    await sideTab(page, "Attention").click();
    const agentTab = sideTab(page, "Agent");
    await expect(agentTab).toHaveAccessibleName(/^Agent ?, on a Call$/);
    await expect(agentTab.locator(".call-mark")).toBeVisible();
    await switcherOf(page).click();
    await expect(contextMenu(page).getByText("Switching ends the Call.")).toBeVisible();
    await page.keyboard.press("Escape");
    await agentTab.click();
    await expect(page.getByRole("button", { name: "End Call" })).toBeVisible();
  } finally {
    release();
  }
});
