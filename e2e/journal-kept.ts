import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { answered, drawnAfresh } from "./coming-back.ts";
import {
  awayAndBack,
  callContextTool,
  contextWith,
  entryAction,
  expect,
  heard,
  holdCall,
  onPhone,
  openJournal,
  opensPage,
  routeOnce,
  settled,
  showTab,
} from "./fixtures.ts";

// What the journeys of the Journal's line and its late refusals share (section 8.4): an Entry with a
// link, Versions and Tasks, another Context to switch to, and each change sent from the Journal.

/** A Task in Attention that no change here touches, by which the Context is known to be shown. */
export const GATE = "Oil the gate";
/** The Entry each change is to, which its summary names whole. */
export const WORDS = "Paint the hall with @Ana";
export const HALL = `“${WORDS}”`;
/** Its Tasks: one open, one finished. */
export const BRUSH = "Buy the brush";
export const TAPE = "Buy the tape";
export const UNREACHED = "Praxis could not be reached: this needs the network.";

export const REASON = "Not now, for this journey.";
const refuses = (code: string, message: string) => (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code, message } } });
export const refuse = refuses("refused", REASON);
export const refuseSaying = (message: string) => refuses("refused", message);
/** Never reaching Praxis. */
export const unreached = (route: Route) => route.abort("internetdisconnected");

export const button = (within: Locator, name: string) =>
  within.getByRole("button", { name, exact: true });

/** Press a control as the keyboard does, so it has the focus as its answer comes. */
export async function press(control: Locator) {
  await control.focus();
  await control.press("Enter");
}

/** A Context of the journey's own, the screen opened on its Journal, and another to switch to. */
export async function overJournal(page: Page, testInfo: TestInfo) {
  const { id } = await contextWith(page, testInfo, [GATE]);
  const record = (input: object) => callContextTool(page, id, "record_entry", input);
  const { record: entry } = await record({
    words: "Paint the hall",
    tasks: [{ title: BRUSH }, { title: TAPE }],
  });
  const taskOf = (title: string) =>
    (entry.tasks as { id: string; title: string }[]).find((task) => task.title === title)
      ?.id as string;
  await callContextTool(page, id, "finish_task", { id: taskOf(TAPE) });
  const { record: edited } = await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    words: WORDS,
    version: entry.version,
  });
  const { record: ana } = await callContextTool(page, id, "create_person", { name: "Ana" });
  await callContextTool(page, id, "add_link", {
    entry_id: entry.id,
    to: { kind: "person", id: ana.id },
    anchor: { start: WORDS.indexOf("@"), end: WORDS.length },
  });
  const away = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const column = page.locator("#journal");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = journal.locator(`[id="entry-${entry.id}"]`);
  await expect(row).toBeVisible();
  /** Back in the Context, the Journal shown and read. */
  async function back() {
    await away.comeBack();
    await showTab(page, testInfo, "Journal");
    await expect(journal.getByText("Errands", { exact: true })).toBeVisible();
  }
  return {
    ...away,
    page,
    testInfo,
    id,
    entry: edited as { id: string; version: number },
    ana: ana.id as string,
    taskOf,
    journal,
    composer,
    attention,
    row,
    // Found in the column itself, which has no role while a phone shows another tab.
    line: column.locator(".moved"),
    late: column.locator(".late-refusal"),
    /** What a change refused says by its reason alone. */
    problem: column.locator(".peer-foot > .problem"),
    pills: row.getByRole("list", { name: "Mentions and References" }).getByRole("listitem"),
    record,
    elsewhere: (tool: string, input: object) => callContextTool(page, id, tool, input),
    back,
    zoneTo: async (time_zone: string) => {
      await drawnAfresh(page, id, time_zone, journal.locator(".moved"));
      await expect(journal.getByText("Errands", { exact: true })).toBeVisible();
    },
  };
}

export type Screen = Awaited<ReturnType<typeof overJournal>>;

