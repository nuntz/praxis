import type { Locator, Page, TestInfo, WebSocketRoute } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  contextWith,
  entryAction,
  expect,
  heard,
  holdAnswers,
  holdCall,
  holdLiveChanges,
  holdNext,
  MUTED,
  openJournal,
  opensPage,
  routeOnce,
  sentTo,
  showTab,
  test,
  todayOf,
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
// what the changes showed or took off while it was out is done again over it once it lands. So each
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
async function expectWordsKept(page: Page, entry: Locator, words: string, testInfo: TestInfo) {
  await (await entryAction(entry, "Edit", testInfo)).click();
  const editor = page.getByRole("dialog", { name: /^The Entry of / });
  await expect(editor.getByRole("textbox", { name: "The Entry's words", exact: true })).toHaveValue(
    words,
  );
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
}

/** The ids of the Entries the Journal shows, in order, once they are these. */
async function expectShown(journal: Locator, ids: string[]) {
  await expect
    .poll(() =>
      journal
        .getByTestId("entry")
        .evaluateAll((shown) => shown.map((entry) => entry.id.replace(/^entry-/, ""))),
    )
    .toEqual(ids);
}

/**
 * Five Entries, then 50 newer: a page is 50, so the five are on the page before the newest.
 * Returns each, oldest first.
 */
async function olderThanAPage(page: Page, context: string, tag: string) {
  const record = async (words: string) =>
    (await callContextTool(page, context, "record_entry", { words })).record as {
      id: string;
      version: number;
    };
  const old = [];
  for (let at = 1; at <= 5; at++) old.push(await record(`Old ${at} ${tag}`));
  const newer = [];
  for (let at = 1; at <= 50; at++) newer.push(await record(`Newer ${at} ${tag}`));
  return { old, newer };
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

test("a Task finished stays ticked while a change made to it elsewhere is read before the finish is answered, in the Journal and in Attention", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Still ticked");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: "Sweep the hearth" }, { title: "Bleed the radiators" }],
  });
  const tasks = record.tasks as { id: string; title: string }[];
  await page.goto("/");
  for (const [tab, title, renamed] of [
    ["Journal", "Sweep the hearth", "Sweep the chimney"],
    ["Attention", "Bleed the radiators", "Bleed the boiler"],
  ] as const) {
    await showTab(page, testInfo, tab);
    const column = page.getByRole("region", { name: tab, exact: true });
    // Held before it reaches the server, so what is read meanwhile has the Task still open.
    const finish = await holdCall(page, /\/tools\/finish_task$/);
    await column.getByRole("checkbox", { name: title, exact: true }).click();
    await finish.asked();
    const task = tasks.find((each) => each.title === title);
    await callContextTool(page, id, "rename_task", { id: task?.id, title: renamed });
    const box = column.getByRole("checkbox", { name: renamed, exact: true });
    await expect(box).toBeVisible();
    expect(await box.isChecked(), `${tab}, while the finish is out`).toBe(true);
    const answer = page.waitForResponse(/\/tools\/finish_task$/);
    finish.letGo();
    expect((await (await answer).json()).ok).toBe(true);
    // Attention shows it no more once it is finished. The Journal's control is off until the screen
    // has the answer, and ticked still after it.
    if (tab === "Attention") await expect(box).toHaveCount(0);
    else {
      await expect(box).toBeEnabled();
      await expect(box).toBeChecked();
    }
  }
});

test("a Task finished in the Journal stays ticked when a read of it sent before the finish lands after the finish is answered", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Ticked after");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Doors",
    tasks: [{ title: "Oil the hinges" }],
  });
  const [task] = record.tasks as { id: string }[];
  if (!task) throw new Error("One Task was recorded");
  // The read a change elsewhere makes the Journal send: answered by the server at once, while the
  // finish is held, and that answer held until let through. The live channel brings nothing more
  // while it is out, so the finish's own change comes only after it.
  let readAnswered!: () => void;
  const answeredByServer = new Promise<void>((resolve) => {
    readAnswered = resolve;
  });
  let letReadThrough!: () => void;
  const readThrough = new Promise<void>((resolve) => {
    letReadThrough = resolve;
  });
  let readShown!: () => void;
  const shown = new Promise<void>((resolve) => {
    readShown = resolve;
  });
  let readTaken = false;
  await page.route(/\/tools\/get_task$/, async (route) => {
    if (readTaken) return route.fallback();
    readTaken = true;
    const answer = await route.fetch();
    readAnswered();
    await readThrough;
    await route.fulfill({ response: answer });
    readShown();
  });
  await page.goto("/");
  await showTab(page, testInfo, "Journal");
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  const box = journal.locator(`[id="task-${task.id}"]`).getByRole("checkbox");
  const finish = await holdCall(page, /\/tools\/finish_task$/);
  await box.click();
  await finish.asked();
  await callContextTool(page, id, "rename_task", { id: task.id, title: "Oil the latches" });
  await answeredByServer;

  // The finish is answered first, then the read from before it lands.
  const answer = page.waitForResponse(/\/tools\/finish_task$/);
  finish.letGo();
  expect((await (await answer).json()).ok).toBe(true);
  await expect(box).toBeEnabled();
  expect(await box.isChecked(), "once the finish is answered").toBe(true);
  letReadThrough();
  await shown;
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await box.isChecked(), "once the read from before the finish lands").toBe(true);
  await expect(
    journal.getByRole("checkbox", { name: "Oil the latches", exact: true }),
  ).toBeChecked();
});

