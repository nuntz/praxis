import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  drawn,
  expect,
  holdLiveChanges,
  holdNext,
  openSettings,
  outlineCut,
  routeOnce,
  test,
} from "./fixtures.ts";

// "Show earlier" under the Trash's items and under Changes' lines hands the focus it held to the
// first it brought, whether it stays for a page after it or goes (section 8.4). A page is 50.

// Routes stand in for the server's answers here, and a request from a page the service worker controls
// goes past them once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

/**
 * Press "Show earlier" from the keyboard, the focus on it at the bottom of what scrolls, so what it
 * brings in its place runs past the view.
 */
async function pressEarlier(page: Page, earlier: Locator) {
  await earlier.focus();
  await earlier.evaluate((button) => button.scrollIntoView({ block: "end" }));
  await page.keyboard.press("Enter");
}

/** So many Tasks, each deleted by itself, "Chore 1" first: by title, the id of each. */
async function tasksDeleted(page: Page, id: string, many: number) {
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Chores",
    tasks: Array.from({ length: many }, (_, at) => ({ title: `Chore ${at + 1}.` })),
  });
  const tasks = record.tasks as { id: string; title: string }[];
  for (const task of tasks) await callContextTool(page, id, "delete_task", { id: task.id });
  return new Map(tasks.map((task) => [task.title, task.id]));
}

/** So many Entries recorded in turn, "Change 1" first, each a change of its own. */
async function changesMade(page: Page, id: string, many: number) {
  for (let at = 1; at <= many; at++) {
    await callContextTool(page, id, "record_entry", { words: `Change ${at}.` });
  }
}

test("in the Trash, each Show earlier, whether it stays or goes, puts the focus on the Restore of the first item it brought, its ring drawn whole", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Trash paged");
  // A hundred and one Tasks, each deleted by itself: two pages of items, and a third with the last.
  await tasksDeleted(page, id, 101);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const items = trash.getByTestId("trash-item");
  const restoreOf = (title: string) =>
    items.filter({ hasText: title }).getByRole("button", { name: "Restore", exact: true });
  const earlier = trash.getByRole("button", { name: "Show earlier", exact: true });
  await expect(items).toHaveCount(50);

  // Newest delete first, so the 50 shown are "Chore 101" to "Chore 52".
  await pressEarlier(page, earlier);
  await expect(items).toHaveCount(100);
  await expect(earlier).toBeVisible();
  await expect(restoreOf("Chore 51.")).toBeFocused();
  expect(await outlineCut(restoreOf("Chore 51.")), "its ring, a page left").toBe(0);

  await pressEarlier(page, earlier);
  await expect(items).toHaveCount(101);
  await expect(earlier).toHaveCount(0);
  await expect(restoreOf("Chore 1.")).toBeFocused();
  expect(await outlineCut(restoreOf("Chore 1.")), "its ring, no page left").toBe(0);
});

test("in Changes, each Show earlier, whether it stays or goes, puts the focus on the first line it brought, no Tab stop, its ring drawn whole, and a change made meanwhile leaves it there", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes paged");
  await changesMade(page, id, 101);

  await page.goto("/");
  const changes = await openSettings(page, "Changes");
  const lines = changes.getByTestId("change");
  const line = (words: string) => lines.filter({ hasText: words });
  const earlier = changes.getByRole("button", { name: "Show earlier", exact: true });
  await expect(lines).toHaveCount(50);

  await pressEarlier(page, earlier);
  await expect(lines).toHaveCount(100);
  await expect(earlier).toBeVisible();
  await expect(line("Change 51.")).toBeFocused();
  expect(await outlineCut(line("Change 51.")), "its ring, a page left").toBe(0);

  // No line is a Tab stop, only its record's link: from the line Tab goes to its own, then to the
  // next line's, and Shift+Tab from its own to the line's before.
  const linkOf = (words: string) => line(words).getByRole("link");
  await page.keyboard.press("Tab");
  await expect(linkOf("Change 51.")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(linkOf("Change 50.")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(linkOf("Change 52.")).toBeFocused();

  await pressEarlier(page, earlier);
  await expect(lines).toHaveCount(101);
  await expect(earlier).toHaveCount(0);
  await expect(line("Change 1.")).toBeFocused();
  expect(await outlineCut(line("Change 1.")), "its ring, no page left").toBe(0);

  // The list is read again for a change made elsewhere, and the line keeps the focus.
  await callContextTool(page, id, "record_entry", { words: "Made meanwhile." });
  await expect(lines.first()).toContainText("Made meanwhile.");
  await expect(line("Change 1.")).toBeFocused();
});

test("in Changes, a first line brought that is taller than the section takes the focus and scrolls nothing", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes tall");
  // Each Task its call made is a line of its own, so this one change runs past any screen.
  await callContextTool(page, id, "record_entry", {
    words: "The whole move.",
    tasks: Array.from({ length: 60 }, (_, at) => ({ title: `Box ${at + 1}.` })),
  });
  await changesMade(page, id, 50);
  await page.goto("/");
  const changes = await openSettings(page, "Changes");
  const lines = changes.getByTestId("change");
  const earlier = changes.getByRole("button", { name: "Show earlier", exact: true });
  await expect(lines).toHaveCount(50);
  await earlier.focus();
  await earlier.evaluate((button) => button.scrollIntoView({ block: "end" }));
  const before = (await boxOf(lines.nth(49))).y;
  await page.keyboard.press("Enter");
  await expect(lines).toHaveCount(51);
  await expect(lines.filter({ hasText: "The whole move." })).toBeFocused();
  await drawn(page);
  const moved = Math.abs((await boxOf(lines.nth(49))).y - before);
  expect(moved, "the last line shown before, where it was").toBeLessThanOrEqual(1);
});

