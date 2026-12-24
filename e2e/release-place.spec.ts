import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  contextWith,
  enterSearch,
  entryAction,
  expect,
  onPhone,
  openJournal,
  opensPage,
  pickTime,
  routeOnce,
  settled,
  showTab,
  slowAnimations,
  test,
} from "./fixtures.ts";
import {
  controlled,
  markBeforeReload,
  releaseButton,
  reloaded,
  reloadIntoRelease,
  stageRelease,
  switcher,
} from "./release-staging.ts";

// A reload from the Release button lands the person where they were (section 8.8): the tab, the
// pages open over Attention and the Journal, where each column was scrolled, the search, and
// Attention open in between. It is kept for this tab alone and read once, so a later reload by
// other means opens as Praxis always does.

/** The stand-in for Access's cookie of a lapsed sign-in (e2e/sign-in.spec.ts). */
const LAPSED = "praxis-stand-in-signed-out";

/** The tab of a column, on a phone. */
function tabOf(page: Page, tab: "Attention" | "Journal" | "Agent") {
  return page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: new RegExp(`^${tab}`) });
}

/** A Context of this journey's own holding one Loose Task, the screen opened on it, controlled. */
async function taskToOpen(page: Page, testInfo: TestInfo) {
  const title = "Renew the passport";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  await page.goto("/");
  await controlled(page);
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  return {
    id,
    task: tasks[0] as { id: string; title: string },
    attention,
    row: attention
      .getByRole("region", { name: "Loose", exact: true })
      .getByRole("button", { name: opensPage(title) }),
    taskPage: attention.getByRole("dialog", { name: title }),
  };
}

/**
 * The browser's Back from here leaves Praxis, as from the main screen's own entry, the first of
 * this tab's: no page's entry is left behind to go back to. Forward comes back to Praxis.
 */
async function backLeavesPraxis(page: Page) {
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL("about:blank");
  await page.goForward();
  await expect(page.getByRole("region", { name: "Attention", exact: true })).toBeAttached();
}

test("a Release arrives with a Task's page open and the Journal tab current: a tap reloads, and both are back", async ({
  page,
}, testInfo) => {
  const { attention, row, taskPage } = await taskToOpen(page, testInfo);
  await row.click();
  await expect(taskPage).toBeVisible();
  const { journal } = await openJournal(page, testInfo);

  await reloadIntoRelease(page, "with-a-page");
  await expect(releaseButton(page)).toHaveCount(0);
  await expect(journal).toBeVisible();
  if (onPhone(testInfo)) {
    // On the tab it was on, not on Attention.
    await expect(tabOf(page, "Journal")).toHaveAttribute("aria-current", "true");
    await showTab(page, testInfo, "Attention");
  }
  await expect(taskPage).toBeVisible();

  // The page has its entry in the browser's history, as when opened by hand, and no other.
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await backLeavesPraxis(page);
});

test("a reload that finds the sign-in lapsed returns to the place kept once signed in again", async ({
  page,
}, testInfo) => {
  const { row, taskPage } = await taskToOpen(page, testInfo);
  await row.click();
  await expect(taskPage).toBeVisible();
  const { journal } = await openJournal(page, testInfo);
  await stageRelease(page, "lapsed");
  await expect(releaseButton(page)).toBeVisible();

  // Access sends the reload to its login page, which sends the browser back once signed in.
  await page.context().addCookies([{ name: LAPSED, value: "yes", url: page.url() }]);
  await slowAnimations(page);
  await releaseButton(page).click();
  await page.getByRole("link", { name: "Sign in as the person" }).click();
  await expect(journal).toBeVisible();
  if (onPhone(testInfo)) {
    await expect(tabOf(page, "Journal")).toHaveAttribute("aria-current", "true");
    await showTab(page, testInfo, "Attention");
  }
  // The journey ends on the page come back, faded in: half drawn, its words fail the accessibility
  // check, as they did on CI's runner for an Entry's page.
  await expect(taskPage).toBeVisible();
  await settled(taskPage);
});

