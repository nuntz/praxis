import type { Locator, Page } from "@playwright/test";
import {
  accepted,
  boxOf,
  callContextTool,
  contextWith,
  dayAfter,
  expect,
  holdCall,
  markDay,
  opensPage,
  routeOnce,
  sentTo,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";

// Where Attention says a change refused and a read that failed (section 8.3): a refusal on the said
// line at the column's top, which takes no room, so the row just pressed stays where it was; a read
// that failed in the list's flow, in the view's words, with Try again.

// Each journey's routes stand in for the server's answers, which a service worker claiming the
// page mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

const refused = "Not finished, for this journey.";

/** Refuse the next finish the screen sends, as Praxis would one it cannot make. */
function refuseNextFinish(page: Page) {
  return routeOnce(page, /\/tools\/finish_task$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
  );
}

/** Where each of these rows is drawn, from the top of the page. */
function rowsAt(rows: Locator[]): Promise<number[]> {
  return Promise.all(rows.map(async (row) => Math.round((await boxOf(row)).y)));
}

test("a finish refused from a row is said on the said line in place of what it said, with Try again, and no row moves", async ({
  page,
}) => {
  const titles = ["Sweep the porch", "Oil the hinge", "Fix the shelf", "Wash the car", "Post it"];
  const [sweep, hinge, shelf, car, post] = titles as [string, string, string, string, string];
  const { id, tasks } = await contextWith(page, test.info(), titles);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const said = attention.getByRole("status").first();
  const round = (title: string) => loose.getByRole("checkbox", { name: title, exact: true });
  const row = (title: string) =>
    loose
      .getByRole("listitem")
      .filter({ has: page.getByRole("checkbox", { name: title, exact: true }) });

  // A finish said first, with its Reopen.
  await accepted(page, "finish_task", () => round(sweep).click());
  await expect(said).toHaveText(`Finished “${sweep}”. Reopen`);
  await expect(round(sweep)).toHaveCount(0);

  // The row pressed and those under it stay where they were as the refusal is said.
  const under = [shelf, car, post].map(row);
  const before = await rowsAt(under);
  await refuseNextFinish(page);
  await round(shelf).click();
  await expect(attention.getByText(refused)).toBeVisible();
  expect(await rowsAt(under)).toEqual(before);
  await expect(said).toHaveText(`${refused} Try again`);
  await expect(attention.getByRole("alert")).toHaveCount(0);
  await expect(round(shelf)).not.toBeChecked();
  await expect(round(shelf)).toBeFocused();

  // A read landing, as a change made elsewhere brings, leaves it said.
  await callContextTool(page, id, "rename_task", { id: tasks[1]?.id, title: `${hinge}, again` });
  await expect(loose.getByRole("checkbox", { name: `${hinge}, again`, exact: true })).toBeVisible();
  await expect(said).toHaveText(`${refused} Try again`);

  // Try again sends the finish again: once in, the line says it, with its Reopen focused.
  await accepted(page, "finish_task", () =>
    said.getByRole("button", { name: "Try again" }).click(),
  );
  await expect(said).toHaveText(`Finished “${shelf}”. Reopen`);
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  await expect(round(shelf)).toHaveCount(0);

  // Refused again, it goes at the person's next change from the column, one that says nothing.
  await refuseNextFinish(page);
  await round(car).click();
  await expect(said).toHaveText(`${refused} Try again`);
  await loose.getByRole("button", { name: opensPage(post) }).click();
  const posting = attention.getByRole("dialog", { name: post });
  const title = posting.getByRole("textbox", { name: "Title" });
  await title.fill("Post the letter");
  await accepted(page, "rename_task", () => title.press("Enter"));
  await expect(said).toHaveText("");
  await expect(attention.getByRole("button", { name: /Try again/ })).toHaveCount(0);
});

test("Try again on a finish refused sends nothing while a finish of the same Task from the Journal is on its way, and says so", async ({
  page,
}, testInfo) => {
  await contextWith(page, testInfo, ["Sweep the porch"]);
  await page.goto("/");
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const said = attention.getByRole("status").first();
  const row = attention.getByRole("checkbox", { name: "Sweep the porch", exact: true });
  await refuseNextFinish(page);
  await row.click();
  await expect(said).toHaveText(`${refused} Try again`);

  const finish = await holdCall(page, /\/tools\/finish_task$/);
  const sent = sentTo(page, "finish_task");
  await showTab(page, testInfo, "Journal");
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  await journal.getByRole("checkbox", { name: "Sweep the porch", exact: true }).click();
  await finish.asked();
  await showTab(page, testInfo, "Attention");
  await said.getByRole("button", { name: "Try again" }).click();
  await expect(said).toHaveText(
    "Another change to this Task is on its way to Praxis: try again once it is in. Try again",
  );
  await expect(row).toBeChecked();
  finish.letGo();
  await expect(row).toHaveCount(0);
  expect(sent, "the finishes sent").toHaveLength(1);
});

test("Try again on a finish refused keeps a finish of the same Task made since from the Journal and kept Unsent", async ({
  page,
}, testInfo) => {
  await contextWith(page, testInfo, ["Sweep the porch"]);
  await page.goto("/");
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const said = attention.getByRole("status").first();
  await refuseNextFinish(page);
  await attention.getByRole("checkbox", { name: "Sweep the porch", exact: true }).click();
  await expect(said).toHaveText(`${refused} Try again`);

  await page.context().setOffline(true);
  await showTab(page, testInfo, "Journal");
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  const unsent = journal.getByText("Finished, Unsent", { exact: true });
  await journal.getByRole("checkbox", { name: "Sweep the porch", exact: true }).click();
  await expect(unsent).toBeVisible();
  await showTab(page, testInfo, "Attention");
  await said.getByRole("button", { name: "Try again" }).click();
  await expect(said).toHaveText("");
  await showTab(page, testInfo, "Journal");
  await expect(unsent).toBeVisible();
});

test("a finish refused from the weeks ahead is said on the said line, with Try again, and no row moves", async ({
  page,
}) => {
  const titles = ["Errand 1", "Errand 2", "Errand 3", "Errand 4"];
  const { id, tasks } = await contextWith(page, test.info(), titles);
  const today = await todayOf(page, id);
  for (const [at, task] of tasks.entries()) {
    await callContextTool(page, id, "set_task_dates", {
      id: task.id,
      defer_date: dayAfter(today, at + 2),
    });
  }
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const said = attention.getByRole("status").first();
  const round = (title: string) => ahead.getByRole("checkbox", { name: title, exact: true });
  const row = (title: string) =>
    ahead
      .getByRole("listitem")
      .filter({ has: page.getByRole("checkbox", { name: title, exact: true }) });
  await expect(ahead.getByRole("listitem")).toHaveCount(titles.length);

  const under = ["Errand 2", "Errand 3", "Errand 4"].map(row);
  const before = await rowsAt(under);
  await refuseNextFinish(page);
  await round("Errand 2").click();
  await expect(attention.getByText(refused)).toBeVisible();
  expect(await rowsAt(under)).toEqual(before);
  await expect(said).toHaveText(`${refused} Try again`);
  await expect(attention.getByRole("alert")).toHaveCount(0);
  await expect(round("Errand 2")).toBeFocused();

  // A read of the weeks ahead landing leaves it said.
  const aheadRead = page.waitForResponse(/\/tools\/view_ahead$/);
  await callContextTool(page, id, "rename_task", { id: tasks[3]?.id, title: "Errand 4, late" });
  await aheadRead;
  await expect(round("Errand 4, late")).toBeVisible();
  await expect(said).toHaveText(`${refused} Try again`);

  await accepted(page, "finish_task", () =>
    said.getByRole("button", { name: "Try again" }).click(),
  );
  await expect(said).toHaveText("Finished “Errand 2”. Reopen");
  await expect(round("Errand 2")).toHaveCount(0);
});

/**
 * Hold the next call of this tool until `release`, then refuse it; the calls after it go through.
 * `asked` is settled once it is held.
 */
function holdThenRefuse(page: Page, tool: string) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held!: () => void;
  const asked = new Promise<void>((resolve) => {
    held = resolve;
  });
  let first = true;
  const routed = page.route(new RegExp(`/tools/${tool}$`), async (route) => {
    if (!first) return route.fallback();
    first = false;
    held();
    await released;
    await route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } });
  });
  return { routed, asked, release };
}

