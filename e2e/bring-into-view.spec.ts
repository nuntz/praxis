import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  enterSearch,
  expect,
  openJournal,
  opensPage,
  showTab,
  test,
} from "./fixtures.ts";

/**
 * A Context whose oldest Entry, with a Task on it, is past the Journal's first page (50 Entries):
 * more newer Entries than that page holds were recorded after it.
 */
async function olderThanTheFirstPage(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const { id } = await contextOfOwn(page, testInfo, named);
  const words = `The gutter overflows ${tag}`;
  const title = `Clear the gutter ${tag}`;
  await callContextTool(page, id, "record_entry", { words, tasks: [{ title }] });
  for (let at = 0; at < 60; at += 1) {
    await callContextTool(page, id, "record_entry", { words: `Later note ${at}` });
  }
  return { tag, words, title };
}

/**
 * The Entry opened is in view with the focus on it, and still in view two frames on, once the
 * column has heard the Entries shown again, its hold on its newest let go.
 */
async function broughtIntoView(page: Page, entry: Locator) {
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
  await drawn(page);
  await expect(entry).toBeInViewport();
}

test("an Entry found past the Journal's first page opens in view with the focus on it, its page not read before", async ({
  page,
}, testInfo) => {
  const { tag, words } = await olderThanTheFirstPage(page, testInfo, "Found past");

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: words });
  await expect(journal.getByTestId("entry").filter({ hasText: "Later note 59" })).toBeVisible();
  await expect(entry).toHaveCount(0);

  const search = await enterSearch(page);
  await search.fill(`overflows ${tag}`);
  const hit = journal.getByTestId("search-hit");
  await expect(hit).toHaveCount(1);
  await hit.getByRole("link").click();
  await broughtIntoView(page, entry);
});

test("“From its Entry” on a Task's page opens its Entry past the Journal's first page in view, with the focus on it", async ({
  page,
}, testInfo) => {
  const { words, title } = await olderThanTheFirstPage(page, testInfo, "Origin past");

  await page.goto("/");
  // The Journal seen at its first page, on a phone by its tab, then Attention.
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: words });
  await expect(journal.getByTestId("entry").filter({ hasText: "Later note 59" })).toBeVisible();
  await expect(entry).toHaveCount(0);
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: opensPage(title) })
    .click();
  await attention
    .getByRole("dialog", { name: title })
    .getByRole("link", { name: "From its Entry" })
    .click();
  await broughtIntoView(page, entry);
});
