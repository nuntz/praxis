import type { Locator, Page, TestInfo } from "@playwright/test";
import type { SearchResults } from "@praxis/domain";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  drawnAsFold,
  enterSearch,
  expect,
  grownRoundItsLine,
  onPhone,
  openJournal,
  pickTime,
  targetsApart,
  test,
} from "./fixtures.ts";

// Search drawn by DESIGN.md's rules (section 8.4): Close in meaning's fold drawn as every fold, the cap's
// line leading to the cap, a finger's size for the range's fields on a phone, the note under the
// field aligned with the chips, and none of its notes ending on one word.

// The cap's journeys route stand-ins for the server's answers, which a service worker claiming the
// page mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

/** The words this run records, its own since other runs share the screen. */
function tagOf(testInfo: TestInfo): string {
  return `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
}

/** The Journal opened, the search entered, and its parts. */
async function openSearch(page: Page, testInfo: TestInfo) {
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  const found = journal.getByRole("region", { name: "Found" });
  return { journal, field, chips, found };
}

/** What meaning alone found, an Entry holding the words beside it unless `alone`. */
async function closeInMeaning(page: Page, testInfo: TestInfo, { alone = false } = {}) {
  const context = await contextOfOwn(page, testInfo, "Close");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // The journeys' meaning index says a lantern, a lamp, a torch and a beacon mean alike
  // (journey-worker.ts).
  await call("record_entry", { words: "Bought a lantern for the shed" });
  await call("record_entry", { words: "The lamp flickers at night" });
  await call("record_entry", { words: "Packed a torch and spare batteries" });
  const { found, field, ...rest } = await openSearch(page, testInfo);
  const headings = found.getByRole("heading");
  const words = alone ? "beacon" : "lantern";
  const groups = alone ? ["Close in meaning 3"] : ["Entries 1", "Close in meaning 2"];
  // Found by meaning shortly after they are saved, not at once: each try asks afresh.
  await expect(async () => {
    await field.fill("");
    await field.fill(words);
    await expect(headings).toHaveText(groups, { timeout: 1000 });
  }).toPass();
  const close = found.getByRole("region", { name: /^Close in meaning / });
  return { found, field, close, ...rest };
}

/** The width of the border drawn above something, in pixels. */
function hairlineAbove(locator: Locator): Promise<string> {
  return locator.evaluate((element) => getComputedStyle(element).borderTopWidth);
}

test("an Entry found's excerpt is set at Words, as an Entry's words are in the Journal", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Words");
  await callContextTool(page, context.id, "record_entry", { words: `Pruned the pear ${tag}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const typeOf = (locator: Locator) =>
    locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return { size: style.fontSize, line: style.lineHeight, weight: style.fontWeight };
    });
  const inJournal = await typeOf(
    journal.getByTestId("entry").filter({ hasText: tag }).getByTestId("words"),
  );
  expect(inJournal).toEqual({ size: "17px", line: "26px", weight: "400" });

  const field = await enterSearch(page);
  await field.fill(tag);
  const excerpt = journal
    .getByRole("region", { name: /^Entries / })
    .getByTestId("search-excerpt")
    .filter({ hasText: "Pruned the pear" });
  await expect(excerpt).toBeVisible();
  expect(await typeOf(excerpt)).toEqual(inJournal);
});

for (const width of [768, 1280]) {
  test(`at ${width}px an Entry found starts where the Journal's Entry does, on the column's edge, its hairline the column's, and only the hovered one's background reaches past it`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "A phone's Entries are cards on the gutter.");
    const tag = tagOf(testInfo);
    const context = await contextOfOwn(page, testInfo, "Lined up");
    for (const words of [`Pruned the pear ${tag}`, `Pruned the plum ${tag}`])
      await callContextTool(page, context.id, "record_entry", { words });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    const entry = journal.getByTestId("entry").filter({ hasText: "Pruned the pear" });
    const inJournal = await boxOf(entry.getByTestId("words"));

    const field = await enterSearch(page);
    await field.fill(tag);
    const hits = journal.getByRole("region", { name: /^Entries / }).getByTestId("search-hit");
    await expect(hits).toHaveCount(2);
    const column = await boxOf(journal.getByTestId("composer"));
    for (const hit of await hits.all()) {
      const words = await boxOf(hit.getByTestId("search-excerpt"));
      expect(words.x, "its words, the column's edge").toBeCloseTo(column.x, 0);
      expect(words.x, "as in the Journal").toBeCloseTo(inJournal.x, 0);
      const drawn = await boxOf(hit.getByRole("link"));
      expect([drawn.x, drawn.x + drawn.width], "its box, 12px past the column").toEqual([
        expect.closeTo(column.x - 12, 0),
        expect.closeTo(column.x + column.width + 12, 0),
      ]);
    }
    // The hairline over the second is the column's, and goes while either beside it is hovered.
    const line = () =>
      hits.last().evaluate((hit) => {
        const [box, drawn] = [hit.getBoundingClientRect(), getComputedStyle(hit, "::before")];
        return { shown: drawn.display !== "none", x: box.x, width: box.width };
      });
    expect(await line()).toEqual({
      shown: true,
      x: expect.closeTo(column.x, 0),
      width: expect.closeTo(column.width, 0),
    });
    for (const hit of await hits.all()) {
      await hit.hover();
      await expect.poll(async () => (await line()).shown).toBe(false);
    }
  });
}