test("a refusal that comes back after another change was said leaves that change said, with its Reopen", async ({
  page,
}) => {
  const titles = ["Sweep the porch", "Oil the hinge", "Fix the shelf"];
  const [sweep, hinge, shelf] = titles as [string, string, string];
  await contextWith(page, test.info(), titles);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const said = attention.getByRole("status").first();
  const round = (title: string) => loose.getByRole("checkbox", { name: title, exact: true });
  await expect(loose.getByRole("listitem")).toHaveCount(3);

  // A finish from a row, its answer slow, and another finished meanwhile.
  const slowFinish = holdThenRefuse(page, "finish_task");
  await slowFinish.routed;
  await round(sweep).click();
  await slowFinish.asked;
  await accepted(page, "finish_task", () => round(hinge).click());
  await expect(said).toHaveText(`Finished “${hinge}”. Reopen`);
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  const refusedLate = page.waitForResponse(/\/tools\/finish_task$/);
  slowFinish.release();
  await refusedLate;
  await expect(round(sweep)).not.toBeChecked();
  await expect(said).toHaveText(`Finished “${hinge}”. Reopen`);
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  await page.unroute(/\/tools\/finish_task$/);

  // A Reopen from the line, its answer slow, and another finished meanwhile.
  const slowReopen = holdThenRefuse(page, "reopen_task");
  await slowReopen.routed;
  await said.getByRole("button", { name: "Reopen" }).click();
  await slowReopen.asked;
  await accepted(page, "finish_task", () => round(shelf).click());
  await expect(said).toHaveText(`Finished “${shelf}”. Reopen`);
  const reopenRefused = page.waitForResponse(/\/tools\/reopen_task$/);
  slowReopen.release();
  await reopenRefused;
  await expect(said).toHaveText(`Finished “${shelf}”. Reopen`);
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
});

