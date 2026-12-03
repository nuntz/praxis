import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  contextWith,
  entryAction,
  expect,
  holdAnswers,
  holdNext,
  openJournal,
  opensPage,
  test,
} from "./fixtures.ts";

// The Journal's reads and the changes it hears of meanwhile, in either order (CODING_STANDARDS.md,
// Reads and changes). Each journey makes a Context of its own, so what the Journal reads is its
// own, and makes its changes elsewhere, by `page.request`, which no hold catches.
//
// A read of one record drops an answer a later read of it or a change overtook: each such journey
// holds one answer with `holdNext()` while the Journal moves on, and lets it through once a newer
// one shows. The live channel waits on the Journal's read of each change before bringing the next,
// so a read of one record is overtaken by one the screen makes itself: the Journal reads an Entry a
// Follow-up is recorded to, and a Task whose Unsent finish was answered. A second hold keeps the
// channel's next read of it out, so what shows once the first answer is let through is that answer
// or none.
//
// A page of Entries is never dropped for a change, as a burst of them would hold it from showing:
// what the changes' own reads found while it was out is shown over it once it lands. So each
// journey of a page holds every `list_entries` after the first, and every read of an Entry or a
// Task after the changes': a page read again, or a record read after it, would mend what a page
// shown as it was answered got wrong.