test("Close in meaning's fold is drawn as every fold, shut and open, and its hairline parts it from the Entries", async ({
  page,
}, testInfo) => {
  const { close } = await closeInMeaning(page, testInfo);
  const fold = close.getByRole("button", { name: "Show 2 Entries" });
  await drawnAsFold(fold, "Show 2 Entries", { open: false });
  if (onPhone(testInfo)) expect((await boxOf(fold)).height).toBeGreaterThanOrEqual(44);
  else await grownRoundItsLine(fold, "Close in meaning's fold");
  // Unfolded, its target never reaches into the first Entry it shows.
  await fold.click();
  await page.mouse.move(0, 0);
  const unfolded = close.getByRole("button", { name: "Hide 2 Entries" });
  await drawnAsFold(unfolded, "Hide 2 Entries", { open: true });
  await targetsApart(
    unfolded,
    close.getByRole("listitem").first(),
    "The first Entry close in meaning",
  );
  // The Entries above it, it is set apart from them by a hairline.
  expect(await hairlineAbove(close)).toBe("1px");
});

test("Close in meaning alone has no hairline above it", async ({ page }, testInfo) => {
  const { close } = await closeInMeaning(page, testInfo, { alone: true });
  expect(await hairlineAbove(close)).toBe("0px");
});

test("Close in meaning's heading has its icon beside its label, as the Entries' heading has", async ({
  page,
}, testInfo) => {
  const { found, close } = await closeInMeaning(page, testInfo);
  /** Where a heading's icon sits against its label, and whether a screen reader is told of it. */
  const iconOf = (heading: Locator) =>
    heading.evaluate((element) => {
      const icon = element.querySelector("svg");
      if (!icon) return null;
      const label = document.createRange();
      label.selectNodeContents(element);
      label.setStartAfter(icon);
      const [drawn, words] = [icon.getBoundingClientRect(), label.getBoundingClientRect()];
      return {
        hidden: icon.getAttribute("aria-hidden"),
        size: [drawn.width, drawn.height],
        before: drawn.right <= words.left,
        centred: Math.abs(drawn.top + drawn.height / 2 - (words.top + words.height / 2)) <= 2,
      };
    });
  const heading = close.getByRole("heading");
  // The icon is drawn and not said: the heading is named by its words and count alone.
  await expect(heading).toHaveAccessibleName("Close in meaning 2");
  const entries = await iconOf(
    found.getByRole("region", { name: /^Entries / }).getByRole("heading"),
  );
  expect(entries).toEqual({ hidden: "true", size: [16, 16], before: true, centred: true });
  expect(await iconOf(heading)).toEqual(entries);
});

/** A search answered from words alone at the cap, and the line saying so, with its link. */
async function answeredAtCap(page: Page, testInfo: TestInfo) {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Words only");
  await callContextTool(page, context.id, "record_entry", { words: `Capped ${tag}` });
  // The shared Deployment is never at the cap, so the search is told it answered from words alone
  // because it is: reaching it for real would stop every other journey's Runs.
  await page.route(/\/tools\/search$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: SearchResults };
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { ...value, words_only: "cap_reached" } },
    });
  });
  const { found, field } = await openSearch(page, testInfo);
  await field.fill(tag);
  await expect(found.getByTestId("search-excerpt")).toHaveText([`Capped ${tag}`]);
  return {
    found,
    link: found.getByRole("link", { name: "Raise the cap in settings", exact: true }),
  };
}

test("answered from words alone at the cap, a line says so, with a link to the cap", async ({
  page,
}, testInfo) => {
  const { found, link } = await answeredAtCap(page, testInfo);
  // Left so, so the accessibility check sees the line and its link.
  await expect(found).toContainText(
    "Found by words only: this month's spend has reached the cap, and search by meaning stops there.",
  );
  await expect(link).toBeVisible();
  if (onPhone(testInfo)) expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
  else {
    // With a mouse, a 40px target grown round its line, as a standing Notice's link is: its words
    // 5px under the line saying why and 2px over the end of what holds them, as they were drawn
    // before it grew, so nothing under them moves.
    const placed = await link.evaluate((shown) => {
      const block = shown.parentElement;
      const why = block?.querySelector("p");
      if (!block || !why) throw new Error("The cap's link is under the line saying why");
      const range = document.createRange();
      range.selectNodeContents(shown);
      const words = range.getBoundingClientRect();
      return {
        under: Math.round(words.top - why.getBoundingClientRect().bottom),
        above: Math.round(block.getBoundingClientRect().bottom - words.bottom),
      };
    });
    expect(placed, "The cap's link's words").toEqual({ under: 5, above: 2 });
    expect((await boxOf(link)).height, "The cap's link's target").toBeCloseTo(40, 0);
  }
});