test("Try again pressed twice while its finish is on its way sends it once", async ({ page }) => {
  const titles = ["Sweep the porch", "Oil the hinge"];
  await contextWith(page, test.info(), titles);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const said = attention.getByRole("status").first();
  const sweep = attention.getByRole("checkbox", { name: "Sweep the porch", exact: true });
  await refuseNextFinish(page);
  await sweep.click();
  await expect(said).toHaveText(`${refused} Try again`);

  // The finish sent again is held until both presses are made.
  let sent = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/tools\/finish_task$/, async (route) => {
    sent += 1;
    const answer = await route.fetch();
    await released;
    await route.fulfill({ response: answer });
  });
  const again = said.getByRole("button", { name: "Try again" });
  await again.click();
  await expect.poll(() => sent).toBe(1);
  await again.click();
  release();
  await expect(said).toHaveText("Finished “Sweep the porch”. Reopen");
  expect(sent).toBe(1);
});

test("a read of Attention that fails, its Try again focused, hands the focus to the list once any read is shown", async ({
  page,
}) => {
  const { id, tasks } = await contextWith(page, test.info(), ["Sweep the porch", "Oil the hinge"]);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  await expect(loose.getByRole("listitem")).toHaveCount(2);
  const reads = /\/tools\/view_attention$/;
  await page.route(reads, (route) => route.fulfill({ status: 500, body: "" }));
  const failed = page.waitForResponse(reads);
  await callContextTool(page, id, "rename_task", { id: tasks[0]?.id, title: "Sweep the yard" });
  await failed;
  const alert = attention.getByRole("alert");
  await alert.getByRole("button", { name: "Try again" }).focus();

  // A read the live channel sends, not the Try again's, is shown.
  await page.unroute(reads);
  await callContextTool(page, id, "rename_task", { id: tasks[1]?.id, title: "Oil the lock" });
  await expect(loose.getByRole("checkbox", { name: "Oil the lock", exact: true })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(attention.locator(".attention-list")).toBeFocused();
});

test("a read of Attention that fails says so in its words, with Try again, the last read's rows under it", async ({
  page,
}) => {
  const titles = ["Sweep the porch", "Oil the hinge"];
  const { id, tasks } = await contextWith(page, test.info(), titles);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const said = attention.getByRole("status").first();
  await expect(loose.getByRole("listitem")).toHaveCount(2);

  // A finish said on the line, which a read failing never takes away.
  await accepted(page, "finish_task", () =>
    loose.getByRole("checkbox", { name: "Sweep the porch", exact: true }).click(),
  );
  await expect(said).toHaveText("Finished “Sweep the porch”. Reopen");
  await expect(loose.getByRole("listitem")).toHaveCount(1);

  // Praxis answers with no tool's answer, as a server error.
  const reads = /\/tools\/view_attention$/;
  await page.route(reads, (route) => route.fulfill({ status: 500, body: "" }));
  const failed = page.waitForResponse(reads);
  await callContextTool(page, id, "rename_task", { id: tasks[1]?.id, title: "Oil the lock" });
  await failed;
  const alert = attention.getByRole("alert");
  await expect(alert).toHaveText("Attention could not be read. Try again");
  await expect(attention).not.toContainText("Praxis answered");
  await expect(loose.getByRole("checkbox", { name: "Oil the hinge", exact: true })).toBeVisible();
  await expect(said).toHaveText("Finished “Sweep the porch”. Reopen");

  // Try again reads again: failing still, it says so again, its words drawn afresh so they are
  // heard again, the focus kept on Try again; shown, the line goes.
  const words = await alert.locator("span").elementHandle();
  const again = page.waitForResponse(reads);
  await alert.getByRole("button", { name: "Try again" }).click();
  await again;
  await expect(alert).toHaveText("Attention could not be read. Try again");
  await expect.poll(() => words?.evaluate((element) => element.isConnected)).toBe(false);
  await expect(alert.getByRole("button", { name: "Try again" })).toBeFocused();
  await page.unroute(reads);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(loose.getByRole("checkbox", { name: "Oil the lock", exact: true })).toBeVisible();
  await expect(said).toHaveText("Finished “Sweep the porch”. Reopen");
  await expect(attention.locator(".attention-list")).toBeFocused();
});

test("a read of the weeks ahead that fails says so in their words, with Try again, the last read's rows under it", async ({
  page,
}) => {
  const { id, tasks } = await contextWith(page, test.info(), ["Errand 1"]);
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    defer_date: dayAfter(today, 2),
  });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  await expect(ahead.getByRole("listitem")).toHaveCount(1);

  // The tool answers with a failure of its own.
  const reads = /\/tools\/view_ahead$/;
  await page.route(reads, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "internal", message: "Inside words." } } }),
  );
  const failed = page.waitForResponse(reads);
  await callContextTool(page, id, "rename_task", { id: tasks[0]?.id, title: "Errand 1, late" });
  await failed;
  const alert = ahead.getByRole("alert");
  await expect(alert).toHaveText("The weeks ahead could not be read. Try again");
  await expect(ahead.getByRole("checkbox", { name: "Errand 1", exact: true })).toBeVisible();

  await page.unroute(reads);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(alert).toHaveCount(0);
  await expect(ahead.getByRole("checkbox", { name: "Errand 1, late", exact: true })).toBeVisible();
});

