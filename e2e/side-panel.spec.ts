import type { Locator, Page, TestInfo } from "@playwright/test";
import type { LiveMessage } from "@praxis/domain";
import {
  atTextTimes,
  boxOf,
  callContextTool,
  contextMenu,
  contextOfOwn,
  contextWith,
  conversationOfOwn,
  drawn,
  entryAction,
  expect,
  holdAgentMessages,
  holdAnswers,
  MUTED,
  makeContext,
  onPhone,
  opensPage,
  overdueTasks,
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
/** A panel, and the pill its tabs stand in. */
const SURFACE = "rgb(255, 255, 255)";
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

  // The Journal on the left, the side panel, 34% of the window, on the right, 20px from it and the
  // window's edge.
  const shown = await boxOf(journal);
  const side = await boxOf(attention);
  expect(side.width).toBeCloseTo(0.34 * 1280, 0);
  expect(shown.x).toBe(20);
  expect(side.x).toBeCloseTo(shown.x + shown.width + 20, 0);
  expect(side.x + side.width).toBeCloseTo(1280 - 20, 0);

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
  expect(pill.x).toBeCloseTo(side.x + 28, 0);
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

test("from 1024px the side panel is about a third of the window, from 420px to 560px, whichever column it shows", async ({
  page,
}) => {
  await page.goto("/");
  for (const [width, panel] of [
    [1024, 420],
    [1180, 420],
    [1280, 435],
    [1510, 513],
    [1648, 560],
    [1799, 560],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    for (const [tab, name] of [
      ["Attention", "Attention"],
      ["Agent", "Conversation"],
    ] as const) {
      await sideTab(page, tab).click();
      const side = await boxOf(column(page, name));
      expect(side.width, `${name} at ${width}px`).toBeCloseTo(panel, 0);
      expect(side.x + side.width, `${name}'s end at ${width}px`).toBeCloseTo(width - 20, 0);
    }
  }
});

test("from 1800px Attention and the Conversation are each about a quarter of the window, up to 560px, the Journal between them, and past 2160px the screen stops growing and stands in the middle", async ({
  page,
}) => {
  await page.goto("/");
  for (const [width, side, row] of [
    [1800, 468, 1760],
    [2000, 520, 1960],
    [2160, 560, 2120],
    [2560, 560, 2120],
    [3200, 560, 2120],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const start = (width - row) / 2;
    const attention = await boxOf(column(page, "Attention"));
    const journal = await boxOf(column(page, "Journal"));
    const conversation = await boxOf(column(page, "Conversation"));
    const bar = await boxOf(page.getByRole("banner"));
    const at = `at ${width}px`;
    expect(attention.width, `Attention ${at}`).toBeCloseTo(side, 0);
    expect(conversation.width, `the Conversation ${at}`).toBeCloseTo(side, 0);
    expect(journal.width, `the Journal ${at}`).toBeCloseTo(row - 2 * side - 40, 0);
    expect(attention.x, `the row's start ${at}`).toBeCloseTo(start, 0);
    expect(conversation.x + conversation.width, `the row's end ${at}`).toBeCloseTo(start + row, 0);
    // The top bar with it, so the mark and Settings stand over the columns.
    expect([bar.x, bar.width], `the top bar ${at}`).toEqual([
      expect.closeTo(start, 0),
      expect.closeTo(row, 0),
    ]);
  }
});

test("from 1800px Attention, the Journal and the Conversation stand side by side, 20px apart, with no tabs", async ({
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

test("crossing into the side panel's widths with the focus on Attention's heading, drawn nothing there, hands it to the Attention tab", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/");
  const heading = column(page, "Attention").getByRole("heading", { name: "Attention" });
  await expect(heading).toBeVisible();
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(sideTab(page, "Attention")).toBeFocused();

  // From a phone's width too, where `a` gives the heading the focus.
  await page.setViewportSize({ width: 600, height: 900 });
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(sideTab(page, "Attention")).toBeFocused();
});

test("crossing 720px and 1800px with the focus on a phone's tab hands it on to what the tab showed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 719, height: 900 });
  await page.goto("/");
  const phoneTab = (name: string) =>
    page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("button", { name: new RegExp(`^${name}`) });
  const heading = (name: string) => column(page, name).getByRole("heading", { name, exact: true });
  const composer = column(page, "Conversation").getByRole("textbox", {
    name: /^Message the Agent in /,
  });
  // Before the Conversation is read there is no composer to take it (the journey after this). Its
  // column is hidden here, where no role finds it.
  await expect(page.locator("#new-message")).toBeAttached();
  for (const [tab, width, takes] of [
    ["Attention", 720, sideTab(page, "Attention")],
    ["Journal", 720, heading("Journal")],
    ["Agent", 720, composer],
    ["Attention", 1800, heading("Attention")],
    ["Journal", 1800, heading("Journal")],
    ["Agent", 1800, composer],
  ] as const) {
    await page.setViewportSize({ width: 719, height: 900 });
    await phoneTab(tab).click();
    await expect(phoneTab(tab)).toBeFocused();
    await page.setViewportSize({ width, height: 900 });
    await expect(takes, `from the ${tab} tab at ${width}px`).toBeFocused();
  }
});

test("crossing 720px with the focus on a phone's Agent tab before the Conversation is read hands it to the side panel's Agent tab", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Not read yet");
  const messages = await holdAnswers(page, "list_messages");
  await page.setViewportSize({ width: 719, height: 900 });
  await page.goto("/");
  const tab = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: "Agent", exact: true });
  await tab.click();
  await messages.sent({});
  await expect(tab).toBeFocused();
  await page.setViewportSize({ width: 720, height: 900 });
  await expect(sideTab(page, "Agent")).toBeFocused();
  await messages.release();
  await expect(sideTab(page, "Agent")).toBeFocused();
});

test("crossing 720px with the focus on a phone's Journal tab and an Entry's page open over the Journal hands it to the page's Back", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Page open");
  await callContextTool(page, id, "record_entry", { words: "The boiler man comes at ten." });
  await page.setViewportSize({ width: 719, height: 900 });
  await page.goto("/");
  const tab = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: "Journal", exact: true });
  await tab.click();
  const entry = column(page, "Journal").getByTestId("entry");
  await (await entryAction(entry, "Edit", testInfo)).click();
  const back = column(page, "Journal").locator(".entry-page-back");
  await expect(back).toBeVisible();
  await tab.focus();
  await page.setViewportSize({ width: 720, height: 900 });
  await expect(back).toBeFocused();
});

