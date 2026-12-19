import type { Locator } from "@playwright/test";
import {
  accepted,
  atTextSize,
  boxOf,
  callContextTool,
  contextWith,
  dayAfter,
  enterSearch,
  expect,
  heard,
  lastShown,
  makeContext,
  markDay,
  openJournal,
  opensPage,
  settled,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";

/** On how many lines each day a line of words says, with its year, is drawn. */
function daysByLines(line: Locator): Promise<Record<string, number>> {
  return line.evaluate((shown) => {
    const days: Record<string, number> = {};
    const texts = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
      for (const day of (text as Text).data.matchAll(/\d+\s\w+\s\d{4}/g)) {
        const range = document.createRange();
        range.setStart(text, day.index);
        range.setEnd(text, day.index + day[0].length);
        const tops = [...range.getClientRects()].map((box) => Math.round(box.top));
        days[day[0].replace(/\s/g, " ")] = new Set(tops).size;
      }
    }
    return days;
  });
}

test("a recurring Task's page says when its next Occurrence is due and the day it is Deferred until, and once its day is over in the Context, as if it were closed today", async ({
  page,
}, testInfo) => {
  const name = `${testInfo.project.name} yearly ${crypto.randomUUID().slice(0, 8)}`;
  // Kiritimati is 14 hours ahead of UTC, so its 8 March ends at 10:00 UTC, while the Device, in
  // Chatham or Lima, is still on its own for a quarter of an hour or more.
  const { id } = await makeContext(page, {
    name,
    time_zone: "Pacific/Kiritimati",
    accent: "teal",
  });
  await lastShown(page, id);
  const title = "Renew the permit";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Permit",
    tasks: [{ title }],
  });
  const [permit] = record.tasks as { id: string }[];
  await callContextTool(page, id, "set_task_dates", {
    id: permit?.id,
    due_date: "2027-03-08",
    defer_date: "2027-02-01",
  });
  await callContextTool(page, id, "set_recurrence", {
    id: permit?.id,
    recurrence: { kind: "years", every: 1 },
  });

  await page.clock.install({ time: new Date("2027-03-08T09:55:00Z") });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  // From its Entry, since Attention leaves out a Task that is Deferred.
  const { journal } = await openJournal(page, testInfo);
  await journal.getByRole("button", { name: opensPage(title) }).click();
  const opened = attention.getByRole("dialog", { name: title });
  const recurrence = opened.getByRole("button", { name: /^Recurrence Every year on / });
  await expect(recurrence).toHaveAccessibleName(
    /^Recurrence Every year on (8 March|March 8), Next due 8\sMar\s2028, Deferred until 2\sFeb\s2028\.$/,
  );

  await page.clock.fastForward("10:00");
  await expect(recurrence).toHaveAccessibleName(
    /^Recurrence Every year on (8 March|March 8), Closed today, next due 8\sMar\s2028, Deferred until 2\sFeb\s2028\.$/,
  );

  // On the narrowest phone, at the screen's own text size and at twice it, each day is whole on its
  // line and nothing runs past the row.
  const size = page.viewportSize();
  if (!size) throw new Error("The page has a size");
  await page.setViewportSize({ width: 320, height: size.height });
  const line = recurrence.locator(".inspector-line-sub");
  expect(await daysByLines(line)).toEqual({ "8 Mar 2028": 1, "2 Feb 2028": 1 });
  // It breaks between its clauses, and the row's icon and chevron are centred over it all, as the
  // icon of a line such as Drop's is.
  const clauses = await line.evaluate((shown) =>
    [...shown.children].map((clause) => {
      const range = document.createRange();
      range.selectNodeContents(clause);
      return {
        words: clause.textContent?.replace(/\s/g, " "),
        lines: range.getClientRects().length,
      };
    }),
  );
  expect(clauses).toEqual([
    { words: "Closed today,", lines: 1 },
    { words: "next due 8 Mar 2028,", lines: 1 },
    { words: "Deferred until 2 Feb 2028.", lines: 1 },
  ]);
  const row = await boxOf(recurrence);
  for (const icon of await recurrence.locator("svg").all()) {
    const { y, height } = await boxOf(icon);
    // Within 1px: the row's height counts the hairline over it.
    expect(Math.abs(y + height / 2 - (row.y + row.height / 2))).toBeLessThanOrEqual(1);
  }
  const drawn = await line.evaluate((shown) => Number.parseFloat(getComputedStyle(shown).fontSize));
  await atTextSize(line, drawn * 2);
  expect(await daysByLines(line)).toEqual({ "8 Mar 2028": 1, "2 Feb 2028": 1 });
  expect(await line.evaluate((shown) => shown.scrollWidth <= shown.clientWidth)).toBe(true);
  await page.setViewportSize(size);
  // Left on it, so the accessibility check sees the line.
  await settled(opened);
});