/** The screen's read of one record with a tool, once answered. */
function readOf(page: Page, context: string, tool: string, id: string) {
  return page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/contexts/${context}/tools/${tool}`) &&
      response.request().postDataJSON().id === id,
  );
}

/** An Entry's words as kept, read from its editor, which is closed again. */
async function wordsKept(page: Page, entry: Locator, testInfo: TestInfo) {
  await (await entryAction(entry, "Edit", testInfo)).click();
  const editor = page.getByRole("dialog", { name: /^The Entry of / });
  const words = await editor
    .getByRole("textbox", { name: "The Entry's words", exact: true })
    .inputValue();
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  return words;
}

test("an Entry changed elsewhere while the Journal reads it shows its newest words once that read is in", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Twice changed");
  const tag = crypto.randomUUID().slice(0, 8);
  let { record: entry } = await callContextTool(page, id, "record_entry", {
    words: `Rent is 900 ${tag}`,
  });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const shown = journal.locator(`[id="entry-${entry.id}"]`);
  await expect(shown).toBeVisible();
  const reading = new RegExp(`/api/contexts/${id}/tools/get_entry$`);

  // The channel's read of the first change is held, its answer the words that change made, and the
  // channel waits on it; meanwhile the Entry changes again.
  const held = await holdNext(page, reading);
  ({ record: entry } = await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    version: entry.version,
    words: `Rent is 910 ${tag}`,
  }));
  await held.asked();
  await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    version: entry.version,
    words: `Rent is 920 ${tag}`,
  });

  // A Follow-up recorded to it reads it, as it now is.
  await (await entryAction(shown, "Follow up", testInfo)).click();
  const readAgain = page.waitForResponse(reading);
  await composer.fill(`Paid ${tag}`);
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  await readAgain;

  // The held answer, from before the second change, is dropped; the channel's read of that change
  // is held, so the words are the Follow-up's read's.
  const next = await holdNext(page, reading);
  await held.release();
  await next.asked();
  await (await entryAction(shown, "Edit", testInfo)).click();
  const words = page
    .getByRole("dialog", { name: /^The Entry of / })
    .getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(words).toHaveValue(`Rent is 920 ${tag}`);
  await next.release();
});

test("a Task renamed elsewhere while the Journal reads it shows its newest title once that read is in", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Renamed");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record } = await callContextTool(page, id, "record_entry", {
    words: `Gutters ${tag}`,
    tasks: [{ title: `Clear the gutters ${tag}` }],
  });
  const [task] = record.tasks as { id: string }[];
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  const box = entry.getByRole("checkbox", { name: `Clear the gutters ${tag}`, exact: true });
  await expect(box).toBeVisible();

  // Finished with no network, it waits Unsent. Once the network is back the finish is sent and its
  // answer held, and the channel's read of the finish is held too, its answer the title then.
  await page.context().setOffline(true);
  await box.check();
  await expect(entry.getByText("Finished, Unsent", { exact: true })).toBeVisible();
  const reading = new RegExp(`/api/contexts/${id}/tools/get_task$`);
  const finished = await holdNext(page, /\/tools\/finish_task$/);
  const held = await holdNext(page, reading);
  await page.context().setOffline(false);
  await finished.asked();
  await held.asked();
  // Meanwhile the Task is renamed, which the channel brings only once its read of the finish is in.
  await callContextTool(page, id, "rename_task", { id: task?.id, title: `Unblock ${tag}` });

  // The finish's answer in, the Task is read as it now is.
  const readAgain = page.waitForResponse(reading);
  await finished.release();
  await readAgain;
  const renamed = entry.getByRole("checkbox", { name: `Unblock ${tag}`, exact: true });
  await expect(renamed).toBeChecked();

  // The held answer, from before the rename, is dropped; the channel's read of the rename is held,
  // so the title is the one the finish's read gave.
  const next = await holdNext(page, reading);
  await held.release();
  await next.asked();
  await expect(renamed).toBeChecked();
  await expect(entry.getByRole("checkbox")).toHaveCount(1);
  await next.release();
});

test("an earlier page, its answer held while Entries on it are deleted and edited elsewhere, shows them as they now are", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Earlier page");
  const tag = crypto.randomUUID().slice(0, 8);
  // A page is 50 Entries, so these five are on the page before the first shown.
  const old: { id: string; version: number }[] = [];
  for (let at = 1; at <= 5; at++) {
    const { record } = await callContextTool(page, id, "record_entry", {
      words: `Old ${at} ${tag}`,
    });
    old.push(record);
  }
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, id, "record_entry", { words: `Newer ${at} ${tag}` });
  }
  const [first, , third] = old;
  if (!first || !third) throw new Error("Five Entries were recorded");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);

  // The earlier page is held, its answer holding all five, and so is every page read after it;
  // meanwhile one of them is deleted and another edited, and the Journal reads each.
  const pages = await holdAnswers(page, "list_entries");
  await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
  await pages.sent({});
  const heard = [readOf(page, id, "get_entry", third.id), readOf(page, id, "get_entry", first.id)];
  await callContextTool(page, id, "delete_entry", { id: third.id });
  await callContextTool(page, id, "edit_entry", {
    id: first.id,
    version: first.version,
    words: `Old 1 edited ${tag}`,
  });
  await Promise.all(heard);

  // The answer from before the changes shows, without the deleted Entry and with the edited one's
  // words as they now are, and nothing reads either again.
  const entryReads = await holdAnswers(page, "get_entry");
  await pages.release();
  await expect(entries).toHaveCount(54);
  await expect(journal.locator(`[id="entry-${third.id}"]`)).toHaveCount(0);
  await expect(entries.first()).toHaveAttribute("id", `entry-${first.id}`);
  expect(await wordsKept(page, entries.first(), testInfo)).toBe(`Old 1 edited ${tag}`);
  await entryReads.stop();
  await pages.stop();
});

test("the newest page, its answer held while Entries on it are deleted and edited and a Task on one finished elsewhere, shows each as it now is", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Newest page");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: lease } = await callContextTool(page, id, "record_entry", {
    words: `Old lease ${tag}`,
  });
  const { record: rent } = await callContextTool(page, id, "record_entry", {
    words: `Rent is 900 ${tag}`,
  });
  const title = `Clear the gutters ${tag}`;
  const { record: gutters } = await callContextTool(page, id, "record_entry", {
    words: `Gutters ${tag}`,
    tasks: [{ title }],
  });
  await callContextTool(page, id, "record_entry", { words: `Untouched ${tag}` });
  const [clear] = gutters.tasks as { id: string }[];
  if (!clear) throw new Error("The Entry was recorded with its Task");

  // The Journal's first read is held, and every page read after it.
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await pages.sent({});

  // Meanwhile, elsewhere, one Entry is deleted, another edited, and a Task on a third finished:
  // the Journal reads each record as it hears of its change.
  const heard = [
    readOf(page, id, "get_entry", lease.id),
    readOf(page, id, "get_entry", rent.id),
    readOf(page, id, "get_task", clear.id),
  ];
  await callContextTool(page, id, "delete_entry", { id: lease.id });
  await callContextTool(page, id, "edit_entry", {
    id: rent.id,
    version: rent.version,
    words: `Rent is 950 ${tag}`,
  });
  await callContextTool(page, id, "finish_task", { id: clear.id });
  await Promise.all(heard);

  // The answer from before the changes shows each record as those reads found it, with no read
  // after it to mend it.
  const entryReads = await holdAnswers(page, "get_entry");
  const taskReads = await holdAnswers(page, "get_task");
  await pages.release();
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(3);
  await expect(journal.locator(`[id="entry-${lease.id}"]`)).toHaveCount(0);
  await expect(
    journal
      .locator(`[id="entry-${gutters.id}"]`)
      .getByRole("checkbox", { name: title, exact: true }),
  ).toBeChecked();
  expect(await wordsKept(page, journal.locator(`[id="entry-${rent.id}"]`), testInfo)).toBe(
    `Rent is 950 ${tag}`,
  );
  await taskReads.stop();
  await entryReads.stop();
  await pages.stop();
});

test("an Entry older than the newest page, edited while that page is read, shows only once its own page is, in its place", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Older edited");
  const tag = crypto.randomUUID().slice(0, 8);
  const old: { id: string; version: number }[] = [];
  for (let at = 1; at <= 5; at++) {
    const { record } = await callContextTool(page, id, "record_entry", {
      words: `Old ${at} ${tag}`,
    });
    old.push(record);
  }
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, id, "record_entry", { words: `Newer ${at} ${tag}` });
  }
  const [, , third] = old;
  if (!third) throw new Error("Five Entries were recorded");
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await pages.sent({});

  // Edited while the newest page is out, it is read as the Journal hears of it.
  const heard = readOf(page, id, "get_entry", third.id);
  await callContextTool(page, id, "edit_entry", {
    id: third.id,
    version: third.version,
    words: `Old 3 edited ${tag}`,
  });
  await heard;

  // The newest page shows, and the Entry, older than all it holds, is not shown below it.
  await pages.release();
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);
  await expect(journal.locator(`[id="entry-${third.id}"]`)).toHaveCount(0);
  await expect(entries.first()).toHaveText(new RegExp(`Newer 1 ${tag}`));

  // Its own page brings it, in its place, with its words as they now are.
  await pages.stop();
  await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
  await expect(entries).toHaveCount(55);
  await expect(entries.nth(2)).toHaveAttribute("id", `entry-${third.id}`);
  expect(await wordsKept(page, entries.nth(2), testInfo)).toBe(`Old 3 edited ${tag}`);
});

test("an Entry opened from a Task's page while the Journal is first read, as changes come, is brought once that read is in", async ({
  page,
}, testInfo) => {
  const { id } = await contextWith(page, testInfo, ["Call the plumber"]);
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  await pages.sent({});

  // Opened while the Journal's first page is out, the Entry waits for it.
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: opensPage("Call the plumber") })
    .click();
  await attention
    .getByRole("dialog", { name: "Call the plumber" })
    .getByRole("link", { name: "From its Entry" })
    .click();

  // Meanwhile Entries are recorded elsewhere, and the Journal reads each as it hears of it.
  const tag = crypto.randomUUID().slice(0, 8);
  for (const words of [`Lunch ${tag}`, `Tea ${tag}`]) {
    const read = page.waitForResponse(`**/api/contexts/${id}/tools/get_entry`);
    await callContextTool(page, id, "record_entry", { words });
    await read;
  }
  const journal = page.getByRole("region", { name: "Journal" });
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(0);

  // The first page in, the Entry is brought into view, with those recorded since after it.
  await pages.release();
  await expect(entries.filter({ hasText: "Errands" })).toBeFocused();
  await expect(entries).toHaveText([
    /Errands/,
    new RegExp(`Lunch ${tag}`),
    new RegExp(`Tea ${tag}`),
  ]);
  await pages.stop();
});

test("an Entry deleted elsewhere while the newest page is read never shows, though its own read is still out", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Deleted under");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: lease } = await callContextTool(page, id, "record_entry", {
    words: `Old lease ${tag}`,
  });
  await callContextTool(page, id, "record_entry", { words: `Kept ${tag}` });
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await pages.sent({});

  // Deleted meanwhile, it is read as the Journal hears of it, and that read is held.
  const entryReads = await holdAnswers(page, "get_entry");
  await callContextTool(page, id, "delete_entry", { id: lease.id });
  await entryReads.sent({ id: lease.id });

  // The page shows without it, from before its read is in, and it never comes.
  await pages.release();
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveText([new RegExp(`Kept ${tag}`)]);
  await expect(journal.locator(`[id="entry-${lease.id}"]`)).toHaveCount(0);
  await entryReads.stop();
  await expect(entries).toHaveText([new RegExp(`Kept ${tag}`)]);
  await pages.stop();
});
