import type { Page } from "@playwright/test";
import type { Effect, MessagesPage, RunCall } from "@praxis/domain";
import {
  callContextTool,
  closeSettings,
  contextOfOwn,
  drawn,
  entryAction,
  expect,
  heard,
  holdNext,
  lastShown,
  makeContext,
  onPhone,
  openJournal,
  openSettings,
  showTab,
  test,
  tripleClickSelects,
} from "./fixtures.ts";

// A Run's fold (section 8.5): each change leads to where its record is now, one in the Trash to its
// item there, where its Restore is; its tools and their answers are said in words, calls of one tool
// in a row one line; its list is never named as calls, since a Call is spoken (GLOSSARY.md); and its
// words are not text to select, as a button's are not (DESIGN.md, the 44px Rule). The Run is given
// through the server's answer, its changes made for real first, so each link has a record.

// Routes stand in for the server's answers here, which the service worker's own fetches would miss.
test.use({ serviceWorkers: "block" });

/** The Conversation read with one Message of the person's and the Agent's answer, made these calls. */
async function answeredWith(page: Page, calls: RunCall[]) {
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const at = new Date().toISOString();
    const items = [
      {
        id: "agent-message",
        from: "agent",
        words: "Done.",
        run: { id: "run", calls, ended: "answered", cost: 0.01 },
        answers: "person-message",
        clock: null,
      },
      { id: "person-message", from: "person", words: "Tidy up.", at, spoken: false, notice: null },
    ];
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, items } } });
  });
}

/** The Agent's answer, its fold opened. */
async function openFold(page: Page, testInfo: Parameters<typeof showTab>[1], named: string) {
  await showTab(page, testInfo, "Agent");
  const answer = page
    .getByRole("region", { name: "Conversation" })
    .getByRole("list", { name: "Messages" })
    .getByTestId("message")
    .last();
  const fold = answer.getByRole("group");
  if (!(await fold.evaluate((details) => (details as HTMLDetailsElement).open))) {
    await answer.getByText(named, { exact: true }).click();
  }
  return answer;
}

