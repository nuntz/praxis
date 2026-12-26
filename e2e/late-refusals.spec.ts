import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { conversationAddress } from "@praxis/domain";
import {
  atTextSize,
  attentionTab,
  boxesOf,
  boxOf,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextWith,
  dayAfter,
  drawn,
  drawnOn,
  expect,
  heard,
  holdAnswers,
  holdCall,
  makeContext,
  onPhone,
  openEntryPage,
  openJournal,
  openSettings,
  opensPage,
  routeOnce,
  sentTo,
  settled,
  showTab,
  switchTo,
  test,
  timesSaid,
  todayOf,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// A change made from a Task's or a Project's page, refused once neither a page of its record nor
// the page it was made from is the one shown, is said wherever the person is, naming its record and
// its change, with Try again (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/** The Task and the Project the changes are made from. */
const LAMP = "Mend the lamp";
const LIGHTS = "Lights";
/** The Project's one Task. */
const BULB = "Change the bulb";
/** Tasks and a Project whose pages are opened meanwhile. */
const LOCK = "Oil the lock";
const GATE = "Paint the gate";
const SHED = "Shed";
const ANA = "Ana Lima";

const REASON = "Not now, for this journey.";
const UNREACHED = "Praxis could not be reached: this needs the network.";

/** How a held call ends. */
const refuse =
  (code = "refused", message = REASON) =>
  (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code, message } } });
const unreached = (route: Route) => route.abort();
const serverError = (route: Route) => route.fulfill({ status: 500, body: "" });
const signInLapsed = (route: Route) => route.fulfill({ status: 401, body: "" });
/** The server makes the change, and its answer is lost. */
const answerLost = async (route: Route) => {
  await route.fetch();
  await route.abort();
};

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it: Loose Tasks, a Project with one Task in
 * it and one with none, a Person, and another Context to move to.
 */
async function overAttention(page: Page, testInfo: TestInfo, lamp = LAMP) {
  const { id, tasks } = await contextWith(page, testInfo, [lamp, BULB, LOCK, GATE], {
    name: LIGHTS,
    holds: [BULB],
  });
  const idOf = (title: string) => tasks.find((task) => task.title === title)?.id as string;
  const { record: ana } = await callContextTool(page, id, "create_person", { name: ANA });
  await callContextTool(page, id, "create_project", { name: SHED });
  const home = `Home ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`;
  await makeContext(page, { name: home, time_zone: "UTC", accent: "plum" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  const pageOf = (name: string) => attention.getByRole("dialog", { name, exact: true });
  const line = attention.locator(".attention-said");
  const { journal } = await openJournal(page, testInfo);
  await showTab(page, testInfo, "Attention");
  await expect(row(lamp)).toBeVisible();

  const shown = async (name: string) => {
    await expect(pageOf(name).getByRole("textbox").first()).toHaveValue(name);
    await settled(pageOf(name));
  };
  return {
    page,
    id,
    home,
    ana: ana.id as string,
    attention,
    line,
    idOf,
    row,
    pageOf,
    pages: attention.getByRole("dialog"),
    /** What is said late, each its own, on the line or on the page shown. */
    late: attention.locator(".late-refusal"),
    back: (name: string) =>
      pageOf(name).getByRole("button", { name: "Back to Attention", exact: true }),
    elsewhere: (tool: string, input: unknown) => callContextTool(page, id, tool, input),
    async open(name: string) {
      await row(name).click();
      await shown(name);
    },
    /** Open a Task's page from its title in the Journal, whatever page is open over Attention. */
    async openFromJournal(title: string) {
      await showTab(page, testInfo, "Journal");
      await journal.getByRole("button", { name: opensPage(title) }).click();
      await shown(title);
    },
    /** A round control, on a page or a row. */
    round: (within: Locator, title: string) =>
      within.getByRole("checkbox", { name: title, exact: true }),
  };
}

const tryAgain = (within: Locator) => within.getByRole("button", { name: "Try again" });

/** Pick what a picker offers under this name. */
async function pick(from: Locator, field: string, name: string) {
  await from.getByRole("combobox", { name: field }).fill(name);
  await from.getByRole("option", { name }).first().click();
}
const press = (name: RegExp) => (from: Locator) => from.getByRole("button", { name }).click();

/** A change made from a page, and what it says once refused late. */
type Change = {
  named: string;
  of: string;
  tool: string;
  make: (from: Locator, screen: Screen) => Promise<void>;
  /** What must hold before it can be made, set by the tools. */
  before?: (screen: Screen) => Promise<unknown>;
  was: string;
  /** Refused, it offers no Try again. */
  noAgain?: true;
};

async function retitle(from: Locator, title: string) {
  const field = from.getByRole("textbox").first();
  await field.fill(title);
  await field.press("Enter");
}
async function date(from: Locator, label: string, day: string) {
  const field = from.getByLabel(label, { exact: true });
  await field.fill(day);
  await field.blur();
}

const DROP: Change = {
  named: "a Task's Drop",
  of: LAMP,
  tool: "drop_task",
  make: press(/^Drop/),
  was: `“${LAMP}” was not dropped.`,
};
const DELETE: Change = {
  named: "a Task's Delete",
  of: LAMP,
  tool: "delete_task",
  make: press(/^Delete/),
  was: `“${LAMP}” was not deleted.`,
};
const TITLE: Change = {
  named: "a Task's title",
  of: LAMP,
  tool: "rename_task",
  make: (from) => retitle(from, "Mend both lamps"),
  was: `“${LAMP}” was not renamed “Mend both lamps”.`,
};
const DUE: Change = {
  named: "a Task's Due Date",
  of: LAMP,
  tool: "set_task_dates",
  make: (from) => date(from, "Due Date", "2098-03-05"),
  was: `The Due Date of “${LAMP}” was not changed.`,
};
const DEFER: Change = {
  named: "a Task's Defer Date",
  of: LAMP,
  tool: "set_task_dates",
  make: (from) => date(from, "Defer Date", "2098-03-01"),
  was: `The Defer Date of “${LAMP}” was not changed.`,
};
const FINISH: Change = {
  named: "a Task's finish by its round control",
  of: LAMP,
  tool: "finish_task",
  make: (from) => from.getByRole("checkbox", { name: LAMP, exact: true }).click(),
  was: `“${LAMP}” was not finished.`,
};
const DELEGATE: Change = {
  named: "a Task's Delegation",
  of: LAMP,
  tool: "delegate_task",
  async make(from) {
    await press(/^Delegated to /)(from);
    await pick(from, "Find a Person", ANA);
  },
  was: `“${LAMP}” was not Delegated to ${ANA}.`,
};
const TURN: Change = {
  named: "a Task turned into a Project",
  of: LAMP,
  tool: "make_project_from_task",
  make: press(/^Turn into a Project/),
  was: `“${LAMP}” was not turned into a Project.`,
};
const PROJECT_DROP: Change = {
  named: "a Project's Drop",
  of: LIGHTS,
  tool: "drop_project",
  make: press(/^Drop/),
  was: `${LIGHTS} was not dropped.`,
};
const MOVE: Change = {
  named: "a Project's move",
  of: LIGHTS,
  tool: "move_record",
  async make(from, { home }) {
    await press(/^Move to another Context/)(from);
    await from.getByRole("combobox", { name: "Move to" }).selectOption({ label: home });
    await expect(from.getByRole("list", { name: "What moves" })).toBeVisible();
    await press(/^Move it/)(from);
  },
  was: `The move of ${LIGHTS} to HOME did not go through.`,
  noAgain: true,
};

const CHANGES: Change[] = [
  FINISH,
  DROP,
  DELETE,
  {
    named: "a Dropped Task's Reopen",
    of: BULB,
    tool: "reopen_task",
    // Reached from its Project's page, which lists it Dropped.
    before: ({ elsewhere, idOf }) => elsewhere("drop_task", { id: idOf(BULB) }),
    make: press(/^Reopen/),
    was: `“${BULB}” was not reopened.`,
  },
  TITLE,
  DUE,
  DEFER,
  {
    named: "a Task's Recurrence",
    of: LAMP,
    tool: "set_recurrence",
    before: ({ elsewhere, idOf }) =>
      elsewhere("set_task_dates", { id: idOf(LAMP), due_date: "2098-03-05" }),
    async make(from) {
      await press(/^Recurrence /)(from);
      await from.getByRole("button", { name: "Every day", exact: true }).click();
    },
    was: `The Recurrence of “${LAMP}” was not changed.`,
  },
  DELEGATE,
  {
    named: "a Delegated Task's taking back",
    of: LAMP,
    tool: "take_back_task",
    before: ({ elsewhere, idOf, ana }) =>
      elsewhere("delegate_task", { id: idOf(LAMP), person_id: ana }),
    async make(from) {
      await press(/^Delegated to /)(from);
      await press(/^Take back from /)(from);
    },
    was: `“${LAMP}” was not taken back.`,
  },
  {
    named: "a Task's wait",
    of: LAMP,
    tool: "wait_on",
    async make(from) {
      await press(/^Waits on /)(from);
      await pick(from, "Find a Task or Project to wait on", BULB);
    },
    was: `“${LAMP}” was not set to wait on “${BULB}”.`,
  },
  {
    named: "a wait's stop",
    of: LAMP,
    tool: "stop_waiting",
    // Due today, so it is listed though Waiting.
    before: async ({ page, id, elsewhere, idOf }) => {
      const { today } = await callContextTool(page, id, "get_settings", {});
      await elsewhere("set_task_dates", { id: idOf(LAMP), due_date: today });
      await elsewhere("wait_on", { id: idOf(LAMP), on: { kind: "task", id: idOf(BULB) } });
    },
    async make(from) {
      await press(/^Waits on /)(from);
      await press(/^Stop waiting on /)(from);
    },
    was: `The wait of “${LAMP}” on “${BULB}” was not stopped.`,
  },
  {
    named: "a Task put in a Project",
    of: LAMP,
    tool: "move_task",
    async make(from) {
      await press(/^Project /)(from);
      await pick(from, "Find a Project", SHED);
    },
    was: `“${LAMP}” was not put in ${SHED}.`,
  },
  {
    named: "a Task taken out of its Project",
    of: BULB,
    tool: "move_task",
    async make(from) {
      await press(/^Project /)(from);
      await press(/^Take it out of its Project/)(from);
    },
    was: `“${BULB}” was not taken out of its Project.`,
  },
  TURN,
  {
    named: "a Project's Finish",
    of: LIGHTS,
    tool: "finish_project",
    make: press(/^Finish/),
    was: `${LIGHTS} was not finished.`,
  },
  PROJECT_DROP,
  {
    named: "a Project's Delete",
    of: LIGHTS,
    tool: "delete_project",
    make: press(/^Delete/),
    was: `${LIGHTS} was not deleted.`,
  },
  {
    named: "a Project's name",
    of: LIGHTS,
    tool: "rename_project",
    make: (from) => retitle(from, "Lamps"),
    was: `“${LIGHTS}” was not renamed “Lamps”.`,
  },
  {
    named: "a Project's Due Date",
    of: LIGHTS,
    tool: "set_project_due_date",
    make: (from) => date(from, "Due Date", "2098-03-05"),
    was: `The Due Date of ${LIGHTS} was not changed.`,
  },
  MOVE,
];

/** Make a change from its record's page, the call held until it is let go, to end as `ends` has it. */
async function changeOnItsWay(
  screen: Screen,
  change: Change,
  ends: (route: Route) => Promise<void> = refuse(),
) {
  const call = await holdCall(screen.page, new RegExp(`/tools/${change.tool}$`), ends);
  await change.make(screen.pageOf(change.of), screen);
  await call.asked();
  return call;
}

/** Open its record's page: a Task of the Project's, not listed by itself, from its Project's. */
async function openIts(screen: Screen, change: Change) {
  await change.before?.(screen);
  if (change.of !== BULB) return screen.open(change.of);
  await screen.open(LIGHTS);
  const listed = screen.pageOf(LIGHTS).getByRole("button", { name: opensPage(BULB) });
  await listed.click();
  await settled(screen.pageOf(BULB));
}

/** What a change says late, whole: its words, why, and its Try again where it offers one. */
function words(screen: Screen, change: Change, why = REASON, again = !change.noAgain) {
  const was = change.was.replace("HOME", screen.home);
  return `${was} ${why}${again ? " Try again" : ""}`;
}

for (const change of CHANGES) {
  test(`${change.named}, refused with another Task's page opened meanwhile, is said there by name, that page as it was, and on the line once it is closed`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await openIts(screen, change);
    const call = await changeOnItsWay(screen, change);
    await screen.openFromJournal(LOCK);
    const title = screen.pageOf(LOCK).getByRole("textbox").first();
    await title.press("End");
    await title.pressSequentially(" well");
    call.letGo();
    await expect(screen.late).toHaveText([words(screen, change)]);
    await expect(screen.pageOf(LOCK).getByRole("alert")).toHaveText(words(screen, change));
    await expect(title).toBeFocused();
    await expect(title).toHaveValue(`${LOCK} well`);
    // Escape puts the title back, then closes the page: nothing is sent that would end it.
    await title.press("Escape");
    await title.press("Escape");
    await expect(screen.pages).toHaveCount(0);
    await expect(screen.line).toHaveText(words(screen, change));
  });

  test(`${change.named}, refused with no page open, is said on the line by name`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await openIts(screen, change);
    const call = await changeOnItsWay(screen, change);
    await screen.openFromJournal(LOCK);
    await screen.back(LOCK).click();
    await expect(screen.pages).toHaveCount(0);
    call.letGo();
    await expect(screen.line).toHaveText(words(screen, change));
  });
}

