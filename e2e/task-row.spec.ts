import type { Locator } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  dayAfter,
  enterSearch,
  expect,
  markDay,
  onPhone,
  openJournal,
  opensPage,
  test,
  todayOf,
} from "./fixtures.ts";

// A Task reads alike wherever it is shown (section 8.3): in Attention, its weeks ahead, the Journal
// and search, its days as "3 Dec", its marks told apart, its title in its own direction.

// The Device writes a day "Nov 28" in its own locale; a Task's marks write it "28 Nov" whatever it.
test.use({ locale: "en-US" });

/** A Task's row in the Journal, under the Entry it hangs off. */
function journalTask(journal: Locator, title: string): Locator {
  return journal
    .locator("li.task")
    .filter({ has: journal.page().getByRole("checkbox", { name: title, exact: true }) });
}

test("a Task's marks are told apart with commas, and nothing trails, in Attention, the Journal and search", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Marks told apart");
  const [plants, keys] = ["Water the ferns on the landing", "Copy the spare keys"];
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Chores",
    tasks: [{ title: plants }, { title: keys }],
  });
  const [ferns, copying] = record.tasks as { id: string }[];
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: ferns?.id, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: ferns?.id,
    recurrence: { kind: "days", every: 7 },
  });
  const { record: priya } = await callContextTool(page, id, "create_person", {
    name: "Priya Raman",
  });
  await callContextTool(page, id, "delegate_task", { id: ferns?.id, person_id: priya.id });
  // Taken back, it comes up with nothing else to say of it.
  await callContextTool(page, id, "delegate_task", { id: copying?.id, person_id: priya.id });
  await callContextTool(page, id, "take_back_task", { id: copying?.id });
  const others = `Recurring, Delegated to Priya Raman since ${markDay(today, today)}`;
  const marks = `Due today, ${others}`;
  await page.goto("/");

  // In Attention the mark a row leads with is in its name, and every other in its description, so
  // each is heard once.
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const plantsRow = attention.getByRole("button", { name: opensPage(plants) });
  await expect(plantsRow).toHaveAccessibleName(`Open “${plants}”, Due today`);
  await expect(plantsRow).toHaveAccessibleDescription(others);
  const keysRow = attention.getByRole("button", { name: opensPage(keys) });
  await expect(keysRow).toHaveAccessibleName(`Open “${keys}”, Taken back today`);
  await expect(keysRow).toHaveAccessibleDescription("");

  const { journal } = await openJournal(page, testInfo);
  await expect(journalTask(journal, plants)).toMatchAriaSnapshot(
    `- listitem:\n  - checkbox "${plants}"\n  - button "Open “${plants}”": ${plants}\n  - text: ${marks}\n  - button "Dates for ${plants}"`,
  );

  const search = await enterSearch(page);
  await search.fill("ferns");
  const found = journal.getByRole("region", { name: "Found" });
  await expect(
    found.getByRole("link", { name: new RegExp(`^Task, ${plants} `) }),
  ).toHaveAccessibleName(new RegExp(`^Task, ${plants} Today · .+ · ${marks}$`));
});

test("a Task's day says its year only when it is not this year, in Attention and in the Journal", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Years");
  const [late, later, thisYear] = [
    "Renew the passport",
    "Book the dentist for the new year",
    "Clear the gutters",
  ];
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Dates",
    tasks: [{ title: late }, { title: later }, { title: thisYear }],
  });
  const [passport, dentist, gutters] = record.tasks as { id: string }[];
  const today = await todayOf(page, id);
  const year = Number(today.slice(0, 4));
  const lastYear = `${year - 1}-12-30`;
  const nextYear = `${year + 1}-01-04`;
  // A day of this year that is not today, so it is said as a day.
  const ofThisYear = today.endsWith("-01-01") ? dayAfter(today, 1) : `${year}-01-01`;
  await callContextTool(page, id, "set_task_dates", { id: passport?.id, due_date: lastYear });
  await callContextTool(page, id, "set_task_dates", { id: dentist?.id, due_date: nextYear });
  await callContextTool(page, id, "set_task_dates", { id: gutters?.id, due_date: ofThisYear });
  await page.goto("/");

  // Overdue since last year, its row says its year, and one Overdue this year does not.
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const passportRow = attention.getByRole("button", { name: opensPage(late) });
  await expect(passportRow).toHaveAccessibleName(
    `Open “${late}”, ${markDay(lastYear, today)}, Overdue`,
  );
  await expect(passportRow).toContainText(`${markDay(lastYear, today)}, Overdue`);
  const guttersRow = attention.getByRole("button", { name: opensPage(thisYear) });
  await expect(guttersRow).toHaveAccessibleName(
    `Open “${thisYear}”, ${markDay(ofThisYear, today)}, Overdue`,
  );

  const { journal } = await openJournal(page, testInfo);
  await expect(journalTask(journal, later).getByText(/^Due /)).toHaveText(
    `Due ${markDay(nextYear, today)}`,
  );
  await expect(journalTask(journal, thisYear).getByText(/^Due /)).toHaveText(
    `Due ${markDay(ofThisYear, today)}, Overdue`,
  );
});