test("crossing 720px with the focus on a phone's Attention tab and a Task's page open over Attention hands it to the side panel's Attention tab", async ({
  page,
}, testInfo) => {
  const title = "Bleed the radiators";
  await contextWith(page, testInfo, [title]);
  await page.setViewportSize({ width: 719, height: 900 });
  await page.goto("/");
  const tab = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Attention/ });
  await tab.click();
  await column(page, "Attention")
    .getByRole("button", { name: opensPage(title) })
    .click();
  await expect(page.locator(".inspector-back")).toBeVisible();
  await tab.focus();
  await page.setViewportSize({ width: 720, height: 900 });
  await expect(sideTab(page, "Attention")).toBeFocused();
});

test("crossing 720px with the focus on a phone's Agent tab with no network hands it to the Notice, and the composer takes it as the network returns", async ({
  page,
}, testInfo) => {
  const { open } = await conversationOfOwn(page, testInfo, "Widened offline");
  const { conversation, composer } = await open();
  await page.setViewportSize({ width: 719, height: 900 });
  const tab = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: "Agent", exact: true });
  await page.context().setOffline(true);
  const notice = conversation.getByText(/^No network: the Conversation needs one\./);
  await expect(notice).toBeVisible();
  await tab.focus();
  await page.setViewportSize({ width: 720, height: 900 });
  await expect(notice).toBeFocused();
  await page.context().setOffline(false);
  await expect(composer).toBeFocused();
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
  await expect(agentTab).toHaveAccessibleName("Agent Brief unread");
  // The dot's ring is the tone of the tab it is on: the pill's, then, shown, the current tab's.
  const dot = agentTab.locator(".unread-mark");
  await expect(dot).toBeVisible();
  await expect(dot).toHaveCSS("border-top-color", SURFACE);
  // Pressed and read in one step, since a Brief shown is soon read, and the dot goes.
  const ring = await agentTab.evaluate((tab: HTMLButtonElement) => {
    tab.click();
    const shown = document.querySelector("#conversation .side-tabs .unread-mark");
    return shown && getComputedStyle(shown).borderTopColor;
  });
  expect(ring).toBe(INSET);
  await expect(agentTab).toHaveAttribute("aria-current", "true");
});