/** Make a change, then have it end so once the person is elsewhere: on this page, or on none. */
async function refusedLate(
  screen: Screen,
  change: Change,
  { ends = refuse(), over = null as string | null } = {},
) {
  await openIts(screen, change);
  const call = await changeOnItsWay(screen, change, ends);
  await screen.openFromJournal(over ?? LOCK);
  if (over === null) {
    await screen.back(LOCK).click();
    await expect(screen.pages).toHaveCount(0);
  }
  call.letGo();
  await expect(screen.late.filter({ hasText: change.of })).toHaveCount(1);
}

/** Make these from one Task's page, go back, and only then have each refused, in turn. */
async function sentBeforeBack(screen: Screen, of: string, changes: Change[]) {
  await screen.open(of);
  const calls = [];
  for (const change of changes) {
    calls.push(await changeOnItsWay(screen, { ...change, of }));
  }
  await screen.back(of).click();
  await expect(screen.pages).toHaveCount(0);
  for (const [at, call] of calls.entries()) {
    call.letGo();
    await expect(screen.late).toHaveCount(at + 1);
  }
}

/** Have the next call of a tool end so. */
const next = (screen: Screen, tool: string, ends: (route: Route) => Promise<void>) =>
  routeOnce(screen.page, new RegExp(`/tools/${tool}$`), ends);

// What it says.

for (const { ended, ends, says } of [
  {
    ended: "never reached Praxis",
    ends: unreached,
    says: `“${LAMP}” may not have been dropped. ${UNREACHED} Try again`,
  },
  {
    ended: "answered with a server error",
    ends: serverError,
    says: `“${LAMP}” may not have been dropped. Praxis could not answer just now. Try again`,
  },
  {
    ended: "sent with the sign-in lapsed",
    ends: signInLapsed,
    says: `“${LAMP}” was not dropped. Your sign-in has lapsed. Try again`,
  },
]) {
  test(`a Drop ${ended} says so late, with Try again`, async ({ page }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await refusedLate(screen, DROP, { ends, over: LOCK });
    await expect(screen.late).toHaveText([says]);
  });
}

