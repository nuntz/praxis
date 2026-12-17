import type { Locator } from "@playwright/test";
import { enterSearch, expect, openJournal, test } from "./fixtures.ts";

// A chip's picker's fields, the range's two days and the find field, are edged by the 1px inset
// ring in `edge`, as a date field on a Task's or a Project's page is, so an empty one shows where it
// is at 3:1, where a `rule` border is about 1.4:1 (DESIGN.md, Edge).

/** DESIGN.md's `edge`, in each theme. */
const EDGE = { light: "rgb(127, 134, 149)", dark: "rgb(108, 115, 130)" };

const ringed = (field: Locator) => field.evaluate((shown) => getComputedStyle(shown).boxShadow);

test("the range's two days and a chip's picker's find field are ringed in edge, in light and dark", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    const ring = `${EDGE[theme]} 0px 0px 0px 1px inset`;

    // The range's two days, empty.
    await chips.getByRole("button", { name: "Any time", exact: true }).click();
    const time = journal.getByRole("dialog", { name: "Time" });
    for (const end of ["From", "To"]) {
      const day = time.getByLabel(end, { exact: true });
      await expect(day).toHaveValue("");
      expect.soft(await ringed(day), `${end} in ${theme}`).toBe(ring);
    }
    await page.keyboard.press("Escape");
    await expect(time).toBeHidden();

    // A chip's picker's find field, empty, for each picker that has one. The last is left open, so
    // the accessibility check sees it.
    for (const kind of ["Project", "Person"]) {
      await chips.getByRole("button", { name: kind, exact: true }).click();
      const finder = journal
        .getByRole("dialog", { name: kind })
        .getByRole("combobox", { name: `Find a ${kind}` });
      await expect(finder).toBeFocused();
      await expect(finder).toHaveValue("");
      expect.soft(await ringed(finder), `The ${kind} picker's find field in ${theme}`).toBe(ring);
      if (theme === "dark" && kind === "Person") break;
      await page.keyboard.press("Escape");
      await expect(finder).toBeHidden();
    }
  }
});
