import type { Locator } from "@playwright/test";
import {
  boxOf,
  callDeploymentTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// The Author chip's picker is as wide as its longest name, from its 220px least up to the column,
// and breaks a name only past that (DESIGN.md, Chips), so a long Connection's name takes one or two
// lines and not five.

/** The picker's least width, DESIGN.md's. */
const LEAST = 220;

/** How many lines a choice's name is drawn on, counted by the tops of its words' boxes. */
function linesOf(name: Locator) {
  return name.evaluate((shown) => {
    const words = document.createRange();
    words.selectNodeContents(shown);
    return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
  });
}

test("the Author picker is as wide as its longest name, from 220px up to the column, and never wider", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's picker is across the screen already.");
  const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const context = await contextOfOwn(page, testInfo, "Wide Authors");
  const connect = (name: string) =>
    callDeploymentTool(page, "create_connection", {
      name,
      context_id: context.id,
      reading_only: false,
    });
  const long = `Spring planting planner for the allotment ${tag}`;
  await connect(long);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  const chip = chips.getByRole("button", { name: "Author", exact: true });
  const picker = journal.getByRole("dialog", { name: "Author" });
  const nameOf = (name: string) =>
    picker.getByRole("button", { name, exact: true }).getByText(name, { exact: true });
  /**
   * The picker inside the Journal's column of words, at most 680px from 720px up, which the row of
   * chips spans (DESIGN.md Layout), a pixel given for rounding.
   */
  const insideTheColumn = async () => {
    const column = await boxOf(chips);
    const box = await boxOf(picker);
    expect(box.width).toBeLessThanOrEqual(column.width + 1);
    expect(box.x).toBeGreaterThanOrEqual(column.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width + 1);
  };

  await chip.click();
  await expect(nameOf(long)).toBeVisible();
  expect((await boxOf(picker)).width).toBeGreaterThan(LEAST);
  expect(await linesOf(nameOf(long))).toBeLessThanOrEqual(2);
  await insideTheColumn();

  // A name longer than the column breaks inside it, the picker as wide as the column at most.
  const longer = `${"A Connection named at great length for the garden and the house ".repeat(4)}${tag}`;
  await connect(longer);
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await chip.click();
  await expect(nameOf(longer)).toBeVisible();
  await insideTheColumn();
  const box = await boxOf(picker);
  expect(box.width).toBeGreaterThanOrEqual((await boxOf(chips)).width - 1);
  expect(box.width, "the column at 1280px").toBeCloseTo(680, 0);
  const words = await boxOf(nameOf(longer));
  expect(words.x + words.width).toBeLessThanOrEqual(box.x + box.width + 1);
});