test("a Drop and a title of a Task deleted elsewhere are said late, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const title = await changeOnItsWay(screen, TITLE, (route) => route.continue());
  const drop = await changeOnItsWay(screen, DROP, (route) => route.continue());
  await screen.openFromJournal(LOCK);
  await screen.elsewhere("delete_task", { id: screen.idOf(LAMP) });
  title.letGo();
  drop.letGo();
  await expect(screen.late).toHaveCount(2);
  for (const { was } of [TITLE, DROP]) {
    await expect(screen.late.filter({ hasText: was })).toHaveText(
      `${was} No such Task in this Context.`,
    );
  }
  await expect(tryAgain(screen.attention)).toHaveCount(0);
});

// Where it goes.

test("a late refusal goes with the person from page to line to page, its own record's too, named still", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP, { over: LOCK });
  const said = [words(screen, DROP)];
  await expect(screen.pageOf(LOCK).locator(".late-refusal")).toHaveText(said);
  await expect(screen.line.locator(".late-refusal")).toHaveCount(0);
  await screen.back(LOCK).click();
  await expect(screen.line.locator(".late-refusal")).toHaveText(said);
  await screen.open(GATE);
  await expect(screen.pageOf(GATE).locator(".late-refusal")).toHaveText(said);
  await screen.back(GATE).click();
  await screen.open(LAMP);
  await expect(screen.pageOf(LAMP).locator(".late-refusal")).toHaveText(said);
  await screen.back(LAMP).click();
  await expect(screen.line.locator(".late-refusal")).toHaveText(said);
});

test("a change refused with its record's page opened again is said there as its own, the reason alone, and goes with that page", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const call = await changeOnItsWay(screen, DUE);
  await screen.openFromJournal(LOCK);
  await screen.openFromJournal(LAMP);
  call.letGo();
  await expect(screen.pageOf(LAMP).getByRole("alert")).toHaveText(REASON);
  await expect(tryAgain(screen.attention)).toHaveCount(0);
  await screen.back(LAMP).click();
  await expect(screen.pages).toHaveCount(0);
  await expect(screen.line).toHaveText("");
});

test("a finish from a Project's row is refused on the Project's page while it is shown, and late once it is not", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LIGHTS);
  const project = screen.pageOf(LIGHTS);
  await next(screen, "finish_task", refuse());
  await screen.round(project, BULB).click();
  await expect(project.getByRole("alert")).toHaveText(REASON);
  await expect(tryAgain(screen.attention)).toHaveCount(0);

  const call = await holdCall(page, /\/tools\/finish_task$/, refuse());
  await screen.round(project, BULB).click();
  await call.asked();
  await screen.back(LIGHTS).click();
  await expect(screen.pages).toHaveCount(0);
  call.letGo();
  await expect(screen.line).toHaveText(`“${BULB}” was not finished. ${REASON} Try again`);
  await tryAgain(screen.line).click();
  // A finish from a page says nothing, tried again too.
  await expect(screen.line).toHaveText("");
  await expect
    .poll(async () => (await screen.elsewhere("get_task", { id: screen.idOf(BULB) })).state.is)
    .toBe("finished");
});

// Together, and what ends them.

test("a title and a date sent before Back stand together, each with its own Try again, the newer of one change in the older's place, and one made ends only its own", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await sentBeforeBack(screen, LAMP, [TITLE, DUE]);
  await expect(screen.late).toHaveText([words(screen, TITLE), words(screen, DUE)]);

  // Another title for it, refused too once a Try again of the first is.
  const sent = sentTo(page, "rename_task");
  await next(screen, "rename_task", refuse("refused", "Nor now."));
  await tryAgain(screen.late.first()).click();
  await expect(screen.late).toHaveText([words(screen, TITLE, "Nor now."), words(screen, DUE)]);

  // Sent as typed, and made: only its own goes, and a title says nothing.
  await tryAgain(screen.late.first()).click();
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  await expect(screen.line.locator(".attention-said-words")).toHaveCount(0);
  await expect(screen.row("Mend both lamps")).toBeVisible();
  expect(sent.map(({ title }) => title)).toEqual(["Mend both lamps", "Mend both lamps"]);
});

test("a second refusal of the same change to the same record takes the first one's place", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const lamp = screen.pageOf(LAMP);
  const first = await holdCall(page, /\/tools\/rename_task$/, refuse());
  await retitle(lamp, "Mend both lamps");
  await first.asked();
  const second = await holdCall(page, /\/tools\/rename_task$/, refuse());
  await retitle(lamp, "Mend three lamps");
  await second.asked();
  await lamp.getByRole("button", { name: "Back to Attention", exact: true }).click();
  await expect(screen.pages).toHaveCount(0);
  // Tried again, the first would put its title over the second's, sent since.
  first.letGo();
  await expect(screen.late).toHaveText([words(screen, TITLE, REASON, false)]);
  second.letGo();
  await expect(screen.late).toHaveText([
    `“${LAMP}” was not renamed “Mend three lamps”. ${REASON} Try again`,
  ]);
});

/** A due day not sent for the lamp, and another Task dropped meanwhile, which the line says. */
async function underADrop(screen: Screen) {
  await screen.open(LAMP);
  const day = await changeOnItsWay(screen, DUE);
  await screen.openFromJournal(LOCK);
  await press(/^Drop/)(screen.pageOf(LOCK));
  await expect(screen.pages).toHaveCount(0);
  await expect(screen.line).toHaveText(`Dropped “${LOCK}”. Reopen`);
  day.letGo();
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  await expect(screen.line.locator(".attention-said-words")).toHaveText(
    `Dropped “${LOCK}”. Reopen`,
  );
}

test("one landing while the line says a Drop stands under it, and the Drop's Reopen still works, and ends it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await underADrop(screen);
  const words = await boxOf(screen.line.locator(".attention-said-words"));
  expect((await boxOf(screen.late)).y).toBeGreaterThanOrEqual(words.y + words.height);
  await screen.line.getByRole("button", { name: "Reopen" }).click();
  await expect(screen.line).toHaveText(`Reopened “${LOCK}”.`);
  await expect(screen.row(LOCK)).toBeVisible();
});

test("the person's next change ends every late refusal, as it is sent: from a page, a row and the weeks ahead", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const today = await todayOf(page, screen.id);
  await screen.elsewhere("set_task_dates", {
    id: screen.idOf(GATE),
    defer_date: dayAfter(today, 7),
  });
  /** With one said on the line, make a change that is held: none is said by the time it is out. */
  const ends = async (change: Change, tool: string, act: () => Promise<void>) => {
    await refusedLate(screen, change);
    const call = await holdCall(page, new RegExp(`/tools/${tool}$`));
    await act();
    await call.asked();
    await expect(screen.late).toHaveCount(0);
    // Its answer in, so what follows reaches the server after it.
    const answered = page.waitForResponse(new RegExp(`/tools/${tool}$`));
    call.letGo();
    await (await answered).finished();
  };
  await ends(DUE, "rename_task", async () => {
    await screen.open(LOCK);
    await retitle(screen.pageOf(LOCK), "Oil both locks");
  });
  await screen.elsewhere("rename_task", { id: screen.idOf(LOCK), title: LOCK });
  await expect(screen.pageOf(LOCK).getByRole("textbox").first()).toHaveValue(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await screen.attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = screen.attention.getByRole("region", { name: "The weeks ahead", exact: true });
  await ends(DUE, "finish_task", () => screen.round(ahead, GATE).click());
  await expect(screen.line).toHaveText(`Finished “${GATE}”. Reopen`);
  await ends(DUE, "finish_task", () => screen.round(screen.attention, LOCK).click());
});

test("the answer to a change sent before a late refusal was said ends none", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const day = await changeOnItsWay(screen, DUE);
  await screen.openFromJournal(LOCK);
  const drop = await holdCall(page, /\/tools\/drop_task$/);
  await press(/^Drop/)(screen.pageOf(LOCK));
  await drop.asked();
  day.letGo();
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  drop.letGo();
  await expect(screen.pages).toHaveCount(0);
  await expect(screen.line.locator(".attention-said-words")).toHaveText(
    `Dropped “${LOCK}”. Reopen`,
  );
  await expect(screen.late).toHaveText([words(screen, DUE)]);
});

