import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  entryAction,
  expect,
  makeContext,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// Opening an Entry or a Task found suspends the search rather than ending it: the Journal shows
// what was opened, and Back brings the search back as it was, its words, its chips and where its
// list was scrolled, read again, with the focus on the hit opened; so does a press on its field on
// a desktop, or its button on a phone. Escape then ends it, words and chips both (section 8.4).

/**
 * A Context of the journey's own, with more Entries holding the same words than the column shows,
 * the screen opened on its Journal with them found by their words and two chips: the time and the
 * Author.
 */
async function foundWithChips(page: Page, testInfo: TestInfo) {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const context = await contextOfOwn(page, testInfo, "Suspended");
  // Each told apart by its note, its words short enough that a hit's excerpt holds them whole.
  const entries: { id: string; version: number; words: string; note: string }[] = [];
  for (let at = 1; at <= 14; at += 1) {
    const note = `note ${String(at).padStart(2, "0")}`;
    const words = `Lantern wick ${tag}, ${note}.`;
    const { record } = await callContextTool(page, context.id, "record_entry", { words });
    entries.push({ id: record.id, version: record.version, words, note });
  }

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  const found = journal.getByRole("region", { name: "Found", includeHidden: true });
  const hits = found.getByTestId("search-hit");
  const words = `lantern wick ${tag}`;
  await field.fill(words);
  await expect(hits).toHaveCount(14);
  await chips.getByRole("button", { name: "Any time" }).click();
  await journal
    .getByRole("dialog", { name: "Time" })
    .getByRole("button", { name: "Today" })
    .click();
  await chips.getByRole("button", { name: "Author", exact: true }).click();
  await journal
    .getByRole("dialog", { name: "Author" })
    .getByRole("button", { name: "You", exact: true })
    .click();
  const set = chips.getByRole("button", { name: /, remove$/ });
  await expect(set).toHaveCount(2);
  await expect(found.getByRole("status")).toHaveText(/^Found 14 from today by /);
  return {
    context,
    entries,
    journal,
    field,
    setChips: set,
    found,
    hits,
    words,
    scroller: journal.locator(".peer-body"),
  };
}

/** Which note a hit is, read off its excerpt: a hit with none fails the journey. */
async function noteOf(hit: Locator): Promise<string> {
  const excerpt = await hit.getByTestId("search-excerpt").textContent();
  const note = excerpt === null ? null : /note \d\d/.exec(excerpt);
  if (!note) throw new Error("The hit's excerpt names its note");
  return note[0];
}

/** Where what scrolls is scrolled to, from its top. */
function scrolledTo(scroller: Locator): Promise<number> {
  return scroller.evaluate((element) => element.scrollTop);
}

/**
 * Back in the browser's history, once the search it brings back has been read again: what is read
 * off it after this is read off the list as the last read left it.
 */
async function backToRead(page: Page) {
  const read = page.waitForResponse(/\/tools\/search$/);
  await page.goBack();
  await read;
}

/**
 * The search brought back from the Journal other than by Back: on a desktop by a press on its
 * field, which still holds its words, and on a phone by the button beside the Journal's title.
 * Returns once the search has been read again.
 */
async function returnByPress(page: Page, journal: Locator, field: Locator, testInfo: TestInfo) {
  const read = page.waitForResponse(/\/tools\/search$/);
  if (onPhone(testInfo)) {
    await journal.getByRole("button", { name: "Back to the search", exact: true }).click();
  } else {
    await expect(field).toHaveValue(/lantern wick/);
    await field.click();
  }
  await read;
}

test("a hit opened suspends the search, which Back and then a press bring back as it was, scrolled where it was, with the focus on the hit opened, until Escape ends it", async ({
  page,
}, testInfo) => {
  const { journal, field, setChips, found, hits, words, scroller, entries } = await foundWithChips(
    page,
    testInfo,
  );

  // A hit well down the list, scrolled to, so the list's place is not its top.
  const hit = hits.nth(9);
  const link = hit.getByRole("link");
  await link.scrollIntoViewIfNeeded();
  const note = await noteOf(hit);
  const entry = journal.getByTestId("entry").filter({ hasText: note });
  const listAt = await scrolledTo(scroller);
  expect(listAt).toBeGreaterThan(0);

  await link.click();
  await expect(entry).toBeFocused();
  await expect(found).toBeHidden();
  await expect(setChips).toHaveCount(0);
  // Escape in the Journal does there what it does, and leaves the suspended search as it is.
  await page.keyboard.press("Escape");
  await expect(entry).toBeFocused();

  await backToRead(page);
  await expect(page).toHaveURL("/");
  await expect(field).toHaveValue(words);
  await expect(setChips).toHaveCount(2);
  await expect(hits).toHaveCount(entries.length);
  await expect(link).toBeFocused();
  expect(await scrolledTo(scroller)).toBe(listAt);

  // Opened again by the keyboard, and back by a press, it is the same once more.
  await page.keyboard.press("Enter");
  await expect(entry).toBeFocused();
  await returnByPress(page, journal, field, testInfo);
  await expect(field).toHaveValue(words);
  await expect(setChips).toHaveCount(2);
  await expect(link).toBeFocused();
  expect(await scrolledTo(scroller)).toBe(listAt);

  // Escape ends the search, its words and its chips both, and the Journal is shown.
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  await expect(setChips).toHaveCount(0);
  await expect(found).toHaveCount(0);
  await expect(entry).toBeVisible();

  // Back took the search's entry with it, and the press its own, so Back now goes where it went
  // before the search: out of Praxis, the first entry of this tab's.
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL("about:blank");
  await page.goForward();
  await expect(page.getByRole("region", { name: "Attention", exact: true })).toBeVisible();
});