// Their routes stand in for the server's answers, which a service worker claiming the page
// mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.describe("a row drawn again while its finish is out", () => {
  test.use({ serviceWorkers: "block" });

  test("a Task finished on an Entry's page the Journal no longer shows stays ticked and busy as a change made elsewhere draws its row again before the finish is answered", async ({
    page,
  }, testInfo) => {
    let channel: WebSocketRoute | undefined;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      socket.connectToServer();
      channel = socket;
    });
    const { id } = await contextOfOwn(page, testInfo, "Page's copy");
    const { record } = await callContextTool(page, id, "record_entry", {
      words: "Roof",
      tasks: [{ title: "Clear the gutters" }],
    });
    const [task] = record.tasks as { id: string }[];
    await olderThanAPage(page, id, "since");
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    const entries = journal.getByTestId("entry");
    await expect(entries).toHaveCount(50);
    await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
    const entry = journal.locator(`[id="entry-${record.id}"]`);
    await (await entryAction(entry, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    await expect(opened).toBeVisible();

    // Changes gone from the log as the live channel rejoins: the Journal is read afresh, and shows
    // its newest page alone, so the page is left on its own copy of the Entry, once read again.
    await page.route(/\/tools\/list_changes$/, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "invalid_input", message: "Gone." } } }),
    );
    const copied = readOf(page, id, "get_entry", record.id);
    expect(channel, "the live channel, routed").toBeDefined();
    await channel?.close();
    await copied;
    await expect(entries).toHaveCount(50);
    await expect(entry).toHaveCount(0);

    // Held before it reaches the server, so what is read meanwhile has the Task still open.
    const changesSent = sentTo(page, "finish_task", "reopen_task");
    const finish = await holdCall(page, /\/tools\/finish_task$/);
    await opened.getByRole("checkbox", { name: "Clear the gutters", exact: true }).click();
    await finish.asked();
    await callContextTool(page, id, "rename_task", { id: task?.id, title: "Clear the drains" });
    const box = opened.getByRole("checkbox", { name: "Clear the drains", exact: true });
    await expect(box).toBeVisible();
    expect(await box.isChecked(), "while the finish is out").toBe(true);
    // Under an Entry a control is off while its change is on its way.
    expect(await box.isDisabled(), "while the finish is out").toBe(true);
    await box.click({ force: true });

    const answer = page.waitForResponse(/\/tools\/finish_task$/);
    finish.letGo();
    expect((await (await answer).json()).ok).toBe(true);
    await expect(box).toBeEnabled();
    await expect(box).toBeChecked();
    expect(changesSent, "the finishes and Reopens sent").toHaveLength(1);
  });

  for (const ends of ["made", "refused"] as const) {
    test(`a Task finished in Attention stays ticked and busy as a change made elsewhere moves it to another section before the finish is answered, and is shown as it stands once it is ${ends}`, async ({
      page,
    }, testInfo) => {
      const { id, tasks } = await contextWith(page, testInfo, ["Sweep the hearth"]);
      const today = await todayOf(page, id);
      await page.goto("/");
      await showTab(page, testInfo, "Attention");
      const attention = page.getByRole("region", { name: "Attention", exact: true });
      const due = attention.getByRole("region", { name: /^Due( \d+)?$/ });
      const changesSent = sentTo(page, "finish_task", "reopen_task");
      // Held before it reaches the server, so what is read meanwhile has the Task still open.
      const finish = await holdCall(page, /\/tools\/finish_task$/, (route) =>
        ends === "made"
          ? route.continue()
          : route.fulfill({
              json: { ok: false, error: { code: "invalid_input", message: "Not finished now." } },
            }),
      );
      await attention.getByRole("checkbox", { name: "Sweep the hearth", exact: true }).click();
      await finish.asked();
      await callContextTool(page, id, "set_task_dates", { id: tasks[0]?.id, due_date: today });
      const box = due.getByRole("checkbox", { name: "Sweep the hearth", exact: true });
      await expect(box).toBeVisible();
      expect(await box.isChecked(), "while the finish is out").toBe(true);
      await expect(box).toHaveAttribute("aria-busy", "true");
      await box.click();
      await expect(box).toBeChecked();

      finish.letGo();
      if (ends === "made") {
        await expect(box).toHaveCount(0);
      } else {
        await expect(attention.getByText("Not finished now.")).toBeVisible();
        await expect(box).not.toBeChecked();
        await expect(box).not.toHaveAttribute("aria-busy");
      }
      expect(changesSent, "the finishes and Reopens sent").toHaveLength(1);
    });
  }
});

test("an earlier page, its answer held while Entries on it are deleted and edited elsewhere, shows them as they now are", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Earlier page");
  const tag = crypto.randomUUID().slice(0, 8);
  const { old } = await olderThanAPage(page, id, tag);
  const [first, second, third, fourth, fifth] = old;
  if (!first || !second || !third || !fourth || !fifth) throw new Error("Five were recorded");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);

  // The earlier page is held, its answer holding all five, and so is every page read after it;
  // meanwhile one of them is deleted and then another edited. The Journal reads the edited one, and
  // once it has, it has heard of the delete too, as the channel brings one change at a time.
  const pages = await holdAnswers(page, "list_entries");
  await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
  await pages.sent({});
  const heard = readOf(page, id, "get_entry", first.id);
  await callContextTool(page, id, "delete_entry", { id: third.id });
  await callContextTool(page, id, "edit_entry", {
    id: first.id,
    version: first.version,
    words: `Old 1 edited ${tag}`,
  });
  await heard;

  // The answer from before the changes shows, without the deleted Entry and with the edited one's
  // words as they now are, and nothing reads either again.
  const entryReads = await holdAnswers(page, "get_entry");
  await pages.release();
  await expect(entries).toHaveCount(54);
  await expect(entries.first()).toHaveAttribute("id", `entry-${first.id}`);
  await expect(journal.locator(`[id="entry-${third.id}"]`)).toHaveCount(0);
  await expectWordsKept(page, entries.first(), `Old 1 edited ${tag}`, testInfo);
  await entryReads.stop();
  await pages.stop();
});

