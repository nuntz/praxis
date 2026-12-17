import { contextOfOwn, enterSearch, expect, openJournal, test } from "./fixtures.ts";

// The field asks the on-screen keyboard for its Search key, so a phone's keyboard says what its
// Return does there. Autocorrect is left as the browser sets it.

test("the search field asks the on-screen keyboard for its Search key", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Search key");
  await page.goto("/");
  await openJournal(page, testInfo);
  const field = await enterSearch(page);

  await expect(field).toHaveAttribute("enterkeyhint", "search");
  await expect(field).not.toHaveAttribute("autocorrect");
  await expect(field).not.toHaveAttribute("autocapitalize");
});
