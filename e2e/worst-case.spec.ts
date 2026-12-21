import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  atTextSize,
  boxOf,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextOfOwn,
  dayAfter,
  drawnAt,
  drawnOn,
  enterSearch,
  entryAction,
  expect,
  keepCopyHere,
  markDay,
  onPhone,
  openJournal,
  opensPage,
  scrollsAsAPage,
  settled,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";
import { controlled, releaseButton, stageRelease } from "./release-staging.ts";

// The Journal and its composer hold up under worst-case data (`scripts/worst-case.ts`): the values
// here are those that showed each break, kept so it stays mended.

/** `panel-inset-wide`, in px, the widest a column's inset is, from 1024px up (design/tokens.ts). */
const PANEL_INSET = 28;

test("an Entry's words keep a gap between their blocks", async ({ page }, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case words");
  const { record: paragraphs } = await callContextTool(page, id, "record_entry", {
    words: "The first paragraph of two.\n\nThe second, after a blank line.",
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);

  // Two paragraphs are drawn apart, a gap between them.
  const two = journal.locator(`#entry-${paragraphs.id}`).getByTestId("words");
  const first = await boxOf(two.getByRole("paragraph").first());
  const second = await boxOf(two.getByRole("paragraph").last());
  expect(second.y - (first.y + first.height), "the gap between two paragraphs").toBeGreaterThan(4);
});

test("a Version's struck words neither begin nor end with a space", async ({ page }, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case comparison");
  const words = "Notes from the call with Northwind";
  const { record } = await callContextTool(page, id, "record_entry", { words });
  await callContextTool(page, id, "edit_entry", {
    id: record.id,
    version: record.version,
    words: `${words} Industries, edited`,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`#entry-${record.id}`);
  await expect(entry.getByTestId("words")).toHaveText(`${words} Industries, edited`);

  // Struck at a line's end, a space before the words gone read as "Northwind-": it stays outside
  // the strike, shown as the words kept are.
  await entry.getByRole("button", { name: "Edited", exact: true }).click();
  const comparison = entry.getByRole("region", { name: "Versions" }).getByTestId("comparison");
  await expect(comparison.locator("del")).toHaveText(["removed: Industries, edited"]);
  // Read as typed, since toHaveText folds a run of spaces into one.
  const struck = await comparison.locator("del").allTextContents();
  expect(struck, "the words struck, as typed").toEqual(["removed: Industries, edited"]);
  await expect(comparison).toHaveText(`${words} removed: Industries, edited`);
});

test("a single Entry stands just above the composer, and what a search finds still starts at the column's top", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case one");
  // The one Entry of `?data=one`, which stood about 290px above the composer.
  await callContextTool(page, id, "record_entry", {
    words: "Planted the tulips with Priya.\n[] Water the bulbs",
    tasks: [{ title: "Water the bulbs" }],
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry");
  await expect(entry).toHaveCount(1);
  const column = journal.locator(".peer-body");

  // The newest is just above where the person types, as it is in a full column: the column ends
  // where the composer's area begins.
  await expect
    .poll(async () => {
      const shown = await boxOf(entry);
      const scroller = await boxOf(column);
      return scroller.y + scroller.height - (shown.y + shown.height);
    }, "from the Entry's bottom to the composer's area")
    .toBeLessThanOrEqual(PANEL_INSET);

  // A search shown in the same column lists what it found from the column's top.
  const field = await enterSearch(page);
  await field.fill("tulips");
  const found = journal.getByRole("region", { name: "Found" });
  await expect(found.getByText("Planted the tulips with Priya.")).toBeVisible();
  const scroller = await boxOf(column);
  expect(
    (await boxOf(found)).y - scroller.y,
    "from the column's top to what was found",
  ).toBeLessThan(PANEL_INSET);
});

/** An outside agent with a Connection's address pasted into it, signed in as the person. */
async function connectTo(address: string): Promise<Client> {
  const client = new Client(
    { name: "a browser journey", version: "1" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(address)));
  return client;
}

/** Whether two boxes on the screen share any of their area. */
function overlap(one: Box, other: Box): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

type Box = { x: number; y: number; width: number; height: number };

/** The Connection's name that showed an Edited mark's breaks: it wraps at every width. */
const LONG_NAMED = "Claude Desktop on Aleksandra's work laptop (Northwind Industries Holdings)";

/** An Entry last edited by a Connection of `LONG_NAMED`, in the Journal opened on it. */
async function editedByTheLongName(page: Page, testInfo: TestInfo, context: string) {
  const { id } = await contextOfOwn(page, testInfo, context);
  const { record: connection } = await callDeploymentTool(page, "create_connection", {
    name: LONG_NAMED,
    context_id: id,
    reading_only: false,
  });
  await page.goto("/");
  const client = await connectTo(new URL(connection.address, page.url()).href);
  const wrote = async (tool: string, args: Record<string, unknown>) =>
    (
      (await client.callTool({ name: tool, arguments: args })).structuredContent as {
        value: { record: { id: string; version: number } };
      }
    ).value.record;
  const made = await wrote("record_entry", { words: "Notes from the call with Northwind" });
  await wrote("edit_entry", {
    id: made.id,
    words: "Notes from the call with Northwind Industries",
    version: made.version,
  });
  await page.reload();
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`#entry-${made.id}`);
  const edited = entry.getByRole("button", { name: `Edited by ${LONG_NAMED}`, exact: true });
  await expect(edited).toBeVisible();
  return { entry, edited };
}

test("where there is a pointer, an Entry's toolbar never covers its marks, and Edited by a long name starts at the left", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone has no toolbar: its actions are a menu behind one button");
  const { entry, edited } = await editedByTheLongName(page, testInfo, "Worst-case marks");
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  // At 600px, under 720, the toolbar's buttons are 44px, and the width kept clear follows them.
  for (const width of [1280, 600]) {
    await page.setViewportSize({ width, height: 800 });
    // Under 720px one column shows at a time, the Journal by its tab, as on a phone.
    if (width < 720)
      await page
        .getByRole("navigation", { name: "Tabs" })
        .getByRole("button", { name: /^Journal/ })
        .click();
    await page.mouse.move(0, 0);
    await expect(edited).toBeVisible();
    const atRest = await boxOf(edited);

    // Hovered, the toolbar shows over the Entry, and the mark is where it was, clear of it.
    await entry.hover();
    await expect(toolbar).toHaveCSS("opacity", "1");
    const hovered = await boxOf(edited);
    expect(hovered, `the mark, as the toolbar shows, at ${width}`).toEqual(atRest);
    expect(overlap(hovered, await boxOf(toolbar)), `the toolbar over the mark at ${width}`).toBe(
      false,
    );

    // Its long name wraps from the start of its line, as text does, kept whole.
    expect(await firstLineIn(edited), "where its first line starts in the mark").toBe(0);
    expect(hovered.height, "a name that wraps").toBeGreaterThan(30);
  }
});

/** How far in from its own left edge the first line of an element's words starts. */
function firstLineIn(element: Locator): Promise<number | null> {
  return element.evaluate((shown) => {
    const range = document.createRange();
    range.selectNodeContents(shown);
    const [line] = range.getClientRects();
    return line ? line.left - shown.getBoundingClientRect().left : null;
  });
}

/**
 * On a phone, an Entry's time and its "…" share its head's first line, and a long Edited mark goes
 * whole to a line of its own under them, from the words' left edge, never past the card.
 */
async function timeAndButtonOverTheMark(entry: Locator, edited: Locator, named: string) {
  const time = await boxOf(entry.locator("time").first());
  const button = await boxOf(
    entry.getByRole("button", { name: "Actions for this Entry", exact: true }),
  );
  const mark = await boxOf(edited);
  const words = await boxOf(entry.getByTestId("words"));
  const card = await boxOf(entry);
  const middle = time.y + time.height / 2;
  expect(button.y, `${named}: the "…", on the time's line`).toBeLessThan(middle);
  expect(button.y + button.height, `${named}: the "…", on the time's line`).toBeGreaterThan(middle);
  expect(mark.y, `${named}: the mark, under the time`).toBeGreaterThanOrEqual(time.y + time.height);
  expect(mark.y, `${named}: the mark, under the "…"`).toBeGreaterThanOrEqual(
    button.y + button.height,
  );
  expect(Math.abs(mark.x - words.x), `${named}: the mark, from the words' left edge`).toBeLessThan(
    0.5,
  );
  expect(await firstLineIn(edited), `${named}: where its first line starts in the mark`).toBe(0);
  for (const [box, what] of [
    [mark, "the mark"],
    [button, 'the "…"'],
  ] as const) {
    expect(box.x + box.width, `${named}: ${what}, inside the card`).toBeLessThanOrEqual(
      card.x + card.width + 0.5,
    );
  }
  expect(
    await wordsPast(edited, entry),
    `${named}: the mark's words, inside the card`,
  ).toBeLessThanOrEqual(0.5);
}

test("on a phone, an Entry's time and its … share its first line, a long Edited mark on a line of its own under them", async ({
  page,
}, testInfo) => {
  test.skip(
    !onPhone(testInfo),
    "Where there is a pointer, the toolbar's width is kept clear instead",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const { entry, edited } = await editedByTheLongName(page, testInfo, "Worst-case phone marks");
  await timeAndButtonOverTheMark(entry, edited, "At 390");

  await page.setViewportSize(NARROWEST);
  await timeAndButtonOverTheMark(entry, edited, "At 320");
  await atTwiceItsSize(entry, edited);
  await timeAndButtonOverTheMark(entry, edited, "At twice its size");
  await asWideAsThePhone(page);
});

test("a Task's dates button stays at the end of its first line, its marks together under the title, and Waiting on names the first and how many more", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case rows");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const today = await todayOf(page, id);
  const titles = {
    renew: "Renew",
    waiting: "Send the countersigned agreement to procurement",
    first: "Get the signed contract back from Northwind Industries legal",
    second: "Book the kick-off",
  };
  const { record } = await call("record_entry", {
    words: "Contracts",
    tasks: Object.values(titles).map((title) => ({ title })),
  });
  const [renew, waiting, first, second] = record.tasks as { id: string }[];
  await call("set_task_dates", {
    id: renew?.id,
    due_date: dayAfter(today, 30),
    defer_date: dayAfter(today, 20),
  });
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  const onboarding = "Supplier onboarding and due diligence questionnaire for Northwind Industries";
  for (const name of [residency, onboarding]) {
    const { record: project } = await call("create_project", { name });
    await call("wait_on", { id: waiting?.id, on: { kind: "project", id: project.id } });
  }
  await call("wait_on", { id: waiting?.id, on: { kind: "task", id: first?.id } });
  // One more is said as a number too.
  await call("wait_on", { id: second?.id, on: { kind: "task", id: first?.id } });
  await call("wait_on", { id: second?.id, on: { kind: "task", id: renew?.id } });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);

  const row = journal.locator(`#task-${renew?.id}`);
  const title = await boxOf(row.locator(".task-head"));
  const dates = await boxOf(row.getByRole("button", { name: `Dates for ${titles.renew}` }));
  expect(dates.y, "the dates button, on the title's line").toBeLessThan(title.y + title.height);
  expect(dates.y + dates.height, "the dates button, on the title's line").toBeGreaterThan(title.y);
  const marks = row.locator(".task-mark");
  await expect(marks).toHaveText([/^Due /, /^Deferred until /]);
  const [due, deferred] = [await boxOf(marks.first()), await boxOf(marks.last())];
  expect(due.y, "the marks, under the title").toBeGreaterThanOrEqual(title.y + title.height);
  expect(deferred.y, "the marks, on one line").toBe(due.y);

  // Waiting on several names the first, then how many more, even one; the rest are on its page.
  await expect(journal.locator(`#task-${waiting?.id}`).getByText(/^Waiting on /)).toHaveText(
    /^Waiting on .+ and 2 more$/,
  );
  await expect(journal.locator(`#task-${second?.id}`).getByText(/^Waiting on /)).toHaveText(
    /^Waiting on .+ and 1 more$/,
  );
});

