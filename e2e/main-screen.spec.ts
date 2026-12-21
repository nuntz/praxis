import type { Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  closeSettings,
  contextOfOwn,
  enterSearch,
  expect,
  lastShown,
  makeContext,
  onPhone,
  overdueTasks,
  sharedContext,
  showTab,
  switchTo,
  test,
} from "./fixtures.ts";

// The main screen is Attention, the Journal and the Conversation as three peers (section 8.1,
// ADR 0022), in the Atelier look of section 8.11.

/** Blue, the accent of the Context the journeys share. */
const BLUE = { light: "rgb(43, 85, 196)", dark: "rgb(157, 182, 255)" };
/** The ground behind the panels. */
const GROUND = { light: "rgb(236, 238, 242)", dark: "rgb(15, 17, 20)" };

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("from 1800px, Attention, the Journal and the Conversation stand side by side in that order", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone shows one column at a time.");
  await page.setViewportSize({ width: 1800, height: 800 });
  await page.goto("/");

  const boxes = [];
  for (const name of ["Attention", "Journal", "Conversation"]) {
    await expect(column(page, name)).toBeVisible();
    boxes.push(await column(page, name).boundingBox());
  }
  const [attention, journal, conversation] = boxes;
  expect(attention?.x).toBeLessThan(journal?.x ?? 0);
  expect(journal?.x).toBeLessThan(conversation?.x ?? 0);
  // No tabs and no button to open Attention: it is already there.
  await expect(page.getByRole("navigation", { name: "Tabs" })).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Side panel" })).toBeHidden();
  await expect(page.getByRole("banner").getByRole("button", { name: /^Attention/ })).toBeHidden();
});