test("the Context shown retired meanwhile: the screen opens on another as Praxis always does, and no page's entry is left in the browser's history", async ({
  page,
}, testInfo) => {
  const { id, attention, row, taskPage } = await taskToOpen(page, testInfo);
  await row.click();
  await expect(taskPage).toBeVisible();
  await openJournal(page, testInfo);
  const retired = await switcher(page).textContent();
  if (retired === null) throw new Error("The switcher names no Context");
  await stageRelease(page, "retired");
  await expect(releaseButton(page)).toBeVisible();

  // Retired elsewhere as the new screen opens, before it reads the Contexts.
  await routeOnce(page, /\/tools\/list_contexts$/, async (route) => {
    await callDeploymentTool(page, "retire_context", { id });
    await route.continue();
  });
  await markBeforeReload(page);
  await releaseButton(page).click();
  await reloaded(page);
  await expect(switcher(page)).not.toHaveText(retired);
  // On the tab Praxis opens on, not the one the retired Context was shown at.
  if (onPhone(testInfo))
    await expect(tabOf(page, "Attention")).toHaveAttribute("aria-current", "true");
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => history.state?.pages ?? 0)).toBe(0);
  await backLeavesPraxis(page);
});

test("an Entry's page whose read fails for anything but the network is skipped", async ({
  page,
}, testInfo) => {
  await taskToOpen(page, testInfo);
  const { journal } = await openJournal(page, testInfo);
  await (
    await entryAction(journal.getByTestId("entry").filter({ hasText: "Errands" }), "Edit", testInfo)
  ).click();
  const entryPage = page.getByRole("dialog", { name: /^The Entry of / });
  await expect(entryPage).toBeVisible();

  // Something on the way answers the new screen's read of the Entry in a tool's place.
  await routeOnce(page, /\/tools\/get_entry$/, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<p>Not Praxis</p>" }),
  );
  await reloadIntoRelease(page, "entry-fault");
  await expect(journal.getByTestId("entry").filter({ hasText: "Errands" })).toBeVisible();
  await expect(entryPage).toHaveCount(0);
});

/**
 * A reload into a Release, `named` for the journey, with an Entry's page open over the Journal and a
 * Task's page over Attention, the new screen's read of that Entry held, so its page is still coming
 * back. `land` lets the read go, once the person has gone somewhere under the page, and checks that
 * the page did not open over it.
 */
async function pageComingBack(page: Page, testInfo: TestInfo, named: string) {
  const { id, row, taskPage } = await taskToOpen(page, testInfo);
  const words = "Mend the fence";
  const { record } = await callContextTool(page, id, "record_entry", { words });
  await row.click();
  await expect(taskPage).toBeVisible();
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "Errands" });
  const other = journal.getByTestId("entry").filter({ hasText: words });
  await (await entryAction(other, "Edit", testInfo)).click();
  const entryPage = page.getByRole("dialog", { name: /^The Entry of / });
  await expect(entryPage).toBeVisible();

  // The new screen's read of that Entry is held, and not the Task's page's of its own.
  const asked = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  await page.route(/\/tools\/get_entry$/, async (route) => {
    if (route.request().postDataJSON().id !== record.id) return route.fallback();
    asked.resolve();
    const answer = await route.fetch();
    await released.promise;
    await route.fulfill({ response: answer });
  });
  await reloadIntoRelease(page, named);
  await asked.promise;
  const land = async () => {
    const landed = page.waitForResponse(
      (answer) =>
        /\/tools\/get_entry$/.test(answer.url()) &&
        answer.request().postDataJSON().id === record.id,
    );
    released.resolve();
    await (await landed).finished();
    // Read once that answer has landed, a later Entry shown says what it brings is shown too.
    await callContextTool(page, id, "record_entry", { words: "Later note" });
    await expect(journal.getByTestId("entry").filter({ hasText: "Later note" })).toBeVisible();
    await expect(entryPage).toHaveCount(0);
  };
  return { journal, entry, taskPage, land };
}

