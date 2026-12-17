import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// Each chip's picker fits the room below its chip, a gutter short of the screen's edge, as the
// Context list does (section 8.4; DESIGN.md, Chips): past that it scrolls inside itself, never the
// page, so every choice is reached with the keyboard, on a phone held sideways and with many
// Connections alike.

/** DESIGN.md's `space-4`, the gutter a picker is kept short of the screen's edge by. */
const GUTTER = 16;

/** The search entered; on a phone held sideways, wider than a phone, every column is in view. */
async function openSearch(page: Page, testInfo: TestInfo, sideways = false) {
  await page.goto("/");
  const journal = sideways
    ? page.getByRole("region", { name: "Journal" })
    : (await openJournal(page, testInfo)).journal;
  await enterSearch(page);
  return { journal, chips: journal.getByRole("group", { name: "Narrow the search" }) };
}

/**
 * Press Tab until the focus is on a control, as a keyboard reaches it: a date field takes several
 * presses, one for each of its parts, as the browser draws it.
 */
async function tabTo(page: Page, control: Locator, most: number) {
  for (let tabs = 0; tabs < most; tabs += 1) {
    if (await control.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(control).toBeFocused();
}

/** The picker ends inside the screen, a gutter short of its bottom, a pixel given for rounding. */
async function insideTheScreen(page: Page, picker: Locator) {
  const screen = await page.evaluate(() => document.documentElement.clientHeight);
  const box = await boxOf(picker);
  expect(box.y + box.height).toBeLessThanOrEqual(screen - GUTTER + 1);
}

/** Shown whole, inside its picker as it is scrolled and inside the screen. */
async function shownWhole(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
}

test.describe("on a phone held sideways", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!onPhone(testInfo), "A phone held sideways is a touch screen's.");
    await page.setViewportSize({ width: 844, height: 390 });
  });

  test("the time picker's range, its two days and its button, are inside the screen and reached by the keyboard", async ({
    page,
  }, testInfo) => {
    const { journal, chips } = await openSearch(page, testInfo, true);
    // The chip, before its picker's own "Any time".
    const timeChip = chips.getByRole("button", { name: "Any time", exact: true }).first();
    const chipAt = (await boxOf(timeChip)).y;
    await timeChip.click();
    const time = journal.getByRole("dialog", { name: "Time" });
    await insideTheScreen(page, time);
    const range = time.getByRole("form", { name: "A range of days" });
    for (const control of [
      range.getByLabel("From", { exact: true }),
      range.getByLabel("To", { exact: true }),
      range.getByRole("button", { name: "Search these days", exact: true }),
    ]) {
      await tabTo(page, control, 12);
      await shownWhole(control);
    }
    await insideTheScreen(page, time);
    // Its scroll never reached the page: the chip is where it was.
    expect((await boxOf(timeChip)).y).toBeCloseTo(chipAt, 0);
    // Its first choice is scrolled back to, and picked.
    await time.getByRole("button", { name: "Today", exact: true }).click();
    await expect(
      chips.getByRole("button", { name: "Time: Today, remove", exact: true }),
    ).toBeFocused();
  });

  test("the Project picker's last Project is inside the screen and reached by the keyboard", async ({
    page,
  }, testInfo) => {
    const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    const context = await contextOfOwn(page, testInfo, "Pickers");
    // As many Projects as the picker offers, the last of them made first, so offered last.
    const projects = Array.from({ length: 8 }, (_, at) => `Room ${at + 1} ${tag}`);
    for (const name of projects.toReversed()) {
      await callContextTool(page, context.id, "create_project", { name });
    }
    const { journal, chips } = await openSearch(page, testInfo, true);
    const projectChip = chips.getByRole("button", { name: "Project", exact: true });
    const chipAt = (await boxOf(projectChip)).y;
    await projectChip.click();
    const picker = journal.getByRole("dialog", { name: "Project" });
    const offered = picker.getByRole("option");
    await expect(offered).toHaveText(projects);
    await insideTheScreen(page, picker);
    // Reached by the arrows from its field, which stays shown above the choices.
    const field = picker.getByRole("combobox", { name: "Find a Project" });
    await expect(field).toBeFocused();
    for (let down = 1; down < projects.length; down += 1) await page.keyboard.press("ArrowDown");
    const last = offered.last();
    await expect(last).toHaveAttribute("aria-selected", "true");
    await shownWhole(last);
    await shownWhole(field);
    await insideTheScreen(page, picker);
    expect((await boxOf(projectChip)).y).toBeCloseTo(chipAt, 0);
    await page.keyboard.press("Enter");
    await expect(
      chips.getByRole("button", { name: `Project: Room 8 ${tag}, remove` }),
    ).toBeFocused();
  });
});