test("a Run's fold leads to a Task it deleted in the Trash and to the page of a Project it made", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Fold ${tag}`,
    time_zone: "UTC",
    accent: "moss",
  });
  const title = `Return the drill ${tag}`;
  const { record } = await callContextTool(page, context.id, "record_entry", {
    words: `Borrowed a drill ${tag}`,
    tasks: [{ title }],
  });
  const deleted = await callContextTool(page, context.id, "delete_task", {
    id: record.tasks[0].id,
  });
  const name = `Garage ${tag}`;
  const made = await callContextTool(page, context.id, "create_project", { name });
  await answeredWith(page, [
    { tool: "delete_task", result: "ok", effects: deleted.effects as Effect[] },
    { tool: "create_project", result: "ok", effects: made.effects as Effect[] },
  ]);
  await lastShown(page, context.id);
  await page.goto("/");

  const answer = await openFold(page, testInfo, "2 tools used");
  // Never named as calls: what it lists is the tools used.
  await expect(answer.getByRole("list", { name: "Calls" })).toHaveCount(0);
  const tools = answer.getByRole("list", { name: "Tools used", exact: true });
  await expect(tools.getByText("Deleted a Task", { exact: true })).toBeVisible();
  await expect(tools.getByText("Made a Project", { exact: true })).toBeVisible();
  await expect(tools.getByRole("list", { name: "Changes" }).first()).toHaveText(
    `Deleted: ${title}`,
  );
  // A change reads as what happened to the record, never as the tool's verb.
  await expect(tools.getByRole("list", { name: "Changes" }).last()).toHaveText(`Added: ${name}`);
  // Drawn with no bullets, each list says it is one, or Safari and VoiceOver stop calling it so.
  // Chromium keeps the role either way, so the journey holds the attribute that keeps it there.
  await expect(tools).toHaveAttribute("role", "list");
  await expect(tools.getByRole("list", { name: "Changes" }).first()).toHaveAttribute(
    "role",
    "list",
  );

  // The Task deleted is in the Trash, its Restore taking the focus, and nothing restores it here.
  await expect(answer.getByRole("button", { name: "Restore" })).toHaveCount(0);
  await tools.getByRole("link", { name: title, exact: true }).click();
  const trash = page.getByRole("region", { name: "Trash", exact: true });
  await expect(trash).toBeVisible();
  const item = trash.getByTestId("trash-item").filter({ hasText: title });
  await expect(item.getByRole("button", { name: "Restore" })).toBeFocused();

  // The Project made opens its page in Attention.
  await closeSettings(page);
  await openFold(page, testInfo, "2 tools used");
  await tools.getByRole("link", { name, exact: true }).click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("dialog", { name })).toBeVisible();
});

test("a Run's fold says its tools and their answers in words, calls of one tool in a row one line, and a record since removed for good says so", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Words ${tag}`,
    time_zone: "UTC",
    accent: "plum",
  });
  const first = await callContextTool(page, context.id, "record_entry", { words: `Oil ${tag}` });
  const second = await callContextTool(page, context.id, "record_entry", { words: `Tyres ${tag}` });
  const gone = await callContextTool(page, context.id, "record_entry", { words: `Wipers ${tag}` });
  const deleted = await callContextTool(page, context.id, "delete_entry", { id: gone.record.id });
  // Removed for good since the Run deleted it: it has left the Trash.
  await callContextTool(page, context.id, "remove_for_good", { id: gone.record.id });
  const ana = `Ana ${tag}`;
  const person = await callContextTool(page, context.id, "create_person", { name: ana });
  const changed = (entry: { record: { id: string } }, words: string): Effect[] => [
    { kind: "entry", id: entry.record.id, what: "changed", summary: words, by: "call" },
  ];
  await answeredWith(page, [
    { tool: "record_entry", result: "ok", effects: first.effects as Effect[] },
    { tool: "edit_entry", result: "ok", effects: changed(first, `Oil ${tag}`) },
    { tool: "edit_entry", result: "ok", effects: changed(second, `Tyres ${tag}`) },
    { tool: "edit_entry", result: "not_found", effects: [] },
    { tool: "search", result: "invalid_input", effects: [] },
    { tool: "delete_entry", result: "ok", effects: deleted.effects as Effect[] },
    { tool: "create_person", result: "ok", effects: person.effects as Effect[] },
  ]);
  await lastShown(page, context.id);
  // The Journal is read only once a link to its Entry is followed, as under load: the Entry is
  // brought into view once it is read.
  let readJournal = () => {};
  const journalHeld = new Promise<void>((go) => {
    readJournal = go;
  });
  await page.route(/\/tools\/list_entries$/, async (route) => {
    await journalHeld;
    await route.continue();
  });
  await page.goto("/");

  const answer = await openFold(page, testInfo, "5 tools used");
  const tools = answer.getByRole("list", { name: "Tools used", exact: true });
  // Each tool in words, never its name; three edits in a row one line, with their count.
  await expect(tools.locator(":scope > li")).toHaveCount(5);
  await expect(answer.getByText("edit_entry")).toHaveCount(0);
  await expect(answer.getByText("not_found")).toHaveCount(0);
  const edits = tools.locator(":scope > li").nth(1);
  await expect(edits).toContainText("Edited an Entry · 3 times · 1 not found");
  await expect(edits.getByRole("listitem")).toHaveCount(2);
  await expect(edits.getByRole("listitem").first()).toHaveText(`Changed: Oil ${tag}`);
  await expect(tools.locator(":scope > li").nth(0)).toContainText(`Recorded: Oil ${tag}`);
  await expect(tools.locator(":scope > li").nth(2)).toHaveText("Searched · malformed");

  // A changed Entry opens in the Journal.
  await edits.getByRole("link", { name: `Tyres ${tag}`, exact: true }).click();
  readJournal();
  const journal = page.getByRole("region", { name: "Journal" });
  await expect(journal.getByTestId("entry").filter({ hasText: `Tyres ${tag}` })).toBeFocused();

  // An Entry since removed for good says it is no longer in this Context, and the screen stays.
  await openFold(page, testInfo, "5 tools used");
  const deletion = tools.locator(":scope > li").nth(3);
  await deletion.getByRole("link", { name: `Wipers ${tag}`, exact: true }).click();
  await expect(deletion).toContainText(`Deleted: Wipers ${tag}, no longer in this Context`);
  await expect(heard(page, `Wipers ${tag} is no longer in this Context.`)).toBeVisible();
  await expect(deletion.getByRole("link", { name: `Wipers ${tag}`, exact: true })).toBeFocused();

  // A Person made, who has no page of their own, leads to the search narrowed to them.
  await expect(tools.locator(":scope > li").nth(4)).toContainText(`Added: ${ana}`);
  await tools.getByRole("link", { name: ana, exact: true }).click();
  await expect(
    journal
      .getByRole("group", { name: "Narrow the search" })
      .getByRole("button", { name: `Person: ${ana}, remove` }),
  ).toBeVisible();
  await expect(
    journal.getByRole("searchbox", { name: "Search this Context", exact: true }),
  ).toBeFocused();
});