test("an earlier page with no network and no Offline Copy says older Entries need the network in the Journal's quiet note, gone once the network is back", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Earlier offline");
  const tag = crypto.randomUUID().slice(0, 8);
  const { old } = await olderThanAPage(page, id, tag);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);

  // With no network, and no Offline Copy to say so already, the earlier page is not read: the
  // Journal says why in its note, muted, never on its red problem line (section 8.8; DESIGN.md,
  // Warn), and a screen reader is told.
  const said = "Older Entries need the network.";
  await page.context().setOffline(true);
  const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
  await earlier.click();
  // The note as drawn, apart from the same words said out of sight.
  const note = journal
    .getByText(said, { exact: true })
    .and(journal.locator(":not([aria-live], [aria-live] *)"));
  await expect(note).toBeVisible();
  await expect(note).toHaveCSS("color", MUTED);
  await expect(journal.getByRole("alert")).toHaveCount(0);
  await expect(heard(page, said)).toHaveCount(1);
  await expect(entries).toHaveCount(50);

  // Back on the network, the note, no longer so, is gone before anything is pressed, and the
  // earlier page is read.
  await page.context().setOffline(false);
  await expect(note).toHaveCount(0);
  await earlier.click();
  await expect(entries).toHaveCount(55);
  await expect(entries.first()).toHaveAttribute("id", `entry-${old[0]?.id}`);
  await expect(note).toHaveCount(0);
  await expect(journal.getByRole("alert")).toHaveCount(0);
});

test("an earlier page refused, or failed with Praxis reached, says so on the Journal's problem line until an earlier page is read", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Earlier refused");
  const tag = crypto.randomUUID().slice(0, 8);
  const { old } = await olderThanAPage(page, id, tag);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);

  // The earlier page asked once with a cursor the list never gave is refused, which is not for
  // want of the network: the refusal is the problem line's.
  await routeOnce(page, new RegExp(`/api/contexts/${id}/tools/list_entries$`), (route) =>
    route.continue({ postData: JSON.stringify({ cursor: "not-a-cursor" }) }),
  );
  const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
  await earlier.click();
  const problem = journal.getByRole("alert");
  await expect(problem).toHaveText("The cursor is not one this list gave.");
  await expect(journal.getByText("Older Entries need the network.", { exact: true })).toHaveCount(
    0,
  );

  // Praxis reached and answering with a server's error is not for want of the network either: the
  // problem line says what failed, and the note says nothing of the network.
  await routeOnce(page, new RegExp(`/api/contexts/${id}/tools/list_entries$`), (route) =>
    route.fulfill({ status: 500, body: "" }),
  );
  await earlier.click();
  await expect(problem).toHaveText("Praxis could not answer just now.");
  await expect(journal.getByText("Older Entries need the network.", { exact: true })).toHaveCount(
    0,
  );

  // Asked again, the earlier page is read, and the failure, no longer the news, is gone.
  await earlier.click();
  await expect(entries).toHaveCount(55);
  await expect(entries.first()).toHaveAttribute("id", `entry-${old[0]?.id}`);
  await expect(problem).toHaveCount(0);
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
  const { record: untouched } = await callContextTool(page, id, "record_entry", {
    words: `Untouched ${tag}`,
  });
  const [clear] = gutters.tasks as { id: string }[];
  if (!clear) throw new Error("The Entry was recorded with its Task");

  // The Journal's first read is held, and every page read after it.
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await pages.sent({});

  // Meanwhile, elsewhere, one Entry is deleted, then another edited, and a Task on a third
  // finished: the Journal reads the last two as it hears of each, and has heard of the delete once
  // it reads what changed after it, as the channel brings one change at a time.
  const heard = [readOf(page, id, "get_entry", rent.id), readOf(page, id, "get_task", clear.id)];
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
  await expectShown(journal, [rent.id, gutters.id, untouched.id]);
  await expect(
    journal
      .locator(`[id="entry-${gutters.id}"]`)
      .getByRole("checkbox", { name: title, exact: true }),
  ).toBeChecked();
  await expectWordsKept(
    page,
    journal.locator(`[id="entry-${rent.id}"]`),
    `Rent is 950 ${tag}`,
    testInfo,
  );
  await taskReads.stop();
  await entryReads.stop();
  await pages.stop();
});