test("with many Connections, the Author picker scrolls inside itself within the screen, its last Connection reached by the keyboard and the page never scrolled", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const context = await contextOfOwn(page, testInfo, "Many Connections");
  const names: string[] = [];
  for (let made = 1; made <= 25; made += 1) {
    const name = `Helper ${made} ${tag}`;
    await callDeploymentTool(page, "create_connection", {
      name,
      context_id: context.id,
      reading_only: false,
    });
    names.push(name);
  }
  const lastName = `Helper 25 ${tag}`;
  const { journal, chips } = await openSearch(page, testInfo);
  const authorChip = chips.getByRole("button", { name: "Author", exact: true });
  const chipAt = (await boxOf(authorChip)).y;
  await authorChip.click();
  const picker = journal.getByRole("dialog", { name: "Author" });
  const last = picker.getByRole("button", { name: lastName, exact: true });
  await expect(picker.getByRole("button")).toHaveCount(3 + names.length);
  await insideTheScreen(page, picker);
  expect(await picker.evaluate((box) => box.scrollHeight > box.clientHeight)).toBe(true);

  await tabTo(page, last, 3 + names.length);
  await shownWhole(last);
  await insideTheScreen(page, picker);
  // Its scroll never reached the page: the chip is where it was.
  expect((await boxOf(authorChip)).y).toBeCloseTo(chipAt, 0);
  await page.keyboard.press("Enter");
  await expect(chips.getByRole("button", { name: `By ${lastName}, remove` })).toBeFocused();
});

test("on a phone, with its keyboard up for the find field, the Project picker ends above the keyboard, a gutter short of it, its field shown", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's keyboard lies over the page.");
  const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const context = await contextOfOwn(page, testInfo, "Picker over keyboard");
  // As many Projects as the picker offers, the last of them made first, so offered last.
  const projects = Array.from({ length: 8 }, (_, at) => `Shelf ${at + 1} ${tag}`);
  for (const name of projects.toReversed()) {
    await callContextTool(page, context.id, "create_project", { name });
  }
  const { journal, chips } = await openSearch(page, testInfo);
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  const picker = journal.getByRole("dialog", { name: "Project" });
  const field = picker.getByRole("combobox", { name: "Find a Project" });
  await expect(picker.getByRole("option")).toHaveText(projects);
  await expect(field).toBeFocused();

  // The keyboard comes up as iOS draws it: over the page, which keeps its size, so only the visual
  // viewport is the shorter, and says so as it resizes. A stand-in for the browser's own reading.
  const keyboardTop = await page.evaluate(() => {
    const view = window.visualViewport;
    if (!view) throw new Error("No visual viewport to stand the keyboard in.");
    const top = Math.round(document.documentElement.clientHeight * 0.55);
    Object.defineProperty(view, "height", { configurable: true, get: () => top });
    view.dispatchEvent(new Event("resize"));
    return top;
  });
  await expect
    .poll(async () => {
      const box = await boxOf(picker);
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(keyboardTop - GUTTER + 1);
  // Its last Project is reached by the arrows, scrolled to inside it, above the keyboard with its
  // field.
  for (let down = 1; down < projects.length; down += 1) await page.keyboard.press("ArrowDown");
  const last = picker.getByRole("option").last();
  await expect(last).toHaveAttribute("aria-selected", "true");
  for (const shown of [field, last]) {
    await expect
      .poll(async () => {
        const box = await boxOf(shown);
        return box.y >= 0 && box.y + box.height <= keyboardTop;
      })
      .toBe(true);
  }
});

test("on a phone, a picker measured again as the screen resizes still ends inside the Journal's column, above its tabs", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's Journal ends above its tabs.");
  const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const context = await contextOfOwn(page, testInfo, "Picker in column");
  for (let made = 1; made <= 25; made += 1) {
    await callDeploymentTool(page, "create_connection", {
      name: `Helper ${made} ${tag}`,
      context_id: context.id,
      reading_only: false,
    });
  }
  const { journal, chips } = await openSearch(page, testInfo);
  await chips.getByRole("button", { name: "Author", exact: true }).click();
  const picker = journal.getByRole("dialog", { name: "Author" });
  await expect(picker.getByRole("button")).toHaveCount(3 + 25);

  // The screen a little shorter, as a phone's toolbar going: the picker is measured again, and
  // still ends a gutter short of the column's end, the tabs under it.
  const { width, height } = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  await page.setViewportSize({ width, height: height - 40 });
  await expect
    .poll(
      async () => {
        const [shown, column] = [await boxOf(picker), await boxOf(journal)];
        return shown.y + shown.height - (column.y + column.height - GUTTER);
      },
      { message: "how far the picker runs past the column's end, a gutter short of it" },
    )
    .toBeLessThanOrEqual(1);
});