test("an Entry a Run changed and deleted since leads to its item in the Trash, and one it deleted and restored since to the Journal", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold since moved on");
  const [changed, deleted] = ["Paint the hall", "Oil the hinges"];
  const { record } = await callContextTool(page, id, "record_entry", { words: "Paint" });
  const first = await callContextTool(page, id, "edit_entry", {
    id: record.id,
    words: changed,
    version: record.version,
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  const second = await callContextTool(page, id, "record_entry", { words: deleted });
  const deletion = await callContextTool(page, id, "delete_entry", { id: second.record.id });
  await callContextTool(page, id, "restore", { id: second.record.id });
  await answeredWith(page, [
    { tool: "edit_entry", result: "ok", effects: first.effects as Effect[] },
    { tool: "delete_entry", result: "ok", effects: deletion.effects as Effect[] },
  ]);
  await page.goto("/");

  const answer = await openFold(page, testInfo, "2 tools used");
  await answer.getByRole("link", { name: changed, exact: true }).click();
  const item = page
    .getByRole("region", { name: "Trash", exact: true })
    .getByTestId("trash-item")
    .filter({ hasText: changed });
  await expect(item.getByRole("button", { name: "Restore", exact: true })).toBeFocused();

  await closeSettings(page);
  await openFold(page, testInfo, "2 tools used");
  await answer.getByRole("link", { name: deleted, exact: true }).click();
  const entry = page
    .getByRole("region", { name: "Journal" })
    .locator(`[id="entry-${second.record.id}"]`);
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
});

test("a Task in a Run's fold whose Entry the Journal has not loaded opens its page in Attention", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold to an old Task");
  const title = "Return the drill";
  const { record } = await callContextTool(page, id, "record_entry", { words: "Borrowed a drill" });
  const added = await callContextTool(page, id, "add_task", { entry_id: record.id, title });
  // A page of the Journal is 50 Entries: with these the first is not among those read.
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, id, "record_entry", { words: `Filler ${at}` });
  }
  await answeredWith(page, [
    { tool: "add_task", result: "ok", effects: added.effects as Effect[] },
  ]);
  await page.goto("/");

  const answer = await openFold(page, testInfo, "1 tool used");
  await answer.getByRole("link", { name: title, exact: true }).click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const opened = attention.getByRole("dialog", { name: title });
  await expect(opened).toBeVisible();
  await expect(opened.getByRole("button", { name: "Back to Attention" })).toBeFocused();
});

