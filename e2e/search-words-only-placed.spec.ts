import type { Locator, Page, TestInfo } from "@playwright/test";
import type { SearchResults } from "@praxis/domain";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  openJournal,
  pickTime,
  test,
} from "./fixtures.ts";

// The line saying search answered from words alone stays beside what it explains: under the count
// with hits, and in Nothing found right under its line, above its offers (SPEC 8.4: "the line saying
// why stays under the count").

// Each journey's route stands in for the server's answers, which a service worker claiming the page
// mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

const LINE =
  "Found by words only: this month's spend has reached the cap, and search by meaning stops there.";

/** The Journal's search, each answer told it came from words alone at the cap. */
async function answeredAtCap(page: Page, testInfo: TestInfo) {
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
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  return {
    field,
    found,
    line: found.getByText(LINE, { exact: true }),
    link: found.getByRole("link", { name: "Raise the cap in settings", exact: true }),
  };
}

/**
 * Where something is drawn: a line's box, and a link's or a button's words, not the target round
 * them, which on a phone is grown round its line to a finger's size, reaching over what is beside it.
 */
function drawnOf(locator: Locator) {
  return locator.evaluate((element) => {
    const drawn = document.createRange();
    drawn.selectNodeContents(element);
    const target = element.matches("a, button");
    const { top, bottom } = (target ? drawn : element).getBoundingClientRect();
    return { top, bottom };
  });
}

/** Whether `below` is drawn at or under the foot of `above`. */
async function under(above: Locator, below: Locator, what: string) {
  const [top, bottom] = [await drawnOf(above), await drawnOf(below)];
  expect(Math.ceil(bottom.top), what).toBeGreaterThanOrEqual(Math.floor(top.bottom));
}

test("in Nothing found, the line saying it answered from words alone sits under Nothing found's line, above its offers", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  await contextOfOwn(page, testInfo, "Words only nothing");
  const { field, found, line, link } = await answeredAtCap(page, testInfo);
  await field.fill(`nowhere${tag}`);
  await pickTime(page, "Today");
  const title = found.getByText(`Nothing found for “nowhere${tag}”`);
  const offer = found.getByRole("button", { name: "Search any time" });
  await expect(title).toBeVisible();
  await expect(offer).toBeVisible();
  await expect(line).toBeVisible();
  await expect(link).toBeVisible();
  // Left so, so the accessibility check sees Nothing found with the line between.
  await under(title, line, "The line, under Nothing found's line");
  await under(line, link, "The link to the cap, under the line");
  await under(link, offer, "The first offer, under the line and its link");
});

test("with hits, the line saying it answered from words alone sits under the count, above what is found", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Words only found");
  await callContextTool(page, context.id, "record_entry", { words: `Capped ${tag}` });
  const { field, found, line, link } = await answeredAtCap(page, testInfo);
  await field.fill(tag);
  const count = found.getByText("Found 1", { exact: true });
  const heading = found.getByRole("heading", { name: "Entries 1" });
  await expect(count).toBeVisible();
  await expect(heading).toBeVisible();
  await expect(line).toBeVisible();
  await under(count, line, "The line, under the count");
  await under(line, link, "The link to the cap, under the line");
  await under(link, heading, "What is found, under the line and its link");
});