/** One of the composer's own lines, a Follow-up's or an aim's: one line, its words cut short. */
async function oneLine(line: Locator, words: Locator, button: Locator, named: string) {
  const drawn = await words.evaluate((shown) => ({
    height: shown.getBoundingClientRect().height,
    line: Number.parseFloat(getComputedStyle(shown).lineHeight),
    cut: shown.scrollWidth > shown.clientWidth,
  }));
  expect(drawn.height, `${named}'s words, on one line`).toBeLessThanOrEqual(drawn.line + 1);
  expect(drawn.cut, `${named}'s words, cut short`).toBe(true);
  const [held, pressed] = [await boxOf(line), await boxOf(button)];
  const middle = pressed.y + pressed.height / 2;
  expect(middle, `${named}'s button, on its line`).toBeGreaterThan(held.y);
  expect(middle, `${named}'s button, on its line`).toBeLessThan(held.y + held.height);
}

test("the composer's Follow-up and aim are each one line, cut short with their button beside them, and Not for this Project removes the aim", async ({
  page,
}, testInfo) => {
  if (onPhone(testInfo)) await page.setViewportSize({ width: 390, height: 844 });
  const { id } = await contextOfOwn(page, testInfo, "Worst-case composer");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  // Long enough to be cut beside the side panel at 1280px, where the Journal is widest.
  const residency =
    "Regional data residency for the EU, UK and Switzerland contract templates, annexes and supplier schedules";
  await call("create_project", { name: residency });
  const { record: earlier } = await call("record_entry", {
    words:
      // In capitals, so its 80 characters, the most a Follow-up names, are cut beside the side panel.
      "CALLED NORTHWIND WORLDWIDE MANAGEMENT ABOUT THE DATA RESIDENCY CLAUSES FOR THE EU, UK AND SWITZERLAND TEMPLATES",
  });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);

  await (await entryAction(journal.locator(`#entry-${earlier.id}`), "Follow up", testInfo)).click();
  await expect(composer).toBeFocused();
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage(residency) })
    .click();
  await attention
    .getByRole("dialog", { name: residency })
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  await expect(composer).toBeFocused();

  const form = journal.getByTestId("composer");
  const following = form.locator("p").filter({ hasText: /^Following up “/ });
  const notFollowUp = following.getByRole("button", { name: "Not a Follow-up", exact: true });
  await oneLine(following, following.getByText(/^Following up “/), notFollowUp, "The Follow-up");
  const aimed = form.locator("p").filter({ hasText: /^Next Task for / });
  const notFor = aimed.getByRole("button", { name: "Not for this Project", exact: true });
  await oneLine(aimed, aimed.getByText(`Next Task for ${residency}`), notFor, "The aim");
  // Heard whole, though drawn cut short.
  await expect(composer).toHaveAccessibleDescription(
    new RegExp(`^Following up “CALLED NORTHWIND .+” Next Task for ${residency}$`),
  );

  // Words past two lines grow the field, the composer within 40% of its column.
  await composer.fill(["One", "Two", "Three", "Four", "Five", "Six"].join("\n"));
  const column = await boxOf(journal);
  await expect
    .poll(async () => (await boxOf(composer)).height, { message: "the field, grown" })
    .toBeGreaterThan(60);
  expect((await boxOf(form)).height, "the composer").toBeLessThanOrEqual(column.height * 0.4 + 1);

  await notFor.click();
  await expect(aimed).toHaveCount(0);
  await expect(composer).toBeFocused();
});

