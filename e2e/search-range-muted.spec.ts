import type { Locator } from "@playwright/test";
import { enterSearch, expect, MUTED, openJournal, test } from "./fixtures.ts";

// The time picker's range of days draws an empty From or To, its placeholder alone, in `muted` until
// a day is typed in it, as an empty date field elsewhere is, so it never reads as a day set
// (DESIGN.md, Date field, "its placeholder … is `muted` until it is typed in").

/** DESIGN.md's `ink`, in the light theme the journeys run in. */
const INK = "rgb(26, 29, 35)";

test("the range's empty From and To are drawn in muted, and a day typed in in ink", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await chips.getByRole("button", { name: "Any time", exact: true }).first().click();
  const range = journal
    .getByRole("dialog", { name: "Time" })
    .getByRole("form", { name: "A range of days" });
  const from = range.getByLabel("From", { exact: true });
  const to = range.getByLabel("To", { exact: true });
  const color = (field: Locator) => field.evaluate((shown) => getComputedStyle(shown).color);

  // With no day in them, both show their placeholder alone, in muted.
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  expect(await color(from), "an empty From").toBe(MUTED);
  expect(await color(to), "an empty To").toBe(MUTED);

  // A day typed in From is drawn in ink once the person has moved on; To, still empty, stays muted.
  await from.fill("2020-03-14");
  await range.getByRole("button", { name: "Search these days" }).focus();
  await expect(from).toHaveValue("2020-03-14");
  expect(await color(from), "From with a day in it").toBe(INK);
  expect(await color(to), "To, still empty").toBe(MUTED);
});