// Try again.

test("a Drop's Try again, refused again, says the new reason and keeps the focus, pressed twice sends once, and made is said with its Reopen", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP);
  const sent = sentTo(page, "drop_task");
  const again = await holdCall(page, /\/tools\/drop_task$/, refuse("refused", "Nor now."));
  await tryAgain(screen.line).focus();
  await page.keyboard.press("Enter");
  await again.asked();
  await expect(tryAgain(screen.line)).toHaveAttribute("aria-busy", "true");
  await page.keyboard.press("Enter");
  again.letGo();
  await expect(screen.late).toHaveText([words(screen, DROP, "Nor now.")]);
  await expect(tryAgain(screen.line)).toBeFocused();
  await expect(tryAgain(screen.line)).not.toHaveAttribute("aria-busy", "true");
  expect(sent).toEqual([{ id: screen.idOf(LAMP) }]);

  await page.keyboard.press("Enter");
  await expect(screen.line).toHaveText(`Dropped “${LAMP}”. Reopen`);
  await expect(screen.row(LAMP)).toHaveCount(0);
  await expect(screen.line.getByRole("button", { name: "Reopen" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(screen.row(LAMP)).toBeVisible();
});

test("a Try again made on another record's page is said on the line under it, that page staying, its Back given the focus", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP, { over: LOCK });
  await tryAgain(screen.pageOf(LOCK)).click();
  await expect(screen.late).toHaveCount(0);
  await expect(screen.back(LOCK)).toBeFocused();
  await expect(screen.pageOf(LOCK)).toBeVisible();
  await screen.back(LOCK).click();
  await expect(screen.line).toHaveText(`Dropped “${LAMP}”. Reopen`);
});

test("a Try again pressed while a title is edited sends its own change, and leaves the title as typed, with the focus", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP, { over: LOCK });
  const renamed = sentTo(page, "rename_task");
  const title = screen.pageOf(LOCK).getByRole("textbox").first();
  await title.press("End");
  await title.pressSequentially(" well");
  const dropped = page.waitForRequest(/\/tools\/drop_task$/);
  await tryAgain(screen.pageOf(LOCK)).click();
  expect((await dropped).postDataJSON()).toEqual({ id: screen.idOf(LAMP) });
  await expect(screen.late).toHaveCount(0);
  await expect(title).toBeFocused();
  await expect(title).toHaveValue(`${LOCK} well`);
  expect(renamed).toEqual([]);
});

test("a Try again pressed on its own record's page while its title is edited sends the title too, as typed", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP);
  await screen.open(LAMP);
  const title = screen.pageOf(LAMP).getByRole("textbox").first();
  await title.press("End");
  await title.pressSequentially(" well");
  const renamed = page.waitForRequest(/\/tools\/rename_task$/);
  const dropped = page.waitForRequest(/\/tools\/drop_task$/);
  await tryAgain(screen.pageOf(LAMP)).click();
  expect((await renamed).postDataJSON()).toEqual({
    id: screen.idOf(LAMP),
    title: `${LAMP} well`,
  });
  expect((await dropped).postDataJSON()).toEqual({ id: screen.idOf(LAMP) });
  await expect(screen.pages).toHaveCount(0);
  await expect
    .poll(async () => {
      const { title, state } = await screen.elsewhere("get_task", { id: screen.idOf(LAMP) });
      return [title, state.is];
    })
    .toEqual([`${LAMP} well`, "dropped"]);
});

test("a Try again of a title pressed on its own page while another is typed sends the one typed, and not the older", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, TITLE);
  await screen.open(LAMP);
  const sent = sentTo(page, "rename_task");
  const title = screen.pageOf(LAMP).getByRole("textbox").first();
  await title.fill("Mend three lamps");
  const answered = page.waitForResponse(/\/tools\/rename_task$/);
  await tryAgain(screen.pageOf(LAMP)).click();
  await (await answered).finished();
  await expect(screen.late).toHaveCount(0);
  await drawn(page);
  expect(sent).toEqual([{ id: screen.idOf(LAMP), title: "Mend three lamps" }]);
});

test("a date that fails once a newer one was made is said, with no Try again to put it over the newer", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const older = await changeOnItsWay(screen, DUE, unreached);
  const newer = page.waitForResponse(/\/tools\/set_task_dates$/);
  await date(screen.pageOf(LAMP), "Due Date", "2098-03-06");
  await (await newer).finished();
  await screen.back(LAMP).click();
  await expect(screen.pages).toHaveCount(0);
  older.letGo();
  await expect(screen.late).toHaveText([
    `The Due Date of “${LAMP}” may not have been changed. ${UNREACHED}`,
  ]);
});

test("a Try again of a Project's Drop pressed while a title is typed on its Task's page, opened over the Project's, sends the title too", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, {
    named: "a Project's Drop",
    of: LIGHTS,
    tool: "drop_project",
    make: press(/^Drop/),
    was: `${LIGHTS} was not dropped.`,
  });
  await screen.open(LIGHTS);
  await screen
    .pageOf(LIGHTS)
    .getByRole("button", { name: opensPage(BULB) })
    .click();
  await settled(screen.pageOf(BULB));
  await screen.pageOf(BULB).getByRole("textbox").first().fill("Change both bulbs");
  const renamed = page.waitForRequest(/\/tools\/rename_task$/);
  const dropped = page.waitForRequest(/\/tools\/drop_project$/);
  await tryAgain(screen.pageOf(BULB)).click();
  expect((await renamed).postDataJSON()).toEqual({
    id: screen.idOf(BULB),
    title: "Change both bulbs",
  });
  await dropped;
  await expect(screen.pages).toHaveCount(0);
});

test("a Reopen's Try again pressed while the Task's finish is on its way says to wait for it, and stays", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.elsewhere("finish_task", { id: screen.idOf(LAMP) });
  await screen.openFromJournal(LAMP);
  const reopen = await holdCall(page, /\/tools\/reopen_task$/, answerLost);
  await screen.round(screen.pageOf(LAMP), LAMP).click();
  await reopen.asked();
  await screen.openFromJournal(LOCK);
  reopen.letGo();
  const maybe = `“${LAMP}” may not have been reopened.`;
  await expect(screen.late).toHaveText([`${maybe} ${UNREACHED} Try again`]);
  await screen.back(LOCK).click();
  await expect(screen.row(LAMP)).toBeVisible();

  // Finished from the Journal with no network, its finish then held on its way.
  await showTab(page, testInfo, "Journal");
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  await page.context().setOffline(true);
  await screen.round(journal, LAMP).click();
  const finish = await holdCall(page, /\/tools\/finish_task$/);
  await page.context().setOffline(false);
  await finish.asked();
  await showTab(page, testInfo, "Attention");
  await tryAgain(screen.line).click();
  await expect(screen.late).toHaveText([
    `${maybe} Its finish is on its way to Praxis: Reopen it once it is in. Try again`,
  ]);
  const answered = page.waitForResponse(/\/tools\/finish_task$/);
  finish.letGo();
  await (await answered).finished();
  await tryAgain(screen.line).click();
  await expect(screen.late).toHaveCount(0);
  await expect(screen.row(LAMP)).toBeVisible();
});

test("a line's Try again that has to wait sends nothing, and leaves the late refusals said", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const day = await changeOnItsWay(screen, DUE);
  await screen.back(LAMP).click();
  await expect(screen.pages).toHaveCount(0);
  await next(screen, "finish_task", refuse());
  await screen.round(screen.attention, LOCK).click();
  await expect(screen.line).toHaveText(`${REASON} Try again`);
  // Pressed again on its page, still out as the line's Try again is.
  await screen.open(LOCK);
  const finish = await holdCall(page, /\/tools\/finish_task$/, refuse());
  await screen.round(screen.pageOf(LOCK), LOCK).click();
  await finish.asked();
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  day.letGo();
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  const line = screen.line.locator(".attention-said-words");
  await tryAgain(line).click();
  await expect(line).toHaveText(
    "Another change to this Task is on its way to Praxis: try again once it is in. Try again",
  );
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  finish.letGo();
});