test("the line of a Task's next Occurrence follows its dates and its Recurrence as they change, and dropping the Task makes the Occurrence it says", async ({
  page,
}, testInfo) => {
  const title = "Descale the kettle";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const [kettle] = tasks;
  const today = await todayOf(page, id);
  const day = (days: number) => markDay(dayAfter(today, days), today);
  await callContextTool(page, id, "set_task_dates", {
    id: kettle?.id,
    due_date: dayAfter(today, 3),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: kettle?.id,
    recurrence: { kind: "days", every: 10 },
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await journal.getByRole("button", { name: opensPage(title) }).click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const opened = attention.getByRole("dialog", { name: title });
  const recurrence = opened.getByRole("button", { name: /^Recurrence / });
  const line = recurrence.locator(".inspector-line-sub");
  const due = opened.getByLabel("Due Date", { exact: true });
  const defer = opened.getByLabel("Defer Date", { exact: true });

  // A schedule with no Defer Date.
  await expect(line).toHaveText(`Next due ${day(13)}.`);

  // Given a Defer Date, then one so far before its Due Date that the next one's has come by today.
  await accepted(page, "set_task_dates", () => defer.fill(dayAfter(today, 1)));
  await expect(line).toHaveText(`Next due ${day(13)}, Deferred until ${day(11)}.`);
  await accepted(page, "set_task_dates", () => defer.fill(dayAfter(today, -20)));
  await expect(line).toHaveText(`Next due ${day(13)}.`);

  // Overdue, its schedule skips what was missed, from today.
  await accepted(page, "set_task_dates", () => due.fill(dayAfter(today, -17)));
  await expect(line).toHaveText(`Closed today, next due ${day(3)}.`);

  // An interval, from the day it is closed.
  await accepted(page, "set_task_dates", () => due.fill(dayAfter(today, 3)));
  await accepted(page, "set_task_dates", () => defer.fill(dayAfter(today, 1)));
  await recurrence.click();
  await accepted(page, "set_recurrence", () =>
    opened.getByRole("button", { name: /^A week after / }).click(),
  );
  await expect(line).toHaveText(`Closed today, next due ${day(7)}, Deferred until ${day(5)}.`);

  // With no Recurrence there is no next Occurrence to say.
  await recurrence.click();
  await accepted(page, "remove_recurrence", () =>
    opened.getByRole("button", { name: "No Recurrence" }).click(),
  );
  await expect(opened.getByRole("button", { name: "Recurrence None" })).toBeVisible();
  await expect(line).toHaveCount(0);
  await recurrence.click();
  await accepted(page, "set_recurrence", () =>
    opened.getByRole("button", { name: /^A week after / }).click(),
  );
  await expect(line).toBeVisible();

  // Under the value and ending where it ends, whole at the narrowest phone's width.
  await settled(opened);
  const size = page.viewportSize();
  if (!size) throw new Error("The page has a size");
  const { width, height } = size;
  for (const at of [width, 320]) {
    await page.setViewportSize({ width: at, height });
    const value = await boxOf(recurrence.getByText(/^A week after /));
    const said = await boxOf(line);
    expect(said.y).toBeGreaterThanOrEqual(value.y + value.height);
    expect(Math.abs(said.x + said.width - (value.x + value.width))).toBeLessThanOrEqual(1);
    expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.setViewportSize({ width, height });

  // Dropped, it makes the Occurrence the line said.
  await accepted(page, "drop_task", () => opened.getByRole("button", { name: /^Drop/ }).click());
  const { origin_entry } = await callContextTool(page, id, "get_task", { id: kettle?.id });
  const { tasks: occurrences } = await callContextTool(page, id, "get_entry", { id: origin_entry });
  expect(occurrences).toMatchObject([
    { id: kettle?.id, state: { is: "dropped" } },
    { due_date: dayAfter(today, 7), defer_date: dayAfter(today, 5), state: { is: "open" } },
  ]);
});

test("a recurring Task finished with no network says nothing of its next Occurrence, which its finish has yet to make", async ({
  page,
}, testInfo) => {
  const title = "Bleed the radiators";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const [radiators] = tasks;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: radiators?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: radiators?.id,
    recurrence: { kind: "days", every: 7 },
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await journal.getByRole("button", { name: opensPage(title) }).click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const opened = attention.getByRole("dialog", { name: title });
  const recurrence = opened.getByRole("button", { name: /^Recurrence Every 7 days/ });
  await expect(recurrence).toHaveAccessibleName(/ Next due /);

  // Its page stays open over Attention while it is finished from its Entry in the Journal.
  await page.context().setOffline(true);
  await showTab(page, testInfo, "Journal");
  await journal.getByRole("checkbox", { name: title, exact: true }).click();
  await expect(journal.getByRole("checkbox", { name: title, exact: true })).toBeChecked();
  await showTab(page, testInfo, "Attention");
  await expect(opened.getByRole("checkbox", { name: title, exact: true })).toBeChecked();
  await expect(recurrence).toBeVisible();
  await expect(recurrence).not.toHaveAccessibleName(/next due/i);
  await settled(opened);
});

test("a recurring Task due on the last day there is to write still opens its page, with its Recurrence and no next Occurrence under it", async ({
  page,
}, testInfo) => {
  const title = "Rewind the long clock";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const [clock] = tasks;
  // A Friday, so the next one is past the year 9999, where a day has no YYYY-MM-DD.
  await callContextTool(page, id, "set_task_dates", { id: clock?.id, due_date: "9999-12-31" });
  await callContextTool(page, id, "set_recurrence", {
    id: clock?.id,
    recurrence: { kind: "weeks", every: 1, on: ["friday"] },
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await journal.getByRole("button", { name: opensPage(title) }).click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const opened = attention.getByRole("dialog", { name: title });
  await expect(opened.getByRole("button", { name: /^Recurrence/ })).toHaveAccessibleName(
    "Recurrence Every week on Friday",
  );
  await settled(opened);
});

test("a recurring Task finished from its round control in Attention is said with the day its next Occurrence is Deferred until, unless that day has come, and the days said are those of the Occurrence made", async ({
  page,
}, testInfo) => {
  const [filter, gutters] = ["Change the filter", "Clear the gutters"];
  const { id, tasks } = await contextWith(page, testInfo, [filter, gutters]);
  const today = await todayOf(page, id);
  const day = (days: number) => markDay(dayAfter(today, days), today);
  // Both every 10 days: the next filter is Deferred from its Due Date by 2 days, so until a day to
  // come, and the next gutters by 10, so until today, which defers nothing.
  for (const [task, gap] of [
    [tasks[0], 2],
    [tasks[1], 10],
  ] as const) {
    await callContextTool(page, id, "set_task_dates", {
      id: task?.id,
      due_date: today,
      defer_date: dayAfter(today, -gap),
    });
    await callContextTool(page, id, "set_recurrence", {
      id: task?.id,
      recurrence: { kind: "days", every: 10 },
    });
  }

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const said = (title: string) => attention.getByRole("status").filter({ hasText: title });
  await accepted(page, "finish_task", () =>
    attention.getByRole("checkbox", { name: gutters, exact: true }).check(),
  );
  await expect(said(gutters)).toHaveText(`Finished “${gutters}”. Next due ${day(10)}.`);

  // Unsent, it is said with Reopen and nothing of an Occurrence its finish has yet to make.
  await page.context().setOffline(true);
  await attention.getByRole("checkbox", { name: filter, exact: true }).click();
  await expect(said(filter)).toHaveText(`Finished “${filter}”. Reopen`);
  // Its Defer Date moved elsewhere meanwhile, the close goes by the new one, and so does the line.
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    defer_date: dayAfter(today, -3),
  });
  await accepted(page, "finish_task", () => page.context().setOffline(false));
  await expect(said(filter)).toHaveText(
    `Finished “${filter}”. Next due ${day(10)}, Deferred until ${day(7)}.`,
  );
  await expect(said(filter).getByRole("button")).toHaveCount(0);
  await expect(said(filter)).toBeFocused();

  // The days said are those of the Occurrence made.
  const { origin_entry } = await callContextTool(page, id, "get_task", { id: tasks[0]?.id });
  const { tasks: occurrences } = await callContextTool(page, id, "get_entry", { id: origin_entry });
  expect(occurrences).toContainEqual(
    expect.objectContaining({
      title: filter,
      due_date: dayAfter(today, 10),
      defer_date: dayAfter(today, 7),
    }),
  );
});

test("the line said of a recurring Task finished in Attention keeps each day whole on its line, and breaks a word longer than the line, at every width from a 320px phone's", async ({
  page,
}, testInfo) => {
  const title = `Renew the ${"Haftpflichtversicherung".repeat(3)}`;
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const [insurance] = tasks;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", {
    id: insurance?.id,
    due_date: today,
    defer_date: dayAfter(today, -5),
  });
  // Next year's, so each day is said with its year, at its longest.
  await callContextTool(page, id, "set_recurrence", {
    id: insurance?.id,
    recurrence: { kind: "years", every: 1 },
  });

  const size = page.viewportSize();
  if (!size) throw new Error("The page has a size");
  const { height } = size;
  await page.setViewportSize({ width: 320, height });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await accepted(page, "finish_task", () =>
    attention.getByRole("checkbox", { name: title, exact: true }).check(),
  );
  const said = attention.getByRole("status").filter({ hasText: title });
  await expect(said).toContainText("Deferred until");
  // Wider a little at a time, so the line's end falls on each part of a day in turn.
  for (let width = 320; width <= 440; width += 8) {
    await page.setViewportSize({ width, height });
    expect(Object.values(await daysByLines(said)), `at ${width}px`).toEqual([1, 1]);
    const past = await said.evaluate((line) => line.scrollWidth - line.clientWidth);
    expect(past, `how far its words run past its side at ${width}px`).toBe(0);
  }
  await page.setViewportSize({ width: 320, height });
});

test("a recurring Task finished with no network, when it was finished elsewhere first and its dates then changed, is said with no day, since this finish made no Occurrence, and no Reopen, which would leave two open", async ({
  page,
}, testInfo) => {
  const title = "Flush the boiler";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const [boiler] = tasks;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: boiler?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: boiler?.id,
    recurrence: { kind: "days", every: 10 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const round = attention.getByRole("checkbox", { name: title, exact: true });
  await expect(round).toBeVisible();
  await page.context().setOffline(true);
  await round.click();
  const said = attention.getByRole("status").filter({ hasText: title });
  await expect(said).toHaveText(`Finished “${title}”. Reopen`);

  await callContextTool(page, id, "finish_task", { id: boiler?.id });
  // The next Occurrence is due 10 days on. The finished Task's own dates, moved since, would give
  // another day.
  await callContextTool(page, id, "set_task_dates", {
    id: boiler?.id,
    due_date: dayAfter(today, 15),
    defer_date: dayAfter(today, 12),
  });
  await accepted(page, "finish_task", () => page.context().setOffline(false));
  await expect(said).toHaveText(`Finished “${title}”.`);
  await expect(said.getByRole("button")).toHaveCount(0);
});

test("a recurring Task finished from search is said with the day its next Occurrence is Deferred until", async ({
  page,
}, testInfo) => {
  const title = `Rotate the mattress ${crypto.randomUUID().replaceAll("-", "")}`;
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const [mattress] = tasks;
  const today = await todayOf(page, id);
  const day = (days: number) => markDay(dayAfter(today, days), today);
  await callContextTool(page, id, "set_task_dates", {
    id: mattress?.id,
    due_date: dayAfter(today, 3),
    defer_date: dayAfter(today, 1),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: mattress?.id,
    recurrence: { kind: "days", every: 10 },
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(title);
  const found = journal.getByRole("region", { name: "Found" });
  await found.getByRole("button", { name: `Finish “${title}”`, exact: true }).click();
  // Each day kept whole by no-break spaces, which this match, unlike `toHaveText`, tells apart.
  const [due, deferred] = [day(13), day(11)].map((said) => said.replaceAll(" ", "\u00a0"));
  await expect(
    heard(page, `Finished “${title}”. Next due ${due}, Deferred until ${deferred}.`),
  ).toHaveCount(1);
});
