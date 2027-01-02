import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  accepted,
  atTextSize,
  attentionLanding,
  boxOf,
  callContextTool,
  clearOfSaidLine,
  contextOfOwn,
  contextWith,
  dayAfter,
  drawnAsFold,
  drawnAt,
  endsItsLine,
  expect,
  firstSectionAt,
  holdAnswers,
  holdLiveChanges,
  MONTHS,
  markDay,
  onPhone,
  openJournal,
  opensPage,
  routeOnce,
  settled,
  showTab,
  test,
  todayOf,
  twoFrames,
} from "./fixtures.ts";

// Attention is what in the current Context is open for the person to act on, derived by rule
// (section 8.3). Each journey makes a Context of its own, so what it counts is its own.

/** Where the count of what is open to act on is shown: a phone's tab, or the column's heading. */
function count(page: Page, testInfo: TestInfo) {
  return onPhone(testInfo)
    ? page.getByRole("navigation", { name: "Tabs" }).getByRole("button", { name: /^Attention/ })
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
  // Its row leads with Overdue on the date, which its name says, and its description every other
  // mark: it has none.
  const row = task.getByRole("button", { name: opensPage(overdue) });
  await expect(row.getByText(/2020, Overdue$/)).toBeVisible();
  await expect(row).toHaveAccessibleName(`Open “${overdue}”, 6 Jan 2020, Overdue`);
  await expect(row).toHaveAccessibleDescription("");
  await expect(count(page, testInfo)).toContainText("2 to act on");
  await expect(attention.getByRole("textbox")).toHaveCount(0);

  const finished = page.waitForResponse(/\/tools\/finish_task$/);
  await task.getByRole("checkbox", { name: overdue, exact: true }).click();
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
  const { id, tasks } = await contextWith(page, testInfo, [
    "Buy the paint",
    "Sand the door",
    "Clear the gutters",
  ]);
  const { record: painting } = await callContextTool(page, id, "create_project", {
    name: "Painting",
  });
  await callContextTool(page, id, "create_project", { name: "Roof" });
  const [buying, deferred, clearing] = tasks;
  for (const task of [buying, deferred]) {
    await callContextTool(page, id, "move_task", { id: task?.id, project_id: painting.id });
  }
  // A Project with an open Task, due today: its row says Due today, and its description its count.
  const { record: gutters } = await callContextTool(page, id, "create_project", {
    name: "Gutters",
  });
  await callContextTool(page, id, "move_task", { id: clearing?.id, project_id: gutters.id });
  await callContextTool(page, id, "set_project_due_date", {
    id: gutters.id,
    due_date: await todayOf(page, id),
  });
  // A Project with no open Task, Overdue: listed in Due too, where its row leads with its date.
  await callContextTool(page, id, "create_project", { name: "Attic", due_date: "2020-01-06" });
  await callContextTool(page, id, "set_task_dates", {
    id: deferred?.id,
    defer_date: "2099-03-01",
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const projects = attention.getByRole("region", { name: "Projects", exact: true });
  // Each Project's row, by name, with its count of actionable Tasks, or its flag.
  const paintingRow = projects.getByRole("button", { name: opensPage("Painting") });
  const roofRow = projects.getByRole("button", { name: opensPage("Roof") });
  const guttersRow = projects.getByRole("button", { name: opensPage("Gutters") });
  await expect(projects.getByRole("listitem")).toHaveText([
    /^Attic/,
    /^Gutters/,
    /^Painting/,
    /^Roof/,
  ]);
  await expect(paintingRow).toContainText("1 actionable");
  await expect(guttersRow).toContainText("Due today");
  await expect(guttersRow).toHaveAccessibleDescription("Project, 1 actionable");
  await expect(roofRow).toContainText("Needs a next Task");
  // The flag says none of its Tasks is actionable, so its count is not said beside it.
  await expect(roofRow).toHaveAccessibleDescription("Project, Needs a next Task or finishing");

  // In Due each leads with its Due Date, and is described as in the Projects section: the flag
  // said, with no count beside it, and one with an open Task as a Project alone.
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  const atticDue = due.getByRole("button", { name: opensPage("Attic") });
  const guttersDue = due.getByRole("button", { name: opensPage("Gutters") });
  await expect(due.getByRole("listitem")).toHaveText([/^Attic/, /^Gutters/]);
  await expect(atticDue).toContainText(/2020, Overdue$/);
  await expect(atticDue).toHaveAccessibleDescription("Project, Needs a next Task or finishing");
  await expect(guttersDue).toContainText(/Due today$/);
  await expect(guttersDue).toHaveAccessibleDescription("Project");

  // Its Tasks, the Deferred one among them, are reached by opening its page.
  await expect(projects.getByText("Sand the door")).toHaveCount(0);
  await paintingRow.click();
  const opened = page.getByRole("dialog", { name: "Painting" });
  const itsTasks = opened.getByRole("list", { name: "Tasks in Painting" });
  await expect(
    itsTasks.getByRole("checkbox", { name: "Buy the paint", exact: true }),
  ).toBeVisible();
  await expect(itsTasks.getByRole("button", { name: opensPage("Sand the door") })).toContainText(
    /Deferred until .+2099/,
  );
  await expect(opened.getByRole("button", { name: /^Finish/ })).toContainText(
    "Drops its 2 open Tasks",
  );
});

test("the person opens the weeks ahead from Due and sees what is coming, a Recurrence's Occurrences to come among it", async ({
  page,
}, testInfo) => {
  const [weekly, vet] = ["Water the plants", "Book the vet"];
  const { id, tasks } = await contextWith(page, testInfo, [weekly, vet]);
  const [watering, booking] = tasks;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", {
    id: watering?.id,
    due_date: dayAfter(today, 2),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });
  await callContextTool(page, id, "set_task_dates", {
    id: booking?.id,
    defer_date: dayAfter(today, 5),
  });
  // Due past the 28 days the view covers.
  await callContextTool(page, id, "create_project", {
    name: "Hedge",
    due_date: dayAfter(today, 29),
  });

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
  // An Occurrence is heard as its title, then its marks apart, with nothing trailing (SPEC 8.3),
  // while it draws its title and its one mark, with no comma.
  const occurrence = items.nth(2);
  await expect(occurrence).toMatchAriaSnapshot(
    `- listitem: ${weekly}, Not made yet, Due ${markDay(dayAfter(today, 9), today)}`,
  );
  await expect(occurrence.locator(".attention-row-open")).toHaveText(`${weekly} Not made yet`);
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
    `Finished “${weekly}”. Next due ${markDay(dayAfter(today, 9), today)}.`,
  );
  await expect(items).toHaveText([
    new RegExp(`^${vet}`),
    new RegExp(`^${weekly}`),
    new RegExp(`^${weekly}.*Not made yet`),
    new RegExp(`^${weekly}.*Not made yet`),
  ]);
  await expect(ahead.getByRole("checkbox", { name: weekly, exact: true })).not.toBeChecked();

  // The line covers Due's heading at the list's top; scrolled up, the heading comes out from under
  // it, and its The weeks ahead with it.
  await attention.locator(".attention-body").evaluate((element) => element.scrollTo(0, 0));
  await expect(open).toBeInViewport();
  expect((await boxOf(open)).y).toBeGreaterThanOrEqual(
    (await boxOf(said)).y + (await boxOf(said)).height,
  );
  await open.click();
  await expect(ahead).toHaveCount(0);
  // Left open, so the accessibility check at the end sees it.
  await open.click();
  await expect(items).toHaveCount(4);
});

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * A day as the Journal's caption dates it, in the Device's locale, which writes dates en-US on
 * both Devices (`navigator.language`, playwright.config.ts): its whole weekday and short month,
 * "Thursday, Dec 31", the year only for another year, "Saturday, Jan 2, 2027".
 */