test("a Try again of a change that holds its record's pages holds those, and no other's", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DELEGATE, { over: LOCK });
  const sent = sentTo(page, "delegate_task");
  const out = await holdCall(page, /\/tools\/delegate_task$/);
  await tryAgain(screen.pageOf(LOCK)).click();
  await out.asked();
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await screen.open(LAMP);
  await expect(screen.back(LAMP)).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(screen.pageOf(LAMP)).toBeVisible();
  out.letGo();
  await expect(screen.late).toHaveCount(0);
  await expect(
    screen.pageOf(LAMP).getByRole("button", { name: `Delegated to ${ANA}` }),
  ).toBeVisible();
  await screen.back(LAMP).click();
  await expect(screen.pages).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test("a Try again pressed while another change holds its record's pages sends nothing, and says to try once that is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DUE);
  // A Try again ends no other, so this one is said with the Drop out and refused before.
  await openIts(screen, DROP);
  const day = await holdCall(page, /\/tools\/set_task_dates$/, refuse());
  await date(screen.pageOf(LAMP), "Due Date", "2098-03-05");
  await day.asked();
  const drop = await changeOnItsWay(screen, DROP);
  await screen.openFromJournal(LOCK);
  day.letGo();
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  const sent = sentTo(page, "set_task_dates");
  await tryAgain(screen.pageOf(LOCK)).click();
  const wait = "Another change to this Task is on its way to Praxis: try again once it is in.";
  await expect(screen.late).toHaveText([words(screen, DUE, wait)]);
  expect(sent).toEqual([]);
  drop.letGo();
  await expect(screen.late).toHaveText([words(screen, DUE, wait), words(screen, DROP)]);
  await tryAgain(screen.late.first()).click();
  await expect(screen.late).toHaveText([words(screen, DROP)]);
  expect(sent).toHaveLength(1);
});

test("with the focus on a Try again whose refusal goes, the next one's has it, else its record's row", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await sentBeforeBack(screen, LAMP, [TITLE, DUE]);
  await tryAgain(screen.late.first()).focus();
  await page.keyboard.press("Enter");
  await expect(screen.late).toHaveText([words(screen, DUE)]);
  await expect(tryAgain(screen.late)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(screen.late).toHaveCount(0);
  await expect(screen.row("Mend both lamps")).toBeFocused();
});

// Changes that may have been made.

test("a Delete whose answer was lost, tried again, says the Task is in the Trash, with Restore, and never that it was not deleted", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DELETE, { ends: answerLost });
  await expect(screen.late).toHaveText([
    `“${LAMP}” may not have been deleted. ${UNREACHED} Try again`,
  ]);
  await tryAgain(screen.line).click();
  await expect(screen.line).toHaveText(`“${LAMP}” is in the Trash. Restore`);
  await screen.line.getByRole("button", { name: "Restore" }).click();
  await expect(screen.row(LAMP)).toBeVisible();
});

test("a Delegate left with no answer, tried again once the Person was deleted, may still have been made, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DELEGATE, { ends: unreached });
  await screen.elsewhere("delete_person", { id: screen.ana });
  await tryAgain(screen.line).click();
  await expect(screen.late).toHaveText([
    new RegExp(`^“${LAMP}” may not have been Delegated to ${ANA}\\. No such Person`),
  ]);
  await expect(tryAgain(screen.attention)).toHaveCount(0);
  // Its Try again gone with the focus on it, and its refusal said still: the line has it.
  await expect(screen.line).toBeFocused();
});

test("a Task turned into a Project with no answer offers no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, TURN, { ends: unreached });
  await expect(screen.late).toHaveText([
    `“${LAMP}” may not have been turned into a Project. ${UNREACHED}`,
  ]);
});

test("a Task turned into a Project by a Try again opens no page, and is said on the line", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, TURN);
  await tryAgain(screen.line).click();
  await expect(screen.line).toHaveText(`“${LAMP}” is now a Project.`);
  await expect(screen.pages).toHaveCount(0);
});

test("a Project's move refused with its page still shown says why there, and Back works again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LIGHTS);
  const project = screen.pageOf(LIGHTS);
  const back = project.getByRole("button", { name: `Back to ${LIGHTS}`, exact: true });
  const call = await changeOnItsWay(screen, MOVE);
  await expect(back).toBeDisabled();
  call.letGo();
  await expect(project.getByRole("alert")).toHaveText(REASON);
  await expect(tryAgain(screen.attention)).toHaveCount(0);
  await back.click();
  await screen.back(LIGHTS).click();
  await expect(screen.pages).toHaveCount(0);
});

test("a Project's move refused once another Task's page was opened and closed, and the Project's opened again, is said on it as its own, and holds it no more", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LIGHTS);
  const call = await changeOnItsWay(screen, MOVE);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await screen.open(LIGHTS);
  await expect(screen.back(LIGHTS)).toBeDisabled();
  call.letGo();
  await expect(screen.pageOf(LIGHTS).getByRole("alert")).toHaveText(REASON);
  await expect(tryAgain(screen.attention)).toHaveCount(0);
  await screen.back(LIGHTS).click();
  await expect(screen.pages).toHaveCount(0);
});

test("a Project's move with no answer is tried again with the same unit, and holds the Project's pages while it is out", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const sent = sentTo(page, "move_record");
  await refusedLate(screen, MOVE, { ends: unreached });
  await expect(screen.late).toHaveText([
    `${LIGHTS} may not have been moved to ${screen.home}. ${UNREACHED} Try again`,
  ]);
  const again = await holdCall(page, /\/tools\/move_record$/);
  await tryAgain(screen.line).click();
  await again.asked();
  await screen.open(LIGHTS);
  await expect(screen.back(LIGHTS)).toBeDisabled();
  again.letGo();
  await expect(screen.pages).toHaveCount(0);
  await expect(screen.line).toHaveText(
    new RegExp(`^“${LIGHTS}” (moved|is on its way) to ${screen.home}`),
  );
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
});

test("a Project's move confirmed while a Try again holds its pages sends nothing until that is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, PROJECT_DROP);
  await screen.open(LIGHTS);
  const project = screen.pageOf(LIGHTS);
  await press(/^Move to another Context/)(project);
  await expect(project.getByRole("list", { name: "What moves" })).toBeVisible();
  const moves = sentTo(page, "move_record");
  const drop = await holdCall(page, /\/tools\/drop_project$/, refuse());
  await tryAgain(project).click();
  await drop.asked();
  const moveIt = project.getByRole("button", { name: "Move it", exact: true });
  await expect(moveIt).toHaveAttribute("aria-disabled", "true");
  // As the person presses it: Playwright's own click waits for what is not aria-disabled.
  const form = await project
    .getByRole("form", { name: "Move this Project to another Context" })
    .evaluateHandle((shown) => {
      const pressed = { submits: 0 };
      shown.addEventListener("submit", () => {
        pressed.submits += 1;
      });
      return pressed;
    });
  await moveIt.click({ force: true });
  expect(await form.evaluate(({ submits }) => submits)).toBe(1);
  drop.letGo();
  await expect(moveIt).not.toHaveAttribute("aria-disabled");
  expect(moves).toEqual([]);
});

test("a Delete's Try again that finds the Task gone, and cannot read where to, may still have been made, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DELETE, { ends: answerLost });
  await next(screen, "get_task", unreached);
  await tryAgain(screen.line).click();
  await expect(screen.late).toHaveText([
    `“${LAMP}” may not have been deleted. No such Task in this Context.`,
  ]);
});