/** Fill the first page of the Journal with Entries newer than those there, so those are earlier. */
export async function fillFirstPage(screen: Screen) {
  const newer = Array.from({ length: 50 }, (_, at) => `Later note ${at + 1}`);
  for (let start = 0; start < newer.length; start += 10) {
    await Promise.all(newer.slice(start, start + 10).map((words) => screen.record({ words })));
  }
}

/** The same, back in the Context, where that page does not hold them. */
export async function backToFullPage(screen: Screen) {
  await screen.comeBack();
  await showTab(screen.page, screen.testInfo, "Journal");
  await expect(screen.journal.getByRole("button", { name: "Show earlier Entries" })).toBeVisible();
  await expect(screen.row).toHaveCount(0);
}

/** A change sent from the Journal's column. */
export type Change = {
  named: string;
  tool: string;
  make: (screen: Screen) => Promise<void>;
  /** What must be so before it can be made. */
  before?: (screen: Screen) => Promise<void>;
  /** What it says late, refused and left with no answer: null where it is never left so. */
  refused: (screen: Screen) => string;
  maybe: (screen: Screen) => string | null;
  /** What the line says once it is made, where it says anything, and its way back. */
  says?: (screen: Screen) => string;
  back?: { label: "Restore" | "Put back"; tool: string };
};

const action =
  (name: Parameters<typeof entryAction>[1]) =>
  async ({ row, testInfo }: Screen) =>
    (await entryAction(row, name, testInfo)).click();

export const DELETE: Change = {
  named: "an Entry's Delete",
  tool: "delete_entry",
  make: action("Delete"),
  refused: () => `${HALL} was not deleted.`,
  maybe: () => `${HALL} may not have been deleted.`,
  says: () => `${HALL} is in the Trash. Restore`,
  back: { label: "Restore", tool: "restore" },
};
export const MOVE: Change = {
  named: "an Entry's move",
  tool: "move_record",
  async make(screen) {
    const form = await moveForm(screen);
    await button(form, "Move it").click();
  },
  refused: ({ home }) => `The move of ${HALL} to ${home} did not go through.`,
  maybe: ({ home }) => `${HALL} may not have been moved to ${home}.`,
  says: ({ home }) => `${HALL} moved to ${home}, with 2 more records.`,
};
export const UNLINK: Change = {
  named: "a link removed",
  tool: "remove_link",
  make: ({ row }) => button(row, "Remove @Ana").click(),
  refused: () => `@Ana was not removed from ${HALL}.`,
  maybe: () => `@Ana may not have been removed from ${HALL}.`,
  says: () => "Removed @Ana from the Entry. Put back",
  back: { label: "Put back", tool: "add_link" },
};
export const FINISH: Change = {
  named: "a Task's finish",
  tool: "finish_task",
  make: ({ row }) => row.getByRole("checkbox", { name: BRUSH }).click(),
  refused: () => `“${BRUSH}” was not finished.`,
  // Kept Unsent.
  maybe: () => null,
};
export const REOPEN: Change = {
  named: "a Task's Reopen",
  tool: "reopen_task",
  make: ({ row }) => row.getByRole("checkbox", { name: TAPE }).click(),
  refused: () => `“${TAPE}” was not reopened.`,
  maybe: () => `“${TAPE}” may not have been reopened.`,
};
const dates = (label: "Due Date" | "Defer Date"): Change => ({
  named: `a Task's ${label}`,
  tool: "set_task_dates",
  async make({ row }) {
    await button(row, `Dates for ${BRUSH}`).click();
    const field = row.getByLabel(label, { exact: true });
    await field.fill("2098-03-05");
    await field.blur();
  },
  refused: () => `The ${label} of “${BRUSH}” was not changed.`,
  maybe: () => `The ${label} of “${BRUSH}” may not have been changed.`,
});
export const DUE = dates("Due Date");
export const DEFER = dates("Defer Date");
export const MARK: Change = {
  named: "an Entry marked Standing",
  tool: "mark_standing",
  make: action("Mark Standing"),
  refused: () => `${HALL} was not marked Standing.`,
  maybe: () => `${HALL} may not have been marked Standing.`,
};
const UNMARK: Change = {
  named: "an Entry unmarked Standing",
  tool: "unmark_standing",
  async before({ elsewhere, entry, row }) {
    await elsewhere("mark_standing", { id: entry.id });
    await expect(row.locator(".standing-mark")).toBeVisible();
  },
  make: action("Unmark Standing"),
  refused: () => `${HALL} was not unmarked Standing.`,
  maybe: () => `${HALL} may not have been unmarked Standing.`,
};
const VERSION: Change = {
  named: "a Version restored",
  tool: "restore_entry_version",
  async make({ row }) {
    await row.getByRole("button", { name: /^Edited/ }).click();
    await button(row, "Restore this Version").click();
  },
  refused: () => `${HALL} was not restored to an earlier Version.`,
  maybe: () => `${HALL} may not have been restored to an earlier Version.`,
};