test("a link on the newest page to a record renamed or deleted elsewhere while that page is read shows the record as it now is", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Links under");
  const tag = crypto.randomUUID().slice(0, 8);
  // Each on an Entry of its own, so the read again one needs does not mend the other's.
  const { record: met } = await callContextTool(page, id, "record_entry", {
    words: `Met ${tag}`,
    links: [{ to: { kind: "new_person", name: `Maya ${tag}` } }],
  });
  const { record: plans } = await callContextTool(page, id, "record_entry", {
    words: `Plans ${tag}`,
    links: [{ to: { kind: "new_project", name: `Garden ${tag}` } }],
  });
  const maya = met.links[0]?.to.id;
  const garden = plans.links[0]?.to.id;
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await pages.sent({});

  // Meanwhile the Person is renamed and the Project sent to the Trash, elsewhere. An Entry
  // recorded after them is read once the Journal has heard of both, as the channel brings one
  // change at a time.
  await callContextTool(page, id, "rename_person", { id: maya, name: `Maya Okafor ${tag}` });
  await callContextTool(page, id, "delete_project", { id: garden });
  const heard = page.waitForResponse(`**/api/contexts/${id}/tools/get_entry`);
  await callContextTool(page, id, "record_entry", { words: `After ${tag}` });
  await heard;

  // The page, from before both, shows the new name, which the change says, and the Project
  // deleted, which the Entry read again says.
  await pages.release();
  const links = (entry: string) =>
    journal
      .locator(`[id="entry-${entry}"]`)
      .getByRole("list", { name: "Mentions and References", exact: true })
      .getByRole("listitem");
  await expect(links(met.id)).toHaveText([`@Maya Okafor ${tag}`]);
  await expect(links(plans.id)).toHaveText([`#Garden ${tag}, deleted`]);
  await pages.stop();
});

test("an Entry older than the newest page, edited while that page is read, shows only once its own page is, in its place", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Older edited");
  const tag = crypto.randomUUID().slice(0, 8);
  const { old, newer } = await olderThanAPage(page, id, tag);
  const [, , third] = old;
  if (!third) throw new Error("Five were recorded");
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
  await expectShown(
    journal,
    newer.map((entry) => entry.id),
  );

  // Its own page brings it, in its place, with its words as they now are.
  await pages.stop();
  await journal.getByRole("button", { name: "Show earlier Entries", exact: true }).click();
  await expectShown(
    journal,
    [...old, ...newer].map((entry) => entry.id),
  );
  await expectWordsKept(
    page,
    journal.locator(`[id="entry-${third.id}"]`),
    `Old 3 edited ${tag}`,
    testInfo,
  );
});

test("an Entry opened from a Task's page while the Journal is first read, as changes come, is brought once that read is in", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Call the plumber"]);
  const { origin_entry } = await callContextTool(page, id, "get_task", { id: tasks[0]?.id });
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
  const recorded: string[] = [];
  for (const words of [`Lunch ${tag}`, `Tea ${tag}`]) {
    const heard = page.waitForResponse(`**/api/contexts/${id}/tools/get_entry`);
    const { record } = await callContextTool(page, id, "record_entry", { words });
    await heard;
    recorded.push(record.id);
  }
  const journal = page.getByRole("region", { name: "Journal" });
  await expect(journal.getByTestId("entry")).toHaveCount(0);

  // The first page in, the Entry is brought into view, with those recorded since after it.
  await pages.release();
  await expect(journal.locator(`[id="entry-${origin_entry}"]`)).toBeFocused();
  await expectShown(journal, [origin_entry, ...recorded]);
  await pages.stop();
});

test("an Entry deleted elsewhere while the newest page is read never shows, though every read of an Entry is still out", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Deleted under");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: lease } = await callContextTool(page, id, "record_entry", {
    words: `Old lease ${tag}`,
  });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: `Kept ${tag}`,
  });
  const pages = await holdAnswers(page, "list_entries");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await pages.sent({});

  // Deleted meanwhile, it is heard of by the time the Journal reads an Entry recorded after, as the
  // channel brings one change at a time, and that read is held.
  const entryReads = await holdAnswers(page, "get_entry");
  await callContextTool(page, id, "delete_entry", { id: lease.id });
  const { record: after } = await callContextTool(page, id, "record_entry", {
    words: `After ${tag}`,
  });
  await entryReads.sent({ id: after.id });

  // The page shows without it, no read of an Entry in, and it never comes.
  await pages.release();
  await expectShown(journal, [kept.id]);
  await entryReads.stop();
  await expectShown(journal, [kept.id, after.id]);
  await pages.stop();
});

test("Entries deleted elsewhere, one with a Task, all leave the Journal while every read of an Entry or a Task is still out", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Cleared at once");
  const tag = crypto.randomUUID().slice(0, 8);
  const record = async (words: string, titles: string[] = []) =>
    (
      await callContextTool(page, id, "record_entry", {
        words: `${words} ${tag}`,
        tasks: titles.map((title) => ({ title: `${title} ${tag}` })),
      })
    ).record as { id: string };
  const gone = [
    await record("Old lease"),
    await record("Gutters", ["Clear the gutters"]),
    await record("Old rent"),
  ];
  const kept = await record("Kept");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(
    journal,
    [...gone, kept].map((entry) => entry.id),
  );

  // The changes say what was deleted, so nothing is read for it: with those reads held, a
  // Journal that waited on the first would show all three still.
  const entryReads = await holdAnswers(page, "get_entry");
  const taskReads = await holdAnswers(page, "get_task");
  for (const entry of gone) await callContextTool(page, id, "delete_entry", { id: entry.id });
  await expectShown(journal, [kept.id]);
  await taskReads.stop();
  await entryReads.stop();
  await expectShown(journal, [kept.id]);
});