test("of two titles of a Task out at once, the newer's refusal stays though the older's comes last", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const older = await changeOnItsWay(screen, TITLE);
  const newer = await holdCall(page, /\/tools\/rename_task$/, refuse());
  await retitle(screen.pageOf(LAMP), "Mend every lamp");
  await newer.asked();
  await screen.back(LAMP).click();
  await expect(screen.pages).toHaveCount(0);
  const said = [`“${LAMP}” was not renamed “Mend every lamp”. ${REASON} Try again`];
  newer.letGo();
  await expect(screen.late).toHaveText(said);
  const answered = page.waitForResponse(/\/tools\/rename_task$/);
  older.letGo();
  await (await answered).finished();
  await drawn(page);
  await expect(screen.late).toHaveText(said);
});

// Kept by Context.

/** The name of the journey's own Context. */
async function nameOf(screen: Screen): Promise<string> {
  const { items } = await callDeploymentTool(screen.page, "list_contexts", {});
  return items.find((context: { id: string }) => context.id === screen.id).name;
}

test("a Delete's Try again answered after a switch of Context says where the Task went on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const own = await nameOf(screen);
  await refusedLate(screen, DELETE, { ends: answerLost });
  const again = await holdCall(page, /\/tools\/delete_task$/);
  await tryAgain(screen.line).click();
  await again.asked();
  await switchTo(page, screen.home);
  // Read where it went by then, the last read of it the Trash's.
  const read = page.waitForResponse(/\/tools\/list_trash$/);
  again.letGo();
  await (await read).finished();
  await drawn(page);
  await switchTo(page, own);
  await showTab(page, testInfo, "Attention");
  await expect(screen.line).toHaveText(`“${LAMP}” is in the Trash. Restore`);
  await expect(screen.late).toHaveCount(0);
});

test("a Delegate's Try again refused after a switch of Context, its Task still here, says the new reason on coming back, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const own = await nameOf(screen);
  await refusedLate(screen, DELEGATE, { ends: unreached });
  await screen.elsewhere("delete_person", { id: screen.ana });
  const again = await holdCall(page, /\/tools\/delegate_task$/);
  await tryAgain(screen.line).click();
  await again.asked();
  await switchTo(page, screen.home);
  // Whether the Task is still here is read then.
  const read = page.waitForResponse(/\/tools\/get_task$/);
  again.letGo();
  await (await read).finished();
  await drawn(page);
  await switchTo(page, own);
  await showTab(page, testInfo, "Attention");
  await expect(screen.late).toHaveText([
    new RegExp(`^“${LAMP}” may not have been Delegated to ${ANA}\\. No such Person`),
  ]);
  await expect(tryAgain(screen.attention)).toHaveCount(0);
});

test("a change refused after a switch of Context is said nowhere there, and on coming back, its Try again reaching its own Context", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const own = await nameOf(screen);
  await screen.open(LAMP);
  const call = await changeOnItsWay(screen, DROP);
  await switchTo(page, screen.home);
  const answered = page.waitForResponse(/\/tools\/drop_task$/);
  call.letGo();
  await (await answered).finished();
  await drawn(page);
  await expect(screen.attention.getByText("was not dropped")).toHaveCount(0);
  await expect(screen.line).toHaveText("");
  await switchTo(page, own);
  await showTab(page, testInfo, "Attention");
  await expect(screen.late).toHaveText([words(screen, DROP)]);
  const again = page.waitForRequest(/\/tools\/drop_task$/);
  await tryAgain(screen.late).click();
  expect((await again).url()).toContain(`/contexts/${screen.id}/`);
  await expect(screen.late).toHaveCount(0);
});

test("a Project's move refused after a switch of Context is said nowhere there, and late on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const own = await nameOf(screen);
  await screen.open(LIGHTS);
  const call = await changeOnItsWay(screen, MOVE);
  await switchTo(page, screen.home);
  const answered = page.waitForResponse(/\/tools\/move_record$/);
  call.letGo();
  await (await answered).finished();
  await drawn(page);
  await expect(screen.attention.getByText("did not go through")).toHaveCount(0);
  await expect(screen.line).toHaveText("");
  await switchTo(page, own);
  await showTab(page, testInfo, "Attention");
  await expect(screen.late).toHaveText([words(screen, MOVE)]);
});

test("a new time zone, which draws the column afresh, loses no late refusal", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP);
  const { time_zone } = await callContextTool(page, screen.id, "get_settings", {});
  // Marked, so what is looked at after is the column drawn afresh.
  await screen.line.evaluate((line) => line.setAttribute("data-before", ""));
  await screen.elsewhere("set_time_zone", {
    time_zone: time_zone === "Asia/Tokyo" ? "UTC" : "Asia/Tokyo",
  });
  await expect(screen.attention.locator("[data-before]")).toHaveCount(0);
  await expect(screen.line).toHaveText(words(screen, DROP));
});

// The smallest screen.

/** Scrolled to, a control is drawn on top at its middle: a press there is its own. */
async function pressable(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  return drawnOn(control);
}

/** From the first, the Tab key reaches each of these in turn, whole on the screen. */
async function reachedByTab(controls: Locator) {
  await controls.first().focus();
  for (let at = 0; at < (await controls.count()); at += 1) {
    if (at > 0) await controls.page().keyboard.press("Tab");
    await expect(controls.nth(at)).toBeFocused();
    await expect(controls.nth(at)).toBeInViewport({ ratio: 1 });
  }
}

test("at 320px by 568px, three refusals of a Task with an 80-character title leave every Try again and every row to be reached, by pointer and by keyboard, on the line and on a page", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "A phone's smallest screen.");
  await page.setViewportSize({ width: 320, height: 568 });
  const long = "Renew the insurance of the house before the old policy ends and send the papers";
  const retitled = `${long.slice(0, 70)} the old`.padEnd(80, "x");
  const screen = await overAttention(page, testInfo, long.padEnd(80, "s"));
  const lamp = long.padEnd(80, "s");
  const title = { ...TITLE, make: (from: Locator) => retitle(from, retitled) };
  await sentBeforeBack(screen, lamp, [title, DUE, DEFER]);

  const agains = tryAgain(screen.attention);
  await expect(agains).toHaveCount(3);
  for (const again of await agains.all()) expect(await pressable(again)).toBe(true);
  await reachedByTab(agains);
  const rows = screen.attention.locator(".attention-row-open");
  const count = await rows.count();
  expect(count).toBeGreaterThan(3);
  for (const row of await rows.all()) expect(await pressable(row)).toBe(true);
  // By keyboard: each row the arrows reach is drawn clear of the line.
  await rows.nth(count - 1).focus();
  for (let at = count - 2; at >= 0; at -= 1) {
    await page.keyboard.press("ArrowUp");
    await expect(rows.nth(at)).toBeFocused();
    const line = await boxOf(screen.line);
    expect((await boxOf(rows.nth(at))).y, `row ${at + 1}`).toBeGreaterThanOrEqual(
      line.y + line.height - 1,
    );
  }

  await screen.openFromJournal(LOCK);
  const onPage = tryAgain(screen.pageOf(LOCK));
  await expect(onPage).toHaveCount(3);
  for (const again of await onPage.all()) expect(await pressable(again)).toBe(true);
  await reachedByTab(onPage);
});

