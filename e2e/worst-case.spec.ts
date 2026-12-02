import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Locator } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  dayAfter,
  entryAction,
  expect,
  onPhone,
  openJournal,
  opensPage,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";

// The Journal and its composer hold up under worst-case data (`scripts/worst-case.ts`): the values
// here are those that showed each break, kept so it stays mended.

/** Words in Arabic, as the person might write them: a reminder to call someone about a contract. */
const ARABIC = "اتصل بنور الهدى عبد الرحمن بخصوص العقد الجديد قبل يوم الخميس";

/** The direction an element's words are laid out in, as the browser resolved it. */
function direction(shown: Locator): Promise<string> {
  return shown.evaluate((element) => getComputedStyle(element).direction);
}

/** An Entry in the Journal, found by what only it shows. */
function entryShowing(journal: Locator, words: string): Locator {
  return journal.getByTestId("entry").filter({ hasText: words });
}

test("an Entry's words keep a gap between their blocks, and the person's words take their own direction", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Worst-case words");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  const { record: paragraphs } = await call("record_entry", {
    words: "The first paragraph of two.\n\nThe second, after a blank line.",
  });
  const { record: nour } = await call("create_person", { name: "نور الهدى عبد الرحمن" });
  const { record: arabic } = await call("record_entry", {
    words: `${ARABIC}\n\n- البند الأول\n- البند الثاني\n\n| البند | المبلغ |\n| --- | --- |\n| الأول | 1500 |`,
    links: [{ to: { kind: "person", id: nour.id } }],
  });
  await call("record_entry", { words: "تمت المكالمة", follow_up_to: arabic.id });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);

  // Two paragraphs are drawn apart, a gap between them.
  const two = journal.locator(`#entry-${paragraphs.id}`).getByTestId("words");
  const first = await boxOf(two.getByRole("paragraph").first());
  const second = await boxOf(two.getByRole("paragraph").last());
  expect(second.y - (first.y + first.height), "the gap between two paragraphs").toBeGreaterThan(4);

  // In Arabic each block reads from the right, and so do the Mention and the Follow-up's summary,
  // while the Entry around them stays left to right.
  const entry = journal.locator(`#entry-${arabic.id}`);
  const words = entry.getByTestId("words");
  const opening = words.getByRole("paragraph").first();
  await expect(opening).toHaveText(ARABIC);
  expect(await direction(opening)).toBe("rtl");
  expect(await direction(words.getByRole("list"))).toBe("rtl");
  expect(await direction(words.getByRole("listitem").first())).toBe("rtl");
  expect(await direction(words.getByRole("region", { name: "Table" }))).toBe("rtl");
  expect(await direction(entry)).toBe("ltr");
  const mention = entry
    .getByRole("list", { name: "Mentions and References" })
    .getByRole("listitem");
  await expect(mention).toHaveText(`@${nour.name}`);
  expect(await direction(mention)).toBe("rtl");
  const followUp = entry.getByRole("list", { name: "Follow-ups" }).getByRole("link");
  await expect(followUp).toHaveText("تمت المكالمة");
  expect(await direction(followUp)).toBe("rtl");
  const follows = entryShowing(journal, "Follows up").getByRole("link", { name: ARABIC });
  expect(await direction(follows)).toBe("rtl");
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

test("where there is a pointer, an Entry's toolbar never covers its marks, and Edited by a long name starts at the left", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone has no toolbar: its actions are a menu behind one button");
  const { id } = await contextOfOwn(page, testInfo, "Worst-case marks");
  const named = "Claude Desktop on Aleksandra's work laptop (Northwind Industries Holdings)";
  const { record: connection } = await callDeploymentTool(page, "create_connection", {
    name: named,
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
  const edited = entry.getByRole("button", { name: `Edited by ${named}`, exact: true });
  await expect(edited).toBeVisible();
  await page.mouse.move(0, 0);
  const atRest = await boxOf(edited);

  // Hovered, the toolbar shows over the Entry, and the mark is where it was, clear of it.
  await entry.hover();
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  await expect(toolbar).toHaveCSS("opacity", "1");
  const hovered = await boxOf(edited);
  expect(hovered, "the mark, as the toolbar shows").toEqual(atRest);
  expect(overlap(hovered, await boxOf(toolbar)), "the toolbar over the mark").toBe(false);

  // Its long name wraps from the start of its line, as text does, kept whole.
  const firstLine = await edited.evaluate((mark) => {
    const range = document.createRange();
    range.selectNodeContents(mark);
    const [line] = range.getClientRects();
    return line ? line.left - mark.getBoundingClientRect().left : null;
  });
  expect(firstLine, "where its first line starts in the mark").toBe(0);
  expect(hovered.height, "a name that wraps").toBeGreaterThan(30);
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
  const residency = "Regional data residency for the EU, UK and Switzerland contract templates";
  await call("create_project", { name: residency });
  const { record: earlier } = await call("record_entry", {
    words:
      "Called Northwind Industries about the data residency clauses for the EU, UK and Switzerland templates",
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
    new RegExp(`^Following up “Called Northwind .+” Next Task for ${residency}$`),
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