test("in Changes, a page whose list a change made while it was out has read again hands the focus to the first line it brought, not to the change, and leaves it there", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes overtaken");
  await changesMade(page, id, 51);
  await page.goto("/");
  const changes = await openSettings(page, "Changes");
  const lines = changes.getByTestId("change");
  const earlier = changes.getByRole("button", { name: "Show earlier", exact: true });
  await expect(lines).toHaveCount(50);

  // The page is held as the change comes, whose own read, sent once the page is shown, reads the
  // list and that page afresh.
  const reading = new RegExp(`/api/contexts/${id}/tools/list_changes$`);
  const held = await holdNext(page, reading);
  await pressEarlier(page, earlier);
  await held.asked();
  await callContextTool(page, id, "record_entry", { words: "Made meanwhile." });
  const changeRead = await holdNext(page, reading);
  await held.release();
  await changeRead.asked();
  await expect(lines).toHaveCount(51);
  await expect(lines.filter({ hasText: "Change 1." })).toBeFocused();
  await changeRead.release();
  await expect(lines).toHaveCount(52);
  await expect(lines.first()).toContainText("Made meanwhile.");
  await expect(lines.filter({ hasText: "Change 1." })).toBeFocused();
});

test("in the Trash, a page that failed leaves the focus on Show earlier, and one that brings nothing puts it on the last Restore shown", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Trash page failed");
  const ids = await tasksDeleted(page, id, 52);
  const live = await holdLiveChanges(page);
  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const items = trash.getByTestId("trash-item");
  const earlier = trash.getByRole("button", { name: "Show earlier", exact: true });
  await expect(items).toHaveCount(50);

  const refused = "The Trash was refused.";
  await routeOnce(page, new RegExp(`/api/contexts/${id}/tools/list_trash$`), (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
  );
  await pressEarlier(page, earlier);
  await expect(trash.getByRole("alert")).toHaveText(refused);
  await expect(earlier).toBeFocused();

  // Restored elsewhere, one item gives its place in the list to another, which no press asked for.
  await callContextTool(page, id, "restore", { id: ids.get("Chore 52.") });
  await expect(items.last()).toContainText("Chore 2.");
  await expect(items).toHaveCount(50);
  await expect(earlier).toBeFocused();

  // The one item left is restored before its page is asked for, its change held from the screen.
  live.hold();
  await callContextTool(page, id, "restore", { id: ids.get("Chore 1.") });
  await page.keyboard.press("Enter");
  await expect(earlier).toHaveCount(0);
  await expect(items).toHaveCount(50);
  const last = items.last().getByRole("button", { name: "Restore", exact: true });
  await expect(last).toBeFocused();
  live.release();
});

for (const section of ["Trash", "Changes"] as const) {
  test(`in ${section}, a press of Show earlier that gave it no focus, as a tap in Safari does not, moves no focus and scrolls nothing`, async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, `${section} unfocused`);
    await (section === "Trash" ? tasksDeleted : changesMade)(page, id, 51);

    await page.goto("/");
    const shown = await openSettings(page, section);
    const rows = shown.getByTestId(section === "Trash" ? "trash-item" : "change");
    const earlier = shown.getByRole("button", { name: "Show earlier", exact: true });
    await expect(rows).toHaveCount(50);
    await earlier.scrollIntoViewIfNeeded();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await drawn(page);
    const before = (await boxOf(rows.nth(49))).y;
    // A click dispatched to it alone gives it no focus, as a tap in Safari gives none.
    await earlier.dispatchEvent("click");
    await expect(rows).toHaveCount(51);
    await drawn(page);
    expect(
      await page.evaluate(() => document.activeElement === document.body),
      "the focus, still on nothing",
    ).toBe(true);
    const moved = Math.abs((await boxOf(rows.nth(49))).y - before);
    expect(moved, "the last row shown before, where it was").toBeLessThanOrEqual(1);
  });
}