test("at 320px by 568px, six refusals of two Tasks with long titles take no more than 60% of the column, scrolled inside the line, and leave every Try again and every row to be reached", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "A phone's smallest screen.");
  await page.setViewportSize({ width: 320, height: 568 });
  const lamp = "Renew the insurance of the house before the old policy ends and send the papers";
  const screen = await overAttention(page, testInfo, lamp);
  const lock = "Send the papers of the car to the office in town and ask them for a receipt too";
  await screen.elsewhere("rename_task", { id: screen.idOf(LOCK), title: lock });
  await expect(screen.row(lock)).toBeVisible();
  const calls = [];
  for (const of of [lamp, lock]) {
    await screen.open(of);
    for (const change of [TITLE, DUE, DEFER]) {
      calls.push(await changeOnItsWay(screen, { ...change, of }));
    }
    await screen.back(of).click();
    await expect(screen.pages).toHaveCount(0);
  }
  for (const [at, call] of calls.entries()) {
    call.letGo();
    await expect(screen.late).toHaveCount(at + 1);
  }

  const column = await boxOf(screen.attention);
  expect((await boxOf(screen.line)).height).toBeLessThanOrEqual(column.height * 0.6 + 1);
  const agains = tryAgain(screen.line);
  await expect(agains).toHaveCount(6);
  for (const again of await agains.all()) expect(await pressable(again)).toBe(true);
  await reachedByTab(agains);
  const rows = screen.attention.locator(".attention-row-open");
  await rows.last().focus();
  for (let at = (await rows.count()) - 2; at >= 0; at -= 1) {
    await page.keyboard.press("ArrowUp");
    await expect(rows.nth(at)).toBeFocused();
    expect(await pressable(rows.nth(at)), `row ${at + 1}`).toBe(true);
  }
});

// Come while Attention is not shown.

/** How Attention is left before one lands elsewhere, and whether its tab has the dot after. */
const ATTENTION_LEFT = [
  { left: "behind another tab", at: "Agent", dot: true },
  { left: "shown", at: "Attention", dot: false },
] as const;

/** The tab carries its dot, said in words after its name and its count. */
async function marked(page: Page, name = "Attention, change refused") {
  await expect(attentionTab(page)).toHaveAccessibleName(name);
  await expect(attentionTab(page).locator(".unread-mark")).toBeVisible();
}

/** The tab carries no dot, drawn or said. */
async function unmarked(page: Page, name = "Attention") {
  await expect(attentionTab(page)).toHaveAccessibleName(name);
  await expect(attentionTab(page).locator(".unread-mark")).toHaveCount(0);
}

/** What of a late refusal is read out: its words and why, without its Try again. */
const aloud = (screen: Screen, change: Change, why = REASON) => words(screen, change, why, false);

/** One thing said through the screen's one region, whole, whatever stands beside it there. */
const said = (page: Page, whole: string) =>
  page.locator("[aria-live] > span").filter({ visible: true }).getByText(whole, { exact: true });

/** Make a change from its record's page, then leave this column shown, with no page open. */
async function sentThenLeft(
  screen: Screen,
  testInfo: TestInfo,
  change: Change,
  to: "Attention" | "Journal" | "Agent",
) {
  await openIts(screen, change);
  const call = await changeOnItsWay(screen, change);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await showTab(screen.page, testInfo, to);
  await expect(screen.attention).toBeVisible({ visible: to === "Attention" });
  return call;
}

for (const to of ["Journal", "Agent"] as const) {
  test(`one landing with the ${to}'s tab shown puts the dot on the Attention tab, named after its count, which stays as it was, until Attention is shown`, async ({
    page,
  }, testInfo) => {
    test.skip(to === "Journal" && !onPhone(testInfo), "Wider, the Journal has no tab.");
    const screen = await overAttention(page, testInfo);
    const call = await sentThenLeft(screen, testInfo, DROP, to);
    await unmarked(page);
    const times = await timesSaid(page, aloud(screen, DROP));
    call.letGo();
    await marked(page);
    await expect(heard(page, aloud(screen, DROP))).toBeVisible();

    // Due since, it is counted: the count is named first, and the refusal is no part of it.
    const today = await todayOf(page, screen.id);
    await screen.elsewhere("set_task_dates", { id: screen.idOf(GATE), due_date: today });
    await marked(page, "Attention 1 to act on, change refused");
    await expect(attentionTab(page).locator(".badge")).toContainText(/^1 /);

    await attentionTab(page).click();
    await expect(screen.line).toHaveText(words(screen, DROP));
    await unmarked(page, "Attention 1 to act on");
    await showTab(page, testInfo, to);
    await expect(screen.attention).toBeHidden();
    await unmarked(page, "Attention 1 to act on");
    expect(await times()).toBe(1);
  });
}

test("one landing while Attention is shown sets no dot and is not said through the screen's region, on the line or on a page", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP);
  await refusedLate(screen, DUE, { over: LOCK });
  await drawn(page);
  await unmarked(page);
  await expect(heard(page, /was not/)).toHaveCount(0);
  await screen.back(LOCK).click();
  // Seen, it stays so behind another tab.
  await showTab(page, testInfo, "Agent");
  await expect(screen.attention).toBeHidden();
  await drawn(page);
  await unmarked(page);
  await expect(heard(page, /was not/)).toHaveCount(0);
});

test("the dot of one not yet seen follows the Attention tab across 720px, either way, and from 1800px, which shows Attention, is gone", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  (await sentThenLeft(screen, testInfo, DROP, "Agent")).letGo();
  await marked(page);
  const own = page.viewportSize();
  if (!own) throw new Error("The window has a width");
  await page.setViewportSize(
    onPhone(testInfo) ? { width: 1024, height: 900 } : { width: 412, height: 839 },
  );
  await marked(page);
  await page.setViewportSize(own);
  await marked(page);
  await page.setViewportSize({ width: 1800, height: 900 });
  // Hidden too, the line has its words: seen, it is drawn.
  await expect(screen.attention).toBeVisible();
  await drawn(page);
  await expect(screen.line).toHaveText(words(screen, DROP));
  await page.setViewportSize(own);
  await expect(screen.attention).toBeHidden();
  await unmarked(page);
});

for (const { left, at, dot } of ATTENTION_LEFT) {
  test(`one landing in Settings is read out there, and with Attention left ${left} the tab has ${dot ? "its" : "no"} dot on leaving`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const call = await sentThenLeft(screen, testInfo, DROP, at);
    await openSettings(page, "Devices");
    const times = await timesSaid(page, aloud(screen, DROP));
    call.letGo();
    await expect(heard(page, aloud(screen, DROP))).toBeVisible();
    await closeSettings(page);
    if (dot) await marked(page);
    else {
      await expect(screen.line).toHaveText(words(screen, DROP));
      await unmarked(page);
    }
    expect(await times()).toBe(1);
  });
}

test("two landing in an Entry's page are read out once it is left, each once, and nothing before", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const { record } = await screen.elsewhere("record_entry", { words: "Windy" });
  await screen.open(LAMP);
  const calls = [await changeOnItsWay(screen, TITLE), await changeOnItsWay(screen, DUE)];
  await screen.back(LAMP).click();
  await showTab(page, testInfo, "Agent");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  const { opened } = await openEntryPage(page, entry, testInfo);
  for (const call of calls) call.letGo();
  await marked(page);
  // In the column hidden, found on the page.
  await expect(page.locator(".late-refusal")).toHaveCount(2);
  await drawn(page);
  await expect(heard(page, /was not/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  for (const change of [TITLE, DUE]) {
    await expect(said(page, aloud(screen, change))).toHaveCount(1);
  }
});

test("two landing one after the other behind another tab, and what the Conversation says between them, are each read out, by themselves", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const calls = [await changeOnItsWay(screen, TITLE), await changeOnItsWay(screen, DUE)];
  await screen.back(LAMP).click();
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const composer = conversation.getByRole("textbox").first();
  await composer.fill("Say: Between them.");
  for (const call of calls) call.letGo();
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await expect(heard(page, /The Agent answered: Between them\./)).toBeVisible();
  for (const change of [TITLE, DUE]) {
    // Each its own piece of the region, which says what comes and not what stands beside it.
    await expect(said(page, aloud(screen, change))).toHaveCount(1);
    await expect(said(page, aloud(screen, change))).toHaveAttribute("aria-atomic", "true");
  }
  // One dot and one end to the name, however many wait.
  await marked(page);
});

