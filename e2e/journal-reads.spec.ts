import {
  callContextTool,
  contextOfOwn,
  entryAction,
  expect,
  holdNext,
  openJournal,
  test,
} from "./fixtures.ts";

// Every read the Journal makes drops an answer a later read or a change overtook (CODING_STANDARDS.md,
// Reads and changes): each journey holds one answer with `holdNext()` while the Journal moves on, and
// lets it through once a newer one shows. Each makes a Context of its own, so what the Journal reads
// is its own. The changes are made elsewhere, by `page.request`, which no hold catches. The live
// channel waits on the Journal's read of each change before bringing the next, so a read of one
// record is overtaken by one the screen makes itself: the Journal reads an Entry a Follow-up is
// recorded to, and a Task whose Unsent finish was answered. A second hold keeps the channel's next read
// of it out, so what shows once the first answer is let through is that answer or none.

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

test("an earlier page read while an Entry on it is deleted elsewhere is read again, without it", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Earlier page");
  const tag = crypto.randomUUID().slice(0, 8);
  // A page is 50 Entries, so these five are on the page before the first shown.
  const old: string[] = [];
  for (let at = 1; at <= 5; at++) {
    const { record } = await callContextTool(page, id, "record_entry", {
      words: `Old ${at} ${tag}`,
    });
    old.push(record.id);
  }
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, id, "record_entry", { words: `Newer ${at} ${tag}` });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);

  // The earlier page is held, its answer holding all five; meanwhile one of them is deleted, and
  // the Journal hears of it.
  const held = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/list_entries$`));
  await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
  await held.asked();
  const heardOf = page.waitForResponse(new RegExp(`/api/contexts/${id}/tools/get_entry$`));
  await callContextTool(page, id, "delete_entry", { id: old[2] });
  await heardOf;

  // The answer from before the delete is dropped, and the page read again shows the four left.
  await held.release();
  await expect(entries).toHaveCount(54);
  await expect(entries.filter({ hasText: `Old 1 ${tag}` })).toHaveCount(1);
  await expect(entries.filter({ hasText: `Old 3 ${tag}` })).toHaveCount(0);
});