test("choosing the other tab moves nothing in the side panel's pill: each name keeps the width it has when current", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Still tabs");
  await overdueTasks(page, id, ["Pay the rent", "Pay the gas", "Pay the water", "Pay the tax"]);
  await page.goto("/");
  await expect(sideTab(page, "Attention").locator(".badge")).toContainText("4");
  /** Where each tab, its icon, its words and the count start across the pill, and the pill's width. */
  const placed = () =>
    sideTabs(page).evaluate((pill) => {
      const from = pill.getBoundingClientRect();
      const words: number[] = [];
      const texts = document.createTreeWalker(pill, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        if (!["Attention", "Agent"].includes(text.textContent?.trim() ?? "")) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        words.push(range.getBoundingClientRect().left);
      }
      const parts = [...pill.querySelectorAll("button, svg, .badge")].map(
        (part) => part.getBoundingClientRect().left,
      );
      return { width: from.width, starts: [...words, ...parts].map((left) => left - from.left) };
    });
  for (const width of [768, 1024, 1510]) {
    await page.setViewportSize({ width, height: 900 });
    await sideTab(page, "Attention").click();
    const before = await placed();
    expect(before.starts, "both names, both tabs, their icons and the count").toHaveLength(7);
    await sideTab(page, "Agent").click();
    await expect(sideTab(page, "Agent")).toHaveCSS("font-weight", "700");
    expect(await placed(), `at ${width}px`).toEqual(before);
  }
});

test("from 1024px to 1799px the side panel's tabs are spaced as one at every width, so none shifts as the window grows", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "One spacing");
  await overdueTasks(page, id, ["Pay the rent"]);
  await page.goto("/");
  await expect(sideTab(page, "Attention").locator(".badge")).toContainText("1");
  const placed = async () => {
    const [pill, agent] = [await boxOf(sideTabs(page)), await boxOf(sideTab(page, "Agent"))];
    return { width: pill.width, agent: agent.x - pill.x };
  };
  await page.setViewportSize({ width: 1024, height: 900 });
  const narrow = await placed();
  await expect(sideTab(page, "Agent")).toHaveCSS("padding-left", "8px");
  await expect(sideTab(page, "Agent")).toHaveCSS("padding-right", "8px");
  for (const width of [1439, 1440, 1510, 1799]) {
    await page.setViewportSize({ width, height: 900 });
    const wide = await placed();
    expect(wide.width, `the pill at ${width}px`).toBeCloseTo(narrow.width, 1);
    expect(wide.agent, `the Agent tab's place in it at ${width}px`).toBeCloseTo(narrow.agent, 1);
  }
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

/** Where the Call button stands against the side panel's tabs and the panel's inset. */
async function callButtonAt(page: Page) {
  const panel = await boxOf(column(page, "Conversation"));
  const tabs = await boxOf(sideTabs(page));
  const call = await boxOf(
    column(page, "Conversation").getByRole("button", { name: /^Start a Call/ }),
  );
  return { panel, tabs, call };
}

/** An act on the tabs' line: beside them, its middle on theirs. */
function expectOnTheTabsLine(
  tabs: Awaited<ReturnType<typeof boxOf>>,
  act: Awaited<ReturnType<typeof boxOf>>,
  at: string,
) {
  expect(act.y + act.height / 2, `the Call button on the tabs' line ${at}`).toBeCloseTo(
    tabs.y + tabs.height / 2,
    0,
  );
  expect(act.x, `the Call button after the tabs ${at}`).toBeGreaterThanOrEqual(
    tabs.x + tabs.width + 7.5,
  );
}