test("a title in Arabic reads right to left, at its row's end, in Attention, in the Journal and in its page's title field", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Arabic");
  const title = "جدد بوليصة تأمين السيارة";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Car",
    tasks: [{ title }],
  });
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const open = attention.getByRole("button", { name: opensPage(title) });
  const shown = open.locator(".task-title");
  await expect(shown).toHaveCSS("direction", "rtl");
  // Its words end at its left and start at the right of the room it has, as Arabic is set.
  const ends = await shown.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const words = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return { right: box.right - words.right, left: words.left - box.left };
  });
  expect(ends.right).toBeLessThan(1);
  expect(ends.left).toBeGreaterThan(10);

  await open.click();
  await expect(attention.getByRole("dialog", { name: title })).toBeVisible();
  const field = attention.getByRole("dialog").getByLabel("Title", { exact: true });
  await expect(field).toHaveValue(title);
  // A field's direction is its words', each line set from its own start (unicode-bidi: plaintext).
  const direction = () =>
    field.evaluate((element) => (element.matches(":dir(rtl)") ? "rtl" : "ltr"));
  expect(await direction()).toBe("rtl");
  // Renamed elsewhere, to English and back, the field takes each title's own direction.
  const english = "Renew the car insurance";
  await callContextTool(page, id, "rename_task", { id: record.tasks[0].id, title: english });
  await expect(field).toHaveValue(english);
  expect(await direction()).toBe("ltr");
  await callContextTool(page, id, "rename_task", { id: record.tasks[0].id, title });
  await expect(field).toHaveValue(title);
  expect(await direction()).toBe("rtl");
  await attention.getByRole("button", { name: "Back to Attention", exact: true }).click();

  const { journal } = await openJournal(page, testInfo);
  await expect(journalTask(journal, title).locator(".task-title")).toHaveCSS("direction", "rtl");
});

test("the weeks ahead draws a Task as Attention's one-line row, finished from its round control, with no page to open", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Weeks ahead rows");
  const [vet, plants] = ["Book the vet", "Water the plants"];
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Coming up",
    tasks: [{ title: vet }, { title: plants }],
  });
  const [booking, watering] = record.tasks as { id: string }[];
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", {
    id: booking?.id,
    due_date: dayAfter(today, 3),
  });
  await callContextTool(page, id, "set_task_dates", {
    id: watering?.id,
    due_date: dayAfter(today, 2),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: watering?.id,
    recurrence: { kind: "days", every: 7 },
  });
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const row = ahead.locator("li.attention-row").filter({ hasText: vet });
  // One line, as Attention's rows: its title, its mark at its end, no chevron, no calendar, no page.
  await expect(row.locator(".attention-row-lead")).toHaveText(
    `Due ${markDay(dayAfter(today, 3), today)}`,
  );
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(row.locator(".attention-row-chevron")).toHaveCount(0);
  const control = row.getByRole("checkbox", { name: vet, exact: true });
  await expect(control).toHaveAccessibleDescription(`Due ${markDay(dayAfter(today, 3), today)}`);
  const box = await row.boundingBox();
  expect(box?.height).toBeLessThan(50);

  // An Occurrence to come is drawn as a row too, marked as not made yet, with nothing to finish.
  const toCome = ahead.locator("li.future-occurrence").first();
  await expect(toCome.locator(".task-title")).toHaveText(plants);
  await expect(toCome).toContainText("Not made yet");
  await expect(toCome.getByRole("checkbox")).toHaveCount(0);

  // Finished from its round control, it leaves the weeks ahead and is said at Attention's top.
  await control.click();
  await expect(row).toHaveCount(0);
  await expect(attention.getByRole("status").filter({ hasText: vet })).toHaveText(
    `Finished “${vet}”. Reopen`,
  );
});

test("in the Journal a Task's title opens its page in Attention, and only its round control finishes it", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Title opens");
  const title = "Return the library books";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title }],
  });
  const task = record.tasks[0].id as string;
  await page.goto("/");

  const { journal } = await openJournal(page, testInfo);
  const row = journalTask(journal, title);
  const control = row.getByRole("checkbox", { name: title, exact: true });
  const opener = row.getByRole("button", { name: `Open “${title}”`, exact: true });
  await expect(opener).toHaveText(title);

  // The control's target is its own, 44px on a touch screen, and the title's begins where it ends.
  const [controlBox, openerBox] = [await boxOf(control), await boxOf(opener)];
  // The title's target fills the row's height.
  expect(openerBox.height).toBeCloseTo((await boxOf(row)).height, 0);
  if (onPhone(testInfo)) {
    expect(controlBox.width).toBeGreaterThanOrEqual(44);
    expect(controlBox.height).toBeGreaterThanOrEqual(44);
  }
  expect(openerBox.x).toBeGreaterThanOrEqual(controlBox.x + controlBox.width - 0.5);

  // A tap on the title opens the Task's page in Attention, as a Run's fold opens a Project's, and
  // leaves the Task open; on a desktop the Journal stays where it was.
  const scrolled = () => journal.locator(".peer-body").evaluate((element) => element.scrollTop);
  const before = onPhone(testInfo) ? 0 : await scrolled();
  await opener.click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("dialog", { name: title })).toBeVisible();
  if (!onPhone(testInfo)) {
    await expect(row).toBeInViewport();
    expect(await scrolled()).toBe(before);
  }
  await attention.getByRole("button", { name: "Back to Attention", exact: true }).click();

  // In between, Attention's layer opens over the Journal to show it.
  if (!onPhone(testInfo)) {
    await page.setViewportSize({ width: 1000, height: 800 });
    await opener.click();
    await expect(attention.getByRole("dialog", { name: title })).toBeVisible();
    await attention.getByRole("button", { name: "Back to Attention", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 800 });
  }

  // Back in the Journal the Task is still open, as the tap on its title left it, and its round
  // control alone finishes it.
  await openJournal(page, testInfo);
  await expect(control).not.toBeChecked();
  expect((await callContextTool(page, id, "get_task", { id: task })).state.is).toBe("open");
  await control.click();
  await expect(control).toBeChecked();
  await expect
    .poll(async () => (await callContextTool(page, id, "get_task", { id: task })).state.is)
    .toBe("finished");
});