test("a link into the Journal followed while an Entry's page is still coming back leads to its Entry, and the page does not cover it", async ({
  page,
}, testInfo) => {
  const { entry, taskPage, land } = await pageComingBack(page, testInfo, "entry-late");
  await showTab(page, testInfo, "Attention");
  await taskPage.getByRole("link", { name: "From its Entry" }).click();
  await expect(entry).toBeFocused();
  await land();
  await expect(entry).toBeFocused();
});

test("r pressed while an Entry's page is still coming back gives the composer the caret, and the page does not cover it", async ({
  page,
}, testInfo) => {
  const { journal, land } = await pageComingBack(page, testInfo, "entry-late-r");
  const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
  await page.keyboard.press("r");
  await expect(composer).toBeFocused();
  await land();
  await expect(composer).toBeFocused();
});

test("on a desktop, / pressed while an Entry's page is still coming back gives the search's field the caret, and the page does not cover it", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "`/` does nothing on a phone.");
  const { journal, land } = await pageComingBack(page, testInfo, "entry-late-slash");
  const field = journal.getByRole("searchbox", { name: "Search this Context", exact: true });
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await land();
  await expect(field).toBeFocused();
});

test("from 720px to 1799px, the side panel's tab comes back, and a Project's page open over Attention behind it", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
  await page.setViewportSize({ width: 860, height: 800 });
  const { project } = await contextWith(page, testInfo, ["Wash the dishes"], { name: "Kitchen" });
  await page.goto("/");
  await controlled(page);
  const tabs = page.getByRole("navigation", { name: "Side panel" });
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage(project?.name ?? "") })
    .click();
  const projectPage = attention.getByRole("dialog", { name: "Kitchen" });
  await expect(projectPage).toBeVisible();
  await tabs.getByRole("button", { name: /^Agent/ }).click();

  await slowAnimations(page);
  await reloadIntoRelease(page, "side-panel");
  await expect(tabs.getByRole("button", { name: /^Agent/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByRole("region", { name: "Conversation", exact: true })).toBeVisible();
  await tabs.getByRole("button", { name: /^Attention/ }).click();
  // Ended on faded in, as the journey ended on a Task's page come back is.
  await expect(projectPage).toBeVisible();
  await settled(projectPage);
});

/** Words that take several lines, so a column of a few overflows at desktop and phone width. */
function tall(first: string, lines: number): string {
  return [first, ...Array.from({ length: lines }, (_, at) => `Line ${at + 1} of ${first}`)].join(
    "\n\n",
  );
}

/** How far an item's top is below its column's, as the person sees it. */
async function topInColumn(item: Locator, column: Locator): Promise<number> {
  const [shown, within] = await Promise.all([item.boundingBox(), column.boundingBox()]);
  if (!shown || !within) throw new Error("Not shown, so it has no place to read");
  return Math.round(shown.y - within.y);
}

/**
 * Scroll a column so an item's top is a little below the column's, as the person leaves it: once
 * the column, just shown, has opened at its newest, which would take back a scroll made before.
 */
async function scrollToItem(page: Page, item: Locator, column: Locator) {
  await expect
    .poll(() => column.evaluate((it) => it.scrollHeight - it.scrollTop - it.clientHeight))
    .toBeLessThanOrEqual(1);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await item.evaluate((element) => element.scrollIntoView({ block: "start" }));
  await column.evaluate((scroller) => {
    scroller.scrollTop -= 30;
  });
  // The column hears the scroll before the journey goes on.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return topInColumn(item, column);
}