test("from 720px to 1023px the tabs fill the side panel's line, half each, and the Call button takes a line of its own under them, ending where they end", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Room for a Call");
  await overdueTasks(page, id, ["Pay the rent", "Pay the gas", "Pay the water", "Pay the tax"]);
  await page.goto("/");
  await expect(sideTab(page, "Attention").locator(".badge")).toContainText("4");
  await sideTab(page, "Agent").click();
  for (const width of [720, 768, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    const { panel, tabs, call } = await callButtonAt(page);
    const at = `at ${width}px`;
    expect(tabs.x, `the tabs' start ${at}`).toBeCloseTo(panel.x + 20, 0);
    expect(tabs.x + tabs.width, `the tabs' end ${at}`).toBeCloseTo(panel.x + panel.width - 20, 0);
    const attention = await boxOf(sideTab(page, "Attention"));
    const agent = await boxOf(sideTab(page, "Agent"));
    expect(attention.width, `two equal tabs ${at}`).toBeCloseTo(agent.width, 0);
    expect(call.y - (tabs.y + tabs.height), `the Call button, 12px under the tabs ${at}`).toBe(12);
    expect(call.x + call.width, `the Call button's end ${at}`).toBeCloseTo(tabs.x + tabs.width, 0);
  }
});

test("from 1024px to 1799px the Call button sits on the side panel's tabs' line, at its end, and does not move as Attention's count comes", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Beside the tabs");
  await page.goto("/");
  await sideTab(page, "Agent").click();
  const WIDE = [1024, 1180, 1280, 1439, 1440, 1510, 1799];
  const placed = async () => {
    const calls = new Map<number, Awaited<ReturnType<typeof boxOf>>>();
    for (const width of WIDE) {
      await page.setViewportSize({ width, height: 900 });
      await drawn(page);
      const { panel, tabs, call } = await callButtonAt(page);
      const at = `at ${width}px`;
      expectOnTheTabsLine(tabs, call, at);
      expect(call.x + call.width, `the Call button's end ${at}`).toBeCloseTo(
        panel.x + panel.width - 28,
        0,
      );
      calls.set(width, call);
    }
    return calls;
  };
  const before = await placed();
  await overdueTasks(page, id, ["Pay the rent", "Pay the gas", "Pay the water", "Pay the tax"]);
  await expect(sideTab(page, "Attention").locator(".badge")).toContainText("4");
  expect(await placed(), "the Call button as with no count").toEqual(before);
});

/** Asked for, a Call stays starting: a Deployment holds one at a time, and others need it. */
async function holdStarting(page: Page) {
  await page.route(/\/tools\/start_call$/, () => {});
}