test("the # picker offering eight long records and New scrolls within itself above the composer, its highlight in view, the field and Record whole in the column", async ({
  page,
}, testInfo) => {
  // A 390×844 phone; a short desktop window, 1280×640.
  await page.setViewportSize(
    onPhone(testInfo) ? { width: 390, height: 844 } : { width: 1280, height: 640 },
  );
  const { id } = await contextOfOwn(page, testInfo, "Worst-case picker");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  // The worst-case data's eight records that hold "Re": two Projects and six Tasks.
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_project", { name: residency });
  await call("create_project", {
    name: "Supplier onboarding and due diligence questionnaire for Northwind Industries",
  });
  const titles = [
    "Renew",
    "Send the countersigned agreement to procurement",
    "Pay the annual licence, Overdue and Recurring",
    "Draft the reply, Delegated",
    "Read the new guidance, Deferred",
    "Everything at once: Overdue, Recurring, Waiting, Delegated and Deferred",
  ];
  const { record: contracts } = await call("record_entry", {
    words: `Contracts\n${titles.map((title) => `[] ${title}`).join("\n")}`,
    tasks: titles.map((title) => ({ title })),
  });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);

  // A Follow-up and an aim set as well, so the composer is at its tallest.
  await (
    await entryAction(journal.locator(`#entry-${contracts.id}`), "Follow up", testInfo)
  ).click();
  await expect(composer).toBeFocused();
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage(residency) })
    .click();
  await attention
    .getByRole("dialog", { name: residency })
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  await expect(composer).toBeFocused();

  await composer.pressSequentially("#Re");
  const picker = journal.getByRole("listbox", { name: "Tasks and Projects", exact: true });
  const choices = picker.getByRole("option");
  // Projects and Tasks together, offered by how each name holds "Re": from its start, from a
  // word's, then within one, each newest first (SPEC 3.2). The Tasks, made after the Projects, lead
  // their ranks, and the Project that only holds the letters goes after every Task whose words start
  // with them.
  await expect(choices).toHaveText([
    /^Read the new guidance/,
    /^Renew/,
    /^Regional data residency/,
    /^Everything at once/,
    /^Draft the reply/,
    /^Pay the annual licence/,
    /^Send the countersigned/,
    /^Supplier onboarding/,
    "New Project “Re”",
  ]);

  const record = journal.getByRole("button", { name: "Record", exact: true });
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  /** The field and Record whole in the column, above the tabs, nothing drawn over them. */
  const composerWhole = async () => {
    const column = await boxOf(journal);
    const end = onPhone(testInfo)
      ? Math.min(column.y + column.height, (await boxOf(tabs)).y)
      : column.y + column.height;
    for (const [part, named] of [
      [composer, "the field"],
      [record, "Record"],
    ] as const) {
      const box = await boxOf(part);
      expect(box.y, `${named}, under the column's top`).toBeGreaterThanOrEqual(column.y);
      expect(box.y + box.height, `${named}, above the column's end`).toBeLessThanOrEqual(end);
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    expect(await drawnOn(composer), "the field, drawn on top where it is").toBe(true);
    const sent = await boxOf(record);
    expect(await drawnAt(page, sent.x + sent.width / 2, sent.y + sent.height / 2)).toBe("Record");
  };
  await composerWhole();

  // The picker takes no more than the room above the composer, and its choices scroll within it.
  const [list, form, column] = [
    await boxOf(picker),
    await boxOf(journal.getByTestId("composer")),
    await boxOf(journal),
  ];
  expect(list.y, "the picker, under the column's top").toBeGreaterThanOrEqual(column.y);
  expect(list.y + list.height, "the picker, above the composer").toBeLessThanOrEqual(form.y);
  const scrolls = await picker.evaluate((shown) => shown.scrollHeight > shown.clientHeight);
  expect(scrolls, "the picker's choices, scrolling within it").toBe(true);

  // Down past the cap keeps the highlighted choice in view in the list, and moves nothing else.
  const downPastTheCap = async () => {
    for (let at = 1; at < 9; at++) {
      await composer.press("ArrowDown");
      const highlighted = picker.locator('[aria-selected="true"]');
      await expect(highlighted).toHaveText(at === 8 ? "New Project “Re”" : /\S/);
      const [shown, within] = [await boxOf(highlighted), await boxOf(picker)];
      expect(shown.y, `choice ${at + 1}, in view in the picker`).toBeGreaterThanOrEqual(within.y);
      expect(shown.y + shown.height, `choice ${at + 1}, in view`).toBeLessThanOrEqual(
        within.y + within.height,
      );
      expect(await boxOf(journal), "the column, as it was").toEqual(column);
    }
    await composerWhole();
  };
  await downPastTheCap();

  // Enter picks the highlighted choice, the last; Tab does as well; Escape shuts only the picker.
  await composer.press("Enter");
  await expect(picker).toHaveCount(0);
  await expect(composer).toHaveValue("#Re ");
  await composer.pressSequentially("#Re");
  await expect(choices).toHaveCount(9);
  for (let at = 1; at < 9; at++) await composer.press("ArrowDown");
  await expect(choices.last()).toHaveAttribute("aria-selected", "true");
  await composer.press("Tab");
  await expect(picker).toHaveCount(0);
  await expect(composer).toHaveValue("#Re #Re ");
  await expect(composer).toBeFocused();
  await composer.pressSequentially("#Re");
  await expect(choices).toHaveCount(9);
  await composer.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("#Re #Re #Re");
  await expect(journal.getByText(/^Following up “/)).toBeVisible();

  // Ending on the picker scrolled to its last, so the accessibility check reads it so.
  await composer.pressSequentially(" #Re");
  await expect(choices).toHaveCount(9);
  await downPastTheCap();
});