test("with Praxis not reached, a link in a Run's fold says so, read out, and the screen stays, and followed again once it is reached it leads to the record", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold not reached");
  const words = "Tune the guitar";
  const recorded = await callContextTool(page, id, "record_entry", { words });
  const deletion = await callContextTool(page, id, "delete_entry", { id: recorded.record.id });
  await answeredWith(page, [
    { tool: "delete_entry", result: "ok", effects: deletion.effects as Effect[] },
  ]);
  await page.goto("/");

  const answer = await openFold(page, testInfo, "1 tool used");
  const link = answer.getByRole("link", { name: words, exact: true });
  // Not with the browser offline, which hides the whole Conversation (section 8.8).
  const unreached = /\/tools\/(get_entry|list_trash)$/;
  await page.route(unreached, (route) => route.abort());
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(answer.getByRole("list", { name: "Changes" })).toHaveText(
    `Deleted: ${words}, Praxis could not be reached`,
  );
  await expect(heard(page, `${words}: Praxis could not be reached.`)).toBeVisible();
  await expect(link).toBeFocused();
  await expect(page).toHaveURL("/");

  await page.unroute(unreached);
  await page.keyboard.press("Enter");
  const trash = page.getByRole("region", { name: "Trash", exact: true });
  await expect(trash.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
  // Come back to, the link no longer says it.
  await closeSettings(page);
  await openFold(page, testInfo, "1 tool used");
  await expect(answer.getByRole("list", { name: "Changes" })).toHaveText(`Deleted: ${words}`);
});

test("a change's link whose summary wraps in a Run's fold starts under its tool's line, and what it says once followed goes on from its last word", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold wrapped");
  const words =
    "Ask the landlord whether the boiler can be looked at before the end of the week, and by whom, since the last visit was cancelled";
  const recorded = await callContextTool(page, id, "record_entry", { words });
  await answeredWith(page, [
    { tool: "record_entry", result: "ok", effects: recorded.effects as Effect[] },
  ]);
  await page.goto("/");
  const answer = await openFold(page, testInfo, "1 tool used");
  const link = answer.getByRole("list", { name: "Changes" }).getByRole("link");
  await page.route(/\/tools\/get_entry$/, (route) => route.abort());
  await link.click();
  await expect(answer.getByText("Praxis could not be reached")).toBeVisible();

  const drawnAt = await link.evaluate((shown) => {
    const lines = (of: Node, end?: number) => {
      const range = document.createRange();
      range.selectNodeContents(of);
      if (end !== undefined) range.setEnd(of, end);
      return [...range.getClientRects()];
    };
    const tool = shown.closest(".run-call")?.querySelector(":scope > span");
    const summary = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT).nextNode();
    const after = document.createTreeWalker(
      shown.parentElement as Element,
      NodeFilter.SHOW_TEXT,
      (text) =>
        text.textContent?.startsWith(", ") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    );
    const said = after.nextNode();
    if (!tool || !summary || !said) throw new Error("The fold is not drawn");
    const summaryLines = lines(summary);
    const [first, last] = [summaryLines[0], summaryLines.at(-1)];
    const [comma] = lines(said, 1);
    return {
      lines: summaryLines.length,
      underTool: (first?.top ?? Number.NaN) - (lines(tool)[0]?.bottom ?? Number.NaN),
      commaDown: (comma?.top ?? Number.NaN) - (last?.top ?? Number.NaN),
      commaAfter: (comma?.left ?? Number.NaN) - (last?.right ?? Number.NaN),
    };
  });
  expect(drawnAt.lines).toBeGreaterThan(1);
  expect(drawnAt.underTool).toBeGreaterThanOrEqual(0);
  expect(Math.abs(drawnAt.commaDown)).toBeLessThanOrEqual(1);
  expect(Math.abs(drawnAt.commaAfter)).toBeLessThanOrEqual(1);
});