test("Entries with a Task each deleted elsewhere all leave the Journal while Attention's read of the first is still out, and Attention is read once more for the rest", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Cleared in a burst");
  const tag = crypto.randomUUID().slice(0, 8);
  const record = async (words: string) =>
    (
      await callContextTool(page, id, "record_entry", {
        words: `${words} ${tag}`,
        tasks: [{ title: `See to the ${words} ${tag}` }],
      })
    ).record as { id: string };
  const gone: { id: string }[] = [];
  for (const words of ["lease", "gutters", "rent", "fence"]) gone.push(await record(words));
  const kept = await record("gate");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(
    journal,
    [...gone, kept].map((entry) => entry.id),
  );

  const reads = await holdAnswers(page, "view_attention");
  const sent = sentTo(page, "view_attention");
  for (const entry of gone) await callContextTool(page, id, "delete_entry", { id: entry.id });
  await expectShown(journal, [kept.id]);
  await reads.sent({});
  expect(sent).toHaveLength(1);

  await reads.release();
  await expect.poll(() => sent.length).toBe(2);
  await reads.stop();
  await showTab(page, testInfo, "Attention");
  const loose = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("region", { name: "Loose", exact: true });
  await expect(loose.getByRole("listitem")).toHaveCount(1);
  await expect(loose).toContainText(`See to the gate ${tag}`);
  expect(sent).toHaveLength(2);
});

test("an Entry the person deletes leaves the Journal while every read of an Entry or a Task is still out, said with Restore, which has the focus", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Deleted here");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: hall } = await callContextTool(page, id, "record_entry", {
    words: `Paint the hall ${tag}`,
    tasks: [{ title: `Buy paint ${tag}` }],
  });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: `Kept ${tag}`,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [hall.id, kept.id]);

  const entryReads = await holdAnswers(page, "get_entry");
  const taskReads = await holdAnswers(page, "get_task");
  const shown = journal.locator(`[id="entry-${hall.id}"]`);
  await (await entryAction(shown, "Delete", testInfo)).click();
  await expect(journal.getByRole("status")).toHaveText(
    `“Paint the hall ${tag}” is in the Trash. Restore`,
  );
  await expectShown(journal, [kept.id]);
  await expect(journal.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
  await taskReads.stop();
  await entryReads.stop();
});