test.describe("starting a Call, held there", () => {
  // The request must reach the route, which a service worker's own would miss.
  test.use({ serviceWorkers: "block" });

  test("a count of 1,000 on the Attention tab keeps the tabs and the Call button inside the side panel's inset, beside each other from 1024px, starting a Call too", async ({
    page,
  }, testInfo) => {
    // A thousand Tasks, each given its Due Date, take a while to make.
    test.setTimeout(120_000);
    const { id } = await contextOfOwn(page, testInfo, "A thousand");
    await overdueTasks(
      page,
      id,
      Array.from({ length: 1000 }, (_, at) => `Errand ${at + 1}`),
    );
    await fakeVoice(page);
    await holdStarting(page);
    await page.goto("/");
    await expect(sideTab(page, "Attention").locator(".badge")).toContainText("1,000", {
      timeout: 30_000,
    });
    await sideTab(page, "Agent").click();
    const inside = async (width: number, act: Locator) => {
      await page.setViewportSize({ width, height: 900 });
      await drawn(page);
      const at = `at ${width}px`;
      const inset = width >= 1024 ? 28 : 20;
      const panel = await boxOf(column(page, "Conversation"));
      const tabs = await boxOf(sideTabs(page));
      const call = await boxOf(act);
      const end = panel.x + panel.width - inset;
      expect(tabs.x + tabs.width, `the tabs' end ${at}`).toBeLessThanOrEqual(end + 0.5);
      expect(call.x + call.width, `the Call button's end ${at}`).toBeCloseTo(end, 0);
      if (width >= 1024) expectOnTheTabsLine(tabs, call, at);
      else expect(call.y, `under the tabs ${at}`).toBeGreaterThanOrEqual(tabs.y + tabs.height);
      // What their one line or two is decided by is as wide as the pill with this count.
      if (width >= 1024) {
        const measure = await boxOf(sideTabs(page).locator(".side-tabs-room"));
        expect(Math.abs(measure.width - tabs.width), `the measure ${at}`).toBeLessThan(5);
      }
    };
    const conversation = column(page, "Conversation");
    const call = conversation.getByRole("button", { name: /^Start a Call/ });
    for (const width of [720, 1024, 1180, 1280, 1440, 1510]) await inside(width, call);

    // Starting a Call, its word is longer, and fits there too.
    await call.click();
    const busy = conversation.getByRole("button", { name: /^Starting a Call/ });
    await expect(busy).toHaveText("Starting…");
    for (const width of [1024, 1180, 1439, 1440, 1510]) {
      await inside(width, busy);
      const room = await boxOf(sideTabs(page).locator(".side-call-room"));
      const button = await boxOf(busy);
      expect(Math.abs(room.width - button.width), `its measure at ${width}px`).toBeLessThan(2);
      // A common width: letters another browser draws a little wider never cost it its line.
      if (width === 1440) {
        const tabs = await boxOf(sideTabs(page));
        const gap = button.x - (tabs.x + tabs.width);
        expect(gap, `room to spare at ${width}px`).toBeGreaterThan(40);
      }
    }
    await page.reload();
    await sideTab(page, "Agent").click();
    await expect(sideTab(page, "Attention").locator(".badge")).toContainText("1,000", {
      timeout: 30_000,
    });

    // At twice the text size each tab takes a line of its own, inside the panel's inset still.
    await atTextTimes(column(page, "Conversation").locator(".peer-header"), 2);
    await drawn(page);
    for (const [width, inset] of [
      [720, 20],
      [1024, 28],
      [1280, 28],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await drawn(page);
      const { panel, tabs, call } = await callButtonAt(page);
      const attention = await boxOf(sideTab(page, "Attention"));
      const agent = await boxOf(sideTab(page, "Agent"));
      const at = `at ${width}px, twice the text size`;
      expect(agent.y, `the Agent tab under Attention's ${at}`).toBeGreaterThanOrEqual(
        attention.y + attention.height,
      );
      expect(tabs.x + tabs.width, `the tabs' end ${at}`).toBeLessThanOrEqual(
        panel.x + panel.width - inset + 0.5,
      );
      expect(call.y, `the Call button under the tabs ${at}`).toBeGreaterThanOrEqual(
        tabs.y + tabs.height,
      );
    }
  });

  test("with text a little larger, the Call button stays inside the side panel's inset as its word grows to Starting…, on the line it had", async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, "Larger text");
    await overdueTasks(
      page,
      id,
      Array.from({ length: 12 }, (_, at) => `Errand ${at + 1}`),
    );
    await fakeVoice(page);
    await holdStarting(page);
    await page.goto("/");
    await expect(sideTab(page, "Attention").locator(".badge")).toContainText("12");
    await sideTab(page, "Agent").click();
    const conversation = column(page, "Conversation");
    await atTextTimes(conversation.locator(".peer-header"), 1.2);
    const placed = async (act: Locator) => {
      const lines = new Map<number, boolean>();
      for (const width of [1024, 1280, 1439, 1440, 1510, 1799]) {
        await page.setViewportSize({ width, height: 900 });
        await drawn(page);
        const panel = await boxOf(conversation);
        const tabs = await boxOf(sideTabs(page));
        const button = await boxOf(act);
        expect(button.x + button.width, `the button's end at ${width}px`).toBeCloseTo(
          panel.x + panel.width - 28,
          0,
        );
        lines.set(width, button.y >= tabs.y + tabs.height);
      }
      return lines;
    };
    const call = conversation.getByRole("button", { name: /^Start a Call/ });
    const before = await placed(call);
    await call.click();
    const busy = conversation.getByRole("button", { name: /^Starting a Call/ });
    await expect(busy).toHaveText("Starting…");
    expect(await placed(busy), "on a line of its own, or not, as before").toEqual(before);
  });
});