test("@Ma offers first the Person whose name starts with it, ahead of a newer one whose name only holds it, online and from the Offline Copy, and Enter picks her", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case Mention");
  const longPerson = "Maximiliana Alexandra Wolfeschlegelsteinhausen-Bergerdorff";
  // Priya made after her: newest first, she would lead.
  for (const name of [longPerson, "Priya Raman"]) {
    await callContextTool(page, id, "create_person", { name });
  }
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons", exact: true });

  await composer.pressSequentially("@Ma");
  await expect(persons.getByRole("option")).toHaveText([
    longPerson,
    "Priya Raman",
    "New Person “Ma”",
  ]);
  await expect(persons.getByRole("option", { selected: true })).toHaveText(longPerson);
  await composer.press("Enter");
  await expect(persons).toHaveCount(0);
  await expect(composer).toHaveValue(`@${longPerson} `);
  await composer.fill("");

  // With no network, the picker ranks what the Offline Copy holds the same way.
  await keepCopyHere(page, [id]);
  await closeSettings(page);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByText(/^Shown from the Offline Copy, as fetched /)).toBeVisible();
  const offline = await openJournal(page, testInfo);
  await offline.composer.fill("");
  await offline.composer.pressSequentially("@Ma");
  await expect(persons.getByRole("option")).toHaveText([longPerson, "Priya Raman"]);
  await expect(persons.getByRole("option", { selected: true })).toHaveText(longPerson);
  await offline.composer.press("Enter");
  await expect(offline.composer).toHaveValue(`@${longPerson} `);
  await page.context().setOffline(false);
});

test("on a short screen, as a 1280×800 window at 200% zoom, a Follow-up and an aim set, the focused composer is never under the tabs: the screen scrolls as a page", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case short screen");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_project", { name: residency });
  await call("create_person", { name: "Priya Raman" });
  const { record: earlier } = await call("record_entry", {
    words:
      "Called Northwind Industries about the data residency clauses for the EU, UK and Switzerland templates",
  });
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
  const record = journal.getByRole("button", { name: "Record", exact: true });
  const form = journal.getByTestId("composer");
  const notFollowUp = form.getByRole("button", { name: "Not a Follow-up", exact: true });
  const notFor = form.getByRole("button", { name: "Not for this Project", exact: true });
  /** The field and Record drawn whole, above the tabs, Record what is drawn where it is. */
  const drawnAboveTheTabs = async (named: string) => {
    const above = (await boxOf(tabs)).y;
    for (const [part, which] of [
      [composer, "the field"],
      [record, "Record"],
    ] as const) {
      await expect(part).toBeInViewport({ ratio: 1 });
      const box = await boxOf(part);
      expect(box.y + box.height, `${named}: ${which}, above the tabs`).toBeLessThanOrEqual(above);
    }
    const sent = await boxOf(record);
    expect(await drawnAt(page, sent.x + sent.width / 2, sent.y + sent.height / 2)).toBe("Record");
  };

  // 640×400 is a 1280×800 window at 200% zoom; 320×422 broke the same way.
  for (const size of [
    { width: 640, height: 400 },
    { width: 320, height: 422 },
  ]) {
    const named = `${size.width}×${size.height}`;
    await page.setViewportSize(size);
    await page.goto("/");
    await tabs.getByRole("button", { name: /^Journal/ }).click();
    await (
      await entryAction(journal.locator(`#entry-${earlier.id}`), "Follow up", testInfo)
    ).click();
    await expect(composer).toBeFocused();
    await tabs.getByRole("button", { name: /^Attention/ }).click();
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    await attention
      .getByRole("region", { name: "Projects", exact: true })
      .getByRole("button", { name: opensPage(residency) })
      .click();
    await attention
      .getByRole("dialog", { name: residency })
      .getByRole("button", { name: /^Write its next Task/ })
      .click();
    await expect(composer).toBeFocused();
    await expect(notFollowUp).toBeVisible();
    await expect(notFor).toBeVisible();

    await drawnAboveTheTabs(named);
    expect(await scrollsAsAPage(page), `${named}: the screen, scrolling as a page`).toBe(true);

    // A pick adds the line naming what the draft will link: the composer is still drawn whole.
    await composer.pressSequentially("@Pri");
    await expect(
      journal
        .getByRole("listbox", { name: "Persons", exact: true })
        .getByRole("option", { name: "Priya Raman", exact: true }),
    ).toBeVisible();
    await composer.press("Enter");
    await expect(form.getByText(/^Links /)).toHaveText("Links @Priya Raman");
    await drawnAboveTheTabs(`${named}, a pick`);
    await composer.fill("");
    await expect(form.getByText(/^Links /)).toHaveCount(0);

    // Measured again as the composer's lines go: with neither, the column holds it.
    await notFor.click();
    await notFollowUp.click();
    await expect(composer).toBeFocused();
    await expect
      .poll(() => scrollsAsAPage(page), { message: `${named}: with neither line, held` })
      .toBe(false);
    await drawnAboveTheTabs(named);
  }
});

