import type { Locator, Page } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  enterSearch,
  expect,
  onPhone,
  test,
} from "./fixtures.ts";

// On a phone held sideways the search opened over an empty Journal leaves what the Journal says no
// room. The column does not scroll there, since it holds nothing the keyboard can reach: what it
// says shows whole where it fits under the search, and not at all where it does not (section 8.1).

// The last journey cuts the server's page short, so the service worker must not answer it first.
test.use({ serviceWorkers: "block" });

/** A phone held sideways, wider than a phone's one column. */
const SIDEWAYS = { width: 844, height: 390 };

/** A Context of the journey's own with nothing recorded, and what its Journal says of it. */
async function emptyJournal(page: Page, name: string) {
  await page.goto("/");
  const journal = page.getByRole("region", { name: "Journal" });
  const line = journal.getByText(`Nothing recorded in ${name} yet.`, { exact: true });
  const hint = journal.getByText(/^Start a line with \[\] for a Task\./);
  for (const said of [line, hint]) await expect(said).toBeInViewport({ ratio: 1 });
  return { column: journal.locator(".peer-body"), line, hint };
}

/** How far the column goes, asked to scroll: nowhere, where it does not scroll. */
const scrolledBy = (column: Locator) =>
  column.evaluate((shown) => {
    shown.scrollTop = 200;
    return shown.scrollTop;
  });

/** How much of something said is shown, whatever clips it: "cut" is part of it. */
async function shown(said: Locator): Promise<"whole" | "cut" | "none"> {
  const ratio = await said.evaluate(
    (element) =>
      new Promise<number>((resolve) => {
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect();
          if (!entry) throw new Error("What is observed is told of");
          resolve(entry.intersectionRatio);
        });
        observer.observe(element);
      }),
  );
  if (ratio === 0) return "none";
  return ratio > 0.99 ? "whole" : "cut";
}

test.describe("on a phone held sideways, the search opened over an empty Journal", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!onPhone(testInfo), "A phone held sideways is a touch screen's.");
    await page.setViewportSize(SIDEWAYS);
  });

  test("leaves nothing that scrolls with nothing in it the keyboard can reach", async ({
    page,
  }, testInfo) => {
    const { name } = await contextOfOwn(page, testInfo, "Sideways");
    // At rest, its field on a line of its own under the title, both show whole already.
    const { column, line, hint } = await emptyJournal(page, name);
    expect(await scrolledBy(column), "scrolled at rest").toBe(0);
    await enterSearch(page);
    for (const said of [line, hint]) await expect(said).not.toBeInViewport();
    // Left so, the search open, for the accessibility check to see it in light and in dark.
  });

  test("shows each line of what the Journal says whole or not at all, and its column never scrolls, at every height", async ({
    page,
  }, testInfo) => {
    const { name } = await contextOfOwn(page, testInfo, "Sideways room");
    const { column, line, hint } = await emptyJournal(page, name);
    await enterSearch(page);
    // Shorter at rest, no line is cut either.
    await page.keyboard.press("Escape");
    for (let height = SIDEWAYS.height; height >= SIDEWAYS.height - 60; height -= 4) {
      await page.setViewportSize({ ...SIDEWAYS, height });
      await drawn(page);
      expect(await scrolledBy(column), `scrolled at rest at ${height}px`).toBe(0);
      for (const said of [line, hint]) {
        expect(await shown(said), `at rest at ${height}px`).not.toBe("cut");
      }
    }
    await enterSearch(page);
    // Taller a few pixels at a time, less than a line, until there is room for both.
    const seen = new Set<string>();
    for (let height = SIDEWAYS.height; height <= SIDEWAYS.height + 180; height += 4) {
      await page.setViewportSize({ ...SIDEWAYS, height });
      await drawn(page);
      expect(await scrolledBy(column), `scrolled at ${height}px`).toBe(0);
      const said = `line ${await shown(line)}, hint ${await shown(hint)}`;
      expect(said, `at ${height}px`).not.toContain("cut");
      seen.add(said);
    }
    // The line comes first, then what its words can hold under it.
    expect([...seen]).toEqual([
      "line none, hint none",
      "line whole, hint none",
      "line whole, hint whole",
    ]);

    // The search ended with the screen sideways again, the Journal says it as before.
    await page.setViewportSize(SIDEWAYS);
    for (const said of [line, hint]) await expect(said).not.toBeInViewport();
    await page.keyboard.press("Escape");
    for (const said of [line, hint]) await expect(said).toBeInViewport({ ratio: 1 });
  });

  test("wraps a Context's name of one long word inside the column, where there is room for the line", async ({
    page,
  }, testInfo) => {
    const { name } = await contextOfOwn(page, testInfo, "Outbuilding".repeat(8));
    await page.setViewportSize({ ...SIDEWAYS, height: 700 });
    const { line } = await emptyJournal(page, name);
    await enterSearch(page);
    await expect(line).toBeInViewport({ ratio: 1 });
    const past = await line.evaluate((shown) => shown.scrollWidth - shown.clientWidth);
    expect(past, "how far its words run past its side").toBe(0);
  });

  test("with every Entry shown deleted and earlier ones left, still scrolls to Show earlier Entries", async ({
    page,
  }, testInfo) => {
    const { id, name } = await contextOfOwn(page, testInfo, "Sideways earlier");
    // One Entry past a page of 50, so the Journal has earlier ones to show.
    const record = async (words: string) =>
      (await callContextTool(page, id, "record_entry", { words })).record as { id: string };
    await record("The oldest");
    await Promise.all(Array.from({ length: 50 }, (_, at) => record(`Shelf ${at + 1}`)));
    // The page comes cut to its two newest, still saying there are earlier ones, and those two are
    // deleted: the Journal reads each deleted Entry in turn (#603), and all fifty can outlast what a
    // journey waits. Only the first read of its newest page is cut: one read again later, as when
    // the live channel opens anew, shows what the Context then holds.
    let newest: { id: string }[] = [];
    let cut = false;
    await page.route(new RegExp(`/api/contexts/${id}/tools/list_entries$`), async (route) => {
      const asked = route.request().postDataJSON();
      if (cut || asked.cursor || asked.standing) return route.fallback();
      cut = true;
      const response = await route.fetch();
      const answer = await response.json();
      newest = answer.value.items.slice(0, 2);
      await route.fulfill({
        response,
        json: { ...answer, value: { ...answer.value, items: newest } },
      });
    });
    await page.goto("/");
    const journal = page.getByRole("region", { name: "Journal" });
    await expect(journal.getByTestId("entry")).toHaveCount(2);
    for (const entry of newest) await callContextTool(page, id, "delete_entry", { id: entry.id });
    await expect(journal.getByText(`Nothing recorded in ${name} yet.`)).toBeVisible();
    await enterSearch(page);
    const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
    // The column holds a button the keyboard reaches, so it scrolls as it does over Entries.
    await expect(earlier).toBeAttached();
    expect(await scrolledBy(journal.locator(".peer-body"))).toBeGreaterThan(0);
  });
});