test("an Entry deleted and restored in the Journal stays in its place with the focus as the live channel brings its delete late", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Heard late");
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Buy paint ${tag}`;
  const { record: hall } = await callContextTool(page, id, "record_entry", {
    words: `Paint the hall ${tag}`,
    tasks: [{ title }],
  });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: `Kept ${tag}`,
  });
  const changes = await holdLiveChanges(page);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [hall.id, kept.id]);
  const shown = journal.locator(`[id="entry-${hall.id}"]`);
  const box = shown.getByRole("checkbox", { name: title, exact: true });
  await expect(box).toBeVisible();

  // Deleted and restored twice over, the channel bringing none of it yet.
  changes.hold();
  const restore = journal.getByRole("button", { name: "Restore", exact: true });
  for (let round = 1; round <= 2; round++) {
    await (await entryAction(shown, "Delete", testInfo)).click();
    await expect(shown).toHaveCount(0);
    await expect(restore).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(shown).toBeFocused();
    await expect(box).toBeVisible();
  }
  await expect.poll(() => changes.held()).toBe(4);

  // The row and its Task's are the same ones throughout: drawn anew, they would have lost the
  // focus, though shown again by the restore's own change. Each change is let through alone, the
  // Entry recorded last told of only once every one before it is shown.
  const row = await shown.elementHandle();
  const taskRow = await box.elementHandle();
  const { record: after } = await callContextTool(page, id, "record_entry", {
    words: `After ${tag}`,
  });
  await expect.poll(() => changes.held()).toBe(5);
  changes.release();
  await expectShown(journal, [hall.id, kept.id, after.id]);
  await expect(shown).toBeFocused();
  expect(await row?.evaluate((each) => each.isConnected), "the Entry's row, as it was").toBe(true);
  expect(await taskRow?.evaluate((each) => each.isConnected), "its Task's, as it was").toBe(true);
});

// Their routes stand in for the server's answers, which a service worker claiming the page
// mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.describe("a restore or a delete the live channel never brings", () => {
  test.use({ serviceWorkers: "block" });

  /**
   * The live channel, whose changes never reach the screen once lost, until it opens again: then
   * those changes are gone from the log, so the Journal is read afresh.
   */
  async function losingChannel(page: Page) {
    let channel: WebSocketRoute | undefined;
    let lost = false;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      const server = socket.connectToServer();
      channel = socket;
      lost = false;
      server.onMessage((message) => {
        if (!lost) socket.send(message);
      });
    });
    return {
      lose: () => {
        lost = true;
      },
      /** Open it again, and wait until the Journal's newest page is read. */
      async openAgain(context: string) {
        const tools = `/api/contexts/${context}/tools`;
        await routeOnce(page, new RegExp(`${tools}/list_changes$`), (route) =>
          route.fulfill({
            json: { ok: false, error: { code: "invalid_input", message: "Gone." } },
          }),
        );
        const afresh = page.waitForResponse(`**${tools}/list_entries`);
        expect(channel, "the live channel, routed").toBeDefined();
        await channel?.close();
        await afresh;
      },
    };
  }

  test("an Entry restored in the Journal, once refused, leaves with no read of it as it is deleted elsewhere after", async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, "Deleted since");
    const tag = crypto.randomUUID().slice(0, 8);
    const { record: hall } = await callContextTool(page, id, "record_entry", {
      words: `Paint the hall ${tag}`,
    });
    const { record: kept } = await callContextTool(page, id, "record_entry", {
      words: `Kept ${tag}`,
    });
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    await expectShown(journal, [hall.id, kept.id]);
    const shown = journal.locator(`[id="entry-${hall.id}"]`);
    await (await entryAction(shown, "Delete", testInfo)).click();
    const restore = journal.getByRole("button", { name: "Restore", exact: true });
    await expect(restore).toBeFocused();

    // Refused once, so the channel never brings that restore; asked again, it is made.
    await routeOnce(page, new RegExp(`/api/contexts/${id}/tools/restore$`), (route) =>
      route.fulfill({
        json: { ok: false, error: { code: "invalid_input", message: "Not restored now." } },
      }),
    );
    await page.keyboard.press("Enter");
    await expect(journal.getByRole("alert")).toHaveText("Not restored now.");
    await restore.click();
    await expect(shown).toBeFocused();

    // An Entry recorded after is shown once the channel has brought the restore.
    const { record: after } = await callContextTool(page, id, "record_entry", {
      words: `After ${tag}`,
    });
    await expectShown(journal, [hall.id, kept.id, after.id]);
    const entryReads = await holdAnswers(page, "get_entry");
    await callContextTool(page, id, "delete_entry", { id: hall.id });
    await expectShown(journal, [kept.id, after.id]);
    await entryReads.stop();
  });

  test("an Entry restored in the Journal, the channel's word of it gone from the log, leaves with no read of it as it is deleted elsewhere after", async ({
    page,
  }, testInfo) => {
    const live = await losingChannel(page);
    const { id } = await contextOfOwn(page, testInfo, "Never brought");
    const tag = crypto.randomUUID().slice(0, 8);
    const { record: hall } = await callContextTool(page, id, "record_entry", {
      words: `Paint the hall ${tag}`,
    });
    const { record: kept } = await callContextTool(page, id, "record_entry", {
      words: `Kept ${tag}`,
    });
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    await expectShown(journal, [hall.id, kept.id]);
    const shown = journal.locator(`[id="entry-${hall.id}"]`);
    live.lose();
    await (await entryAction(shown, "Delete", testInfo)).click();
    await expect(journal.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(shown).toBeFocused();

    await live.openAgain(id);
    await expectShown(journal, [hall.id, kept.id]);

    const entryReads = await holdAnswers(page, "get_entry");
    await callContextTool(page, id, "delete_entry", { id: hall.id });
    await expectShown(journal, [kept.id]);
    await entryReads.stop();
  });

  /**
   * An Entry the person deletes, the Journal read afresh from after the delete while its answer is
   * held, the channel having told nothing of it.
   */
  async function readAfreshUnder(page: Page, testInfo: TestInfo, named: string) {
    const live = await losingChannel(page);
    const { id } = await contextOfOwn(page, testInfo, named);
    const tag = crypto.randomUUID().slice(0, 8);
    const { record: hall } = await callContextTool(page, id, "record_entry", {
      words: `Paint the hall ${tag}`,
    });
    const { record: kept } = await callContextTool(page, id, "record_entry", {
      words: `Kept ${tag}`,
    });
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    await expectShown(journal, [hall.id, kept.id]);

    live.lose();
    const deleting = await holdNext(page, /\/tools\/delete_entry$/);
    const shown = journal.locator(`[id="entry-${hall.id}"]`);
    await (await entryAction(shown, "Delete", testInfo)).click();
    await deleting.asked();
    // Held once the server has answered, so the page read afresh is from after the delete.
    await expect
      .poll(async () => (await callContextTool(page, id, "list_trash", {})).items.length)
      .toBe(1);
    await live.openAgain(id);
    await expectShown(journal, [kept.id]);
    return {
      id,
      journal,
      kept: kept as { id: string },
      deleting,
      restore: journal.getByRole("button", { name: "Restore", exact: true }),
      /** What the status line says of the Entry deleted, then of the one kept, once it is too. */
      said: `“Paint the hall ${tag}” is in the Trash. Restore`,
      saidOfKept: `“Kept ${tag}” is in the Trash. Restore`,
    };
  }

  test("an Entry the person deletes is said with Restore, which has the focus, though the Journal is read afresh before the delete is answered", async ({
    page,
  }, testInfo) => {
    const { journal, kept, deleting, restore, said } = await readAfreshUnder(
      page,
      testInfo,
      "Afresh under",
    );
    await deleting.release();
    await expect(journal.getByRole("status")).toHaveText(said);
    await expect(restore).toBeFocused();
    await expectShown(journal, [kept.id]);
  });

  test("an Entry the person deletes is said with Restore though the Journal is read afresh before the delete is answered and the read of it after is refused", async ({
    page,
  }, testInfo) => {
    const { id, journal, deleting, restore, said } = await readAfreshUnder(
      page,
      testInfo,
      "Refused under",
    );
    await routeOnce(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`), (route) =>
      route.fulfill({
        json: { ok: false, error: { code: "invalid_input", message: "Not read now." } },
      }),
    );
    await deleting.release();
    await expect(journal.getByRole("status")).toHaveText(said);
    await expect(restore).toBeFocused();
  });

  test("an Entry the person deletes, still being read once its delete is answered, is never said over another they delete meanwhile", async ({
    page,
  }, testInfo) => {
    const { id, journal, kept, deleting, restore, saidOfKept } = await readAfreshUnder(
      page,
      testInfo,
      "Said under",
    );
    const read = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`));
    await deleting.release();
    await read.asked();
    const other = journal.locator(`[id="entry-${kept.id}"]`);
    await (await entryAction(other, "Delete", testInfo)).click();
    await expect(journal.getByRole("status")).toHaveText(saidOfKept);
    await expect(restore).toBeFocused();

    // Restore, which still has the focus, brings back the Entry the line names.
    await read.release();
    await page.keyboard.press("Enter");
    await expectShown(journal, [kept.id]);
    await expect(other).toBeFocused();
  });

  test("an Entry the person deletes, restored elsewhere and brought back by the Journal read afresh before the delete is answered, stays once it is", async ({
    page,
  }, testInfo) => {
    const live = await losingChannel(page);
    const { id } = await contextOfOwn(page, testInfo, "Back afresh");
    const tag = crypto.randomUUID().slice(0, 8);
    const { record: hall } = await callContextTool(page, id, "record_entry", {
      words: `Paint the hall ${tag}`,
    });
    const { record: kept } = await callContextTool(page, id, "record_entry", {
      words: `Kept ${tag}`,
    });
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    await expectShown(journal, [hall.id, kept.id]);

    // The channel brings the delete, and is lost before the restore.
    const deleting = await holdNext(page, /\/tools\/delete_entry$/);
    const shown = journal.locator(`[id="entry-${hall.id}"]`);
    await (await entryAction(shown, "Delete", testInfo)).click();
    await deleting.asked();
    await expectShown(journal, [kept.id]);
    live.lose();
    await callContextTool(page, id, "restore", { id: hall.id });
    await live.openAgain(id);
    await expectShown(journal, [hall.id, kept.id]);

    // The answer has the Entry read, not taken off.
    const reading = readOf(page, id, "get_entry", hall.id);
    await deleting.release();
    await reading;
    await expectShown(journal, [hall.id, kept.id]);
    await expect(journal.getByRole("status")).toHaveText("");
  });
});

test("an Entry deleted while a read of it sent before is still out does not come back as that read lands", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Read before");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: lease } = await callContextTool(page, id, "record_entry", {
    words: `Old lease ${tag}`,
  });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: `Kept ${tag}`,
  });
  const changes = await holdLiveChanges(page);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [lease.id, kept.id]);

  // The read an edit elsewhere makes the Journal send is answered from before the delete, and that
  // answer held. The channel brings nothing after it, so no change heard later takes the Entry off.
  const read = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`));
  await callContextTool(page, id, "edit_entry", {
    id: lease.id,
    version: lease.version,
    words: `Old lease, signed ${tag}`,
  });
  await read.asked();
  changes.hold();
  await (
    await entryAction(journal.locator(`[id="entry-${lease.id}"]`), "Delete", testInfo)
  ).click();
  await expect(journal.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
  await expectShown(journal, [kept.id]);

  await read.release();
  await expectShown(journal, [kept.id]);
  changes.release();
});