function datedAs(day: string, today: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  const [weekday, month, date] = [
    WEEKDAYS[at.getUTCDay()],
    MONTHS[at.getUTCMonth()],
    at.getUTCDate(),
  ];
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : `, ${day.slice(0, 4)}`;
  return `${weekday}, ${month} ${date}${year}`;
}

test("the weeks ahead head each day as the Journal dates one, and draw where they are open and where they end, Hide shutting them", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Renew", "Book the vet"]);
  const [renew, vet] = tasks;
  const today = await todayOf(page, id);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  const open = due.getByRole("button", { name: "The weeks ahead" });
  await expect(open).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const end = ahead.locator("p").filter({ hasText: "That is the next 4 weeks." });

  // With nothing ahead, their end follows what they say in its place.
  await open.click();
  await expect(ahead.locator("p")).toHaveText([
    `Nothing is due or Deferred until ${markDay(dayAfter(today, 28), today)}.`,
    "That is the next 4 weeks. Hide",
  ]);
  await ahead.getByRole("button", { name: "Hide", exact: true }).click();
  await expect(ahead).toHaveCount(0);

  // Opened again, they are read again, with what is now ahead.
  const [soon, later] = [dayAfter(today, 2), dayAfter(today, 20)];
  await callContextTool(page, id, "set_task_dates", { id: renew?.id, due_date: later });
  await callContextTool(page, id, "set_task_dates", { id: vet?.id, defer_date: soon });
  await open.click();

  // Open, the toggle keeps its words and is drawn on inset, on surface where a phone's Attention
  // sits on the ground itself, as its rows are.
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(open).toHaveText("The weeks ahead");
  await drawnAsFold(open, "The weeks ahead", { open: true, ink: true, filled: true });
  await expect(open).toHaveCSS(
    "background-color",
    onPhone(testInfo) ? "rgb(255, 255, 255)" : "rgb(244, 245, 248)",
  );

  await expect(ahead.getByRole("heading", { level: 4 })).toHaveText([
    datedAs(soon, today),
    datedAs(later, today),
  ]);

  // After the last day, how far they reach, and Hide, which shuts them, the focus on the toggle.
  await expect(end).toHaveText("That is the next 4 weeks. Hide");
  const last = await boxOf(ahead.locator(".weeks-ahead-day").last());
  expect((await boxOf(end)).y, "the end, after the last day").toBeGreaterThanOrEqual(
    last.y + last.height,
  );
  const hide = ahead.getByRole("button", { name: "Hide", exact: true });
  await endsItsLine(hide, testInfo, "Hide");
  await hide.click();
  await expect(ahead).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute("aria-expanded", "false");

  // Left open, so the accessibility check at the end sees it.
  await open.press("Enter");
  await expect(end).toBeVisible();
});

test("a Project in the weeks ahead opens its page over Attention, as its row in Attention does, and Back returns to it there", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Trim the hedge"]);
  const today = await todayOf(page, id);
  const { record: hedge } = await callContextTool(page, id, "create_project", {
    name: "Hedge",
    due_date: dayAfter(today, 3),
  });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: hedge.id });
  // One with no open Task: its row is drawn as any there, and its description says its flag.
  await callContextTool(page, id, "create_project", { name: "Shed", due_date: dayAfter(today, 5) });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const row = ahead.getByRole("button", { name: opensPage("Hedge") });
  await expect(row).toContainText(/Project$/);
  await expect(row).toHaveAccessibleDescription(`Due ${markDay(dayAfter(today, 3), today)}`);
  const shed = ahead.getByRole("button", { name: opensPage("Shed") });
  await expect(shed).toContainText(/Project$/);
  await expect(shed).toHaveAccessibleDescription(
    `Due ${markDay(dayAfter(today, 5), today)}, Needs a next Task or finishing`,
  );
  await row.click();

  const opened = attention.getByRole("dialog", { name: "Hedge" });
  await expect(
    opened
      .getByRole("list", { name: "Tasks in Hedge" })
      .getByRole("checkbox", { name: "Trim the hedge", exact: true }),
  ).toBeVisible();
  // Shut, the page asks the weeks ahead to read again as it asks Attention, though it changed
  // nothing: the focus given back to their row waits on their read.
  const aheadRead = page.waitForResponse(/\/tools\/view_ahead$/);
  await opened.getByRole("button", { name: "Back to Attention" }).click();
  await expect(opened).toHaveCount(0);
  await expect(row).toBeFocused();
  await aheadRead;
  // Their read drawn, the focus stays on the row it ends the wait on.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(row).toBeFocused();
});