test("while Attention is shown a Call goes on, the Agent tab says so and the switcher that switching ends it", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    const elsewhere = `Elsewhere ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
    await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
    const { bar } = await onACall(page, testInfo);
    // The Call's bar takes a line of its own under the tabs, its full width, at every side panel
    // width, its words never running out of it: beside the tabs it would never have room for them.
    for (const [width, inset] of [
      [720, 20],
      [768, 20],
      [1024, 28],
      [1280, 28],
      [1510, 28],
      [1799, 28],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      const panel = await boxOf(column(page, "Conversation"));
      const tabs = await boxOf(sideTabs(page));
      const callBar = page.locator("#conversation .call-bar");
      const shownBar = await boxOf(callBar);
      expect(shownBar.y - (tabs.y + tabs.height), `the bar, 8px under the tabs at ${width}px`).toBe(
        8,
      );
      expect(shownBar.x, `the bar's start at ${width}px`).toBeCloseTo(panel.x + inset, 0);
      expect(shownBar.x + shownBar.width, `the bar's end at ${width}px`).toBeCloseTo(
        panel.x + panel.width - inset,
        0,
      );
      expect(
        await callBar.evaluate((shown) => shown.scrollWidth <= shown.clientWidth),
        `the bar's words inside it at ${width}px`,
      ).toBe(true);
      await expect(bar).toBeVisible();
    }

    await sideTab(page, "Attention").click();
    const agentTab = sideTab(page, "Agent");
    await expect(agentTab).toHaveAccessibleName("Agent, on a Call");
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

test("the Call's mark on the Agent tab sits on the tone of the tab it is on, shown or not", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    await onACall(page, testInfo);
    const mark = sideTab(page, "Agent").locator(".call-mark");
    await expect(mark).toHaveCSS("background-color", INSET);
    await sideTab(page, "Attention").click();
    await expect(mark).toBeVisible();
    await expect(mark).toHaveCSS("background-color", SURFACE);
  } finally {
    release();
  }
});

test("from 1800px, while a Call goes on, the edge under the Call's bar is on the line of the other two columns' heads", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    await onACall(page, testInfo);
    const edge = async (name: string) => (await boxOf(column(page, name).locator(".peer-body"))).y;
    for (const width of [1800, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      const journal = await edge("Journal");
      expect(await edge("Attention"), `Attention's at ${width}px`).toBe(journal);
      // The bar leaves the side panel's head for the header's place once the width is known.
      await expect
        .poll(() => edge("Conversation"), `the Conversation's at ${width}px`)
        .toBe(journal);
    }
  } finally {
    release();
  }
});

/** Where the keyboard's focus is: the id of the column that holds it, or none. */
const focusedColumn = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest(".peer")?.id ?? null);

test("Tab takes the Journal before the side panel, as they are drawn", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "In order");
  await page.goto("/");
  await expect(
    column(page, "Journal").getByRole("textbox", { name: /^Record an Entry in / }),
  ).toBeVisible();
  const gear = page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });

  // From the top bar's last stop, the Journal's first, the side panel's tabs after its last.
  await gear.focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => focusedColumn(page)).toBe("journal");
  for (let stop = 0; stop < 40 && (await focusedColumn(page)) === "journal"; stop++) {
    await page.keyboard.press("Tab");
  }
  await expect(sideTab(page, "Attention")).toBeFocused();
});

test("crossing 1800px or 720px with the focus on a side panel's tab, at either column's head, hands it on in the column shown", async ({
  page,
}) => {
  await page.goto("/");
  const composer = column(page, "Conversation").getByRole("textbox", {
    name: /^Message the Agent in /,
  });
  const atHead = (shown: "attention" | "conversation", tab: "attention" | "conversation") =>
    page.locator(`#${shown} .side-tabs [aria-controls="${tab}"]`);

  // The Agent's tab, pressed, at the Conversation's head: from 1800px its composer takes the focus.
  await sideTab(page, "Agent").focus();
  await page.keyboard.press("Enter");
  await expect(atHead("conversation", "conversation")).toBeFocused();
  await expect(composer).toBeVisible();
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect(composer).toBeFocused();

  // Attention's tab at the Conversation's head: on a phone's width, the phone's Agent tab.
  await page.setViewportSize({ width: 1280, height: 800 });
  await atHead("conversation", "attention").focus();
  await page.setViewportSize({ width: 600, height: 900 });
  const phoneAgent = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Agent/ });
  await expect(phoneAgent).toHaveAttribute("aria-current", "true");
  await expect(phoneAgent).toBeFocused();

  // The Agent's tab at Attention's head: from 1800px, Attention's heading.
  await page.setViewportSize({ width: 1280, height: 800 });
  await sideTab(page, "Attention").click();
  await atHead("attention", "conversation").focus();
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect(column(page, "Attention").getByRole("heading", { name: "Attention" })).toBeFocused();
});