test("a Task deleted elsewhere while a read of its Entry sent before is still out does not come back as that read lands", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Task under");
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Clear the gutters ${tag}`;
  const { record: gutters } = await callContextTool(page, id, "record_entry", {
    words: `Gutters ${tag}`,
    tasks: [{ title }],
  });
  const [task] = gutters.tasks as { id: string }[];
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const shown = journal.locator(`[id="entry-${gutters.id}"]`);
  await expect(shown.getByRole("checkbox", { name: title, exact: true })).toBeVisible();

  // A Follow-up recorded to it has its answer held until the channel has brought it, and the Entry
  // it follows up been read for that. The answer in, the Entry is read once more, that read's own
  // answer, with the Task still there, held.
  const recorded = await holdNext(page, /\/tools\/record_entry$/);
  const heard = readOf(page, id, "get_entry", gutters.id);
  await (await entryAction(shown, "Follow up", testInfo)).click();
  await composer.fill(`Rang the roofer ${tag}`);
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  await heard;
  const read = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`));
  await recorded.release();
  await read.asked();

  await callContextTool(page, id, "delete_task", { id: task?.id });
  await expect(shown.getByRole("checkbox")).toHaveCount(0);
  await read.release();
  await expect(shown.getByRole("checkbox")).toHaveCount(0);
});

test("a Task deleted elsewhere while its own read sent before is still out does not come back as that read lands", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Task before");
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Clear the gutters ${tag}`;
  const { record: gutters } = await callContextTool(page, id, "record_entry", {
    words: `Gutters ${tag}`,
    tasks: [{ title }],
  });
  const [task] = gutters.tasks as { id: string }[];
  if (!task) throw new Error("The Entry was recorded with its Task");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const shown = journal.locator(`[id="entry-${gutters.id}"]`);
  const box = shown.getByRole("checkbox", { name: title, exact: true });
  await expect(box).toBeVisible();

  // Finished with no network, its finish is sent once the network is back, and its answer held
  // until the channel has brought it and the Task been read for that. The answer in, the Task is
  // read once more, and that read's own answer held.
  await page.context().setOffline(true);
  await box.check();
  await expect(shown.getByText("Finished, Unsent", { exact: true })).toBeVisible();
  const finished = await holdNext(page, /\/tools\/finish_task$/);
  const heard = readOf(page, id, "get_task", task.id);
  await page.context().setOffline(false);
  await heard;
  const read = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/get_task$`));
  await finished.release();
  await read.asked();

  await callContextTool(page, id, "delete_task", { id: task.id });
  await expect(shown.getByRole("checkbox")).toHaveCount(0);
  await read.release();
  await expect(shown.getByRole("checkbox")).toHaveCount(0);
});