test("each read of the weeks ahead that fails ends a page shut's wait on them, the same failure twice too, so their read once they reach Praxis again leaves the list where the person scrolled it", async ({
  page,
}, testInfo) => {
  const titles = Array.from({ length: 24 }, (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`);
  const { id, tasks } = await contextWith(page, testInfo, titles);
  const today = await todayOf(page, id);
  for (const [at, task] of tasks.entries()) {
    await callContextTool(page, id, "set_task_dates", {
      id: task.id,
      defer_date: dayAfter(today, at + 2),
    });
  }
  // At the top of the weeks ahead, the errands under it.
  await callContextTool(page, id, "create_project", {
    name: "Hedge",
    due_date: dayAfter(today, 1),
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const scroller = attention.locator(".attention-body");
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  await expect(ahead.getByRole("listitem")).toHaveCount(titles.length + 1);
  const row = ahead.getByRole("button", { name: opensPage("Hedge") });

  // The weeks ahead are not in the Offline Copy: each of their reads fails, as with no network,
  // with the same words.
  await page.route(/\/tools\/view_ahead$/, (route) => route.abort("internetdisconnected"));
  async function openAndShut() {
    await row.click();
    const opened = attention.getByRole("dialog", { name: "Hedge" });
    await expect(opened).toBeVisible();
    const failed = page.waitForEvent("requestfailed", (request) =>
      /\/tools\/view_ahead$/.test(request.url()),
    );
    await opened.getByRole("button", { name: "Back to Attention" }).click();
    await expect(opened).toHaveCount(0);
    await expect(row).toBeFocused();
    await failed;
    await expect(ahead.getByRole("alert")).toBeVisible();
    // A failure with the words already shown draws nothing new to wait for: a frame after the
    // request failed is the one sign the weeks ahead have heard it. It need only end the wait
    // before their next read, which only the change made elsewhere below sends.
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await openAndShut();
  // The second fails with the words the first left shown, and ends its wait as the first did.
  await openAndShut();

  // The person scrolls the list to its end, the focus left on the row.
  const last = ahead.getByRole("checkbox", { name: "Errand 24", exact: true });
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(last).toBeInViewport();
  await expect(row).not.toBeInViewport();

  // Back in reach, a change made elsewhere has the weeks ahead read: nothing waits on it, so the
  // list stays at its end, though their failure's words go from over it, and the row out of view.
  await page.unroute(/\/tools\/view_ahead$/);
  const aheadRead = page.waitForResponse(/\/tools\/view_ahead$/);
  await callContextTool(page, id, "rename_task", { id: tasks[0]?.id, title: "Errand 01, late" });
  await aheadRead;
  await expect(ahead.getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(last).toBeInViewport();
  await expect(row).not.toBeInViewport();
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
  const tab = page.getByRole("navigation", { name: "Tabs" }).getByRole("button", {
    name: /^Attention/,
  });
  const row = attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Garden") });
  await row.click();
  await attention
    .getByRole("dialog", { name: "Garden" })
    .getByRole("button", { name: opensPage("Fix the gate") })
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

test("“From its Entry” on a Task's page opens the Entry in the Journal: on a phone its tab is shown, and the side panel stays as it is", async ({
  page,
}, testInfo) => {
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 1024, height: 800 });
  await contextWith(page, testInfo, ["Call the plumber"]);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: opensPage("Call the plumber") })
    .click();
  await attention
    .getByRole("dialog", { name: "Call the plumber" })
    .getByRole("link", { name: "From its Entry" })
    .click();

  const journal = page.getByRole("region", { name: "Journal" });
  await expect(journal).toBeVisible();
  if (onPhone(testInfo)) {
    await expect(
      page.getByRole("navigation", { name: "Tabs" }).getByRole("button", { name: /^Journal/ }),
    ).toHaveAttribute("aria-current", "true");
  } else {
    // Beside the Journal, the side panel still shows Attention, the page open over it.
    await expect(
      page
        .getByRole("navigation", { name: "Side panel" })
        .getByRole("button", { name: /^Attention/ }),
    ).toHaveAttribute("aria-current", "true");
    await expect(attention.getByRole("dialog", { name: "Call the plumber" })).toBeVisible();
  }
  await expect(journal.getByTestId("entry").filter({ hasText: "Errands" })).toBeFocused();
});

test("a quote in a Task's Origin Entry is drawn on its page as the Journal draws it, cut only with the rest of its words", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Quoted");
  const lines = ["one", "two", "three", "four", "five", "six", "seven", "eight"].map(
    (count) => `Line ${count} of what the landlord wrote`,
  );
  const title = "Answer the landlord";
  await callContextTool(page, id, "record_entry", {
    words: `The landlord wrote:\n\n${lines.map((line) => `> ${line}`).join("\n>\n")}`,
    tasks: [{ title }],
  });

  /**
   * How a quote is drawn, and whether it is whole in itself: none of it cut off below by a rule of
   * its own. On the page it is cut only where the Entry's words are, as the cut's journey holds.
   */
  const drawn = (quote: Locator) =>
    quote.evaluate((element) => {
      const style = getComputedStyle(element);
      const last = element.lastElementChild?.getBoundingClientRect();
      return {
        drawn: [
          style.display,
          style.paddingInlineStart,
          style.borderInlineStart,
          style.color,
          style.whiteSpace,
        ],
        whole:
          element.scrollHeight <= element.clientHeight &&
          (last?.bottom ?? Infinity) <= element.getBoundingClientRect().bottom,
      };
    });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const quote = attention.getByRole("dialog", { name: title }).getByRole("blockquote");
  await expect(quote).toContainText(lines.at(-1) as string);
  const onItsPage = await drawn(quote);

  const { journal } = await openJournal(page, testInfo);
  const inTheJournal = journal.getByTestId("entry").getByRole("blockquote");
  await expect(inTheJournal).toBeVisible();
  const asTheJournal = await drawn(inTheJournal);
  expect(asTheJournal.whole).toBe(true);
  expect(onItsPage).toEqual(asTheJournal);
});

/** `edge` in the light theme, as the browser gives a colour (design/tokens.ts). */
const EDGE = "rgb(127, 134, 149)";

test("a Task's page shows about eight lines of its Origin Entry, cut a line past them with a line in edge, at twice the text size too, and three lines whole with none", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const { id } = await contextOfOwn(page, testInfo, "Long told");
  // Lines of one paragraph, each short enough to stay one line at any width.
  const linesOf = (count: number) =>
    Array.from({ length: count }, (_, at) => `Line ${at + 1}`).join("\n");
  const sentences = Array.from(
    { length: 40 },
    (_, at) => `Sentence ${at + 1} of what the landlord wrote about the boiler.`,
  );
  const told: [string, string][] = [
    ["Water the fern", "```\nWater it.\n```\n\nNot too much.\n\nOnly on Sundays."],
    ["Feed the cat", linesOf(8)],
    ["Brush the dog", linesOf(9)],
    ["Answer the landlord", sentences.join(" ")],
  ];
  for (const [title, words] of told) {
    await callContextTool(page, id, "record_entry", { words, tasks: [{ title }] });
  }

  /**
   * How many of the words' own lines show under "From its Entry", read from the page's figure
   * whatever draws the cut, and whether more of them lies beyond what shows.
   */
  const shown = (opened: Locator) =>
    opened.locator("figure").evaluate((figure) => {
      const caption = figure.querySelector("figcaption");
      const words = figure.querySelector(".words");
      const paragraph = words?.querySelector("p");
      if (!caption || !words || !paragraph) throw new Error("The Origin Entry's words are drawn");
      const line = Number.parseFloat(getComputedStyle(paragraph).lineHeight);
      const top = caption.getBoundingClientRect().bottom;
      const bottom = figure.getBoundingClientRect().bottom;
      return {
        lines: (bottom - top) / line,
        beyond: words.getBoundingClientRect().bottom > bottom + 0.5,
      };
    });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  /** The Task's page, opened from its row, with its Origin Entry's words drawn. */
  const pageOf = async (title: string, last: string) => {
    await attention.getByRole("button", { name: opensPage(title) }).click();
    const opened = attention.getByRole("dialog", { name: title });
    await expect(opened.locator("figure")).toContainText(last);
    const box = opened.getByTestId("origin-words");
    // Two frames on, its size has been read, so whether it is marked cut is the mark's own say.
    await box.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    return { opened, box };
  };
  const back = async (opened: Locator) => {
    await opened.getByRole("button", { name: /^Back/ }).click();
    await expect(attention.getByRole("dialog")).toHaveCount(0);
  };

  // Nine lines are cut a line past eight, by the line in `edge`; eight show whole, with none.
  const nine = await pageOf("Brush the dog", "Line 9");
  expect(await shown(nine.opened)).toEqual({ lines: expect.closeTo(8, 0), beyond: true });
  await expect(nine.box).toHaveAttribute("data-cut", "end");
  await expect(nine.box).toHaveCSS("border-bottom-color", EDGE);
  await back(nine.opened);

  const eight = await pageOf("Feed the cat", "Line 8");
  expect(await shown(eight.opened)).toEqual({ lines: expect.closeTo(8, 0), beyond: false });
  await expect(eight.box).not.toHaveAttribute("data-cut");
  await expect(eight.box).toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
  await back(eight.opened);

  // Three lines show whole, with no line under them, and "From its Entry" opens the whole Entry.
  const three = await pageOf("Water the fern", "Only on Sundays.");
  expect((await shown(three.opened)).beyond).toBe(false);
  await expect(three.box).not.toHaveAttribute("data-cut");
  await expect(three.box).toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
  // Its code block, reached by Tab, has its whole focus ring inside the cut, none of it clipped.
  const origin = three.opened.getByRole("link", { name: "From its Entry", exact: true });
  const code = three.box.getByRole("region", { name: "Code" });
  await origin.focus();
  await page.keyboard.press("Tab");
  await expect(code).toBeFocused();
  const clipped = await code.evaluate((block) => {
    const box = block.closest("[data-testid='origin-words']");
    if (!box || !block.matches(":focus-visible")) throw new Error("The code block shows its focus");
    const ring = getComputedStyle(block);
    const out = Number.parseFloat(ring.outlineWidth) + Number.parseFloat(ring.outlineOffset);
    const drawn = block.getBoundingClientRect();
    const edged = box.getBoundingClientRect();
    const inner = {
      top: edged.top + box.clientTop,
      left: edged.left + box.clientLeft,
      right: edged.left + box.clientLeft + box.clientWidth,
    };
    return [
      drawn.top - out < inner.top - 0.5 ? "top" : null,
      drawn.left - out < inner.left - 0.5 ? "left" : null,
      drawn.right + out > inner.right + 0.5 ? "right" : null,
    ].filter((side) => side !== null);
  });
  expect(clipped, "the sides of the code block's ring the cut clips").toEqual([]);
  await origin.click();
  const journal = page.getByRole("region", { name: "Journal" });
  await expect(journal.getByTestId("entry").filter({ hasText: "Only on Sundays." })).toBeFocused();
  await showTab(page, testInfo, "Attention");
  await back(three.opened);

  // Forty sentences are cut at about eight lines, the line at the cut alone.
  const long = await pageOf("Answer the landlord", sentences[0] as string);
  const atFirst = await shown(long.opened);
  expect(atFirst.lines, "the lines shown").toBeCloseTo(8, 0);
  expect(atFirst.beyond).toBe(true);
  await expect(long.box).toHaveAttribute("data-cut", "end");
  await expect(long.box).toHaveCSS("border-bottom-color", EDGE);
  await expect(long.box).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  // A screen reader reads the words whole, as it reads a cut table's cells.
  expect(await long.box.ariaSnapshot()).toContain(sentences.at(-1));

  // At twice the text size, still about eight of its lines, cut; the page ends settled on it.
  const size = await long.box
    .locator(".words p")
    .evaluate((words) => Number.parseFloat(getComputedStyle(words).fontSize));
  await atTextSize(long.opened.locator("figure"), size * 2);
  await expect(async () => {
    const grown = await shown(long.opened);
    expect(grown.lines, "the lines shown at twice the text size").toBeCloseTo(8, 0);
    expect(grown.beyond).toBe(true);
  }).toPass();
  await expect(long.box).toHaveAttribute("data-cut", "end");
  await settled(long.opened);
});

test("from a Task's page the person renames it, gives it a Recurrence from its Due Date and removes it, delegates it and takes it back", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Water the fern"]);
  const [fern] = tasks;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "create_person", { name: "Maya Okafor" });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Water the fern") }).click();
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
  const row = attention.getByRole("button", { name: opensPage("Water the ferns") });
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
  await attention.getByRole("button", { name: opensPage("Renew the insurance") }).click();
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
  const row = delegated.getByRole("button", { name: opensPage("Collect the signatures") });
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
  await attention.getByRole("button", { name: opensPage("Shelves") }).click();
  const project = attention.getByRole("dialog", { name: "Shelves" });
  const itsTasks = project.getByRole("list", { name: "Tasks in Shelves" });
  await expect(itsTasks.getByRole("listitem")).toHaveCount(1);

  await page.context().setOffline(true);
  await itsTasks.getByRole("button", { name: opensPage("Buy the brackets") }).click();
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
  await loose.getByRole("button", { name: opensPage("Book the venue") }).click();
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
  await expect(projects.getByRole("button", { name: opensPage("Book the venue") })).toBeVisible();

  // Set waiting on that Project, with no Due Date, it leaves Attention, and the column says why.
  await loose.getByRole("button", { name: opensPage("Confirm the headcount") }).click();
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

test("a Task's page never offers a wait on the Project it is in, nor a move into a Project it waits on", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Order the tiles", "Pick a tap"]);
  const [tiles] = tasks;
  const { record: kitchen } = await callContextTool(page, id, "create_project", {
    name: "Kitchen refit",
  });
  const { record: garden } = await callContextTool(page, id, "create_project", {
    name: "Garden shed",
  });
  await callContextTool(page, id, "create_project", { name: "Cherrypick the fittings" });
  await callContextTool(page, id, "move_task", { id: tiles?.id, project_id: kitchen.id });
  await callContextTool(page, id, "wait_on", {
    id: tiles?.id,
    on: { kind: "project", id: garden.id },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const projects = attention.getByRole("region", { name: "Projects", exact: true });
  await projects.getByRole("button", { name: opensPage("Kitchen refit") }).click();
  const refit = attention.getByRole("dialog", { name: "Kitchen refit" });
  await refit.getByRole("button", { name: opensPage("Order the tiles") }).click();
  const order = attention.getByRole("dialog", { name: "Order the tiles" });

  // Its own Project is not among what it can wait on; another open one is.
  await order.getByRole("button", { name: /^Waits on Garden shed/ }).click();
  const waits = order.getByRole("combobox", { name: "Find a Task or Project to wait on" });
  await waits.fill("Kitchen");
  await expect(order.getByText("No open Task or Project has that name.")).toBeVisible();
  await waits.fill("tap");
  await expect(order.getByRole("option", { name: /^Pick a tap/ })).toBeVisible();
  // A Task whose title starts with what was typed comes before a Project that only holds it.
  await waits.fill("pick");
  await expect(order.getByRole("option")).toHaveText([/^Pick a tap/, /^Cherrypick the fittings/]);
  await order.getByRole("button", { name: /^Back to Order the tiles/ }).click();

  // The Project it waits on is not among those it can be put in; another is.
  await order.getByRole("button", { name: /^Project Kitchen refit/ }).click();
  const places = order.getByRole("combobox", { name: "Find a Project" });
  await places.fill("Garden");
  await expect(order.getByText("No Project has that name.")).toBeVisible();
  await places.fill("Kitchen");
  await expect(order.getByRole("option", { name: "Kitchen refit" })).toBeVisible();
});

test("from its page a Task is dropped and reopened, and deleted and restored, from the line that says so", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Return the books"]);
  const [books] = tasks;

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = attention.getByRole("button", { name: opensPage("Return the books") });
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
  await projects.getByRole("button", { name: opensPage("Garden") }).click();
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
  const row = projects.getByRole("button", { name: opensPage("Garden plan") });
  const said = attention.getByRole("status").filter({ hasText: "Garden plan" });
  await expect(plan.getByRole("button", { name: /^Finish/ })).toContainText(
    "Drops its 1 open Task",
  );
  await accepted(page, "finish_project", () =>
    plan.getByRole("button", { name: /^Finish/ }).click(),
  );
  await expect(said).toHaveText(
    "Finished Garden plan. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen",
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
    .getByRole("button", { name: opensPage("Buy the seeds") })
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
    "Dropped Garden plan. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen",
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
  await attention.getByRole("button", { name: opensPage("Hall") }).click();
  const project = attention.getByRole("dialog", { name: "Hall" });
  await project
    .getByRole("list", { name: "Tasks in Hall" })
    .getByRole("button", { name: opensPage("Prime the walls") })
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
    attention.getByRole("checkbox", { name: title, exact: true }).click(),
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
    loose.getByRole("checkbox", { name: "Fix the gate", exact: true }).click(),
  );
  const said = attention.getByRole("status").filter({ hasText: "Fix the gate" });
  await expect(said).toHaveText("Finished “Fix the gate”. Reopen");
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  await expect(rows).toHaveText([/^Wash the car/, /^Mow the lawn/]);

  await accepted(page, "reopen_task", () => page.keyboard.press("Enter"));
  await expect(rows).toHaveText(titles.map((title) => new RegExp(`^${title}`)));
  await expect(said).toHaveText("Reopened “Fix the gate”.");
  await expect(loose.getByRole("button", { name: opensPage("Fix the gate") })).toBeFocused();
});

test("a row finished with Attention scrolled leaves it where it was, the line at its top in view with Reopen focused, and Reopen is said there, the list still where it was when Reopen's own read fails and the change's brings the row back", async ({
  page,
}, testInfo) => {
  const titles = Array.from({ length: 30 }, (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`);
  await contextWith(page, testInfo, titles);
  const changes = await holdLiveChanges(page);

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
  const above = loose.getByRole("button", { name: opensPage("Errand 19") });
  await errand.scrollIntoViewIfNeeded();
  const scrolled = await scroller.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  const aboveAt = (await boxOf(above)).y;

  changes.hold();
  await accepted(page, "finish_task", () => errand.click());
  await expect(said).toHaveText("Finished “Errand 20”. Reopen");
  const reopen = said.getByRole("button", { name: "Reopen" });
  await expect(reopen).toBeFocused();
  // Nothing moved: the line is drawn over the list's top, which made as much room above itself.
  expect((await boxOf(above)).y).toBe(aboveAt);
  await expect(said).toBeInViewport();
  const line = await boxOf(said);
  expect(line.y).toBeCloseTo((await boxOf(scroller)).y, 0);
  await endsItsLine(reopen, testInfo, "Reopen");

  // Reopen's own read fails, so the row comes back with the read of the live channel's change, the
  // list holding the focus until then. The changes are held so on every run; where Reopen's own
  // read draws the row, as the journey above has it, the row takes the focus at once.
  await expect(errand).toHaveCount(0);
  await routeOnce(page, /\/tools\/view_attention$/, (route) =>
    route.fulfill({ status: 500, body: "" }),
  );
  await accepted(page, "reopen_task", () => page.keyboard.press("Enter"));
  await expect(said).toHaveText("Reopened “Errand 20”.");
  const failed = attention.getByRole("alert");
  await expect(failed).toHaveText("Attention could not be read. Try again");
  await expect(attention.locator(".attention-list")).toBeFocused();
  await expect(errand).toHaveCount(0);
  changes.release();
  await expect(loose.getByRole("button", { name: opensPage("Errand 20") })).toBeFocused();
  await expect(failed).toHaveCount(0);
  expect((await boxOf(above)).y).toBe(aboveAt);
});

test("a Task set waiting from its page with Attention scrolled leaves the list where it was as the page shuts, the list taking the focus", async ({
  page,
}, testInfo) => {
  const titles = Array.from({ length: 30 }, (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`);
  await contextWith(page, testInfo, titles);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const scroller = attention.locator(".attention-body");
  await expect(loose.getByRole("listitem")).toHaveCount(titles.length);

  // Scrolled down to an errand, the one above it is where the eye is.
  const errand = loose.getByRole("button", { name: opensPage("Errand 20") });
  const above = loose.getByRole("button", { name: opensPage("Errand 19") });
  await errand.scrollIntoViewIfNeeded();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const aboveAt = (await boxOf(above)).y;

  await errand.click();
  const opened = attention.getByRole("dialog", { name: "Errand 20" });
  await opened.getByRole("button", { name: /^Waits on Nothing/ }).click();
  await opened
    .getByRole("combobox", { name: "Find a Task or Project to wait on" })
    .fill("Errand 01");
  await accepted(page, "wait_on", () => opened.getByRole("option", { name: /^Errand 01/ }).click());
  await expect(opened.getByRole("button", { name: /^Waits on Errand 01/ })).toBeVisible();
  // Shut once the row has left, as the person sees it go behind the page: shut before, the row
  // takes the focus and a later read hands it on to the next row, not to the list.
  const words = "“Errand 20” waits on “Errand 01”, and leaves Attention until that ends.";
  await expect(attention.getByRole("status").first()).toHaveText(words);
  await expect(errand).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);

  // The row has gone and the line offers nothing to press: the list has the focus, and keeps the
  // scroll. A Project moved to another Context from its page shuts it the same way, its line
  // offering nothing either, so this stands for it too.
  await expect(attention.locator(".attention-list")).toBeFocused();
  expect((await boxOf(above)).y).toBe(aboveAt);
  // The line is what is drawn at the list's top edge, which it covers.
  const top = await boxOf(scroller);
  expect(await drawnAt(page, top.x + top.width / 2, top.y + 1)).toBe(words);
});

/** A press on the top bar's mark, which takes no focus, so what had it has it no more. */
async function pressOnNothing(page: Page) {
  await page.locator(".top-bar .mark").click();
  await expect(page.locator(":focus")).toHaveCount(0);
}

test.describe("with Attention's reads held", () => {
  // A request from a page the service worker has claimed goes past the hold, as it may by then
  // under load.
  test.use({ serviceWorkers: "block" });

  test("a page shut with its row gone leaves the focus on nothing where the person has pressed on nothing since, as the read after it is drawn", async ({
    page,
  }, testInfo) => {
    const { attention, loose } = await errandsInAttention(page, testInfo, 2);
    const errand = loose.getByRole("button", { name: opensPage("Errand 02") });
    await errand.click();
    const opened = attention.getByRole("dialog", { name: "Errand 02" });
    await opened.getByRole("button", { name: /^Waits on Nothing/ }).click();
    await opened
      .getByRole("combobox", { name: "Find a Task or Project to wait on" })
      .fill("Errand 01");
    await accepted(page, "wait_on", () =>
      opened.getByRole("option", { name: /^Errand 01/ }).click(),
    );
    await expect(errand).toHaveCount(0);

    // The read the page's closing asks for is held until the press, so it is drawn after on every run.
    const reads = await holdAnswers(page, "view_attention");
    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);
    await expect(attention.locator(".attention-list")).toBeFocused();
    await reads.sent({});
    await pressOnNothing(page);
    await reads.stop();
    await twoFrames(page);
    await expect(page.locator(":focus")).toHaveCount(0);
  });

  test("a row an undo brings back by a later read takes no focus where the person has pressed on nothing since", async ({
    page,
  }, testInfo) => {
    const { attention, loose, changes } = await errandsInAttention(page, testInfo, 2);
    const errand = loose.getByRole("checkbox", { name: "Errand 02", exact: true });
    const said = attention.getByRole("status").first();
    changes.hold();
    await accepted(page, "finish_task", () => errand.click());
    await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
    await expect(errand).toHaveCount(0);

    // Reopen's own read fails, so the list has the focus until the live channel's change is read,
    // held until the press.
    await routeOnce(page, /\/tools\/view_attention$/, (route) =>
      route.fulfill({ status: 500, body: "" }),
    );
    await accepted(page, "reopen_task", () => page.keyboard.press("Enter"));
    await expect(attention.locator(".attention-list")).toBeFocused();
    await pressOnNothing(page);
    changes.release();
    await expect(errand).toBeVisible();
    await twoFrames(page);
    await expect(page.locator(":focus")).toHaveCount(0);
  });
});

/**
 * Attention with 60 Loose errands, scrolled so "Errand 20" stands at the list's top, where the
 * line a change says is drawn over it: the errand's row, and the row after it, the first the
 * person sees under the line once it shows, and where that row stands. There are rows enough
 * under it that the list is not scrolled to its end, where a row taken away moves every row
 * above it whatever the focus does.
 */
async function scrolledToErrand(page: Page, testInfo: TestInfo) {
  const { attention, loose, scroller, changes } = await errandsInAttention(page, testInfo, 60);
  const errand = loose.getByRole("button", { name: opensPage("Errand 20") });
  const seen = loose.getByRole("button", { name: opensPage("Errand 21") });
  await errand.evaluate((element) => element.scrollIntoView({ block: "start" }));
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await leftToScroll(scroller)).toBeGreaterThan(0);
  expect((await boxOf(errand)).y - (await boxOf(scroller)).y).toBeLessThan(10);
  const seenAt = (await boxOf(seen)).y;
  return { attention, errand, seen, seenAt, changes };
}

/**
 * Attention with as many Loose errands as asked, "Errand 01" on, all drawn, and the live channel's
 * changes ready to be held. The list scrolls in `scroller`.
 */
async function errandsInAttention(page: Page, testInfo: TestInfo, count: number) {
  const titles = Array.from(
    { length: count },
    (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`,
  );
  await contextWith(page, testInfo, titles);
  const changes = await holdLiveChanges(page);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  await expect(loose.getByRole("listitem")).toHaveCount(count);
  const scroller = attention.locator(".attention-body");
  return { attention, loose, scroller, changes };
}

/** How far the list can still be scrolled down: none at its end. */
function leftToScroll(scroller: Locator) {
  return scroller.evaluate(
    (element) => element.scrollHeight - element.clientHeight - element.scrollTop,
  );
}

/** How many calls to a tool the screen sends from now on. */
function callsTo(page: Page, tool: string) {
  const address = new RegExp(`/tools/${tool}$`);
  let sent = 0;
  page.on("request", (request) => {
    if (address.test(request.url())) sent += 1;
  });
  return () => sent;
}

test("a Task dropped from its page with Attention scrolled, its row under where the line shows, leaves the list where it was as the page shuts, with Reopen focused, when the change comes while the page's own read is out", async ({
  page,
}, testInfo) => {
  const { attention, errand, seen, seenAt, changes } = await scrolledToErrand(page, testInfo);
  await errand.click();
  const opened = attention.getByRole("dialog", { name: "Errand 20" });

  // The change comes over the live channel while the page's own read is out: the row goes with the
  // page's read, and the change's, sent after it, moves nothing. Held so on every run; in the
  // Delete journey below the change comes once the row has gone.
  changes.hold();
  const reads = await holdAnswers(page, "view_attention");
  const sent = callsTo(page, "view_attention");
  await accepted(page, "drop_task", () => opened.getByRole("button", { name: /^Drop/ }).click());
  await expect(opened).toHaveCount(0);
  const said = attention.getByRole("status").first();
  await expect(said).toHaveText("Dropped “Errand 20”. Reopen");
  // The write's own read and the shut page's, which drops the first, are out. Shut before the row has
  // gone, the page gives the row the focus, and the list stays where it was, the row under the
  // line.
  await expect.poll(sent).toBe(2);
  await expect(errand).toBeFocused();
  expect((await boxOf(seen)).y).toBe(seenAt);

  changes.release();
  await reads.release();
  await expect(errand).toHaveCount(0);
  // The row that was under the line is gone, and the one before it takes its place there, out of
  // sight: what the person sees stays where it was.
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  expect((await boxOf(seen)).y).toBe(seenAt);

  await expect.poll(sent).toBe(3);
  await reads.stop();
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  expect((await boxOf(seen)).y).toBe(seenAt);
});

test("a Task deleted from its page with Attention scrolled, its row under where the line shows, leaves the list where it was as the page shuts, with Restore focused", async ({
  page,
}, testInfo) => {
  const { attention, errand, seen, seenAt, changes } = await scrolledToErrand(page, testInfo);
  await errand.click();
  const opened = attention.getByRole("dialog", { name: "Errand 20" });

  // The page's own read draws the row gone, the live channel's change held until it has. A
  // Project finished, dropped or deleted from its page shuts it the same way.
  changes.hold();
  await accepted(page, "delete_task", () =>
    opened.getByRole("button", { name: /^Delete/ }).click(),
  );
  const said = attention.getByRole("status").first();
  await expect(said).toHaveText("“Errand 20” is in the Trash. Restore");
  await expect(errand).toHaveCount(0);
  await expect(said.getByRole("button", { name: "Restore" })).toBeFocused();
  expect((await boxOf(seen)).y).toBe(seenAt);
  changes.release();
});

test("a Task deleted from its page with Attention scrolled to the end of its list leaves every row where it was as the line shows", async ({
  page,
}, testInfo) => {
  const { attention, loose, scroller, changes } = await errandsInAttention(page, testInfo, 30);
  // The list is longer than the column, and scrolled as far as it goes.
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await leftToScroll(scroller)).toBeLessThan(1);
  // The last row, and the one above it, where the eye is.
  const errand = loose.getByRole("button", { name: opensPage("Errand 30") });
  const above = loose.getByRole("button", { name: opensPage("Errand 29") });
  await expect(above).toBeInViewport({ ratio: 1 });
  const aboveAt = (await boxOf(above)).y;
  await errand.click();
  const opened = attention.getByRole("dialog", { name: "Errand 30" });

  // The reads that take the row away are held, so what moves as the line shows is the line's own
  // doing: a row taken away at the end of the scroll moves the rows above it by its height.
  changes.hold();
  const reads = await holdAnswers(page, "view_attention");
  await accepted(page, "delete_task", () =>
    opened.getByRole("button", { name: /^Delete/ }).click(),
  );
  await expect(opened).toHaveCount(0);
  const words = "“Errand 30” is in the Trash. Restore";
  await expect(attention.getByRole("status").first()).toHaveText(words);
  await expect(errand).toBeFocused();
  expect((await boxOf(above)).y).toBe(aboveAt);
  // The line is what is drawn at the list's top edge, which it covers.
  const top = await boxOf(scroller);
  expect(await drawnAt(page, top.x + top.width / 2, top.y + 1)).toBe(words);
  await reads.stop();
  changes.release();
});

test("a Task whose Due Date, set from its page, sorts it out of view once the page has shut keeps the focus, scrolled into view", async ({
  page,
}, testInfo) => {
  const titles = Array.from({ length: 30 }, (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`);
  const { id, tasks } = await contextWith(page, testInfo, titles);
  const today = await todayOf(page, id);
  const changes = await holdLiveChanges(page);
  // Every errand was due yesterday, so one due today sorts to the end of Due.
  await Promise.all(
    tasks.map((task) =>
      callContextTool(page, id, "set_task_dates", {
        id: task.id,
        due_date: dayAfter(today, -1),
      }),
    ),
  );

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due/ });
  await expect(due.getByRole("listitem")).toHaveCount(titles.length);
  const first = due.getByRole("button", { name: opensPage("Errand 01") });
  await expect(first).toBeInViewport({ ratio: 1 });
  await first.click();
  const opened = attention.getByRole("dialog", { name: "Errand 01" });

  // The read that sorts the row to the end comes once the page has shut, the row keeping its
  // element and the focus, which a read hands on only from a row it takes away. The page's own
  // read draws it, the live channel's change held until it has.
  changes.hold();
  const reads = await holdAnswers(page, "view_attention");
  await opened.getByLabel("Due Date", { exact: true }).fill(today);
  // The page says it once the write's answer is in.
  await expect(opened.getByText("Due today", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(first).toBeFocused();
  await reads.stop();
  await expect(due.getByRole("listitem").last()).toContainText("Errand 01");
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
  changes.release();
});

/** How many lines a said line's words take as drawn, its Reopen's word among them. */
function linesOf(said: Locator) {
  return said.evaluate((element) => {
    const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const rects: DOMRect[] = [];
    for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
    }
    if (rects.length === 0) throw new Error("The line says something");
    const top = Math.min(...rects.map((rect) => rect.top));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    return Math.round((bottom - top) / Number.parseFloat(getComputedStyle(element).lineHeight));
  });
}

test("on a 320px phone the said line takes no room at rest, and long said lines, a finish, a Project's end with its Tasks dropped and a recurring Task's next Occurrence, take their two or three lines over the list and move no row", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const [gas, books, kettle, cooker, bins] = [
    "Pay the gas bill",
    "Return the library books to the branch on Elm Street",
    "Descale the kettle",
    "Wipe down the cooker",
    "Take the recycling bins out to the kerb on Elm Street",
  ];
  const { id, tasks } = await contextWith(page, testInfo, [gas, books, kettle, cooker, bins], {
    name: "Kitchen",
    holds: [kettle, cooker],
  });
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: tasks[0]?.id, due_date: today });
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[4]?.id,
    due_date: dayAfter(today, 1),
    defer_date: today,
  });
  await callContextTool(page, id, "set_recurrence", {
    id: tasks[4]?.id,
    recurrence: { kind: "days", every: 10 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  // The top row, in Due, which stays through them all.
  const top = attention.getByRole("button", { name: opensPage(gas) });
  await expect(attention.locator("li.attention-row").first()).toContainText(gas);
  const said = attention.getByRole("status").first();
  await expect(said).toHaveText("");
  // At rest nothing is kept empty for it: the list starts right under the column's header.
  expect((await boxOf(said)).height).toBe(0);
  const header = await boxOf(attention.getByRole("heading", { name: "Attention", exact: true }));
  const list = await boxOf(attention.locator(".attention-body"));
  expect(list.y).toBeLessThanOrEqual(header.y + header.height + 24);
  const topAt = await boxOf(top);

  await accepted(page, "finish_task", () =>
    attention.getByRole("checkbox", { name: books, exact: true }).click(),
  );
  await expect(said).toHaveText(`Finished “${books}”. Reopen`);
  expect(await linesOf(said)).toBe(2);
  expect(await boxOf(top)).toEqual(topAt);
  // The row gone before the next press: Playwright scrolls the list to reach a row still moving.
  await expect(attention.getByRole("checkbox", { name: books, exact: true })).toHaveCount(0);

  await accepted(page, "finish_task", () =>
    attention.getByRole("checkbox", { name: bins, exact: true }).click(),
  );
  const [due, deferred] = [11, 10].map((days) => markDay(dayAfter(today, days), today));
  await expect(said).toHaveText(`Finished “${bins}”. Next due ${due}, Deferred until ${deferred}.`);
  expect(await linesOf(said)).toBe(3);
  expect(await boxOf(top)).toEqual(topAt);
  await expect(attention.getByRole("checkbox", { name: bins, exact: true })).toHaveCount(0);

  await attention.getByRole("button", { name: opensPage("Kitchen") }).click();
  await accepted(page, "finish_project", () =>
    attention
      .getByRole("dialog", { name: "Kitchen" })
      .getByRole("button", { name: /^Finish/ })
      .click(),
  );
  await expect(said).toHaveText(
    "Finished Kitchen. Its 2 open Tasks were dropped, and stay dropped if it is reopened. Reopen",
  );
  expect(await linesOf(said)).toBe(2);
  expect(await boxOf(top)).toEqual(topAt);
  // And once the read takes the Project's row away. The moment iOS's scroll anchoring took back the
  // scroll that pays for the line's room, which this browser never did: there it rests on the
  // real-phone loop (docs/phone-pages.md).
  await expect(attention.getByRole("button", { name: opensPage("Kitchen") })).toHaveCount(0);
  expect(await boxOf(top)).toEqual(topAt);
});

test("on a 320px phone each row the arrows reach is clear of a said line of four lines", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const insurance =
    "Renew the household insurance before the old policy lapses and send the new certificate to the letting agent";
  const errands = Array.from({ length: 15 }, (_, at) => `Errand ${at + 1}`);
  const { id, tasks } = await contextWith(page, testInfo, [insurance, ...errands]);
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: today,
    defer_date: dayAfter(today, -1),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: tasks[0]?.id,
    recurrence: { kind: "days", every: 10 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const finished = attention.getByRole("checkbox", { name: insurance, exact: true });
  await accepted(page, "finish_task", () => finished.click());
  await expect(finished).toHaveCount(0);
  const said = attention.getByRole("status").filter({ hasText: insurance });
  expect(await linesOf(said)).toBeGreaterThanOrEqual(4);

  const { y, height } = await boxOf(said);
  const shown = attention.locator(".attention-row-open");
  await expect(shown).toHaveCount(errands.length);
  const bottom = errands.length - 1;
  await shown.nth(bottom).focus();
  for (let at = bottom - 1; at >= 0; at -= 1) {
    await page.keyboard.press("ArrowUp");
    await expect(shown.nth(at)).toBeFocused();
    expect((await boxOf(shown.nth(at))).y, `row ${at + 1}`).toBeGreaterThanOrEqual(y + height);
  }
});

test("on a phone a said line rewrapped onto a second line by a narrower screen has the room above the list grow with it, and no row moves", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone keeps its layout from this width to a narrower one.");
  // The row watched is above the one finished, so the finished row leaving moves nothing watched.
  const [gate, books] = ["Fix the gate", "Return the library books to the old branch"];
  await contextWith(page, testInfo, [gate, books]);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const said = attention.getByRole("status").first();
  const row = attention.getByRole("button", { name: opensPage(gate) });
  await expect(row).toBeVisible();
  const atRest = await firstSectionAt(attention);
  await accepted(page, "finish_task", () =>
    attention.getByRole("checkbox", { name: books, exact: true }).click(),
  );
  await expect(said).toHaveText(`Finished “${books}”. Reopen`);
  await expect(attention.getByRole("button", { name: opensPage(books) })).toHaveCount(0);
  expect(await linesOf(said)).toBe(1);
  const rowAt = (await boxOf(row)).y;

  // Narrower, the line takes two lines, and as much more room is made, scrolled by at once: the
  // row stays where it was, and nothing at the list's top is left under the line.
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("The phone's viewport has a size");
  await page.setViewportSize({ width: 300, height: viewport.height });
  await expect.poll(() => linesOf(said)).toBe(2);
  await expect.poll(async () => Math.round((await boxOf(row)).y)).toBe(Math.round(rowAt));
  await clearOfSaidLine(page, attention, atRest);
});

test("a finish still Unsent is undone by Reopen with nothing sent, and a recurring Task's finish, once in, is said with its next Due Date and no Reopen", async ({
  page,
}, testInfo) => {
  const [plants, cat] = ["Water the plants", "Feed the cat"];
  const { id, tasks } = await contextWith(page, testInfo, [plants, cat]);
  const [watering] = tasks;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: watering?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("button", { name: opensPage(cat) })).toBeVisible();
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
  await expect(attention.getByRole("button", { name: opensPage(cat) })).toBeFocused();
  await expect(catSaid).toHaveText(`Reopened “${cat}”.`);
  await expect(page.getByRole("status").filter({ hasText: /Unsent/ })).toHaveCount(0);

  // A recurring Task finished Unsent is offered Reopen until its finish is in.
  await attention.getByRole("checkbox", { name: plants, exact: true }).click();
  const plantsSaid = attention.getByRole("status").filter({ hasText: plants });
  await expect(plantsSaid).toHaveText(`Finished “${plants}”. Reopen`);

  const answered = page.waitForResponse(/\/tools\/finish_task$/);
  await page.context().setOffline(false);
  expect((await (await answered).json()).ok).toBe(true);
  const next = markDay(dayAfter(today, 7), today);
  await expect(plantsSaid).toHaveText(`Finished “${plants}”. Next due ${next}.`);
  await expect(plantsSaid.getByRole("button")).toHaveCount(0);
  await expect(plantsSaid).toBeFocused();
  expect(sent).toEqual([watering?.id]);

  // Its next Occurrence, not due, is Loose once read; finished with the network, it is said the
  // same at once, the focus on the line.
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  await accepted(page, "finish_task", () =>
    loose.getByRole("checkbox", { name: plants, exact: true }).click(),
  );
  await expect(plantsSaid).toHaveText(
    `Finished “${plants}”. Next due ${markDay(dayAfter(today, 14), today)}.`,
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
  const dentist = attention.getByRole("button", { name: opensPage("Book the dentist") });
  await dentist.focus();
  await expect(dentist).toBeFocused();

  await callContextTool(page, id, "rename_task", { id: drill?.id, title: "Return the ladder" });
  await expect(
    attention.getByRole("button", { name: opensPage("Return the ladder") }),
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
  // A row's open button, "Open “<title>”".
  const open = (title: string) => attention.getByRole("button", { name: opensPage(title) });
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

  // With no row left, Attention's heading has it, or beside the Journal the side panel's tab.
  await callContextTool(page, id, "finish_task", { id: car?.id });
  await expect(attention.getByText("Nothing is open to act on.", { exact: true })).toBeVisible();
  await expect(attentionLanding(page)).toBeFocused();
  await expect(said).toHaveCount(0);
});

/**
 * A Context of the journey's own whose Tasks with these titles are each Deferred to a day of its
 * own, so only the weeks ahead list them, a day apart, and the weeks ahead open on them.
 */
async function weeksAheadWith(page: Page, testInfo: TestInfo, titles: string[]) {
  const { id, tasks } = await contextWith(page, testInfo, titles);
  const today = await todayOf(page, id);
  for (const [at, task] of tasks.entries()) {
    await callContextTool(page, id, "set_task_dates", {
      id: task.id,
      defer_date: dayAfter(today, at + 1),
    });
  }

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  await expect(ahead.getByRole("listitem")).toHaveCount(titles.length);
  const control = (title: string) => ahead.getByRole("checkbox", { name: title, exact: true });

  /**
   * A change made elsewhere to the Task titled `title`, read by Attention first and the weeks
   * ahead second, as one change has them read: the weeks ahead's answer is held until Attention's
   * is drawn, the row still there, so on every run it is the weeks ahead's read that takes it away.
   */
  async function elsewhere(tool: string, title: string) {
    const task = tasks.find((each) => each.title === title);
    const reads = await holdAnswers(page, "view_ahead");
    const attentionRead = page.waitForResponse(/\/tools\/view_attention$/);
    await callContextTool(page, id, tool, { id: task?.id });
    await attentionRead;
    // Only the weeks ahead list these Tasks, so Attention's read draws nothing on the screen to
    // wait for: a frame after its answer is the one sign it is drawn.
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await reads.sent({});
    await expect(control(title)).toHaveCount(1);
    await reads.stop();
    await expect(control(title)).toHaveCount(0);
  }

  return { attention, ahead, control, elsewhere };
}

test("a change made elsewhere that takes away the focused row in the weeks ahead puts the focus on the next row, else the one before, else Attention's heading, and says nothing", async ({
  page,
}, testInfo) => {
  const { attention, ahead, control, elsewhere } = await weeksAheadWith(page, testInfo, [
    "Wash the car",
    "Fix the gate",
    "Mow the lawn",
  ]);
  // Nothing is said for it, since the change was not the person's.
  const said = attention.getByRole("status").filter({ hasText: /\S/ });

  await control("Fix the gate").focus();
  await elsewhere("finish_task", "Fix the gate");
  await expect(control("Mow the lawn")).toBeFocused();
  await expect(said).toHaveCount(0);

  // The last row has no next one: the one before it takes the focus.
  await elsewhere("drop_task", "Mow the lawn");
  await expect(control("Wash the car")).toBeFocused();
  await expect(said).toHaveCount(0);

  // With no row left, Attention's heading has it, or beside the Journal the side panel's tab.
  await elsewhere("finish_task", "Wash the car");
  await expect(ahead.getByText(/^Nothing is due or Deferred until/)).toBeVisible();
  await expect(attentionLanding(page)).toBeFocused();
  await expect(said).toHaveCount(0);
});

test("a change made elsewhere that takes away the focused row in the weeks ahead with Attention scrolled leaves the list where it was", async ({
  page,
}, testInfo) => {
  const titles = Array.from({ length: 24 }, (_, at) => `Errand ${String(at + 1).padStart(2, "0")}`);
  const { attention, control, elsewhere } = await weeksAheadWith(page, testInfo, titles);
  const scroller = attention.locator(".attention-body");

  // Scrolled down to an errand, the one above it is where the eye is.
  await control("Errand 16").scrollIntoViewIfNeeded();
  const scrolled = await scroller.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  const above = control("Errand 15");
  const aboveAt = (await boxOf(above)).y;
  await control("Errand 16").focus();

  await elsewhere("finish_task", "Errand 16");
  await expect(control("Errand 17")).toBeFocused();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(scrolled);
  expect((await boxOf(above)).y).toBe(aboveAt);
});

test("a change made elsewhere that moves the focused row to another section leaves the focus on it", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Book the dentist", "Return the drill"]);
  const [dentist] = tasks;
  const today = await todayOf(page, id);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  const row = attention.getByRole("button", { name: opensPage("Book the dentist") });
  await row.focus();

  await callContextTool(page, id, "set_task_dates", { id: dentist?.id, due_date: today });
  await expect(due.getByRole("button", { name: opensPage("Book the dentist") })).toBeVisible();
  await expect(row).toBeFocused();
});

test("a change made elsewhere that moves a focused Project from Due to the Projects section leaves the focus on its row there", async ({
  page,
}, testInfo) => {
  const [paint, signatures] = ["Buy the paint", "Collect the signatures"];
  const { id, tasks, project } = await contextWith(page, testInfo, [paint, signatures], {
    name: "Decorate",
    holds: [paint],
  });
  await callContextTool(page, id, "set_project_due_date", {
    id: project?.id,
    due_date: await todayOf(page, id),
  });
  // A row between Due and the Projects section, which the focus would fall to were the Project's
  // row there not found as its own.
  const { record: priya } = await callContextTool(page, id, "create_person", { name: "Priya" });
  await callContextTool(page, id, "delegate_task", { id: tasks[1]?.id, person_id: priya.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
  const projects = attention.getByRole("region", { name: "Projects", exact: true });
  await expect(
    attention.getByRole("region", { name: "Delegated", exact: true }).getByRole("listitem"),
  ).toHaveText([new RegExp(`^${signatures}`)]);
  const dueRow = due.getByRole("button", { name: opensPage("Decorate") });
  await dueRow.focus();
  await expect(dueRow).toBeFocused();

  await callContextTool(page, id, "set_project_due_date", { id: project?.id, due_date: null });
  await expect(dueRow).toHaveCount(0);
  await expect(projects.getByRole("button", { name: opensPage("Decorate") })).toBeFocused();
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
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: watering?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("button", { name: opensPage(cat) })).toBeVisible();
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
  await attention.getByRole("button", { name: opensPage(cat) }).click();
  await accepted(page, "drop_task", () => attention.getByRole("button", { name: /^Drop/ }).click());
  await expect(said).toHaveText(`Dropped “${cat}”. Reopen`);
  await watered.release();
  await expect(attention.getByRole("button", { name: opensPage(plants) })).toBeVisible();
  await expect(said).toHaveText(`Dropped “${cat}”. Reopen`);

  // Reopen while a finish is on its way says to wait, and undoes nothing.
  await page.context().setOffline(true);
  await attention.getByRole("checkbox", { name: letter, exact: true }).click();
  await expect(said).toHaveText(`Finished “${letter}”. Reopen`);
  const posted = await holdFinishOf(page, posting?.id);
  await page.context().setOffline(false);
  await posted.asked();
  // Said on the line in its place, its Try again reopening it once the finish is in.
  const waitFor = "Its finish is on its way to Praxis: Reopen it once it is in.";
  await said.getByRole("button", { name: "Reopen" }).click();
  await expect(said).toHaveText(`${waitFor} Try again`);
  await expect(said.getByRole("button", { name: "Try again" })).toBeFocused();
  // A change made elsewhere meanwhile is read, and leaves what Reopen said.
  const { loose } = await callContextTool(page, id, "view_attention", {});
  const nextWatering = loose.find((task: { title: string }) => task.title === plants);
  await callContextTool(page, id, "rename_task", {
    id: nextWatering?.id,
    title: "Water the ferns",
  });
  await expect(attention.getByRole("button", { name: opensPage("Water the ferns") })).toBeVisible();
  await expect(said).toHaveText(`${waitFor} Try again`);
  await posted.release();
  expect((await callContextTool(page, id, "get_task", { id: posting?.id })).state.is).toBe(
    "finished",
  );
  await expect(said).toHaveText(`${waitFor} Try again`);

  // Once it is in, Try again reopens it on the server, the line says so, and the focus is on its
  // row again.
  await accepted(page, "reopen_task", () =>
    said.getByRole("button", { name: "Try again" }).click(),
  );
  await expect(said).toHaveText(`Reopened “${letter}”.`);
  await expect(attention.getByRole("button", { name: opensPage(letter) })).toBeFocused();
});