test("the last link followed in the Conversation wins, and one still out leads nowhere once the Conversation is left", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold last followed");
  const [first, second] = ["Mow the lawn", "Trim the hedge"];
  const { record } = await callContextTool(page, id, "record_entry", { words: "Garden" });
  const added = await callContextTool(page, id, "add_task", { entry_id: record.id, title: first });
  const other = await callContextTool(page, id, "record_entry", { words: second });
  const deletion = await callContextTool(page, id, "delete_entry", { id: other.record.id });
  await answeredWith(page, [
    { tool: "add_task", result: "ok", effects: added.effects as Effect[] },
    { tool: "delete_entry", result: "ok", effects: deletion.effects as Effect[] },
  ]);
  await page.goto("/");
  const reading = new RegExp(`/api/contexts/${id}/tools/get_task$`);
  const answer = await openFold(page, testInfo, "2 tools used");

  let held = await holdNext(page, reading);
  await answer.getByRole("link", { name: first, exact: true }).click();
  await held.asked();
  await answer.getByRole("link", { name: second, exact: true }).click();
  const trash = page.getByRole("region", { name: "Trash", exact: true });
  await expect(trash.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
  await held.release();
  await drawn(page);
  await expect(page).toHaveURL("/settings/trash");

  await closeSettings(page);
  await openFold(page, testInfo, "2 tools used");
  held = await holdNext(page, reading);
  await answer.getByRole("link", { name: first, exact: true }).click();
  await held.asked();
  const general = await openSettings(page, "General");
  await held.release();
  await drawn(page);
  await expect(general).toBeVisible();
  await expect(page).toHaveURL("/settings/general");

  // Nor once the person has come back.
  await closeSettings(page);
  await openFold(page, testInfo, "2 tools used");
  held = await holdNext(page, reading);
  const link = answer.getByRole("link", { name: first, exact: true });
  await link.click();
  await held.asked();
  await openSettings(page, "General");
  await closeSettings(page);
  await openFold(page, testInfo, "2 tools used");
  await held.release();
  await drawn(page);
  await expect(link).toBeVisible();
  await expect(page.getByRole("dialog", { name: first })).toHaveCount(0);
});