test("the cap's line leads to the cap in settings", async ({ page }, testInfo) => {
  const { link } = await answeredAtCap(page, testInfo);
  await link.click();
  await expect(page).toHaveURL(/\/settings\/spend$/);
  await expect(page.getByLabel("Monthly cap, US dollars", { exact: true })).toBeFocused();
});

test("on a phone the range's From and To fields are each a finger's size", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The 44px Rule on a phone");
  await contextOfOwn(page, testInfo, "Range");
  const { journal, chips } = await openSearch(page, testInfo);
  await chips.getByRole("button", { name: "Any time" }).click();
  const picker = journal.getByRole("dialog", { name: "Time" });
  for (const end of ["From", "To"]) {
    const field = picker.getByLabel(end, { exact: true });
    expect((await boxOf(field)).height, end).toBeGreaterThanOrEqual(44);
  }
});

test("on a desktop the note under the empty field starts where the chips and the count do", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Wider than a phone");
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Aligned");
  await callContextTool(page, context.id, "record_entry", { words: `Lately ${tag}` });
  const { journal, field, chips, found } = await openSearch(page, testInfo);
  await pickTime(page, "Last 7 days");
  await field.focus();
  const note = journal.getByText(/^Searches the Entries, Tasks, Projects and Persons of /);
  const count = found.getByText("Everything from the last 7 days, newest first", { exact: true });
  await expect(note).toBeVisible();
  await expect(count).toBeVisible();
  const left = (await boxOf(chips)).x;
  expect((await boxOf(note)).x).toBe(left);
  expect((await boxOf(count)).x).toBe(left);
});

/** The words on the last line something is drawn in. */
function lastLine(locator: Locator): Promise<string> {
  return locator.evaluate((element) => {
    const words: { word: string; top: number }[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = range.getClientRects();
        const last = rects[rects.length - 1];
        if (last) words.push({ word: match[0], top: last.top });
      }
    }
    const bottom = words.at(-1)?.top ?? 0;
    return words
      .filter((word) => Math.abs(word.top - bottom) < 2)
      .map((word) => word.word)
      .join(" ");
  });
}

/**
 * Each of these notes, at every width it is checked at, ends on two words or more: from 960px to
 * 1100px on a desktop, as at 1000px, and from 320px to the phone's own width.
 */
async function noneEndsOnOneWord(page: Page, testInfo: TestInfo, notes: Locator[]) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("The Device's viewport has a size");
  const { width, height } = viewport;
  const [from, to] = onPhone(testInfo) ? [320, width] : [960, 1100];
  for (let at = from; at <= to; at += 7) {
    await page.setViewportSize({ width: at, height });
    for (const note of notes) {
      await expect(note).toBeVisible();
      expect(
        (await lastLine(note)).split(" ").length,
        `at ${at}px: ${await note.textContent()}`,
      ).toBeGreaterThan(1);
    }
  }
  await page.setViewportSize({ width, height });
}

test("none of Search's notes ends on one word", async ({ page }, testInfo) => {
  const { journal, field, chips, found, close } = await closeInMeaning(page, testInfo, {
    alone: true,
  });
  // What meaning alone found says why it is there.
  await noneEndsOnOneWord(page, testInfo, [close.getByText(/^These hold none of the words/)]);

  // What the empty field searches.
  await field.fill("");
  await field.focus();
  await noneEndsOnOneWord(page, testInfo, [
    journal.getByText(/^Searches the Entries, Tasks, Projects and Persons of /),
  ]);

  // What each chip set keeps out, under Nothing found.
  await pickTime(page, "Last 7 days");
  await expect(chips.getByRole("button", { name: "Last 7 days, remove" })).toBeVisible();
  await field.fill("quokka");
  await expect(found.getByText("Nothing found for “quokka”")).toBeVisible();
  await noneEndsOnOneWord(page, testInfo, [
    found.getByText("Nothing older than 7 days is searched."),
  ]);
});

test("the field's clear button shows only while it holds words, not spaces alone", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Spaces");
  const { journal, field } = await openSearch(page, testInfo);
  const clear = journal.getByRole("button", { name: "Clear the words" });
  await field.fill("   ");
  await expect(clear).toHaveCount(0);
  await field.fill("   a");
  await expect(clear).toBeVisible();
  await field.fill("   ");
  await expect(clear).toHaveCount(0);
});