test("the Journal's column is the same one before the Context's time zone is read and after", async ({
  page,
}) => {
  // Every column the page ever mounts, counted as it lands, so a swap is seen however fast.
  await page.addInitScript(() => {
    const seen = new Set<Element>();
    const mounted: Record<string, number> = {};
    Object.assign(window, { mounted });
    new MutationObserver(() => {
      for (const region of document.querySelectorAll("section[aria-labelledby$='-heading']")) {
        if (seen.has(region)) continue;
        seen.add(region);
        const name = region.id;
        mounted[name] = (mounted[name] ?? 0) + 1;
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/");
  // The composer comes with the zone. On a phone it is behind the Journal's tab, so hidden.
  const composer = page.getByRole("textbox", { name: /^Record an Entry in /, includeHidden: true });
  await expect(composer).toBeAttached();
  const mounted = await page.evaluate(() => (window as unknown as { mounted: object }).mounted);
  expect(mounted).toEqual({ attention: 1, journal: 1, conversation: 1 });
});

test("from 720px to 1799px, Tab walks the Journal and the column the side panel shows, never the one behind its tab", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
  // A Context of its own, so Attention holds only what this journey leaves in it, and Tab walks it.
  await contextOfOwn(page, testInfo, "Behind a tab");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  await expect(
    column(page, "Journal").getByRole("textbox", { name: /^Record an Entry in / }),
  ).toBeVisible();
  await expect(column(page, "Conversation")).toBeHidden();

  // Round the page by Tab, the focus is in the top bar, the Journal and Attention, never in the
  // Conversation behind its tab. Past the page's end the focus is on nothing, "none".
  const where = () =>
    page.evaluate(() => {
      const at = document.activeElement?.closest("#attention, #journal, #conversation, .top-bar");
      return at ? at.id || "top-bar" : "none";
    });
  // From wherever the focus is, on past the page's end and round once more to it.
  const walk = async () => {
    const visited: string[] = [];
    let ends = 0;
    for (let presses = 0; presses < 120 && ends < 2; presses++) {
      await page.keyboard.press("Tab");
      visited.push(await where());
      if (visited.at(-1) === "none") ends++;
    }
    expect(ends, "the walk went round the page").toBe(2);
    return visited;
  };
  let visited = await walk();
  expect(visited).toContain("attention");
  expect(visited).toContain("journal");
  expect(visited).not.toContain("conversation");

  // With the Agent shown, the same walk never reaches Attention.
  await page
    .getByRole("navigation", { name: "Side panel" })
    .getByRole("button", { name: /^Agent/ })
    .click();
  visited = await walk();
  expect(visited).toContain("conversation");
  expect(visited).toContain("journal");
  expect(visited).not.toContain("attention");
});

test.describe("on a touch screen beside the side panel", () => {
  test.use({ hasTouch: true });

  test("the side panel's tabs are 44px high, and a Task's page starts below them", async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
    const { id } = await contextOfOwn(page, testInfo, "Tapped tabs");
    await callContextTool(page, id, "record_entry", {
      words: "Errands",
      tasks: [{ title: "Mend the gate" }],
    });
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto("/");
    const tabs = page.getByRole("navigation", { name: "Side panel" });
    for (const name of [/^Attention/, /^Agent/]) {
      expect((await boxOf(tabs.getByRole("button", { name }))).height).toBe(44);
    }
    await column(page, "Attention")
      .getByRole("button", { name: /^Open “Mend the gate”/ })
      .tap();
    const opened = page.getByRole("dialog", { name: "Mend the gate" });
    await expect(opened).toBeVisible();
    const pill = await boxOf(tabs);
    expect(
      (await boxOf(opened.getByRole("button", { name: "Back to Attention" }))).y,
    ).toBeGreaterThan(pill.y + pill.height);
  });
});

test("from 720px to 1799px, Settings and a switch of Context leave the side panel's tab as it was", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
  const other = await makeContext(page, {
    name: `Elsewhere ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
  await contextOfOwn(page, testInfo, "Kept tab");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  const agent = page
    .getByRole("navigation", { name: "Side panel" })
    .getByRole("button", { name: /^Agent/ });
  await agent.click();
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Settings sections" })).toBeVisible();
  await closeSettings(page);
  await expect(column(page, "Conversation")).toBeVisible();
  await expect(agent).toHaveAttribute("aria-current", "true");

  await switchTo(page, other.name);
  await expect(column(page, "Conversation")).toBeVisible();
  await expect(column(page, "Attention")).toBeHidden();
  await expect(agent).toHaveAttribute("aria-current", "true");
});

test("at 720px the side panel is as wide as the Journal, and Record lies wholly inside the Journal", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
  await page.setViewportSize({ width: 720, height: 800 });
  await page.goto("/");

  const journal = column(page, "Journal");
  const record = journal.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeVisible();
  for (const shown of ["Attention", "Conversation"]) {
    if (shown === "Conversation") {
      await page
        .getByRole("navigation", { name: "Side panel" })
        .getByRole("button", { name: /^Agent/ })
        .click();
    }
    const [panel, button, side] = await Promise.all([
      boxOf(journal),
      boxOf(record),
      boxOf(column(page, shown)),
    ]);
    expect(Math.abs(side.width - panel.width)).toBeLessThanOrEqual(1);
    expect(button.x).toBeGreaterThanOrEqual(panel.x);
    expect(button.x + button.width).toBeLessThanOrEqual(panel.x + panel.width);
  }
  // Its icon and its word, both kept.
  await expect(record).toHaveText("Record");
  await expect(record.locator("svg")).toBeVisible();
});

test("on a phone, the screen opens on Attention and three tabs move between the columns", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone has the tabs.");
  await page.goto("/");

  const tabs = page.getByRole("navigation", { name: "Tabs" });
  // The Attention tab carries its count, whatever the other journeys left Due.
  await expect(tabs.getByRole("button")).toHaveText([/^Attention/, "Journal", "Agent"]);
  await expect(column(page, "Attention")).toBeVisible();
  await expect(column(page, "Journal")).toBeHidden();
  await expect(column(page, "Conversation")).toBeHidden();
  await expect(tabs.getByRole("button", { name: "Attention" })).toHaveAttribute(
    "aria-current",
    "true",
  );

  await tabs.getByRole("button", { name: "Agent" }).click();
  await expect(column(page, "Conversation")).toBeVisible();
  await expect(column(page, "Attention")).toBeHidden();

  await tabs.getByRole("button", { name: "Journal" }).click();
  await expect(column(page, "Journal")).toBeVisible();
  await expect(column(page, "Conversation")).toBeHidden();
});

test("the person records an Entry by keyboard alone, in a composer that names its Context in its accent", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  // A Context of its own, so what Attention holds, and so how many stops it has, is not up to the
  // journeys beside it: Due and Loose, each with a Task.
  const { id, name } = await makeContext(page, {
    name: `By keyboard ${tag}`,
    time_zone: "UTC",
    accent: "blue",
  });
  await lastShown(page, id);
  await overdueTasks(page, id, ["Renew the passport"]);
  await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: "Sharpen the shears" }],
  });
  await page.goto("/");

  const journal = column(page, "Journal");
  const composer = journal.getByRole("textbox", { name: `Record an Entry in ${name}` });
  if (!onPhone(testInfo))
    await expect(column(page, "Attention")).toContainText("Renew the passport");
  const switcher = page.getByRole("banner").getByRole("button", { name: `Context: ${name}` });
  await expect(switcher).toBeVisible();
  if (onPhone(testInfo)) {
    // The tabs come after the columns, as they are drawn below them, so they are reached going
    // back from the page's end: going forward passes whatever Attention holds first.
    const tab = page.getByRole("navigation", { name: "Tabs" }).getByRole("button", {
      name: "Journal",
    });
    for (let presses = 0; presses < 4; presses++) {
      await page.keyboard.press("Shift+Tab");
      if (await tab.evaluate((button) => button === document.activeElement)) break;
    }
    await page.keyboard.press("Enter");
    await expect(composer).toBeVisible();
    // Back past the Attention tab, into the Journal.
    await page.keyboard.press("Shift+Tab");
  } else {
    await expect(composer).toBeVisible();
  }
  // The composer is the last thing in the Journal, and the Record button is off while it is empty.
  // On a desktop the side panel comes after it, Attention shown there, and is passed going back:
  // its tabs, its rows, one stop together, and its folds, so more presses than it has stops.
  for (let presses = 0; presses < (onPhone(testInfo) ? 4 : 20); presses++) {
    await page.keyboard.press("Shift+Tab");
    if (await composer.evaluate((field) => field === document.activeElement)) break;
  }
  await expect(composer).toBeFocused();
  await page.keyboard.type(`Recorded by keyboard ${tag}`);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(journal.getByTestId("entry").filter({ hasText: tag })).toBeVisible();

  // The Context's accent marks the top bar and the composer.
  const frame = journal.getByTestId("composer");
  await expect(switcher).toHaveCSS("background-color", BLUE.light);
  await expect(frame).toHaveCSS("border-top-color", BLUE.light);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(switcher).toHaveCSS("background-color", BLUE.dark);
  await expect(frame).toHaveCSS("border-top-color", BLUE.dark);
});

test("at rest each composer is one line, its label where the words will go, and opens to two lines once focused", async ({
  page,
}, testInfo) => {
  const { name } = await sharedContext(page);
  await page.goto("/");
  for (const [tab, title, label, said] of [
    ["Journal", "Journal", `Record an Entry in ${name}`, `In ${name}`],
    ["Agent", "Conversation", `Message the Agent in ${name}`, `To the Agent in ${name}`],
  ] as const) {
    await showTab(page, testInfo, tab);
    const shown = column(page, title);
    const field = shown.getByRole("textbox", { name: label, exact: true });
    const frame = shown
      .locator("form")
      .filter({ has: page.getByRole("textbox", { name: label, exact: true }) });
    const words = shown.getByText(said, { exact: true });
    const boxOf = async (part: typeof field) => {
      const box = await part.boundingBox();
      if (!box) throw new Error(`${title}'s composer is shown`);
      return box;
    };
    // A press on the column's own ground, beside what it holds, which takes no focus.
    const leave = async () => {
      const panel = await boxOf(shown);
      await page.mouse.click(panel.x + 6, panel.y + panel.height / 2);
    };
    await expect(field).toBeVisible();

    // At rest its label is on the field's one line, where the words will go.
    const atRest = await boxOf(frame);
    let [labelBox, fieldBox] = [await boxOf(words), await boxOf(field)];
    expect(labelBox.y).toBeGreaterThanOrEqual(fieldBox.y);
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(fieldBox.y + fieldBox.height);

    // Focused, it opens at once, its label above the field.
    await field.click();
    await expect(field).toBeFocused();
    const opened = await boxOf(frame);
    expect(opened.height).toBeGreaterThan(atRest.height + 20);
    [labelBox, fieldBox] = [await boxOf(words), await boxOf(field)];
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(fieldBox.y);

    // Left with words in it, it stays open; left empty, it folds back to its one line.
    await field.fill("Half a thought");
    await leave();
    await expect(field).not.toBeFocused();
    // Read once a fold would have run: it waits for the press to be done, then a turn of the page.
    await page.evaluate(
      () => new Promise((settled) => setTimeout(() => requestAnimationFrame(settled))),
    );
    await expect(frame).not.toHaveAttribute("data-folded");
    expect((await boxOf(frame)).height).toBe(opened.height);
    await field.fill("");
    await leave();
    await expect.poll(async () => (await boxOf(frame)).height).toBe(atRest.height);
  }
});

test("each composer grows with its words past two lines, up to 40% of its column, then scrolls within itself", async ({
  page,
}, testInfo) => {
  const { name } = await sharedContext(page);
  await page.goto("/");
  for (const [tab, title, label, send] of [
    ["Journal", "Journal", `Record an Entry in ${name}`, "Record"],
    ["Agent", "Conversation", `Message the Agent in ${name}`, "Send"],
  ] as const) {
    await showTab(page, testInfo, tab);
    const shown = column(page, title);
    const field = shown.getByRole("textbox", { name: label, exact: true });
    const frame = shown
      .locator("form")
      .filter({ has: page.getByRole("textbox", { name: label, exact: true }) });
    const heightOf = async (part: typeof field) => {
      const box = await part.boundingBox();
      if (!box) throw new Error(`${title}'s composer is shown`);
      return box.height;
    };
    await field.click();
    await expect(field).toBeFocused();
    const twoLines = await heightOf(field);
    const opened = await heightOf(frame);
    const lines = (count: number) =>
      Array.from({ length: count }, (_, at) => `Line ${at + 1}`).join("\n");

    // Past its two lines it grows by a line for each line more.
    await field.fill(lines(3));
    await expect.poll(() => heightOf(field)).toBe((twoLines * 3) / 2);
    await field.fill(lines(4));
    await expect.poll(() => heightOf(field)).toBe(twoLines * 2);

    // Up to 40% of its column, within a line of it, and then the words scroll within it, the send
    // still in view beside them.
    await field.fill(lines(60));
    const ceiling = (await heightOf(shown)) * 0.4;
    await expect.poll(() => heightOf(frame)).toBeGreaterThan(ceiling - twoLines / 2);
    expect(await heightOf(frame)).toBeLessThanOrEqual(ceiling);
    expect(await field.evaluate((words) => words.scrollHeight > words.clientHeight)).toBe(true);
    await expect(shown.getByRole("button", { name: send, exact: true })).toBeInViewport();

    // Fewer words, it shrinks again, never below its two lines while it has the focus.
    await field.fill(lines(3));
    await expect.poll(() => heightOf(field)).toBe((twoLines * 3) / 2);
    await field.fill("Back to one");
    await expect.poll(() => heightOf(frame)).toBe(opened);
    await field.fill("");
    await expect(field).toBeFocused();
    expect(await heightOf(frame)).toBe(opened);
  }
});

test("light and dark follow the Device, with no switch", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.locator("body")).toHaveCSS("background-color", GROUND.light);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("body")).toHaveCSS("background-color", GROUND.dark);
  await expect(page.getByRole("button", { name: /dark|light|theme/i })).toHaveCount(0);
});