test("at twice its text size at 320×422, a Follow-up and an aim set, Record is reached by scrolling the page, above the tabs", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Twice the text size is the phone's.");
  await page.setViewportSize({ width: 320, height: 422 });
  const { id } = await contextOfOwn(page, testInfo, "Worst-case large short screen");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_project", { name: residency });
  const { record: earlier } = await call("record_entry", {
    words: "Called Northwind Industries about the data residency clauses",
  });
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
  const record = journal.getByRole("button", { name: "Record", exact: true });
  await page.goto("/");
  await tabs.getByRole("button", { name: /^Journal/ }).click();
  await (await entryAction(journal.locator(`#entry-${earlier.id}`), "Follow up", testInfo)).click();
  await tabs.getByRole("button", { name: /^Attention/ }).click();
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage(residency) })
    .click();
  await attention
    .getByRole("dialog", { name: residency })
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  await expect(composer).toBeFocused();

  // Twice the text size makes the composer taller than the column: the column grows to hold it,
  // so Record is not cut by the column's end, under the tabs, but reached by scrolling the page.
  const size = await page
    .locator(".screen")
    .evaluate((screen) => Number.parseFloat(getComputedStyle(screen).fontSize));
  await atTextSize(page.locator(".screen"), size * 2);
  await expect.poll(() => scrollsAsAPage(page)).toBe(true);
  await record.scrollIntoViewIfNeeded();
  await expect(record).toBeInViewport({ ratio: 1 });
  const sent = await boxOf(record);
  expect(sent.y + sent.height, "Record, above the tabs").toBeLessThanOrEqual((await boxOf(tabs)).y);
  expect(await drawnAt(page, sent.x + sent.width / 2, sent.y + sent.height / 2)).toBe("Record");
});

test("a space typed straight after picking Priya Raman takes the place of the pick's own, in the composer and on the Entry's page, and one typed after it is kept", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case space after a pick");
  await callContextTool(page, id, "create_person", { name: "Priya Raman" });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons", exact: true });

  // Used to typing a space after a name, the person types one after the pick's own.
  await composer.pressSequentially("Called @Pri");
  await expect(persons.getByRole("option", { name: "Priya Raman", exact: true })).toBeVisible();
  await composer.press("Enter");
  await composer.pressSequentially(" about it.");
  await expect(composer).toHaveValue("Called @Priya Raman about it.");
  await composer.press("ControlOrMeta+Enter");

  // Recorded, its words keep the one space, and its link is still on the name.
  const called = journal.getByTestId("entry").filter({ hasText: "Called @Priya Raman" });
  await expect(called.getByRole("listitem")).toHaveText(["@Priya Raman"]);
  await (await entryAction(called, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  await expect(opened.getByRole("textbox", { name: "The Entry's words", exact: true })).toHaveValue(
    "Called @Priya Raman about it.",
  );
  await opened.getByRole("button", { name: "Back to the Journal" }).click();
  await expect(opened).toHaveCount(0);

  // Only the first space after a pick takes its place: the next is kept as typed.
  await composer.pressSequentially("With @Pri");
  await expect(persons.getByRole("option", { name: "Priya Raman", exact: true })).toBeVisible();
  await composer.press("Enter");
  await composer.pressSequentially("  ");
  await expect(composer).toHaveValue("With @Priya Raman  ");
});

// Text kept on one line, at twice its size on the narrowest phone (DESIGN.md, the One Line Rule): each place
// here ran past its box so before it was mended, and `lint/nowrap-bounded.test.ts` lists the rest.

/** The narrowest phone a journey draws at. */
const NARROWEST = { width: 320, height: 800 };

/** Everything inside `scope` at twice the size `text` is drawn at. */
async function atTwiceItsSize(scope: Locator, text: Locator) {
  const size = await text.evaluate((shown) => Number.parseFloat(getComputedStyle(shown).fontSize));
  await atTextSize(scope, size * 2);
}

/** Where the words drawn in an element end on the right, inside its box or past it. */
function wordsEnd(text: Locator): Promise<number> {
  return text.evaluate((shown) => {
    const range = document.createRange();
    range.selectNodeContents(shown);
    const ends = [...range.getClientRects()].map((line) => line.right);
    if (ends.length === 0) throw new Error("Its words are drawn");
    return Math.max(...ends);
  });
}

/** How far the words drawn in `text` run past the right of `box`: none at 0 or under. */
async function wordsPast(text: Locator, box: Locator): Promise<number> {
  const around = await boxOf(box);
  return (await wordsEnd(text)) - (around.x + around.width);
}

/** Nothing on the page runs past the phone's width, which would widen the page to hold it. */
async function asWideAsThePhone(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, "the page, as wide as the phone").toBeLessThanOrEqual(NARROWEST.width);
}

/** The words of `text` drawn inside `box`, and inside the page's width, none running past. */
async function wordsInside(text: Locator, box: Locator, named: string) {
  expect(await wordsPast(text, box), `${named}, inside its box`).toBeLessThanOrEqual(0.5);
  await asWideAsThePhone(text.page());
}

test("at twice its text size on the narrowest phone, a skip link's words wrap inside it", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  await contextOfOwn(page, testInfo, "Worst-case skip links");
  await page.goto("/");
  await controlled(page);
  const links = page.getByRole("navigation", { name: "Skip links", exact: true });
  await atTwiceItsSize(links, links.getByRole("link").first());

  const names = [
    "Skip to the Journal's composer",
    "Skip to the Conversation's composer",
    "Skip to Attention",
  ];
  for (const name of names) {
    await page.keyboard.press("Tab");
    const link = links.getByRole("link", { name, exact: true });
    await expect(link).toBeFocused();
    await wordsInside(link, link, name);
  }
});

test("at twice its text size on the narrowest phone, the Release button's words wrap inside the top bar, never before their dot", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  await contextOfOwn(page, testInfo, "Worst-case Release");
  await page.goto("/");
  await controlled(page);
  await stageRelease(page, "large-text");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  await atTwiceItsSize(page.getByRole("banner"), button);

  await wordsInside(button, page.getByRole("banner"), "The Release button");
  await wordsInside(button, button, "The Release button");
  // Its dot ends the line "New Release" is on, never starts one.
  const lines = await button.locator(".release-dot").evaluate((dot) => {
    const before = dot.previousSibling;
    if (!before) throw new Error("Its words come before its dot");
    const range = document.createRange();
    range.selectNodeContents(before);
    const words = [...range.getClientRects()].at(-1);
    if (!words) throw new Error("Its words are drawn");
    return { words: words.top, dot: dot.getBoundingClientRect().top };
  });
  expect(Math.abs(lines.dot - lines.words), "the dot, on the line of New Release").toBeLessThan(2);
});

test("at twice its text size on the narrowest phone, Jump to latest wraps inside the Journal", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  const { id } = await contextOfOwn(page, testInfo, "Worst-case pill");
  for (let at = 1; at <= 6; at++) {
    await callContextTool(page, id, "record_entry", {
      words: Array.from({ length: 4 }, () => `Earlier ${at}`).join("\n\n"),
    });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(6);

  // Scrolled up, a dozen arrive below, and the pill says so.
  await entries.first().scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  for (let at = 1; at <= 12; at++) {
    await callContextTool(page, id, "record_entry", { words: `Arrived ${at}` });
  }
  const pill = journal.getByRole("button", { name: /Jump to latest$/ });
  await expect(pill).toHaveAccessibleName("12 new · Jump to latest");
  await atTwiceItsSize(pill, pill);

  await wordsInside(pill, journal, "Jump to latest");
  await wordsInside(pill, pill, "Jump to latest");
});

