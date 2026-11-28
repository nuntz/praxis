import type { Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  expect,
  lastShown,
  makeContext,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// Attention is what in the current Context is open for the person to act on, derived by rule
// (section 8.3). Each journey makes a Context of its own, so what it counts is its own.

/** A Context of this journey's own, shown on opening, holding these Tasks made by the person. */
async function contextWith(page: Page, testInfo: TestInfo, titles: string[]) {
  const { id } = await makeContext(page, {
    name: `Errands ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "moss",
  });
  await lastShown(page, id);
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: titles.map((title) => ({ title })),
  });
  return { id, tasks: record.tasks as { id: string; title: string }[] };
}

/** Where the count of what is open to act on is shown: a phone's tab, or the column's heading. */
function count(page: Page, testInfo: TestInfo) {
  return onPhone(testInfo)
    ? page.getByRole("navigation", { name: "Columns" }).getByRole("button", { name: /^Attention/ })
    : page.getByRole("region", { name: "Attention", exact: true }).locator(".peer-header");
}

test("the person finishes a Task from Attention, and it leaves Due and the count", async ({
  page,
}, testInfo) => {
  const [overdue, dueToo] = ["Post the parcel", "Pay the plumber"];
  const { id, tasks } = await contextWith(page, testInfo, [overdue, dueToo]);
  for (const task of tasks) {
    await callContextTool(page, id, "set_task_dates", { id: task.id, due_date: "2020-01-06" });
  }

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  await expect(due.getByRole("listitem")).toHaveCount(2);
  // Due's heading carries its count, the one the tab or the top bar's button shows.
  await expect(due.getByRole("heading", { level: 3 })).toHaveText("Due 2");
  const task = due.getByRole("listitem").filter({ hasText: overdue });
  // Its row leads with Overdue on the date, and tells a screen reader every mark.
  const row = task.getByRole("button", { name: overdue, exact: true });
  await expect(row.getByText(/2020, Overdue$/)).toBeVisible();
  await expect(row).toHaveAccessibleDescription(/^Due .+2020, Overdue$/);
  await expect(count(page, testInfo)).toContainText("2 to act on");
  await expect(attention.getByRole("textbox")).toHaveCount(0);

  const finished = page.waitForResponse(/\/tools\/finish_task$/);
  await task.getByRole("checkbox", { name: overdue, exact: true }).check();
  expect((await (await finished).json()).ok).toBe(true);

  await expect(due.getByRole("listitem")).toHaveCount(1);
  await expect(due.getByRole("heading", { level: 3 })).toHaveText("Due 1");
  await expect(due.getByText(overdue)).toHaveCount(0);
  await expect(count(page, testInfo)).toContainText("1 to act on");

  // The Journal shows the Task Finished where it hangs off its Entry.
  const { journal } = await openJournal(page, testInfo);
  await expect(journal.getByRole("checkbox", { name: overdue, exact: true })).toBeChecked();
});

test("opening a Project in Attention shows its page with its Tasks, and one with no open Task is flagged", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Buy the paint", "Sand the door"]);
  const { record: painting } = await callContextTool(page, id, "create_project", {
    name: "Painting",
  });
  await callContextTool(page, id, "create_project", { name: "Roof" });
  for (const task of tasks) {
    await callContextTool(page, id, "move_task", { id: task.id, project_id: painting.id });
  }
  const [, deferred] = tasks;
  await callContextTool(page, id, "set_task_dates", {
    id: deferred?.id,
    defer_date: "2099-03-01",
  });

  await page.goto("/");
  const projects = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("region", { name: "Projects", exact: true });
  // Each Project's row, by name, with its count of actionable Tasks, or its flag.
  const paintingRow = projects.getByRole("button", { name: "Painting", exact: true });
  const roofRow = projects.getByRole("button", { name: "Roof", exact: true });
  await expect(projects.getByRole("listitem")).toHaveText([/^Painting/, /^Roof/]);
  await expect(paintingRow).toContainText("1 actionable");
  await expect(roofRow).toContainText("Needs a next Task");
  await expect(roofRow).toHaveAccessibleDescription(/Needs a next Task or finishing/);

  // Its Tasks, the Deferred one among them, are reached by opening its page.
  await expect(projects.getByText("Sand the door")).toHaveCount(0);
  await paintingRow.click();
  const opened = page.getByRole("dialog", { name: "Painting" });
  const itsTasks = opened.getByRole("list", { name: "Tasks in Painting" });
  await expect(
    itsTasks.getByRole("checkbox", { name: "Buy the paint", exact: true }),
  ).toBeVisible();
  await expect(itsTasks.getByRole("button", { name: "Sand the door", exact: true })).toContainText(
    /Deferred until .+2099/,
  );
  await expect(opened.getByRole("button", { name: /^Finish/ })).toContainText(
    "Drops its 2 open Tasks",
  );
});

/** The day `days` after a day, by the calendar. */
function after(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** A day as the line at the top of Attention says it, in the Device's locale. */
function shortDayOn(page: Page, day: string): Promise<string> {
  return page.evaluate(
    (day) =>
      new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: day.slice(0, 4) === new Date().toISOString().slice(0, 4) ? undefined : "numeric",
        timeZone: "UTC",
      }).format(new Date(`${day}T00:00:00Z`)),
    day,
  );
}

test("the person opens the weeks ahead from Due and sees what is coming, a Recurrence's Occurrences to come among it", async ({
  page,
}, testInfo) => {
  const [weekly, vet] = ["Water the plants", "Book the vet"];
  const { id, tasks } = await contextWith(page, testInfo, [weekly, vet]);
  const [watering, booking] = tasks;
  const { today } = await callContextTool(page, id, "get_settings", {});
  await callContextTool(page, id, "set_task_dates", {
    id: watering?.id,
    due_date: after(today, 2),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });
  await callContextTool(page, id, "set_task_dates", {
    id: booking?.id,
    defer_date: after(today, 5),
  });
  // Due past the 28 days the view covers.
  await callContextTool(page, id, "create_project", { name: "Hedge", due_date: after(today, 29) });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  // Nothing is due, and the weeks ahead still open from the Due section, in Attention itself.
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  const open = due.getByRole("button", { name: "The weeks ahead" });
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(due.getByRole("listitem")).toHaveCount(0);
  await open.click();
  await expect(open).toHaveAttribute("aria-expanded", "true");

  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const items = ahead.getByRole("listitem");
  await expect(items).toHaveText([
    new RegExp(`^${weekly}`),
    new RegExp(`^${vet}.*Deferred until`),
    new RegExp(`^${weekly}.*Not made yet`),
    new RegExp(`^${weekly}.*Not made yet`),
    new RegExp(`^${weekly}.*Not made yet`),
  ]);
  await expect(ahead.getByText("Hedge")).toHaveCount(0);
  // Only what exists is finished from here: an Occurrence to come has no checkbox.
  await expect(ahead.getByRole("checkbox", { name: weekly, exact: true })).toHaveCount(1);

  // Finished with no network, it leaves at once, as it leaves Attention (section 8.8).
  await page.context().setOffline(true);
  await ahead.getByRole("checkbox", { name: weekly, exact: true }).click();
  await expect(items).toHaveText([
    new RegExp(`^${vet}`),
    new RegExp(`^${weekly}.*Not made yet`),
    new RegExp(`^${weekly}.*Not made yet`),
    new RegExp(`^${weekly}.*Not made yet`),
  ]);

  // Said at the top of Attention, as a finish from a row there is.
  const said = attention.getByRole("status").filter({ hasText: weekly });
  await expect(said).toHaveText(`Finished “${weekly}”. Reopen`);

  // Sent, the next Occurrence is made and the weeks ahead follow.
  const finished = page.waitForResponse(/\/tools\/finish_task$/);
  await page.context().setOffline(false);
  expect((await (await finished).json()).ok).toBe(true);
  await expect(said).toHaveText(
    `Finished “${weekly}”. Next due ${await shortDayOn(page, after(today, 9))}.`,
  );
  await expect(items).toHaveText([
    new RegExp(`^${vet}`),
    new RegExp(`^${weekly}`),
    new RegExp(`^${weekly}.*Not made yet`),
    new RegExp(`^${weekly}.*Not made yet`),
  ]);
  await expect(ahead.getByRole("checkbox", { name: weekly, exact: true })).not.toBeChecked();

  await open.click();
  await expect(ahead).toHaveCount(0);
  // Left open, so the accessibility check at the end sees it.
  await open.click();
  await expect(items).toHaveCount(4);
});

test("a Project in the weeks ahead opens its page over Attention, as its row in Attention does, and Back returns to it there", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Trim the hedge"]);
  const { today } = await callContextTool(page, id, "get_settings", {});
  const { record: hedge } = await callContextTool(page, id, "create_project", {
    name: "Hedge",
    due_date: after(today, 3),
  });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: hedge.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const row = ahead.getByRole("button", { name: "Hedge", exact: true });
  await expect(row).toContainText("Project");
  await row.click();

  const opened = attention.getByRole("dialog", { name: "Hedge" });
  await expect(
    opened
      .getByRole("list", { name: "Tasks in Hedge" })
      .getByRole("checkbox", { name: "Trim the hedge", exact: true }),
  ).toBeVisible();
  await opened.getByRole("button", { name: "Back to Attention" }).click();
  await expect(opened).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("on a phone the Attention tab, tapped while it is shown, closes every page over it, the focus on the row the first was opened from", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The tabs are a phone's.");
  const { id, tasks } = await contextWith(page, testInfo, ["Fix the gate"]);
  const { record: garden } = await callContextTool(page, id, "create_project", { name: "Garden" });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: garden.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const tab = page.getByRole("navigation", { name: "Columns" }).getByRole("button", {
    name: /^Attention/,
  });
  const row = attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: "Garden", exact: true });
  await row.click();
  await attention
    .getByRole("dialog", { name: "Garden" })
    .getByRole("button", { name: "Fix the gate", exact: true })
    .click();
  await expect(attention.getByRole("button", { name: "Back to Garden" })).toBeVisible();

  await tab.click();
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();

  // With no page open, a tap leaves Attention as it is, the tab taking the focus.
  await tab.click();
  await expect(tab).toBeFocused();
  await expect(row).toBeVisible();
  await expect(attention.getByRole("dialog")).toHaveCount(0);
});

test("“From its Entry” on a Task's page opens the Entry in the Journal: on a phone its tab is shown, in between Attention's layer closes", async ({
  page,
}, testInfo) => {
  // In between, Attention is a layer over the Journal, opened from the top bar.
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 1024, height: 800 });
  await contextWith(page, testInfo, ["Call the plumber"]);

  await page.goto("/");
  const button = page.getByRole("banner").getByRole("button", { name: /^Attention/ });
  if (!onPhone(testInfo)) await button.click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: "Call the plumber", exact: true })
    .click();
  await attention
    .getByRole("dialog", { name: "Call the plumber" })
    .getByRole("link", { name: "From its Entry" })
    .click();

  const journal = page.getByRole("region", { name: "Journal" });
  await expect(journal).toBeVisible();
  if (onPhone(testInfo)) {
    await expect(
      page.getByRole("navigation", { name: "Columns" }).getByRole("button", { name: /^Journal/ }),
    ).toHaveAttribute("aria-current", "true");
  } else {
    await expect(button).toHaveAttribute("aria-expanded", "false");
  }
  await expect(journal.getByTestId("entry").filter({ hasText: "Errands" })).toBeFocused();
});

/** A write the page sends, once its answer is in: it was accepted. */
async function accepted(page: Page, tool: string, act: () => Promise<void>) {
  const answer = page.waitForResponse(new RegExp(`/tools/${tool}$`));
  await act();
  expect((await (await answer).json()).ok).toBe(true);
}

test("from a Task's page the person renames it, gives it a Recurrence from its Due Date and removes it, delegates it and takes it back", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Water the fern"]);
  const [fern] = tasks;
  const { today } = await callContextTool(page, id, "get_settings", {});
  await callContextTool(page, id, "create_person", { name: "Maya Okafor" });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "Water the fern", exact: true }).click();
  const opened = attention.getByRole("dialog", { name: "Water the fern" });

  // The title is changed where it is shown.
  await accepted(page, "rename_task", async () => {
    await opened.getByRole("textbox", { name: "Title" }).fill("Water the ferns");
    await page.keyboard.press("Enter");
  });
  const renamed = attention.getByRole("dialog", { name: "Water the ferns" });
  await expect(renamed).toBeVisible();

  // A Recurrence counts from a Due Date, so one is asked for first; then the rules it gives.
  await renamed.getByRole("button", { name: /^Recurrence None/ }).click();
  await expect(renamed.getByText("A Recurrence counts from a Due Date")).toBeVisible();
  await accepted(page, "set_task_dates", () =>
    renamed.getByLabel("Due Date", { exact: true }).fill(today),
  );
  const weekly = renamed.getByRole("button", { name: /^Every week on / });
  await accepted(page, "set_recurrence", () => weekly.click());
  await expect(renamed.getByRole("button", { name: /^Recurrence Every week on / })).toBeVisible();
  expect((await callContextTool(page, id, "get_task", { id: fern?.id })).recurrence).toMatchObject({
    kind: "weeks",
    every: 1,
  });

  await renamed.getByRole("button", { name: /^Recurrence Every week/ }).click();
  await expect(renamed.getByRole("button", { name: /^Every week on / })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await accepted(page, "remove_recurrence", () =>
    renamed.getByRole("button", { name: "No Recurrence" }).click(),
  );
  await expect(renamed.getByRole("button", { name: /^Recurrence None/ })).toBeVisible();

  // Delegated to a Person picked by name, then taken back.
  await renamed.getByRole("button", { name: /^Delegated to Nobody/ }).click();
  await renamed.getByRole("combobox", { name: "Find a Person" }).fill("Maya");
  await accepted(page, "delegate_task", () =>
    renamed.getByRole("option", { name: "Maya Okafor" }).click(),
  );
  await expect(renamed.getByRole("button", { name: /^Delegated to Maya Okafor/ })).toBeVisible();
  await expect(renamed.getByText(/^Delegated to Maya Okafor since/)).toBeVisible();

  await renamed.getByRole("button", { name: /^Delegated to Maya Okafor/ }).click();
  await accepted(page, "take_back_task", () =>
    renamed.getByRole("button", { name: "Take back from Maya Okafor" }).click(),
  );
  await expect(renamed.getByRole("button", { name: /^Delegated to Nobody/ })).toBeVisible();

  // Back, the column shows the Task as renamed, and the focus is on its row.
  await page.keyboard.press("Escape");
  await expect(renamed).toHaveCount(0);
  const row = attention.getByRole("button", { name: "Water the ferns", exact: true });
  await expect(row).toBeFocused();

  // Left on its Recurrence page, so the accessibility check sees the rules offered.
  await row.click();
  await renamed.getByRole("button", { name: /^Recurrence None/ }).click();
  await expect(renamed.getByRole("button", { name: "No Recurrence" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a yearly Recurrence whose Task's Due Date has moved is shown as its own, not as the one offered from the new day", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Renew the insurance"]);
  const [renewal] = tasks;
  await callContextTool(page, id, "set_task_dates", { id: renewal?.id, due_date: "2099-01-01" });
  await callContextTool(page, id, "set_recurrence", {
    id: renewal?.id,
    recurrence: { kind: "years", every: 1 },
  });
  // The schedule still counts from the day it was set (section 3.5).
  await callContextTool(page, id, "set_task_dates", { id: renewal?.id, due_date: "2099-02-01" });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "Renew the insurance", exact: true }).click();
  const opened = attention.getByRole("dialog", { name: "Renew the insurance" });
  await opened.getByRole("button", { name: /^Recurrence Every year on / }).click();
  const choices = opened.getByRole("group", { name: "Recurrence" });
  const pressed = choices.getByRole("button", { pressed: true });
  await expect(pressed).toHaveCount(1);
  await expect(pressed).toHaveText(/^Every year on (1 January|January 1)$/);
  await expect(choices.getByRole("button", { name: /February/ })).not.toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a Delegated Task's row names the Person and the day, and its Delegated to page offers to take it back", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Collect the signatures"]);
  const { record: tomas } = await callContextTool(page, id, "create_person", {
    name: "Tomás Ribeiro",
  });
  await callContextTool(page, id, "delegate_task", { id: tasks[0]?.id, person_id: tomas.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const delegated = attention.getByRole("region", { name: "Delegated", exact: true });
  const row = delegated.getByRole("button", { name: "Collect the signatures", exact: true });
  await expect(row).toContainText(/Tomás Ribeiro, \S/);
  await expect(row).toHaveAccessibleDescription(/^Delegated to Tomás Ribeiro since /);

  await row.click();
  const opened = attention.getByRole("dialog", { name: "Collect the signatures" });
  await opened.getByRole("button", { name: /^Delegated to Tomás Ribeiro/ }).click();
  await expect(opened.getByRole("button", { name: "Take back from Tomás Ribeiro" })).toBeVisible();
  // Left on it, so the accessibility check sees its picker of Persons.
  await expect(opened.getByRole("listbox", { name: "Persons" })).toBeVisible();
});

test("with no network a Task's page shows the Task as Attention holds it, and its round control finishes it Unsent", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Buy the brackets"]);
  const { record: shelves } = await callContextTool(page, id, "create_project", {
    name: "Shelves",
  });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: shelves.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "Shelves", exact: true }).click();
  const project = attention.getByRole("dialog", { name: "Shelves" });
  const itsTasks = project.getByRole("list", { name: "Tasks in Shelves" });
  await expect(itsTasks.getByRole("listitem")).toHaveCount(1);

  await page.context().setOffline(true);
  await itsTasks.getByRole("button", { name: "Buy the brackets", exact: true }).click();
  const opened = attention.getByRole("dialog", { name: "Buy the brackets" });
  await expect(opened.getByRole("textbox", { name: "Title" })).toHaveValue("Buy the brackets");
  await expect(opened.getByRole("alert")).toHaveCount(0);
  const control = opened.getByRole("checkbox", { name: "Buy the brackets", exact: true });
  await control.check();
  await expect(control).toBeChecked();
  await expect(opened.getByText("Finished, Unsent")).toBeVisible();

  // Sent once the network is back, as any finish kept Unsent is.
  const finished = page.waitForResponse(/\/tools\/finish_task$/);
  await page.context().setOffline(false);
  expect((await (await finished).json()).ok).toBe(true);
  await expect(opened.getByText("Finished, Unsent")).toHaveCount(0);
  await expect(control).toBeChecked();
});

test("from a Task's page the person sets it waiting and stops it, moves it into a Project and out, and turns it into a Project; a Task left waiting leaves Attention, saying so", async ({
  page,
}, testInfo) => {
  const { id } = await contextWith(page, testInfo, ["Book the venue", "Confirm the headcount"]);
  await callContextTool(page, id, "create_project", { name: "Offsite" });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  await loose.getByRole("button", { name: "Book the venue", exact: true }).click();
  const venue = attention.getByRole("dialog", { name: "Book the venue" });

  // It waits on a Task picked by name, and the wait is stopped from the same line.
  await venue.getByRole("button", { name: /^Waits on Nothing/ }).click();
  await venue
    .getByRole("combobox", { name: "Find a Task or Project to wait on" })
    .fill("headcount");
  await accepted(page, "wait_on", () =>
    venue.getByRole("option", { name: /^Confirm the headcount/ }).click(),
  );
  await expect(
    venue.getByRole("button", { name: /^Waits on Confirm the headcount/ }),
  ).toBeVisible();
  await venue.getByRole("button", { name: /^Waits on Confirm the headcount/ }).click();
  await accepted(page, "stop_waiting", () =>
    venue.getByRole("button", { name: "Stop waiting on Confirm the headcount" }).click(),
  );
  await venue.getByRole("button", { name: /^Back to Book the venue/ }).click();
  await expect(venue.getByRole("button", { name: /^Waits on Nothing/ })).toBeVisible();

  // Into a Project picked by name, and out of it.
  await venue.getByRole("button", { name: /^Project None/ }).click();
  await venue.getByRole("combobox", { name: "Find a Project" }).fill("Offsite");
  await accepted(page, "move_task", () => venue.getByRole("option", { name: "Offsite" }).click());
  await expect(venue.getByRole("button", { name: /^Project Offsite/ })).toBeVisible();
  await venue.getByRole("button", { name: /^Project Offsite/ }).click();
  await accepted(page, "move_task", () =>
    venue.getByRole("button", { name: "Take it out of its Project" }).click(),
  );
  await expect(venue.getByRole("button", { name: /^Project None/ })).toBeVisible();

  // Turned into a Project, its page is the new Project's, the Task its first.
  await accepted(page, "make_project_from_task", () =>
    venue.getByRole("button", { name: /^Turn into a Project/ }).click(),
  );
  await expect(
    venue.getByRole("list", { name: "Tasks in Book the venue" }).getByRole("listitem"),
  ).toHaveText([/^Book the venue/]);
  await page.keyboard.press("Escape");
  const projects = attention.getByRole("region", { name: "Projects", exact: true });
  await expect(projects.getByRole("button", { name: "Book the venue", exact: true })).toBeVisible();

  // Set waiting on that Project, with no Due Date, it leaves Attention, and the column says why.
  await loose.getByRole("button", { name: "Confirm the headcount", exact: true }).click();
  const headcount = attention.getByRole("dialog", { name: "Confirm the headcount" });
  await headcount.getByRole("button", { name: /^Waits on Nothing/ }).click();
  await headcount
    .getByRole("combobox", { name: "Find a Task or Project to wait on" })
    .fill("Book the venue");
  await accepted(page, "wait_on", () =>
    headcount.getByRole("option", { name: /^Book the venue · Project/ }).click(),
  );
  await page.keyboard.press("Escape");
  await expect(headcount).toHaveCount(0);
  await expect(attention.getByRole("status").filter({ hasText: "leaves Attention" })).toHaveText(
    "“Confirm the headcount” waits on “Book the venue”, and leaves Attention until that ends.",
  );
  await expect(attention.getByRole("button", { name: "Confirm the headcount" })).toHaveCount(0);
});

test("from its page a Task is dropped and reopened, and deleted and restored, from the line that says so", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Return the books"]);
  const [books] = tasks;

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = attention.getByRole("button", { name: "Return the books", exact: true });
  const said = attention.getByRole("status").filter({ hasText: "Return the books" });

  await row.click();
  await accepted(page, "drop_task", () => attention.getByRole("button", { name: /^Drop/ }).click());
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(said).toHaveText("Dropped “Return the books”. Reopen");
  await expect(row).toHaveCount(0);
  await accepted(page, "reopen_task", () => said.getByRole("button", { name: "Reopen" }).click());
  await expect(row).toBeVisible();
  // The Reopen is said, and the focus is on the row it brought back.
  await expect(said).toHaveText("Reopened “Return the books”.");
  await expect(row).toBeFocused();

  await row.click();
  await accepted(page, "delete_task", () =>
    attention.getByRole("button", { name: /^Delete/ }).click(),
  );
  await expect(said).toHaveText("“Return the books” is in the Trash. Restore");
  await expect(row).toHaveCount(0);
  await accepted(page, "restore", () => said.getByRole("button", { name: "Restore" }).click());
  await expect(row).toBeVisible();
  expect((await callContextTool(page, id, "get_task", { id: books?.id })).state.is).toBe("open");

  // What it says stays while a row is opened and shut, so its way back can still be taken.
  await row.click();
  await accepted(page, "drop_task", () => attention.getByRole("button", { name: /^Drop/ }).click());
  await expect(said).toHaveText("Dropped “Return the books”. Reopen");
  // Left showing it, so the accessibility check sees the status line and its Reopen.
});

test("from its page a Project is renamed, given a Due Date, finished and reopened, dropped, and deleted and restored", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Buy the seeds"]);
  const { record: garden } = await callContextTool(page, id, "create_project", { name: "Garden" });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: garden.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const projects = attention.getByRole("region", { name: "Projects", exact: true });
  await projects.getByRole("button", { name: "Garden", exact: true }).click();
  const opened = attention.getByRole("dialog", { name: "Garden" });

  await accepted(page, "rename_project", async () => {
    await opened.getByRole("textbox", { name: "Name" }).fill("Garden plan");
    await page.keyboard.press("Enter");
  });
  const plan = attention.getByRole("dialog", { name: "Garden plan" });
  await accepted(page, "set_project_due_date", () =>
    plan.getByLabel("Due Date", { exact: true }).fill("2099-05-01"),
  );
  await expect(plan.getByText(/^Due .+2099$/)).toBeVisible();

  // Finishing it drops its open Task, as it says beside Finish; reopening leaves that Task dropped.
  const row = projects.getByRole("button", { name: "Garden plan", exact: true });
  const said = attention.getByRole("status").filter({ hasText: "Garden plan" });
  await expect(plan.getByRole("button", { name: /^Finish/ })).toContainText(
    "Drops its 1 open Task",
  );
  await accepted(page, "finish_project", () =>
    plan.getByRole("button", { name: /^Finish/ }).click(),
  );
  await expect(said).toHaveText(
    "Finished Garden plan. Its 1 open Task was dropped, and stays dropped if Garden plan is reopened. Reopen",
  );
  await expect(row).toHaveCount(0);
  await accepted(page, "reopen_project", () =>
    said.getByRole("button", { name: "Reopen" }).click(),
  );
  await expect(row).toContainText("Needs a next Task");
  await expect(said).toHaveText("Reopened Garden plan.");

  // Its Task stayed dropped; from the Task's own page it is reopened, and the Project has it again.
  await row.click();
  await plan
    .getByRole("list", { name: "Tasks in Garden plan" })
    .getByRole("button", { name: "Buy the seeds", exact: true })
    .click();
  const seeds = attention.getByRole("dialog", { name: "Buy the seeds" });
  await expect(seeds.getByText("Dropped", { exact: true })).toBeVisible();
  await accepted(page, "reopen_task", () => seeds.getByRole("button", { name: /^Reopen/ }).click());
  await expect(seeds.getByRole("button", { name: /^Drop/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(row).toContainText("1 actionable");

  await row.click();
  await accepted(page, "drop_project", () => plan.getByRole("button", { name: /^Drop/ }).click());
  await expect(said).toHaveText(
    "Dropped Garden plan. Its 1 open Task was dropped, and stays dropped if Garden plan is reopened. Reopen",
  );
  await accepted(page, "reopen_project", () =>
    said.getByRole("button", { name: "Reopen" }).click(),
  );

  await row.click();
  await accepted(page, "delete_project", () =>
    plan.getByRole("button", { name: /^Delete/ }).click(),
  );
  await expect(said).toHaveText(
    "Garden plan is in the Trash. Its Tasks stay, in no Project. Restore",
  );
  await expect(row).toHaveCount(0);
  await accepted(page, "restore", () => said.getByRole("button", { name: "Restore" }).click());
  await expect(row).toBeVisible();
});

test("a Due Date picked on a Task's page opened from its Project's page is the Task's, even with Escape pressed at once", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Prime the walls"]);
  const { record: hall } = await callContextTool(page, id, "create_project", { name: "Hall" });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: hall.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "Hall", exact: true }).click();
  const project = attention.getByRole("dialog", { name: "Hall" });
  await project
    .getByRole("list", { name: "Tasks in Hall" })
    .getByRole("button", { name: "Prime the walls", exact: true })
    .click();
  const opened = attention.getByRole("dialog", { name: "Prime the walls" });

  // Picked, then Escape before it settles: the Project's page is shown when the day is sent.
  await opened.getByLabel("Due Date", { exact: true }).fill("2099-04-07");
  await page.keyboard.press("Escape");
  await expect(project).toBeVisible();

  // Read afresh, the Task has the day and its Project none.
  await expect
    .poll(async () => (await callContextTool(page, id, "get_task", { id: tasks[0]?.id })).due_date)
    .toBe("2099-04-07");
  expect(await callContextTool(page, id, "get_project", { id: hall.id })).toHaveProperty(
    "due_date",
    null,
  );
});

test("with nothing due, Due says so under its heading, and with nothing at all only that nothing is open is said", async ({
  page,
}, testInfo) => {
  const title = "Mend the fence";
  await contextWith(page, testInfo, [title]);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  await expect(attention.getByRole("region", { name: "Loose", exact: true })).toBeVisible();
  await expect(due.getByRole("heading", { level: 3 })).toHaveText("Due");
  await expect(due.getByText("Nothing due today.", { exact: true })).toBeVisible();
  await expect(attention.getByText("Nothing is open to act on.")).toHaveCount(0);

  await accepted(page, "finish_task", () =>
    attention.getByRole("checkbox", { name: title, exact: true }).check(),
  );
  await expect(attention.getByText("Nothing is open to act on.", { exact: true })).toBeVisible();
  await expect(attention.getByText("Nothing due today.")).toHaveCount(0);
});

test("a Task finished from its row is said with Reopen, which has the focus, and Reopen puts the row back where it was", async ({
  page,
}, testInfo) => {
  const titles = ["Wash the car", "Fix the gate", "Mow the lawn"];
  await contextWith(page, testInfo, titles);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const rows = loose.getByRole("listitem");
  await expect(rows).toHaveText(titles.map((title) => new RegExp(`^${title}`)));

  await accepted(page, "finish_task", () =>
    loose.getByRole("checkbox", { name: "Fix the gate", exact: true }).check(),
  );
  const said = attention.getByRole("status").filter({ hasText: "Fix the gate" });
  await expect(said).toHaveText("Finished “Fix the gate”. Reopen");
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  await expect(rows).toHaveText([/^Wash the car/, /^Mow the lawn/]);

  await accepted(page, "reopen_task", () => page.keyboard.press("Enter"));
  await expect(rows).toHaveText(titles.map((title) => new RegExp(`^${title}`)));
  await expect(said).toHaveText("Reopened “Fix the gate”.");
  await expect(loose.getByRole("button", { name: "Fix the gate", exact: true })).toBeFocused();
});

test("a row finished with Attention scrolled leaves it where it was, the line at its top in view with Reopen focused, and Reopen is said there", async ({
  page,
}, testInfo) => {
  const titles = Array.from({ length: 30 }, (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`);
  await contextWith(page, testInfo, titles);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const scroller = attention.locator(".attention-body");
  // The column's one status line is its first, there and empty before anything is said.
  const said = attention.getByRole("status").first();
  await expect(said).toHaveText("");
  await expect(loose.getByRole("listitem")).toHaveCount(titles.length);

  // Scrolled down to an errand, the one above it is where the eye is.
  const errand = loose.getByRole("checkbox", { name: "Errand 20", exact: true });
  const above = loose.getByRole("button", { name: "Errand 19", exact: true });
  await errand.scrollIntoViewIfNeeded();
  const scrolled = await scroller.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  const aboveAt = (await boxOf(above)).y;

  await accepted(page, "finish_task", () => errand.check());
  await expect(said).toHaveText("Finished “Errand 20”. Reopen");
  const reopen = said.getByRole("button", { name: "Reopen" });
  await expect(reopen).toBeFocused();
  // Nothing scrolled and nothing moved: the line was there all along, over the list it scrolls.
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(scrolled);
  expect((await boxOf(above)).y).toBe(aboveAt);
  await expect(said).toBeInViewport();
  const line = await boxOf(said);
  expect(line.y + line.height).toBeCloseTo((await boxOf(scroller)).y, 0);
  // Reopen is a 40px target with a mouse, 44px under a finger.
  expect((await boxOf(reopen)).height).toBeGreaterThanOrEqual(onPhone(testInfo) ? 44 : 40);

  await accepted(page, "reopen_task", () => page.keyboard.press("Enter"));
  await expect(said).toHaveText("Reopened “Errand 20”.");
  await expect(loose.getByRole("button", { name: "Errand 20", exact: true })).toBeFocused();
  expect((await boxOf(above)).y).toBe(aboveAt);
});

test("a finish still Unsent is undone by Reopen with nothing sent, and a recurring Task's finish, once in, is said with its next Due Date and no Reopen", async ({
  page,
}, testInfo) => {
  const [plants, cat] = ["Water the plants", "Feed the cat"];
  const { id, tasks } = await contextWith(page, testInfo, [plants, cat]);
  const [watering] = tasks;
  const { today } = await callContextTool(page, id, "get_settings", {});
  await callContextTool(page, id, "set_task_dates", { id: watering?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("button", { name: cat, exact: true })).toBeVisible();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (/\/tools\/finish_task$/.test(request.url())) sent.push(request.postDataJSON().id);
  });

  // Finished with no network, it is said with Reopen, which undoes it on the Device.
  await page.context().setOffline(true);
  await attention.getByRole("checkbox", { name: cat, exact: true }).click();
  const catSaid = attention.getByRole("status").filter({ hasText: cat });
  await expect(catSaid).toHaveText(`Finished “${cat}”. Reopen`);
  await expect(page.getByRole("status").filter({ hasText: /^1 Unsent/ })).toBeVisible();
  await expect(catSaid.getByRole("button", { name: "Reopen" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(attention.getByRole("button", { name: cat, exact: true })).toBeFocused();
  await expect(catSaid).toHaveText(`Reopened “${cat}”.`);
  await expect(page.getByRole("status").filter({ hasText: /Unsent/ })).toHaveCount(0);

  // A recurring Task finished Unsent is offered Reopen until its finish is in.
  await attention.getByRole("checkbox", { name: plants, exact: true }).click();
  const plantsSaid = attention.getByRole("status").filter({ hasText: plants });
  await expect(plantsSaid).toHaveText(`Finished “${plants}”. Reopen`);

  const answered = page.waitForResponse(/\/tools\/finish_task$/);
  await page.context().setOffline(false);
  expect((await (await answered).json()).ok).toBe(true);
  const next = await shortDayOn(page, after(today, 7));
  await expect(plantsSaid).toHaveText(`Finished “${plants}”. Next due ${next}.`);
  await expect(plantsSaid.getByRole("button")).toHaveCount(0);
  await expect(plantsSaid).toBeFocused();
  expect(sent).toEqual([watering?.id]);

  // Its next Occurrence, not due, is Loose once read; finished with the network, it is said the
  // same at once, the focus on the line.
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  await accepted(page, "finish_task", () =>
    loose.getByRole("checkbox", { name: plants, exact: true }).check(),
  );
  await expect(plantsSaid).toHaveText(
    `Finished “${plants}”. Next due ${await shortDayOn(page, after(today, 14))}.`,
  );
  await expect(plantsSaid).toBeFocused();
});

test("a change made elsewhere leaves the focus on the row it was on, once Attention has read it", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Book the dentist", "Return the drill"]);
  const [, drill] = tasks;

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const dentist = attention.getByRole("button", { name: "Book the dentist", exact: true });
  await dentist.focus();
  await expect(dentist).toBeFocused();

  await callContextTool(page, id, "rename_task", { id: drill?.id, title: "Return the ladder" });
  await expect(
    attention.getByRole("button", { name: "Return the ladder", exact: true }),
  ).toBeVisible();
  await expect(dentist).toBeFocused();
});

test("a change made elsewhere that takes away the focused row puts the focus on the next row, else the one before, else Attention's heading, and says nothing", async ({
  page,
}, testInfo) => {
  const titles = ["Wash the car", "Fix the gate", "Mow the lawn"];
  const { id, tasks } = await contextWith(page, testInfo, titles);
  const [car, gate, lawn] = tasks;

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const rows = loose.getByRole("listitem");
  await expect(rows).toHaveText(titles.map((title) => new RegExp(`^${title}`)));
  // A row's open button, named by its title until #239 names it "Open “<title>”".
  const open = (title: string) => attention.getByRole("button", { name: title, exact: true });
  // Nothing is said for it, since the change was not the person's.
  const said = attention.getByRole("status").filter({ hasText: /\S/ });

  await open("Fix the gate").focus();
  await callContextTool(page, id, "finish_task", { id: gate?.id });
  await expect(rows).toHaveText([/^Wash the car/, /^Mow the lawn/]);
  await expect(open("Mow the lawn")).toBeFocused();
  await expect(said).toHaveCount(0);

  // The last row has no next one: the one before it takes the focus.
  await callContextTool(page, id, "drop_task", { id: lawn?.id });
  await expect(rows).toHaveText([/^Wash the car/]);
  await expect(open("Wash the car")).toBeFocused();
  await expect(said).toHaveCount(0);

  // With no row left, Attention's heading has it.
  await callContextTool(page, id, "finish_task", { id: car?.id });
  await expect(attention.getByText("Nothing is open to act on.", { exact: true })).toBeVisible();
  await expect(attention.getByRole("heading", { name: "Attention", level: 2 })).toBeFocused();
  await expect(said).toHaveCount(0);
});

test("a change made elsewhere that moves the focused row to another section leaves the focus on it", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Book the dentist", "Return the drill"]);
  const [dentist] = tasks;
  const { today } = await callContextTool(page, id, "get_settings", {});

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  const row = attention.getByRole("button", { name: "Book the dentist", exact: true });
  await row.focus();

  await callContextTool(page, id, "set_task_dates", { id: dentist?.id, due_date: today });
  await expect(due.getByRole("button", { name: "Book the dentist", exact: true })).toBeVisible();
  await expect(row).toBeFocused();
});

/**
 * Hold the answer to the finish of one Task, so a journey changes what the screen shows while it is
 * out; every other finish is answered as ever.
 */
async function holdFinishOf(page: Page, task: string | undefined) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(/\/tools\/finish_task$/, async (route) => {
    if (route.request().postDataJSON().id !== task) return route.fallback();
    asked();
    const answer = await route.fetch();
    await released;
    await route.fulfill({ response: answer });
  });
  return {
    asked: () => wasAsked,
    /** Let the answer through, and wait until the screen has it. */
    async release() {
      const answered = page.waitForResponse(/\/tools\/finish_task$/);
      release();
      expect((await (await answered).json()).ok).toBe(true);
    },
  };
}