test("the network lost as the Journal reads an Entry linking to the one the person deleted throws nothing uncaught, and the live channel brings the link deleted", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Lost after");
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Buy paint ${tag}`;
  const { record: hall } = await callContextTool(page, id, "record_entry", {
    words: `Paint the hall ${tag}`,
    tasks: [{ title }],
  });
  const { record: about } = await callContextTool(page, id, "record_entry", {
    words: `Colours ${tag}`,
    links: [{ to: { kind: "task", id: hall.tasks[0].id } }],
  });
  const uncaught: string[] = [];
  page.on("pageerror", (error) => uncaught.push(error.message));
  const changes = await holdLiveChanges(page);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [hall.id, about.id]);

  // The delete's own read of the Entry that links to its Task never reaches Praxis.
  changes.hold();
  let lost = 0;
  await routeOnce(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`), async (route) => {
    await route.abort();
    lost += 1;
  });
  const shown = journal.locator(`[id="entry-${hall.id}"]`);
  await (await entryAction(shown, "Delete", testInfo)).click();
  await expect.poll(() => lost).toBe(1);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expectShown(journal, [about.id]);
  const link = journal
    .locator(`[id="entry-${about.id}"]`)
    .getByRole("list", { name: "Mentions and References", exact: true })
    .getByRole("listitem");
  await expect(link).toHaveText(`#${title}`);

  changes.release();
  await expect(link).toHaveText(`#${title}, deleted`);
  expect(uncaught, "errors thrown uncaught").toEqual([]);
});

test("the answer to a write on an Entry or a Task deleted elsewhere since does not bring it back", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Answered after");
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Clear the gutters ${tag}`;
  const { record: gutters } = await callContextTool(page, id, "record_entry", {
    words: `Gutters ${tag}`,
    tasks: [{ title }, { title: `Rang the roofer ${tag}` }],
  });
  const { record: lease } = await callContextTool(page, id, "record_entry", {
    words: `Old lease ${tag}`,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [gutters.id, lease.id]);
  const withTasks = journal.locator(`[id="entry-${gutters.id}"]`);

  // Each write is made, as the server says before the delete is, and its answer held until the
  // channel has brought that delete.
  const standing = async (entry: string) =>
    (await callContextTool(page, id, "get_entry", { id: entry })).standing;
  const finished = await holdNext(page, /\/tools\/finish_task$/);
  const box = withTasks.getByRole("checkbox", { name: title, exact: true });
  await box.click();
  await finished.asked();
  await expect
    .poll(async () => {
      const { state } = await callContextTool(page, id, "get_task", { id: gutters.tasks[0].id });
      return state.is;
    })
    .not.toBe("open");
  await callContextTool(page, id, "delete_task", { id: gutters.tasks[0].id });
  await expect(box).toHaveCount(0);
  await finished.release();
  await expect(box).toHaveCount(0);

  // The answer to a write on their Entry holds a Task as it was then.
  const holding = await holdNext(page, /\/tools\/mark_standing$/);
  await (await entryAction(withTasks, "Mark Standing", testInfo)).click();
  await holding.asked();
  await expect.poll(() => standing(gutters.id)).toBe(true);
  await callContextTool(page, id, "delete_task", { id: gutters.tasks[1].id });
  await expect(withTasks.getByRole("checkbox")).toHaveCount(0);
  await holding.release();
  await expect(withTasks.getByRole("checkbox")).toHaveCount(0);

  const marked = await holdNext(page, /\/tools\/mark_standing$/);
  const shown = journal.locator(`[id="entry-${lease.id}"]`);
  await (await entryAction(shown, "Mark Standing", testInfo)).click();
  await marked.asked();
  await expect.poll(() => standing(lease.id)).toBe(true);
  await callContextTool(page, id, "delete_entry", { id: lease.id });
  await expectShown(journal, [gutters.id]);
  await marked.release();
  await expectShown(journal, [gutters.id]);
});

test("an Entry the person deletes, restored elsewhere before the delete is answered, stays once it is", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Restored under");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: hall } = await callContextTool(page, id, "record_entry", {
    words: `Paint the hall ${tag}`,
  });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: `Kept ${tag}`,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [hall.id, kept.id]);

  // The channel brings the delete, then the restore, while the delete's answer is held.
  const deleting = await holdNext(page, /\/tools\/delete_entry$/);
  const shown = journal.locator(`[id="entry-${hall.id}"]`);
  await (await entryAction(shown, "Delete", testInfo)).click();
  await deleting.asked();
  await expectShown(journal, [kept.id]);
  await callContextTool(page, id, "restore", { id: hall.id });
  await expectShown(journal, [hall.id, kept.id]);

  await deleting.release();
  await expectShown(journal, [hall.id, kept.id]);
  await expect(journal.getByRole("status")).toHaveText("");
});

test("an Entry the person deletes, restored elsewhere and still being read as the delete is answered, is shown and no longer said to be in the Trash", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Read under");
  const tag = crypto.randomUUID().slice(0, 8);
  const { record: hall } = await callContextTool(page, id, "record_entry", {
    words: `Paint the hall ${tag}`,
  });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: `Kept ${tag}`,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expectShown(journal, [hall.id, kept.id]);

  // The channel brings the delete, then the restore, whose read is held as the delete's answer
  // comes: the line says the Entry is in the Trash until that read shows it.
  const deleting = await holdNext(page, /\/tools\/delete_entry$/);
  const shown = journal.locator(`[id="entry-${hall.id}"]`);
  await (await entryAction(shown, "Delete", testInfo)).click();
  await deleting.asked();
  await expectShown(journal, [kept.id]);
  const read = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`));
  await callContextTool(page, id, "restore", { id: hall.id });
  await read.asked();
  await deleting.release();
  const line = journal.getByRole("status");
  await expect(line).toHaveText(`“Paint the hall ${tag}” is in the Trash. Restore`);

  await read.release();
  await expectShown(journal, [hall.id, kept.id]);
  await expect(line).toHaveText("");
});