test("at twice its text size on the narrowest phone, Record stays in its composer, and an Entry's page says when and Edited inside its header, Save on a line of its own", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  const { id } = await contextOfOwn(page, testInfo, "Worst-case Entry page");
  const { record } = await callContextTool(page, id, "record_entry", { words: "Notes" });
  await callContextTool(page, id, "edit_entry", {
    id: record.id,
    words: "Notes from the call",
    version: record.version,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  // Record, one word beside its icon, needs no bound: it stays inside its composer.
  const send = journal.getByRole("button", { name: "Record", exact: true });
  const form = journal.getByTestId("composer");
  await atTwiceItsSize(form, send);
  await wordsInside(send, form, "Record");

  await (await entryAction(journal.locator(`#entry-${record.id}`), "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  await settled(opened);
  const edited = opened.getByText("· Edited", { exact: true });
  await atTwiceItsSize(opened, edited);

  const when = opened.locator(".entry-page-when");
  await wordsInside(edited, when, "Edited");
  await wordsInside(opened.getByRole("heading", { level: 2 }), when, "When it was made");
  const [made, save] = [
    await boxOf(when),
    await boxOf(opened.getByRole("button", { name: "Save", exact: true })),
  ];
  expect(save.y, "Save, under when it was made").toBeGreaterThanOrEqual(made.y + made.height);
});

/** How wide the first few characters of `words` are drawn, where they are not cut short. */
function firstCharacters(words: Locator): Promise<number> {
  return words.evaluate((shown) => {
    const text = shown.firstChild;
    if (!text) throw new Error("Its words are drawn");
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 5);
    return range.getBoundingClientRect().width;
  });
}

test("at twice its text size on the narrowest phone, the composer's Follow-up and aim put their button under their words, inside the composer", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  const { id } = await contextOfOwn(page, testInfo, "Worst-case composer large");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_project", { name: residency });
  // A pasted Entry of 2,000 characters, the most the screen was tried with (`scripts/worst-case.ts`).
  const sentence =
    "Pasted from the minutes: the parties agree that personal data stays in the region named in Annex B unless the controller agrees otherwise in writing. ";
  const { record: earlier } = await call("record_entry", {
    words: sentence.repeat(Math.ceil(2000 / sentence.length)).slice(0, 2000),
  });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);

  await (await entryAction(journal.locator(`#entry-${earlier.id}`), "Follow up", testInfo)).click();
  await expect(composer).toBeFocused();
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage(residency) })
    .click();
  await attention
    .getByRole("dialog", { name: residency })
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  await expect(composer).toBeFocused();

  const form = journal.getByTestId("composer");
  const following = form.locator("p").filter({ hasText: /^Following up “/ });
  const aimed = form.locator("p").filter({ hasText: /^Next Task for / });
  await atTwiceItsSize(form, following.getByRole("button"));

  const lines = [
    {
      named: "The Follow-up",
      words: following.getByText(/^Following up “/),
      button: following.getByRole("button", { name: "Not a Follow-up", exact: true }),
    },
    {
      named: "The aim",
      words: aimed.getByText(`Next Task for ${residency}`),
      button: aimed.getByRole("button", { name: "Not for this Project", exact: true }),
    },
  ];
  const held = await boxOf(form);
  for (const { named, words, button } of lines) {
    // The button, under its words, inside the composer's box and its words inside it.
    const pressed = await boxOf(button);
    expect(pressed.x, `${named}'s button, inside the composer`).toBeGreaterThanOrEqual(held.x);
    expect(pressed.x + pressed.width, `${named}'s button, inside the composer`).toBeLessThanOrEqual(
      held.x + held.width,
    );
    await wordsInside(button, button, `${named}'s button`);
    expect(pressed.height, `${named}'s button, a 44px target`).toBeGreaterThanOrEqual(44);
    // Its words still one line, cut short, and showing at least their first characters.
    const drawn = await words.evaluate((shown) => ({
      height: shown.getBoundingClientRect().height,
      line: Number.parseFloat(getComputedStyle(shown).lineHeight),
      width: shown.clientWidth,
    }));
    expect(drawn.height, `${named}'s words, on one line`).toBeLessThanOrEqual(drawn.line + 1);
    expect(drawn.width, `${named}'s first words, shown`).toBeGreaterThanOrEqual(
      await firstCharacters(words),
    );
  }
  await asWideAsThePhone(page);
});

test("at twice its text size on the narrowest phone, the composer's line naming what its draft will link is one line, a long name cut short inside the composer", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  const { id } = await contextOfOwn(page, testInfo, "Worst-case links line");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const longPerson = "Maximiliana Alexandra Wolfeschlegelsteinhausen-Bergerdorff";
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_person", { name: longPerson });
  await call("create_project", { name: residency });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const form = journal.getByTestId("composer");
  const links = form.getByText(/^Links /);

  await composer.pressSequentially("Called @Maxi");
  await expect(
    journal
      .getByRole("listbox", { name: "Persons", exact: true })
      .getByRole("option", { name: longPerson, exact: true }),
  ).toBeVisible();
  await composer.press("Enter");
  await composer.pressSequentially("about #Regional");
  await expect(
    journal
      .getByRole("listbox", { name: "Tasks and Projects", exact: true })
      .getByRole("option", { name: `${residency} · Project`, exact: true }),
  ).toBeVisible();
  await composer.press("Enter");
  await expect(links).toHaveText(`Links @${longPerson}, #${residency}`);
  await atTwiceItsSize(form, links);

  // One line, cut short, inside the composer's box; heard whole with the field.
  const drawn = await links.evaluate((shown) => ({
    height: shown.getBoundingClientRect().height,
    line: Number.parseFloat(getComputedStyle(shown).lineHeight),
    cut: shown.scrollWidth > shown.clientWidth,
  }));
  expect(drawn.height, "the line, one line").toBeLessThanOrEqual(drawn.line + 1);
  expect(drawn.cut, "the line, cut short").toBe(true);
  const [held, line] = [await boxOf(form), await boxOf(links)];
  expect(line.x, "the line, inside the composer").toBeGreaterThanOrEqual(held.x);
  expect(line.x + line.width, "the line, inside the composer").toBeLessThanOrEqual(
    held.x + held.width,
  );
  await expect(composer).toHaveAccessibleDescription(`Links @${longPerson}, #${residency}`);
  await asWideAsThePhone(page);
});

