import type { Locator, Page } from "@playwright/test";
import { boxOf, contextOfOwn, enterSearch, expect, onPhone, test } from "./fixtures.ts";

// On a phone held sideways the search opened over an empty Journal leaves what the Journal says no
// room. The column does not scroll there, since it holds nothing the keyboard can reach: what it
// says shows whole where it fits under the search, and not at all where it does not (section 8.1).

/** A Context of the journey's own with nothing recorded, and what its Journal says of it. */
async function emptyJournal(page: Page, name: string) {
  await page.goto("/");
  const journal = page.getByRole("region", { name: "Journal" });
  const line = journal.getByText(`Nothing recorded in ${name} yet.`, { exact: true });
  const hint = journal.getByText(/^Start a line with \[\] for a Task\./);
  for (const said of [line, hint]) await expect(said).toBeInViewport({ ratio: 1 });
  return { column: journal.locator(".peer-body"), line, hint };
}

/** How far the column is scrolled once a turn of the wheel over it is drawn. */
async function scrolledDown(column: Locator) {
  const page = column.page();
  const at = await boxOf(column);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.wheel(0, 200);
  return column.evaluate(
    (shown) =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(shown.scrollTop))),
      ),
  );
}

test.describe("on a phone held sideways, the search opened over an empty Journal", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!onPhone(testInfo), "A phone held sideways is a touch screen's.");
    await page.setViewportSize({ width: 844, height: 390 });
  });

  test("leaves nothing that scrolls with nothing in it the keyboard can reach", async ({
    page,
  }, testInfo) => {
    const { name } = await contextOfOwn(page, testInfo, "Sideways");
    const { line, hint } = await emptyJournal(page, name);
    await enterSearch(page);
    for (const said of [line, hint]) await expect(said).not.toBeInViewport();
    // Left so, the search open, for the accessibility check to see it in light and in dark.
  });

  test("shows what the Journal says whole where it fits, and its column never scrolls", async ({
    page,
  }, testInfo) => {
    const { name } = await contextOfOwn(page, testInfo, "Sideways room");
    const { column, line, hint } = await emptyJournal(page, name);
    await enterSearch(page);
    for (const said of [line, hint]) await expect(said).not.toBeInViewport();
    expect(await scrolledDown(column)).toBe(0);

    // On a taller screen, the search still open, there is room, and it is said whole again.
    await page.setViewportSize({ width: 844, height: 700 });
    for (const said of [line, hint]) await expect(said).toBeInViewport({ ratio: 1 });

    // The search ended with the screen sideways again, the Journal says it as before.
    await page.setViewportSize({ width: 844, height: 390 });
    for (const said of [line, hint]) await expect(said).not.toBeInViewport();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    for (const said of [line, hint]) await expect(said).toBeInViewport({ ratio: 1 });
  });
});