test("the Journal and the Conversation are scrolled where they were", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const { id } = await contextOfOwn(page, testInfo, "Scrolled");
  for (let at = 1; at <= 12; at++) {
    await callContextTool(page, id, "record_entry", { words: tall(`Entry ${at} ${tag}`, 4) });
  }
  for (let at = 1; at <= 4; at++) {
    await callContextTool(page, id, "send_message", {
      words: `Say: ${tall(`Answer ${at} ${tag}`, 6)}`,
    });
  }
  await page.goto("/");
  await controlled(page);

  const { journal } = await openJournal(page, testInfo);
  const journalBody = journal.locator(".peer-body");
  const entry = journal.getByTestId("entry").filter({ hasText: `Entry 3 ${tag}` });
  await expect(journal.getByTestId("entry")).toHaveCount(12);
  const entryTop = await scrollToItem(page, entry, journalBody);
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const conversationBody = conversation.locator(".peer-body");
  const answer = conversation
    .getByTestId("message")
    .filter({ hasText: /^Agent/ })
    .filter({ hasText: `Line 1 of Answer 2 ${tag}` });
  await expect(conversation.getByTestId("message")).toHaveCount(8);
  const answerTop = await scrollToItem(page, answer, conversationBody);

  await reloadIntoRelease(page, "scrolled");
  if (onPhone(testInfo)) await expect(tabOf(page, "Agent")).toHaveAttribute("aria-current", "true");
  await expect.poll(() => topInColumn(answer, conversationBody)).toBe(answerTop);
  // On a phone the Journal's tab was not shown: it is where it was once it is.
  await showTab(page, testInfo, "Journal");
  await expect.poll(() => topInColumn(entry, journalBody)).toBe(entryTop);
});

test("a search comes back with its words and its chips", async ({ page }, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const { id } = await contextOfOwn(page, testInfo, "Searched");
  await callContextTool(page, id, "record_entry", { words: `Passport runs out ${tag}` });
  await page.goto("/");
  await controlled(page);
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  await field.fill(tag);
  await pickTime(page, "Last 7 days");
  const found = journal.getByRole("region", { name: "Found" });
  const chip = journal.getByRole("button", { name: "Time: Last 7 days, remove", exact: true });
  await expect(found).toContainText(`Passport runs out ${tag}`);
  await expect(chip).toBeVisible();
  if (onPhone(testInfo)) {
    // A phone's search hides the top bar: the button is in reach once a hit opened suspends it.
    await found.getByTestId("search-hit").getByRole("link").click();
    await expect(found).toBeHidden();
  }

  await reloadIntoRelease(page, "searched");
  if (onPhone(testInfo)) {
    await expect(tabOf(page, "Journal")).toHaveAttribute("aria-current", "true");
  }
  await expect(field).toHaveValue(tag);
  await expect(chip).toBeVisible();
  await expect(found).toContainText(`Passport runs out ${tag}`);
});

test("an Entry's page comes back, a Task's page whose Task was deleted meanwhile is skipped quietly, and a later reload opens as always", async ({
  page,
}, testInfo) => {
  const { id, task, attention, row, taskPage } = await taskToOpen(page, testInfo);
  await row.click();
  await expect(taskPage).toBeVisible();
  const { journal } = await openJournal(page, testInfo);
  await (
    await entryAction(journal.getByTestId("entry").filter({ hasText: "Errands" }), "Edit", testInfo)
  ).click();
  const entryPage = page.getByRole("dialog", { name: /^The Entry of / });
  await expect(entryPage).toBeVisible();

  // The Task is deleted elsewhere as the new screen opens, before it reads the Task's page.
  let deleted = false;
  await page.route(/\/tools\/get_task$/, async (route) => {
    if (!deleted) {
      deleted = true;
      await callContextTool(page, id, "delete_task", { id: task.id });
    }
    await route.continue();
  });
  await reloadIntoRelease(page, "page-gone");
  await expect(entryPage).toBeVisible();
  await expect(
    entryPage.getByRole("textbox", { name: "The Entry's words", exact: true }),
  ).toHaveValue(/^Errands/);
  await showTab(page, testInfo, "Attention");
  await expect(attention.getByRole("region", { name: "Loose", exact: true })).toHaveCount(0);
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The entry of the page skipped is gone back over.
  await expect.poll(() => page.evaluate(() => history.state?.pages ?? 0)).toBe(0);

  // Kept for that one reload: a reload by other means opens as Praxis always does.
  await page.reload();
  await expect(attention).toBeVisible();
  if (onPhone(testInfo))
    await expect(tabOf(page, "Attention")).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await backLeavesPraxis(page);
});