/** What a Journal with no Entries says, naming its Context. */
const nothingRecorded = (page: Page, name: string) =>
  column(page, "Journal").getByText(`Nothing recorded in ${name} yet.`, { exact: true });

/** What an empty Journal says of what its words can hold beyond words. */
const whatWordsHold = (page: Page) =>
  column(page, "Journal").getByText(
    "Start a line with [] for a Task. Type @ to mention a Person, # to reference a Task or Project.",
    { exact: true },
  );

test("in a Context with nothing in it, the Journal and the Conversation each say so, naming it", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Empty");
  await page.goto("/");

  await showTab(page, testInfo, "Journal");
  const journal = column(page, "Journal");
  await expect(nothingRecorded(page, context.name)).toBeVisible();
  // It says what the words can hold, so the first Entry can hold it.
  await expect(whatWordsHold(page)).toBeVisible();
  // Both are centred in the column, not stood at its bottom as a few Entries are: the room above
  // and below them differs by no more than the column's own padding and gap do, under twice
  // `space-5` (20px), where standing at the bottom it differs by hundreds.
  const scroller = await boxOf(journal.locator(".peer-body"));
  const line = await boxOf(nothingRecorded(page, context.name));
  const hint = await boxOf(whatWordsHold(page));
  const above = line.y - scroller.y;
  const below = scroller.y + scroller.height - (hint.y + hint.height);
  expect(Math.abs(above - below), "between the room above and below").toBeLessThan(2 * 20);

  await showTab(page, testInfo, "Agent");
  const conversation = column(page, "Conversation");
  const nothingSaid = conversation.getByText(`Nothing said to the Agent in ${context.name} yet.`, {
    exact: true,
  });
  await expect(nothingSaid).toBeVisible();
  // Centred too, not stood at its bottom as a few Messages are.
  const talkedIn = await boxOf(conversation.locator(".peer-body"));
  const said = await boxOf(nothingSaid);
  expect(
    Math.abs(said.y - talkedIn.y - (talkedIn.y + talkedIn.height - (said.y + said.height))),
    "between the room above and below the Conversation's line",
  ).toBeLessThan(2 * 20);

  // A search that finds nothing says so, and not that the Journal holds nothing.
  await showTab(page, testInfo, "Journal");
  const field = await enterSearch(page);
  await field.fill("nowhere");
  await expect(journal.getByText("Nothing found for “nowhere”")).toBeVisible();
  await expect(nothingRecorded(page, context.name)).toHaveCount(0);
  // The search ended, the Journal says it again.
  await page.keyboard.press("Escape");
  await expect(nothingRecorded(page, context.name)).toBeVisible();
});