test("at twice its text size on the narrowest phone, a mark that is never cut goes under its title, inside its row", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  const { id } = await contextOfOwn(page, testInfo, "Worst-case marks large");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const today = await todayOf(page, id);
  const titles = {
    overdue: "Send the countersigned agreement to procurement",
    today: "Renew",
    delegated: "Get the signed contract back from legal",
  };
  const { record } = await call("record_entry", {
    words: "Contracts",
    tasks: Object.values(titles).map((title) => ({ title })),
  });
  const [overdue, dueToday, delegated] = record.tasks as { id: string }[];
  await call("set_task_dates", { id: overdue?.id, due_date: dayAfter(today, -40) });
  await call("set_task_dates", { id: dueToday?.id, due_date: today });
  const { record: person } = await call("create_person", {
    name: "Aleksandra Konstantinopoulou-Vanderberghe of Northwind Industries Holdings",
  });
  await call("delegate_task", { id: delegated?.id, person_id: person.id });
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_project", { name: residency });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const rows = attention.locator("li.attention-row");
  const project = rows.filter({ hasText: residency });
  await expect(project.locator(".attention-row-lead")).toHaveText("Needs a next Task");

  // The row makes room as its width changes: set large at the phone's own width, then drawn at
  // 320px, as a phone opened with large text lays its rows out.
  await atTwiceItsSize(attention, project.locator(".attention-row-lead"));
  await page.setViewportSize(NARROWEST);
  for (const [named, title] of [
    ["Overdue", titles.overdue],
    ["Due today", titles.today],
    ["Delegated", titles.delegated],
    ["Needs a next Task", residency],
  ] as const) {
    const row = rows.filter({ hasText: title });
    const lead = row.locator(".attention-row-lead");
    await expect(lead, `${named}'s mark, still shown`).toBeVisible();
    await expect
      .poll(() => wordsPast(lead, row), { message: `${named}'s mark, inside its row` })
      .toBeLessThanOrEqual(0.5);
    // The person's words still lead, on a line of their own above the mark.
    const [titled, marked] = [await boxOf(row.locator(".task-title")), await boxOf(lead)];
    expect(marked.y, `${named}'s mark, under its title`).toBeGreaterThanOrEqual(
      titled.y + titled.height - 1,
    );
    // Its chevron at the end of the mark's line, never on a line of its own.
    const chevron = await boxOf(row.locator(".attention-row-chevron"));
    expect(chevron.y, `${named}'s chevron, on its mark's line`).toBeLessThan(
      marked.y + marked.height,
    );
  }
  await asWideAsThePhone(page);
});

/**
 * What on the page scrolls sideways: the page itself, or a box that scrolls, as the Journal's
 * column does. Search's chips are one row that scrolls sideways on a phone, by design (section 8.4).
 */
function scrolledSideways(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const element of [document.documentElement, ...document.body.querySelectorAll("*")]) {
      const { overflowX } = getComputedStyle(element);
      const scrolls = overflowX === "auto" || overflowX === "scroll";
      if (element !== document.documentElement && !scrolls) continue;
      if (element.closest('[aria-label="Narrow the search"]')) continue;
      if (element.scrollWidth > element.clientWidth + 1) {
        const named = `${element.tagName.toLowerCase()}.${element.classList.value}`;
        found.push(`${named}, ${element.scrollWidth} of ${element.clientWidth}`);
      }
    }
    return found;
  });
}

/**
 * A Task's row on the narrowest phone, under its Entry or on its Entry's page: each mark's words
 * inside the row, the row inside `card`, each mark apart from the next, and nothing scrolling
 * sideways.
 */
async function marksInsideTheirRow(row: Locator, card: Locator, named: string) {
  const marks = row.locator(".task-mark");
  const [around, held] = [await boxOf(row), await boxOf(card)];
  expect(around.x + around.width, `${named}, the row inside its card`).toBeLessThanOrEqual(
    held.x + held.width + 0.5,
  );
  const drawn: Box[] = [];
  for (const [at, mark] of (await marks.all()).entries()) {
    expect(
      await wordsPast(mark, row),
      `${named}, mark ${at + 1}'s words inside its row`,
    ).toBeLessThanOrEqual(0.5);
    const box = await boxOf(mark);
    expect(box.x + box.width, `${named}, mark ${at + 1} inside its row`).toBeLessThanOrEqual(
      around.x + around.width + 0.5,
    );
    for (const earlier of drawn) {
      expect(overlap(box, earlier), `${named}, mark ${at + 1} apart from the one before`).toBe(
        false,
      );
    }
    drawn.push(box);
  }
  expect(drawn.length, `${named}, its marks`).toBeGreaterThan(1);
  expect(await scrolledSideways(row.page()), `${named}, nothing scrolled sideways`).toEqual([]);
  await asWideAsThePhone(row.page());
}

/** A Task Delegated to a Person named `name` and due in three days, under an Entry of its own. */
async function delegatedTo(page: Page, id: string, name: string) {
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const today = await todayOf(page, id);
  const { record } = await call("record_entry", {
    words: "Contracts",
    tasks: [{ title: "Get the signed contract back from legal" }],
  });
  const [task] = record.tasks as { id: string }[];
  await call("set_task_dates", { id: task?.id, due_date: dayAfter(today, 3) });
  const { record: person } = await call("create_person", { name });
  await call("delegate_task", { id: task?.id, person_id: person.id });
  const marks = `Due ${markDay(dayAfter(today, 3), today)}, Delegated to ${name} since ${markDay(today, today)}`;
  return { entry: record.id as string, task: task?.id as string, marks };
}

/** The Task's row heard with its marks told apart by commas, as `marks` says them. */
async function heardApart(row: Locator, marks: string) {
  await expect(row.locator(".task-marks")).toMatchAriaSnapshot(`- text: ${JSON.stringify(marks)}`);
}

test("on the narrowest phone, a Task's mark naming a Person by a long email wraps within it, under its Entry and on its Entry's page", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  const { id } = await contextOfOwn(page, testInfo, "Worst-case mark email");
  const email = "aleksandra.konstantinopoulou@northwind-industries-holdings.example.com";
  const made = await delegatedTo(page, id, email);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`#entry-${made.entry}`);
  const row = entry.locator(`#task-${made.task}`);
  await expect(row.getByText(`Delegated to ${email}`, { exact: false })).toBeVisible();
  await marksInsideTheirRow(row, entry, "Under its Entry");
  await heardApart(row, made.marks);

  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  await settled(opened);
  const onPage = opened.locator("li.task-row");
  await marksInsideTheirRow(onPage, opened, "On its Entry's page");
  await heardApart(onPage, made.marks);
});

test("at twice its text size on the narrowest phone, a Task's mark naming a long-named Person wraps within it, under its Entry and on its Entry's page", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROWEST);
  const { id } = await contextOfOwn(page, testInfo, "Worst-case mark large");
  const name = "Maximiliana Alexandra Wolfeschlegelsteinhausen-Bergerdorff";
  const made = await delegatedTo(page, id, name);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`#entry-${made.entry}`);
  const row = entry.locator(`#task-${made.task}`);
  await atTwiceItsSize(entry, row.locator(".task-mark").first());
  await marksInsideTheirRow(row, entry, "Under its Entry");
  await heardApart(row, made.marks);

  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  await settled(opened);
  const onPage = opened.locator("li.task-row");
  await atTwiceItsSize(opened, onPage.locator(".task-mark").first());
  await marksInsideTheirRow(onPage, opened, "On its Entry's page");
  await heardApart(onPage, made.marks);
});