test("words typed as a hit is opened, before typing pauses, are asked as the search comes back", async ({
  page,
}, testInfo) => {
  const { field, found, hits, words } = await foundWithChips(page, testInfo);
  const narrower = `${words} note 03`;

  // The words go in and a hit is opened in one go, so the pause they wait on has not ended.
  await hits
    .nth(9)
    .getByRole("link")
    .evaluate((link, typed) => {
      const input = document.querySelector<HTMLInputElement>("#journal-search-words");
      if (!input) throw new Error("The search field is drawn");
      input.value = typed;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      (link as HTMLElement).click();
    }, narrower);
  await expect(found).toBeHidden();

  // The new words find one by its words, the rest only by meaning, folded under Close in meaning;
  // the old words' list, for words no longer asked, would stay dimmed and busy.
  await backToRead(page);
  await expect(field).toHaveValue(narrower);
  await expect(found.locator(".search-shown")).not.toHaveClass(/stale/);
  await expect(hits.filter({ visible: true })).toHaveCount(1);
});

test("a hit opened and edited on its page before the search comes back shows the edit, one gone hands the focus to the list's status, and the Journal shows the search suspended", async ({
  page,
}, testInfo) => {
  const { context, journal, field, setChips, found, hits, entries, words } = await foundWithChips(
    page,
    testInfo,
  );
  const [first, second, third] = [entries[0], entries[1], entries[2]];
  if (!first || !second || !third) throw new Error("The Context holds the Entries recorded");
  const opened = (said: string) => hits.filter({ hasText: said }).getByRole("link");
  const entry = (said: string) => journal.getByTestId("entry").filter({ hasText: said });

  // Edited on its page while the search is suspended, the Entry's hit shows the edit once back.
  await opened(first.note).click();
  await expect(entry(first.note)).toBeFocused();
  await (await entryAction(entry(first.note), "Edit", testInfo)).click();
  const entryPage = page.getByRole("dialog", { name: /^The Entry of / });
  const wordsField = entryPage.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(wordsField).toBeFocused();
  await wordsField.press("End");
  await wordsField.pressSequentially(" Refilled with oil.");
  await entryPage.getByRole("button", { name: "Save", exact: true }).click();
  await expect(entryPage).toHaveCount(0);
  await expect(entry("Refilled with oil")).toBeVisible();
  await backToRead(page);
  await expect(field).toHaveValue(words);
  await expect(opened("Refilled with oil")).toBeFocused();

  // Deleted while suspended, the hit is no longer found: the focus goes to the list's status.
  await opened(second.note).click();
  await callContextTool(page, context.id, "delete_entry", { id: second.id });
  await expect(entry(second.note)).toHaveCount(0);
  await backToRead(page);
  await expect(hits).toHaveCount(entries.length - 1);
  await expect(found.getByRole("status")).toBeFocused();

  // Suspended, the Journal shows the Entry opened, the field its words with nothing to clear them,
  // and the chips folded away.
  await opened(third.note).click();
  await expect(entry(third.note)).toBeFocused();
  await expect(found).toBeHidden();
  await expect(setChips).toHaveCount(0);
  await expect(journal.getByRole("button", { name: "Clear the words" })).toHaveCount(0);
  if (!onPhone(testInfo)) await expect(field).toHaveValue(words);
});

test("on a phone, the search button beside the Journal's title says 'Back to the search' while a search is suspended, and 'Open the search' once it ends", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone keeps the search behind a button.");
  const { journal, field, hits, entries } = await foundWithChips(page, testInfo);
  const first = entries[0];
  if (!first) throw new Error("The Context holds the Entries recorded");
  const button = journal.getByRole("button", { name: /^(Back to|Open) the search$/ });

  // Suspended by a hit opened, the button says the search is waiting, in its name and its tooltip.
  await hits.filter({ hasText: first.note }).getByRole("link").click();
  await expect(journal.getByTestId("entry").filter({ hasText: first.note })).toBeFocused();
  await expect.soft(button).toHaveAccessibleName("Back to the search");
  await expect.soft(button).toHaveAttribute("title", "Back to the search");

  // Brought back by it, then ended by the back arrow, there is no search kept: it opens one.
  const read = page.waitForResponse(/\/tools\/search$/);
  await button.click();
  await read;
  await expect(field).toBeVisible();
  await journal.getByRole("button", { name: "Back to the Journal", exact: true }).click();
  await expect(field).toBeHidden();
  await expect(button).toHaveAccessibleName("Open the search");
  await expect(button).toHaveAttribute("title", "Open the search");
});

test("a switch of Context ends a suspended search and takes its entry out of the browser's history", async ({
  page,
}, testInfo) => {
  const other = await makeContext(page, {
    name: `Elsewhere ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "teal",
  });
  const { journal, hits, entries } = await foundWithChips(page, testInfo);
  const first = entries[0];
  if (!first) throw new Error("The Context holds the Entries recorded");
  await hits.filter({ hasText: first.note }).getByRole("link").click();
  await expect(journal.getByTestId("entry").filter({ hasText: first.note })).toBeFocused();

  const switcher = page.getByRole("banner").getByRole("button", { name: /^Context: / });
  await switcher.click();
  await page
    .getByRole("banner")
    .getByRole("menu", { name: "Contexts" })
    .getByRole("menuitemradio", { name: other.name })
    .press("Enter");
  await expect(switcher).toHaveAccessibleName(`Context: ${other.name}`);

  // Back leaves Praxis, as from the main screen's own entry: there is no search to come back to.
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL("about:blank");
  await page.goForward();
  await expect(page.getByRole("region", { name: "Attention", exact: true })).toBeVisible();
});