test("once an Entry is recorded in a Context with nothing in it, the Journal no longer says so", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "First");
  await page.goto("/");
  await showTab(page, testInfo, "Journal");
  const journal = column(page, "Journal");
  await expect(nothingRecorded(page, context.name)).toBeVisible();

  const composer = journal.getByRole("textbox", { name: `Record an Entry in ${context.name}` });
  await composer.fill("The first thing written here");
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  await expect(journal.getByTestId("entry")).toHaveCount(1);
  await expect(nothingRecorded(page, context.name)).toHaveCount(0);
  await expect(whatWordsHold(page)).toHaveCount(0);
});

test("each address's title names its place: the main screen, Settings and the section shown, and the main screen's again once Settings is left", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("button", { name: /^Context: / })).toBeVisible();
  await expect(page).toHaveTitle("Praxis");

  const banner = page.getByRole("banner");
  await banner.getByRole("button", { name: "Settings", exact: true }).click();
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(sections).toBeVisible();
  // A phone shows the list of sections alone; a desktop shows General beside it.
  await expect(page).toHaveTitle(
    onPhone(testInfo) ? "Settings – Praxis" : "General – Settings – Praxis",
  );
  await sections.getByRole("link", { name: "Devices", exact: true }).click();
  await expect(page.getByRole("region", { name: "Devices", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Devices – Settings – Praxis");

  await banner.getByRole("button", { name: "Done", exact: true }).click();
  await expect(banner.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Praxis");

  // An address of Settings opened afresh is titled so from the start.
  await page.goto("/settings/devices");
  await expect(page.getByRole("region", { name: "Devices", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Devices – Settings – Praxis");
});
