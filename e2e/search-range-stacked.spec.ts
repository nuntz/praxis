import type { Locator } from "@playwright/test";
import { atTextSize, boxOf, enterSearch, expect, onPhone, openJournal, test } from "./fixtures.ts";

// The time picker's range of days gives each of its two ends, From and To, its words and its field
// on one line, and stacks them, the field under its words, when they do not fit side by side, as
// at twice the text size on a 320px screen: each is then whole inside the picker and the screen
// (DESIGN.md, the One Line Rule, "at a large text size too").

type Box = { x: number; y: number; width: number; height: number };

/** Where a label's own words are drawn, apart from the field it holds. */
function wordsOf(label: Locator): Promise<Box> {
  return label.evaluate((shown) => {
    const words = [...shown.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    );
    if (!words) throw new Error("A range's label has its words");
    const range = document.createRange();
    range.selectNodeContents(words);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });
}

/** Inside the picker's own edges and the screen's, a pixel given for rounding. */
function inside(box: Box, picker: Box, screen: number, named: string) {
  expect(box.x, `${named}'s start, inside the picker`).toBeGreaterThanOrEqual(picker.x - 1);
  expect(box.x + box.width, `${named}'s end, inside the picker`).toBeLessThanOrEqual(
    picker.x + picker.width + 1,
  );
  expect(box.x, `${named}'s start, inside the screen`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${named}'s end, inside the screen`).toBeLessThanOrEqual(screen + 1);
}

test("at 320px the range's From and To are each on one line, and at twice the text size each stacks its field under its words, whole inside the picker and the screen", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "320px is a phone's width.");
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await chips.getByRole("button", { name: "Any time", exact: true }).first().click();
  const time = journal.getByRole("dialog", { name: "Time" });
  const range = time.getByRole("form", { name: "A range of days" });
  const ends = ["From", "To"].map((name) => ({
    name,
    label: range.locator("label").filter({ hasText: name }),
    field: range.getByLabel(name, { exact: true }),
  }));
  const screen = await page.evaluate(() => document.documentElement.clientWidth);

  // At the usual text size, each field is beside its words, on their line, as it has been.
  for (const { name, label, field } of ends) {
    const words = await wordsOf(label);
    const box = await boxOf(field);
    expect(box.x, `${name}'s field, after its words`).toBeGreaterThan(words.x + words.width);
    expect(box.y, `${name}'s field, on its words' line`).toBeLessThan(words.y + words.height);
    expect(box.y + box.height, `${name}'s field, on its words' line`).toBeGreaterThan(words.y);
  }

  // At twice the text size, each field under its words, both whole inside the picker and the
  // screen.
  const size = await range
    .getByLabel("From", { exact: true })
    .evaluate((input) => Number.parseFloat(getComputedStyle(input).fontSize));
  await atTextSize(time, size * 2);
  await expect(async () => {
    const picker = await boxOf(time);
    for (const { name, label, field } of ends) {
      const words = await wordsOf(label);
      const box = await boxOf(field);
      inside(words, picker, screen, `${name}'s words`);
      inside(box, picker, screen, `${name}'s field`);
      expect(box.y, `${name}'s field, under its words`).toBeGreaterThanOrEqual(
        words.y + words.height - 1,
      );
    }
  }).toPass({ timeout: 5_000 });
});
