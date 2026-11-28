import type { Locator, Page } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  openJournal,
  opensPage,
  test,
} from "./fixtures.ts";

// A Task reads alike wherever it is shown (section 8.3): in Attention, its weeks ahead, the Journal
// and search, its days as "3 Dec", its marks told apart, its title in its own direction.

// The Device writes a day "Nov 28" in its own locale; a Task's marks write it "28 Nov" whatever it.
test.use({ locale: "en-US" });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A day as a Task's marks say it, "28 Nov", and "28 Nov 2027" with its year. */
function said(day: string, withYear = false): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return `${date} ${MONTHS[month - 1]}${withYear ? ` ${year}` : ""}`;
}

/** The day `days` after a day, by the calendar. */
function after(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** Today in the Context, by its settings. */
async function todayOf(page: Page, id: string): Promise<string> {
  const { today } = await callContextTool(page, id, "get_settings", {});
  return today as string;
}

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
  const marks = `Due today, Recurring, Delegated to Priya Raman since ${said(today)}`;
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(
    attention.getByRole("button", { name: opensPage(plants) }),
  ).toHaveAccessibleDescription(marks);
  await expect(
    attention.getByRole("button", { name: opensPage(keys) }),
  ).toHaveAccessibleDescription("Taken back today");

  const { journal } = await openJournal(page, testInfo);
  await expect(journalTask(journal, plants)).toMatchAriaSnapshot(
    `- listitem:\n  - checkbox "${plants}"\n  - text: ${plants} ${marks}\n  - button "Dates for ${plants}"`,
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
  const ofThisYear = today.endsWith("-01-01") ? after(today, 1) : `${year}-01-01`;
  await callContextTool(page, id, "set_task_dates", { id: passport?.id, due_date: lastYear });
  await callContextTool(page, id, "set_task_dates", { id: dentist?.id, due_date: nextYear });
  await callContextTool(page, id, "set_task_dates", { id: gutters?.id, due_date: ofThisYear });
  await page.goto("/");

  // Overdue since last year, its row says its year, and one Overdue this year does not.
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const passportRow = attention.getByRole("button", { name: opensPage(late) });
  await expect(passportRow).toHaveAccessibleDescription(`Due ${said(lastYear, true)}, Overdue`);
  await expect(passportRow).toContainText(`${said(lastYear, true)}, Overdue`);
  const guttersRow = attention.getByRole("button", { name: opensPage(thisYear) });
  await expect(guttersRow).toHaveAccessibleDescription(`Due ${said(ofThisYear)}, Overdue`);

  const { journal } = await openJournal(page, testInfo);
  await expect(journalTask(journal, later).getByText(/^Due /)).toHaveText(
    `Due ${said(nextYear, true)}`,
  );
  await expect(journalTask(journal, thisYear).getByText(/^Due /)).toHaveText(
    `Due ${said(ofThisYear)}, Overdue`,
  );
});

test("a title in Arabic reads right to left, at its row's end, in Attention, in the Journal and in its page's title field", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Arabic");
  const title = "جدد بوليصة تأمين السيارة";
  await callContextTool(page, id, "record_entry", { words: "Car", tasks: [{ title }] });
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
  const field = attention.getByRole("dialog", { name: title }).getByLabel("Title", { exact: true });
  await expect(field).toHaveValue(title);
  // A field's direction is its words', each line set from its own start (unicode-bidi: plaintext).
  expect(await field.evaluate((element) => element.matches(":dir(rtl)"))).toBe(true);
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
  await callContextTool(page, id, "set_task_dates", { id: booking?.id, due_date: after(today, 3) });
  await callContextTool(page, id, "set_task_dates", {
    id: watering?.id,
    due_date: after(today, 2),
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
  await expect(row.locator(".attention-row-lead")).toHaveText(`Due ${said(after(today, 3))}`);
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(row.locator(".attention-row-chevron")).toHaveCount(0);
  const control = row.getByRole("checkbox", { name: vet, exact: true });
  await expect(control).toHaveAccessibleDescription(`Due ${said(after(today, 3))}`);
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