test("one landing behind another tab with a page open over Attention is no alert there as Attention is shown, read out already, and is one once refused again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const call = await changeOnItsWay(screen, DROP);
  await screen.openFromJournal(LOCK);
  await showTab(page, testInfo, "Agent");
  call.letGo();
  await expect(heard(page, aloud(screen, DROP))).toBeVisible();
  await marked(page);
  await showTab(page, testInfo, "Attention");
  await expect(screen.late).toHaveText([words(screen, DROP)]);
  // An alert is announced as it comes into view, and this one would be heard twice.
  await expect(screen.pageOf(LOCK).getByRole("alert")).toHaveCount(0);
  await next(screen, "drop_task", refuse("refused", "Nor now."));
  await tryAgain(screen.pageOf(LOCK)).click();
  await expect(screen.pageOf(LOCK).getByRole("alert")).toHaveText(words(screen, DROP, "Nor now."));
});

test("one read out behind another tab is an alert on the page once its Try again has to wait, which says why", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await screen.open(LAMP);
  const calls = [await changeOnItsWay(screen, TITLE), await changeOnItsWay(screen, DROP)];
  await screen.openFromJournal(LOCK);
  await showTab(page, testInfo, "Agent");
  for (const call of calls) call.letGo();
  for (const change of [TITLE, DROP]) {
    await expect(said(page, aloud(screen, change))).toHaveCount(1);
  }
  await showTab(page, testInfo, "Attention");
  const out = await holdCall(page, /\/tools\/drop_task$/);
  await tryAgain(screen.late.filter({ hasText: "was not dropped" })).click();
  await out.asked();
  await tryAgain(screen.late.filter({ hasText: "was not renamed" })).click();
  const wait = "Another change to this Task is on its way to Praxis: try again once it is in.";
  await expect(screen.pageOf(LOCK).getByRole("alert")).toHaveText(words(screen, TITLE, wait));
  out.letGo();
});

test("a Try again refused behind another tab puts the dot back, and its new reason is read out", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedLate(screen, DROP);
  const again = await holdCall(page, /\/tools\/drop_task$/, refuse("refused", "Nor now."));
  await tryAgain(screen.line).click();
  await again.asked();
  await showTab(page, testInfo, "Agent");
  await unmarked(page);
  again.letGo();
  await marked(page);
  await expect(heard(page, aloud(screen, DROP, "Nor now."))).toBeVisible();
});

for (const { left, at, dot } of ATTENTION_LEFT) {
  test(`one landing after a switch of Context is neither marked nor read out there, and is read out once on coming back with Attention ${left}, ${dot ? "with its" : "and no"} dot`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const own = await nameOf(screen);
    await screen.open(LAMP);
    const call = await changeOnItsWay(screen, DROP);
    await showTab(page, testInfo, at);
    await switchTo(page, screen.home);
    const answered = page.waitForResponse(/\/tools\/drop_task$/);
    call.letGo();
    await (await answered).finished();
    await drawn(page);
    await unmarked(page);
    await expect(heard(page, /was not dropped/)).toHaveCount(0);

    const times = await timesSaid(page, aloud(screen, DROP));
    await switchTo(page, own);
    await expect(heard(page, aloud(screen, DROP))).toBeVisible();
    if (dot) await marked(page);
    else {
      await expect(screen.line).toHaveText(words(screen, DROP));
      await unmarked(page);
    }
    // Said, it is not read out on coming back again; not seen, it is marked still.
    await switchTo(page, screen.home);
    await unmarked(page);
    await expect(heard(page, /was not dropped/)).toHaveCount(0);
    await switchTo(page, own);
    if (dot) await marked(page);
    else await expect(screen.line).toHaveText(words(screen, DROP));
    await drawn(page);
    expect(await times()).toBe(1);
  });
}

test("one landing after a switch of Context is not seen on coming back before Attention has shown it, and keeps its dot behind another tab", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const own = await nameOf(screen);
  const call = await sentThenLeft(screen, testInfo, DROP, "Attention");
  await switchTo(page, screen.home);
  // The Context left to is read whole: its time zone is the one the screen has on the way back.
  await expect(screen.attention.getByText("Nothing is open to act on.")).toBeVisible();
  const answered = page.waitForResponse(/\/tools\/drop_task$/);
  call.letGo();
  await (await answered).finished();
  // With no time zone read, Attention shows nothing yet.
  const settings = await holdAnswers(page, "get_settings");
  await switchTo(page, own);
  await expect(said(page, aloud(screen, DROP))).toHaveCount(1);
  await expect(screen.late).toHaveCount(0);
  await showTab(page, testInfo, "Agent");
  await marked(page);
  await settings.stop();
  await showTab(page, testInfo, "Attention");
  await expect(screen.line).toHaveText(words(screen, DROP));
  await unmarked(page);
});

test("one landing in Settings keeps its dot when a Notification's tap leaves Settings for the Conversation, though Attention was left shown", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await sentThenLeft(screen, testInfo, DROP, "Attention");
  await openSettings(page, "Devices");
  call.letGo();
  await expect(heard(page, aloud(screen, DROP))).toBeVisible();
  // As the service worker tells the window open of a tap.
  await page.evaluate((open) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { open } }));
  }, conversationAddress(screen.id));
  await expect(page.getByRole("region", { name: "Conversation" })).toBeVisible();
  await expect(screen.attention).toBeHidden();
  await marked(page);
});

test("one landing in Settings in a Call keeps its dot when On a Call leads back to the Conversation, though Attention was left shown", async ({
  page,
}, testInfo) => {
  const release = await holdTheCall(testInfo);
  try {
    await fakeVoice(page);
    const screen = await overAttention(page, testInfo);
    await showTab(page, testInfo, "Agent");
    const conversation = page.getByRole("region", { name: "Conversation" });
    const started = page.waitForResponse(/\/tools\/start_call$/);
    await conversation.getByRole("button", { name: /^Start a Call with the Agent in / }).click();
    expect((await (await started).json()).ok).toBe(true);
    await showTab(page, testInfo, "Attention");
    const call = await sentThenLeft(screen, testInfo, DROP, "Attention");
    await openSettings(page, "Devices");
    call.letGo();
    await expect(said(page, aloud(screen, DROP))).toBeVisible();
    await page.getByRole("button", { name: "On a Call", exact: true }).click();
    await expect(conversation).toBeVisible();
    await expect(screen.attention).toBeHidden();
    await marked(page);
  } finally {
    release();
  }
});

test("the Attention tab's dot stands at its icon's shoulder clear of the count, on a ring of the tab's tone, beside the name or over it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const today = await todayOf(page, screen.id);
  await screen.elsewhere("set_task_dates", { id: screen.idOf(GATE), due_date: today });
  (await sentThenLeft(screen, testInfo, DROP, "Agent")).letGo();
  await marked(page, "Attention 1 to act on, change refused");
  const tab = attentionTab(page);
  const clear = async (at: string) => {
    const [whole, icon, dot, count] = await boxesOf(
      page,
      tab,
      tab.locator("svg"),
      tab.locator(".unread-mark"),
      tab.locator(".badge"),
    );
    const apart = (one: typeof dot, other: typeof dot) =>
      one.x >= other.x + other.width ||
      other.x >= one.x + one.width ||
      one.y >= other.y + other.height ||
      other.y >= one.y + one.height;
    expect(apart(dot, count), `clear of the count ${at}`).toBe(true);
    expect(apart(dot, icon), `at the icon ${at}`).toBe(false);
    expect(dot.y, `inside its tab ${at}`).toBeGreaterThanOrEqual(whole.y);
    expect(dot.x, `inside its tab ${at}`).toBeGreaterThanOrEqual(whole.x);
  };
  await clear("at the usual size");
  await expect(tab.locator(".unread-mark")).toHaveCSS("border-top-color", "rgb(255, 255, 255)");
  if (!onPhone(testInfo)) return;
  await page.setViewportSize({ width: 320, height: 700 });
  await drawn(page);
  await clear("at 320px");
  await atTextSize(page.getByRole("navigation", { name: "Tabs" }), 32);
  await expect(page.getByRole("navigation", { name: "Tabs" })).toHaveAttribute("data-stacked", "");
  await clear("with each tab on a line of its own");
});