test("a Reopen refused while a recurring finish is on its way says its next Occurrence once the finish is in, with no Try again to reopen it", async ({
  page,
}) => {
  const plants = "Water the plants";
  const { id, tasks } = await contextWith(page, test.info(), [plants, "Feed the cat"]);
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: tasks[0]?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: tasks[0]?.id,
    recurrence: { kind: "days", every: 7 },
  });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const said = attention.getByRole("status").first();
  await expect(attention.getByRole("button", { name: opensPage("Feed the cat") })).toBeVisible();

  // Finished Unsent, its finish held on the way once the network is back.
  await page.context().setOffline(true);
  await attention.getByRole("checkbox", { name: plants, exact: true }).click();
  await expect(said).toHaveText(`Finished “${plants}”. Reopen`);
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(/\/tools\/finish_task$/, async (route) => {
    asked();
    const answer = await route.fetch();
    await released;
    await route.fulfill({ response: answer });
  });
  await page.context().setOffline(false);
  await wasAsked;

  await said.getByRole("button", { name: "Reopen" }).click();
  await expect(said).toHaveText(
    "Its finish is on its way to Praxis: Reopen it once it is in. Try again",
  );
  const answered = page.waitForResponse(/\/tools\/finish_task$/);
  release();
  await answered;
  await expect(said).toHaveText(
    `Finished “${plants}”. Next due ${markDay(dayAfter(today, 7), today)}.`,
  );
  await expect(said.getByRole("button")).toHaveCount(0);
});
