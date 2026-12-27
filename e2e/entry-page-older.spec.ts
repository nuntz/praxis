import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  awayAndBack,
  callContextTool,
  contextWith,
  drawn,
  enterSearch,
  expect,
  holdNext,
  openEntryPage,
  openJournal,
  settled,
  showTab,
  switchTo,
  test,
} from "./fixtures.ts";
import { controlled, reloadIntoRelease } from "./release-staging.ts";

// An Entry's page whose Entry is older than the first page the Journal reads (section 8.4): there on
// coming back, and left, its Entry is brought into view with the focus, earlier pages read until it
// shows, or where those cannot be read, the oldest Entry shown takes it.

const GATE = "Oil the gate";
const OLD = "The gutter overflows";
const TYPED = "The gutter overflows at the back";
/** A page of Entries: once the screen has its first, an earlier one. */
const LIST = /\/tools\/list_entries$/;

/** A Context of the journey's own whose oldest Entry is past the Journal's first page. */
async function oldEntry(page: Page, testInfo: TestInfo) {
  const { id } = await contextWith(page, testInfo, [GATE]);
  const { record } = await callContextTool(page, id, "record_entry", { words: OLD });
  // Side by side, a few at a time: their order among themselves is no matter.
  for (let at = 0; at < 60; at += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, n) =>
        callContextTool(page, id, "record_entry", { words: `Later note ${at + n}` }),
      ),
    );
  }
  return { id, old: record as { id: string } };
}

/** The screen open on it, with another Context to switch to. */
async function journalOpen(page: Page, testInfo: TestInfo) {
  const { id, old } = await oldEntry(page, testInfo);
  const away = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  await expect(journal.getByTestId("entry")).toHaveCount(50);
  return {
    ...away,
    journal,
    composer,
    entry: journal.locator(`[id="entry-${old.id}"]`),
    earlier: journal.getByRole("button", { name: "Show earlier Entries", exact: true }),
    async back() {
      await away.comeBack();
      await showTab(page, testInfo, "Journal");
      await settled(journal);
    },
  };
}

/** Its page opened, words typed on it, kept through a switch and back, over the first page alone. */
async function keptPage(
  page: Page,
  testInfo: TestInfo,
  { entry, leave, back, journal }: Awaited<ReturnType<typeof journalOpen>>,
) {
  const over = await openEntryPage(page, entry, testInfo);
  await over.field.fill(TYPED);
  await leave();
  await back();
  await expect(over.field).toHaveValue(TYPED);
  await expect(entry).toHaveCount(0);
  await expect(journal.getByTestId("entry")).toHaveCount(50);
  return over;
}

/** In view with the focus on it, and still so once the column has heard the Entries shown. */
async function broughtBack(page: Page, entry: Locator) {
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
  await drawn(page);
  await expect(entry).toBeInViewport();
}

test("an older Entry's page, reached by Show earlier Entries, is there on coming back, and left by Discard them it brings its Entry into view with the focus", async ({
  page,
}, testInfo) => {
  const screen = await journalOpen(page, testInfo);
  await screen.earlier.click();
  await expect(screen.entry).toHaveCount(1);
  const { opened, back, discard } = await keptPage(page, testInfo, screen);
  await back.click();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await broughtBack(page, screen.entry);
});

test("an older Entry's page, reached from a search hit, is there on coming back, and left with nothing to save it brings its Entry into view with the focus", async ({
  page,
}, testInfo) => {
  const screen = await journalOpen(page, testInfo);
  const search = await enterSearch(page);
  await search.fill("gutter overflows");
  await screen.journal.getByTestId("search-hit").first().getByRole("link").click();
  await expect(screen.entry).toBeFocused();
  const { opened, field, back } = await keptPage(page, testInfo, screen);
  await field.fill(OLD);
  await back.click();
  await expect(opened).toHaveCount(0);
  await broughtBack(page, screen.entry);
});

test.describe("with some of the server's answers stood in for", () => {
  // The service worker's own fetches would miss the routes.
  test.use({ serviceWorkers: "block" });

  test("an older Entry's page left with earlier Entries out of reach gives the focus to the oldest Entry shown", async ({
    page,
  }, testInfo) => {
    const screen = await journalOpen(page, testInfo);
    await screen.earlier.click();
    const { opened, back, discard } = await keptPage(page, testInfo, screen);
    await page.route(LIST, (route) => route.abort("internetdisconnected"));
    await back.click();
    await discard.click();
    await expect(opened).toHaveCount(0);
    await expect(screen.journal.getByTestId("entry").first()).toBeFocused();
    await expect(screen.entry).toHaveCount(0);
  });

  test("an older Entry's page left takes no focus from where the person has moved on to while earlier Entries are read", async ({
    page,
  }, testInfo) => {
    const screen = await journalOpen(page, testInfo);
    await screen.earlier.click();
    const { opened, back, discard } = await keptPage(page, testInfo, screen);
    const read = await holdNext(page, LIST);
    await back.click();
    await discard.click();
    await read.asked();
    await expect(opened).toHaveCount(0);
    await screen.composer.focus();
    await read.release();
    await expect(screen.entry).toHaveCount(1);
    await drawn(page);
    await expect(screen.composer).toBeFocused();
  });
});

test("an older Entry's page a reload into a Release opened again brings its Entry into view as it is left, with the focus", async ({
  page,
}, testInfo) => {
  const { old } = await oldEntry(page, testInfo);
  await page.goto("/");
  await controlled(page);
  const { journal } = await openJournal(page, testInfo);
  await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
  const entry = journal.locator(`[id="entry-${old.id}"]`);
  const { opened, field, back } = await openEntryPage(page, entry, testInfo);
  // Scrolled to its newest, so the reload reads the first page alone.
  await journal.locator(".entry-days").evaluate((days) => {
    const scroller = days.parentElement;
    if (!scroller) throw new Error("The Entries have a scroller");
    scroller.scrollTop = scroller.scrollHeight;
  });
  await reloadIntoRelease(page, "older-page");
  await expect(field).toHaveValue(OLD);
  await expect(entry).toHaveCount(0);
  await back.click();
  await expect(opened).toHaveCount(0);
  await broughtBack(page, entry);
});

test("an Entry's page a reload into a Release would open again is not opened in a Context left before its Entry is read", async ({
  page,
}, testInfo) => {
  const { id } = await contextWith(page, testInfo, [GATE]);
  const { record } = await callContextTool(page, id, "record_entry", { words: OLD });
  const { home, comeBack } = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  await controlled(page);
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  const { opened } = await openEntryPage(page, entry, testInfo);
  const reads = new RegExp(`/contexts/${id}/tools/get_entry$`);
  const read = await holdNext(page, reads);
  await reloadIntoRelease(page, "left-page");
  await read.asked();
  // Back before the other Context's columns are drawn, which wait for its settings.
  const settings = await holdNext(page, new RegExp(`/contexts/(?!${id})[^/]+/tools/get_settings$`));
  await switchTo(page, home);
  await settings.asked();
  await read.release();
  await drawn(page);
  // Were the page there, its Entry would be read again, and the page stay up meanwhile.
  await page.route(reads, () => {});
  await comeBack();
  await showTab(page, testInfo, "Journal");
  await expect(entry).toBeVisible();
  await drawn(page);
  await expect(opened).toHaveCount(0);
  await settings.release();
  await page.unroute(reads);
});