test("a link in a Run's fold still out leads nowhere once the person writes elsewhere, the Conversation still in view", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold moved on");
  const words = "Trim the hedge";
  const { record } = await callContextTool(page, id, "record_entry", { words });
  const deletion = await callContextTool(page, id, "delete_entry", { id: record.id });
  await answeredWith(page, [
    { tool: "delete_entry", result: "ok", effects: deletion.effects as Effect[] },
  ]);
  await page.goto("/");
  const answer = await openFold(page, testInfo, "1 tool used");
  const link = answer.getByRole("link", { name: words, exact: true });
  const message = page.getByRole("textbox", { name: /^Message the Agent in / });
  const entry = page.getByRole("textbox", { name: /^Record an Entry in / });
  // A phone shows the Conversation alone.
  for (const composer of onPhone(testInfo) ? [message] : [message, entry]) {
    const held = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/get_entry$`));
    await link.click();
    await held.asked();
    await composer.click();
    await composer.pressSequentially("Call the");
    await held.release();
    // The Trash is read after it, were the link followed still.
    await page.waitForTimeout(500);
    await expect(composer).toBeFocused();
    await composer.pressSequentially(" plumber");
    await expect(composer).toHaveValue("Call the plumber");
    await expect(page).toHaveURL("/");
  }
});

test("a link in a Run's fold to a Task or a Project gives its page the focus where another page is open in Attention", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Fold over another page");
  const { record } = await callContextTool(page, id, "record_entry", { words: "Garden" });
  const task = "Mow the lawn";
  const added = await callContextTool(page, id, "add_task", { entry_id: record.id, title: task });
  const project = "Garage";
  const made = await callContextTool(page, id, "create_project", { name: project });
  await answeredWith(page, [
    { tool: "add_task", result: "ok", effects: added.effects as Effect[] },
    { tool: "create_project", result: "ok", effects: made.effects as Effect[] },
  ]);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  // The first opens over the list, each after it over the page before.
  for (const named of [task, project, task]) {
    const answer = await openFold(page, testInfo, "2 tools used");
    await answer.getByRole("link", { name: named, exact: true }).click();
    const opened = attention.getByRole("dialog", { name: named });
    await expect(opened).toBeVisible();
    await expect(opened.getByRole("button", { name: "Back to Attention" })).toBeFocused();
  }
});

test("with an Entry's page open over the Journal, a Run's fold's link to a Person closes it and shows the search narrowed to them, the focus in its field", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Fold over a page");
  const { record } = await callContextTool(page, context.id, "record_entry", {
    words: "Oil the hinges",
  });
  const later = await callContextTool(page, context.id, "record_entry", {
    words: "Paint the gate",
  });
  const ana = `Ana ${crypto.randomUUID().slice(0, 8)}`;
  const person = await callContextTool(page, context.id, "create_person", { name: ana });
  await answeredWith(page, [
    { tool: "record_entry", result: "ok", effects: later.effects as Effect[] },
    { tool: "create_person", result: "ok", effects: person.effects as Effect[] },
  ]);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const words = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(words).toBeFocused();
  const field = journal.getByRole("searchbox", { name: "Search this Context", exact: true });
  const chip = journal
    .getByRole("group", { name: "Narrow the search" })
    .getByRole("button", { name: `Person: ${ana}, remove` });

  // With words not saved it asks first, as a link to an Entry does, whose place it takes when that
  // one's question is still up.
  await words.press("End");
  await words.pressSequentially(" soon");
  const keep = opened.getByRole("button", { name: "Keep editing", exact: true });
  const answer = await openFold(page, testInfo, "2 tools used");
  await answer.getByRole("link", { name: "Paint the gate", exact: true }).click();
  await expect(keep).toBeFocused();
  await openFold(page, testInfo, "2 tools used");
  await answer.getByRole("link", { name: ana, exact: true }).click();
  await expect(keep).toBeFocused();
  await opened.getByRole("button", { name: "Discard them", exact: true }).click();
  await expect(opened).toHaveCount(0);
  await expect(chip).toBeVisible();
  await expect(field).toBeFocused();

  // With nothing at stake it goes on at once.
  await chip.click();
  await field.press("Escape");
  await (await entryAction(entry, "Edit", testInfo)).click();
  await expect(words).toBeFocused();
  await openFold(page, testInfo, "2 tools used");
  await answer.getByRole("link", { name: ana, exact: true }).click();
  await expect(opened).toHaveCount(0);
  await expect(chip).toBeVisible();
  await expect(field).toBeFocused();
});

test("a Run's fold's words are not text to select, and it still opens and closes by a click, a tap, Return and Space", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Unselected ${tag}`,
    time_zone: "UTC",
    accent: "slate",
  });
  await answeredWith(page, [{ tool: "search", result: "ok", effects: [] }]);
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const answer = page
    .getByRole("region", { name: "Conversation" })
    .getByRole("list", { name: "Messages" })
    .getByTestId("message")
    .last();
  const summary = answer.getByText("1 tool used", { exact: true });
  const tools = answer.getByRole("list", { name: "Tools used", exact: true });
  await expect(summary).toBeVisible();

  // A selection made across its words, as a triple-click or a long press makes, holds none of
  // them: it answers as the button it is. Its three clicks leave it open.
  const selected = await tripleClickSelects(summary);
  for (const word of ["tool", "used"]) expect(selected).not.toContain(word);
  await expect(tools).toBeVisible();

  // Each way of pressing it still closes and opens it.
  await summary.click();
  await expect(tools).toBeHidden();
  await summary.click();
  await expect(tools).toBeVisible();
  if (onPhone(testInfo)) {
    await summary.tap();
    await expect(tools).toBeHidden();
    await summary.tap();
    await expect(tools).toBeVisible();
  }
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(tools).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(tools).toBeVisible();
  await page.keyboard.press("Space");
  await expect(tools).toBeHidden();
  await page.keyboard.press("Space");
  await expect(tools).toBeVisible();
});
