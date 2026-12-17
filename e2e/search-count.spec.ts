import type { TestInfo } from "@playwright/test";
import type { SearchHit, SearchResults } from "@praxis/domain";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  openJournal,
  test,
} from "./fixtures.ts";

// The count's number, and Close in meaning's fold, written as the Device's locale writes a number,
// as the groups' headings are (section 8.11, "Dates and numbers follow the Device's locale"). Both
// Devices are launched in an English locale (playwright.config.ts), which groups a thousand
// "1,000".

// The journey's route stands in for the server's answer, which a service worker claiming the page
// mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

/** The words this run records, its own since other runs share the screen. */
function tagOf(testInfo: TestInfo): string {
  return `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
}

/** How many Entries the answer says meaning alone found, more than three figures. */
const CLOSE = 1000;

test("a count and Close in meaning's fold past 999 read as the Device's locale writes them, as the heading beside them does", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Thousand");
  await callContextTool(page, context.id, "record_entry", { words: `Lantern ${tag}` });
  // A thousand Entries recorded and embedded would be slow, so the answer is told meaning alone
  // found a thousand more, each the Entry holding the words with none of them matched.
  await page.route(/\/tools\/search$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: SearchResults };
    const [held] = value.items as [SearchHit];
    const close = Array.from({ length: CLOSE }, (_, at) => ({
      ...held,
      id: `${held.id}-${at}`,
      excerpt: { ...held.excerpt, matches: [] },
    }));
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { items: [held, ...close], next_cursor: null, words_only: null } },
    });
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  await field.fill(tag);
  await expect(found.getByRole("heading")).toHaveText(["Entries 1", "Close in meaning 1,000"]);
  await expect(found.getByRole("status")).toHaveText("Found 1,001");
  const close = found.getByRole("region", { name: /^Close in meaning / });
  const fold = close.getByRole("button", { name: "Show 1,000 Entries", exact: true });
  await expect(fold).toBeVisible();

  // Unfolded, it says the same number; folded again, so the accessibility check reads one Entry.
  await fold.click();
  await close.getByRole("button", { name: "Hide 1,000 Entries", exact: true }).click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
});