test("a recurring Task's finish coming in leaves the line to a change said since, and Reopen on a finish on its way says to wait for it", async ({
  page,
}, testInfo) => {
  const [plants, cat, letter] = ["Water the plants", "Feed the cat", "Post the letter"];
  const { id, tasks } = await contextWith(page, testInfo, [plants, cat, letter]);
  const [watering, , posting] = tasks;
  const { today } = await callContextTool(page, id, "get_settings", {});
  await callContextTool(page, id, "set_task_dates", { id: watering?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("button", { name: cat, exact: true })).toBeVisible();
  // The column's said line, its first status.
  const said = attention.getByRole("status").first();

  // Finished Unsent, its finish held on the way once the network is back.
  await page.context().setOffline(true);
  await attention.getByRole("checkbox", { name: plants, exact: true }).click();
  await expect(said).toHaveText(`Finished “${plants}”. Reopen`);
  const watered = await holdFinishOf(page, watering?.id);
  await page.context().setOffline(false);
  await watered.asked();

  // A change said meanwhile keeps the line once that finish comes in.
  await attention.getByRole("button", { name: cat, exact: true }).click();
  await accepted(page, "drop_task", () => attention.getByRole("button", { name: /^Drop/ }).click());
  await expect(said).toHaveText(`Dropped “${cat}”. Reopen`);
  await watered.release();
  await expect(attention.getByRole("button", { name: plants, exact: true })).toBeVisible();
  await expect(said).toHaveText(`Dropped “${cat}”. Reopen`);

  // Reopen while a finish is on its way says to wait, and undoes nothing.
  await page.context().setOffline(true);
  await attention.getByRole("checkbox", { name: letter, exact: true }).click();
  await expect(said).toHaveText(`Finished “${letter}”. Reopen`);
  const posted = await holdFinishOf(page, posting?.id);
  await page.context().setOffline(false);
  await posted.asked();
  await said.getByRole("button", { name: "Reopen" }).click();
  await expect(attention.getByRole("alert")).toHaveText(
    "Its finish is on its way to Praxis: Reopen it once it is in.",
  );
  await posted.release();
  expect((await callContextTool(page, id, "get_task", { id: posting?.id })).state.is).toBe(
    "finished",
  );
  await expect(said).toHaveText(`Finished “${letter}”. Reopen`);

  // Once it is in, Reopen reopens it on the server, and the focus is on its row again.
  await accepted(page, "reopen_task", () => said.getByRole("button", { name: "Reopen" }).click());
  await expect(attention.getByRole("button", { name: letter, exact: true })).toBeFocused();
});