/** Those the line says once they are made. */
export const SAID = [DELETE, MOVE, UNLINK];
/** Every change to an Entry or a Task under it, sent from the Journal itself. */
export const CHANGES = [...SAID, MARK, UNMARK, VERSION, FINISH, REOPEN, DUE, DEFER];

/** The Entry's Move form, its unit read, on the other Context. */
export async function moveForm({ row, home, testInfo }: Screen) {
  await (await entryAction(row, "Move", testInfo)).click();
  const form = row.getByRole("form", { name: "Move this Entry to another Context" });
  await form.getByRole("combobox", { name: "Move to" }).selectOption({ label: home });
  await expect(form.getByRole("list", { name: "What moves" })).toBeVisible();
  return form;
}

/** Make a change, its call held until it is let go, to end as `ends` has it. */
export async function changeOut(
  screen: Screen,
  change: Change,
  ends?: (route: Route) => Promise<void>,
) {
  await change.before?.(screen);
  const call = await holdCall(screen.page, new RegExp(`/tools/${change.tool}$`), ends);
  await change.make(screen);
  await call.asked();
  return call;
}

/** Make a change refused with no switch, said by its reason alone. */
export async function refusedHere(screen: Screen, change: Change, reason = REASON) {
  await change.before?.(screen);
  await routeOnce(screen.page, new RegExp(`/tools/${change.tool}$`), refuseSaying(reason));
  await change.make(screen);
}

/** Have changes refused while the other Context is shown, in this order, and stay there. */
export async function refusedAway(screen: Screen, ...changes: Change[]) {
  const calls = [];
  for (const change of changes) calls.push(await changeOut(screen, change, refuse));
  await screen.leave();
  for (const [at, call] of calls.entries()) {
    await answered(screen.page, (changes[at] as Change).tool, call);
  }
}

/** The phone's Journal tab. */
const journalTab = (page: Page) =>
  page.getByRole("navigation", { name: "Tabs" }).getByRole("button", { name: /^Journal/ });

/** The phone's Journal tab carries its dot, said in words after its name, or carries none. */
export async function journalDot(page: Page, testInfo: TestInfo, dot: boolean) {
  if (!onPhone(testInfo)) return expect(journalTab(page)).toBeHidden();
  await expect(journalTab(page)).toHaveAccessibleName(dot ? "Journal, change refused" : "Journal");
  await expect(journalTab(page).locator(".unread-mark")).toHaveCount(dot ? 1 : 0);
}

/** Nothing of the Journal's changes is said in the Context switched to, marked or read out. */
export async function saidNowhere(screen: Screen) {
  await expect(screen.line).toHaveText("");
  await expect(screen.late).toHaveCount(0);
  await expect(screen.problem).toHaveCount(0);
  await expect(screen.attention.locator(".late-refusal")).toHaveCount(0);
  await journalDot(screen.page, screen.testInfo, false);
  await expect(heard(screen.page, /Paint the hall|Buy the|@Ana/)).toHaveCount(0);
}

/** Open a Task's page over Attention from its title under its Entry. */
export async function openTaskPage({ row, attention }: Screen, title: string) {
  await row.getByRole("button", { name: opensPage(title) }).click();
  const opened = attention.getByRole("dialog", { name: title, exact: true });
  await expect(opened).toBeVisible();
  await settled(opened);
  return opened;
}