test("a side panel's tab pressed without taking the focus, as Safari presses one, takes the focus from the column it hides, and leaves the Journal's", async ({
  page,
}) => {
  await page.goto("/");
  const composer = page.locator("#conversation").getByRole("textbox", {
    name: /^Message the Agent in /,
    includeHidden: true,
  });
  await expect(composer).toBeAttached();
  await page.keyboard.press("m");
  await expect(composer).toBeFocused();

  // The caret in the Conversation's composer, hidden as Attention is shown: the tab shown has it.
  await sideTab(page, "Attention").dispatchEvent("click");
  await expect(column(page, "Attention")).toBeVisible();
  await expect(sideTab(page, "Attention")).toBeFocused();

  // With the focus on nothing, the same.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await sideTab(page, "Agent").dispatchEvent("click");
  await expect(column(page, "Conversation")).toBeVisible();
  await expect(sideTab(page, "Agent")).toBeFocused();

  // The caret in the Journal's composer, beside the side panel, stays there.
  const entry = column(page, "Journal").getByRole("textbox", { name: /^Record an Entry in / });
  await entry.focus();
  await sideTab(page, "Attention").dispatchEvent("click");
  await expect(column(page, "Attention")).toBeVisible();
  await expect(entry).toBeFocused();
});

test("at 1024px a row taken away elsewhere, the last, hands the focus to the Attention tab, Attention's heading being drawn nothing", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  const title = `Post the letter ${crypto.randomUUID().slice(0, 8)}`;
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  await page.goto("/");
  const attention = column(page, "Attention");
  await attention.getByRole("button", { name: opensPage(title) }).focus();
  await callContextTool(page, id, "finish_task", { id: tasks[0]?.id });
  await expect(attention.getByText("Nothing is open to act on.", { exact: true })).toBeVisible();
  await expect(sideTab(page, "Attention")).toBeFocused();
});

test("at 768px the Context switcher's open list is drawn over the side panel's tabs", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 768, height: 900 });
  // A name long enough for the list to stand at its widest, 320px, past the pill's start.
  await makeContext(page, {
    name: `A Context with a name long enough to reach ${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "rust",
  });
  await page.goto("/");
  const pill = await boxOf(sideTabs(page));
  await switcherOf(page).click();
  const menu = contextMenu(page);
  await expect(menu).toBeVisible();
  // At a point inside both the pill and one of the list's Contexts, the list is what is drawn.
  const drawn = await menu.evaluate((list, over) => {
    for (const item of list.querySelectorAll('[role="menuitemradio"]')) {
      const box = item.getBoundingClientRect();
      const [left, right] = [Math.max(box.left, over.x), Math.min(box.right, over.x + over.width)];
      const [top, bottom] = [Math.max(box.top, over.y), Math.min(box.bottom, over.y + over.height)];
      if (left >= right || top >= bottom) continue;
      const at = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return at !== null && list.contains(at) ? "the list" : (at?.closest("nav")?.ariaLabel ?? "");
    }
    return "no Context over the pill";
  }, pill);
  expect(drawn).toBe("the list");
});

test("on a Call, crossing 1800px with the focus on the Agent tab hands it to the Call's Mute, in the composer's place", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    const { name } = await onACall(page, testInfo);
    await sideTab(page, "Agent").focus();
    await page.setViewportSize({ width: 1800, height: 900 });
    const controls = page.getByRole("region", { name: `Call in ${name}` });
    await expect(controls.getByRole("button", { name: "Mute" })).toBeFocused();
  } finally {
    release();
  }
});