test("in the weeks ahead, “Renew” says why it is on each of its days, at twice its text size on a phone too", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case weeks ahead");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const today = await todayOf(page, id);
  const { record } = await call("record_entry", {
    words: "Contracts",
    tasks: [{ title: "Renew" }],
  });
  const [renew] = record.tasks as { id: string }[];
  // As the worst-case records have it: Deferred until a day ahead, and due ten days after it.
  const [deferredUntil, due] = [dayAfter(today, 7), dayAfter(today, 17)];
  await call("set_task_dates", { id: renew?.id, due_date: due, defer_date: deferredUntil });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const days = ahead.locator(".weeks-ahead-day");
  await expect(days).toHaveCount(2);

  // Each row leads with the mark that puts it on its day, with no day, since the heading gives it;
  // heard, that mark comes first and every other follows, each once.
  const [onDeferDay, onDueDay] = [days.nth(0), days.nth(1)];
  const [until, by] = [markDay(deferredUntil, today), markDay(due, today)];
  for (const [day, lead, described] of [
    [onDeferDay, "Deferred until", `Deferred until ${until}, Due ${by}`],
    [onDueDay, "Due", `Due ${by}, Deferred until ${until}`],
  ] as const) {
    const row = day.getByRole("listitem").filter({ hasText: "Renew" });
    await expect(row.locator(".attention-row-lead"), `${lead}, its lead`).toHaveText(lead);
    const control = row.getByRole("checkbox", { name: "Renew", exact: true });
    await expect(control).toHaveAccessibleDescription(described);
  }

  if (!onPhone(testInfo)) return;
  // At twice its text size on a 390px phone the lead is never cut nor left out, inside its row:
  // set large at the phone's own width, then drawn at 390px, as a phone opened with large text
  // lays its rows out.
  await atTwiceItsSize(attention, onDeferDay.locator(".task-title"));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [day, lead] of [
    [onDeferDay, "Deferred until"],
    [onDueDay, "Due"],
  ] as const) {
    const row = day.getByRole("listitem").filter({ hasText: "Renew" });
    const shown = row.locator(".attention-row-lead");
    await expect(shown, `${lead}, still shown`).toBeVisible();
    await expect(shown).toHaveText(lead);
    await expect
      .poll(() => wordsPast(shown, row), { message: `${lead}, inside its row` })
      .toBeLessThanOrEqual(0.5);
  }
});

/**
 * What is drawn on a page over Attention past the edge of `column`, on either side: each element's
 * box and each line of words, as far as it is drawn. A box that clips what it holds, as a value's
 * ellipsis or a description kept for a screen reader does, cuts it at its edge, but not the page's
 * own body, which would scroll sideways to show it. Each is named by its tag, class and words.
 */
function pastTheColumn(shown: Locator, column: Box): Promise<string[]> {
  return shown.evaluate((root, edge) => {
    const [left, right] = [edge.x - 0.5, edge.x + edge.width + 0.5];
    const past: string[] = [];
    /** The left and right of the boxes round `inside` that cut what it holds, short of the body. */
    const clipOf = (inside: Element | null) => {
      let [from, to] = [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
      for (let at = inside; at && !at.matches(".inspector-page"); at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.overflowX === "visible" && style.clipPath === "none") continue;
        const box = at.getBoundingClientRect();
        [from, to] = [Math.max(from, box.left), Math.min(to, box.right)];
      }
      return { from, to };
    };
    /** Whether any of `boxes`, as far as `inside` draws it, is past the column's edge. */
    const pastIn = (boxes: Iterable<DOMRect>, inside: Element | null) => {
      const { from, to } = clipOf(inside);
      for (const box of boxes) {
        if (box.width === 0 || box.height === 0) continue;
        const [start, end] = [Math.max(box.left, from), Math.min(box.right, to)];
        if (start < end && (start < left || end > right)) return true;
      }
      return false;
    };
    for (const element of root.querySelectorAll("*")) {
      if (pastIn([element.getBoundingClientRect()], element.parentElement))
        past.push(`${element.tagName.toLowerCase()}.${element.classList.value}`);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(text);
      if (pastIn(range.getClientRects(), text.parentElement))
        past.push(`the words “${text.textContent?.slice(0, 40)}”`);
    }
    return past;
  }, column);
}

test("at twice its text size on the narrowest phone, a Task's page and a Project's stay inside their column, nothing on them scrolling sideways", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  const { id } = await contextOfOwn(page, testInfo, "Worst-case pages large");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const today = await todayOf(page, id);
  const title = "Send the countersigned agreement to procurement";
  const { record } = await call("record_entry", { words: "Contracts", tasks: [{ title }] });
  const [task] = record.tasks as { id: string }[];
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  const { record: project } = await call("create_project", { name: residency });
  await call("move_task", { id: task?.id, project_id: project.id });
  await call("set_project_due_date", { id: project.id, due_date: dayAfter(today, -40) });
  await call("set_task_dates", {
    id: task?.id,
    due_date: dayAfter(today, -40),
    defer_date: dayAfter(today, -60),
  });
  const { record: person } = await call("create_person", {
    name: "Aleksandra Konstantinopoulou-Vanderberghe of Northwind Industries Holdings",
  });
  await call("delegate_task", { id: task?.id, person_id: person.id });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });

  // Each page is set large at the phone's own width, then drawn at 320px, as a phone opened with
  // large text lays it out.
  for (const [named, opens] of [
    ["The Task's page", title],
    ["The Project's page", residency],
  ] as const) {
    await page.setViewportSize({ width: 412, height: 800 });
    await attention
      .getByRole("button", { name: opensPage(opens) })
      .first()
      .click();
    const shown = attention.getByRole("dialog", { name: opens });
    await settled(shown);
    await atTwiceItsSize(shown, shown.locator(".inspector-line-label").first());
    await page.setViewportSize(NARROWEST);
    const column = await boxOf(attention);
    await expect
      .poll(() => pastTheColumn(shown, column), { message: `${named}, inside its column` })
      .toEqual([]);
    const scroller = shown.locator(".inspector-page");
    const sideways = await scroller.evaluate((body) => body.scrollWidth - body.clientWidth);
    expect(sideways, `${named}, scrolled sideways`).toBeLessThanOrEqual(0);
    await asWideAsThePhone(page);
    await shown.getByRole("button", { name: "Back to Attention", exact: true }).click();
    await expect(shown).toHaveCount(0);
  }
});
