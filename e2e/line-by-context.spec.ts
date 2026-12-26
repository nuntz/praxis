import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { answered, newTimeZone } from "./coming-back.ts";
import {
  accepted,
  attentionTab,
  awayAndBack,
  behindMore,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextWith,
  dayAfter,
  drawn,
  expect,
  heard,
  holdCall,
  leaveByDone,
  markDay,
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

// What the line at Attention's top says is its Context's: there on coming back after a switch of
// Context, its way back with it, and the answer to a change made before the switch is said on it,
// whichever Context is shown as it comes (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const LIGHTS = "Lights";
/** The Project's one Task. */
const BULB = "Change the bulb";
const LOCK = "Oil the lock";
const GATE = "Paint the gate";

const REASON = "Not now, for this journey.";
const refuse = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: REASON } } });

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it: three Loose Tasks and a Project with one
 * Task in it, all one Entry's, and another Context to switch to, with a Task.
 */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, BULB, LOCK, GATE], {
    name: LIGHTS,
    holds: [BULB],
  });
  const idOf = (name: string) =>
    (name === LIGHTS ? project?.id : tasks.find((task) => task.title === name)?.id) as string;
  const away = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  const pageOf = (name: string) => attention.getByRole("dialog", { name, exact: true });
  const { journal } = await openJournal(page, testInfo);
  await showTab(page, testInfo, "Attention");
  await expect(row(LAMP)).toBeVisible();
  const line = attention.locator(".attention-said");
  return {
    ...away,
    page,
    id,
    attention,
    line,
    /** What a change says on the line, apart from the late refusals under it. */
    said: line.locator(".attention-said-words"),
    late: attention.locator(".late-refusal"),
    /** The list of rows, which has the focus where no row takes it. */
    list: attention.locator(".attention-list"),
    idOf,
    row,
    pageOf,
    pages: attention.getByRole("dialog"),
    round: (title: string) => attention.getByRole("checkbox", { name: title, exact: true }),
    elsewhere: (tool: string, input: unknown) => callContextTool(page, id, tool, input),
    async open(name: string) {
      await row(name).click();
      await expect(pageOf(name).getByRole("textbox").first()).toHaveValue(name);
      await settled(pageOf(name));
    },
    /** Open a Task's page from its title in the Journal, whatever page is open over Attention. */
    async openFromJournal(title: string) {
      await showTab(page, testInfo, "Journal");
      await journal.getByRole("button", { name: opensPage(title) }).click();
      await settled(pageOf(title));
    },
    zoneTo: (time_zone: string) => newTimeZone(page, id, time_zone, row(GATE)),
  };
}

const button = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });

/** Press a control as the keyboard does, so it has the focus as its answer comes. */
async function press(control: Locator) {
  await control.focus();
  await control.press("Enter");
}

/** Mark what has the focus now: whether it has it still. */
async function focusMarked(page: Page) {
  const marked = await page.evaluateHandle(() => document.activeElement);
  return () => marked.evaluate((element) => element === document.activeElement);
}

const holdsFocus = (line: Locator) =>
  line.evaluate((element) => element.contains(document.activeElement));

/** Make a change, its call held until it is let go. */
async function changeOut(screen: Screen, change: Change) {
  if (change.page !== false) await screen.open(change.of);
  const call = await holdCall(screen.page, new RegExp(`/tools/${change.tool}$`));
  await change.make(screen);
  await call.asked();
  return call;
}

type Change = {
  named: string;
  of: string;
  tool: string;
  /** Made from its row, with none of its pages open. */
  page?: false;
  make: (screen: Screen) => Promise<void>;
  says: (screen: Screen) => string;
  /** The way back it offers: what it calls, and what the line says once that is made. */
  back?: { label: "Reopen" | "Restore"; tool: string; says: string };
};

const onPage = (of: string, name: RegExp) => (screen: Screen) =>
  screen.pageOf(of).getByRole("button", { name }).click();

const DELETE: Change = {
  named: "a Task's Delete",
  of: LAMP,
  tool: "delete_task",
  make: onPage(LAMP, /^Delete/),
  says: () => `“${LAMP}” is in the Trash. Restore`,
  back: { label: "Restore", tool: "restore", says: "" },
};
const DROP: Change = {
  named: "a Task's Drop",
  of: LAMP,
  tool: "drop_task",
  make: onPage(LAMP, /^Drop/),
  says: () => `Dropped “${LAMP}”. Reopen`,
  back: { label: "Reopen", tool: "reopen_task", says: `Reopened “${LAMP}”.` },
};
const TURN: Change = {
  named: "a Task turned into a Project",
  of: LAMP,
  tool: "make_project_from_task",
  make: onPage(LAMP, /^Turn into a Project/),
  says: () => `“${LAMP}” is now a Project.`,
};
const ROW_FINISH: Change = {
  named: "a Task finished from its row",
  of: LAMP,
  tool: "finish_task",
  page: false,
  make: ({ round }) => round(LAMP).click(),
  says: () => `Finished “${LAMP}”. Reopen`,
  back: { label: "Reopen", tool: "reopen_task", says: `Reopened “${LAMP}”.` },
};
const ended = (as: string) =>
  `${as} ${LIGHTS}. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen`;
const reopensLights = {
  label: "Reopen",
  tool: "reopen_project",
  says: `Reopened ${LIGHTS}.`,
} as const;

/** Everything a change says on the line, once it is in. */
const CHANGES: Change[] = [
  DELETE,
  DROP,
  {
    named: "a Project's Finish",
    of: LIGHTS,
    tool: "finish_project",
    make: onPage(LIGHTS, /^Finish/),
    says: () => ended("Finished"),
    back: reopensLights,
  },
  {
    named: "a Project's Drop",
    of: LIGHTS,
    tool: "drop_project",
    make: onPage(LIGHTS, /^Drop/),
    says: () => ended("Dropped"),
    back: reopensLights,
  },
  {
    named: "a Project's Delete",
    of: LIGHTS,
    tool: "delete_project",
    make: onPage(LIGHTS, /^Delete/),
    says: () => `${LIGHTS} is in the Trash. Its Tasks stay, in no Project. Restore`,
    back: { label: "Restore", tool: "restore", says: "" },
  },
  TURN,
  ROW_FINISH,
];

/** A Project's move, which takes every Task of the Entry its own Task is of with it. */
const MOVE: Change = {
  named: "a Project's move",
  of: LIGHTS,
  tool: "move_record",
  async make({ pageOf, home }) {
    const from = pageOf(LIGHTS);
    await from.getByRole("button", { name: /^Move to another Context/ }).click();
    await from.getByRole("combobox", { name: "Move to" }).selectOption({ label: home });
    await expect(from.getByRole("list", { name: "What moves" })).toBeVisible();
    await from.getByRole("button", { name: "Move it", exact: true }).click();
  },
  says: ({ home }) => `“${LIGHTS}” moved to ${home}, with 5 more records.`,
};

/** The line's way back, pressed, reaches its own Context and does what it says. */
async function wayBackWorks(screen: Screen, { of, back }: Change) {
  if (!back) return expect(screen.said.getByRole("button")).toHaveCount(0);
  const sent = screen.page.waitForRequest(new RegExp(`/tools/${back.tool}$`));
  await press(button(screen.said, back.label));
  expect((await sent).url()).toContain(`/contexts/${screen.id}/`);
  await expect(screen.line).toHaveText(back.says);
  await expect(screen.row(of)).toBeVisible();
}

for (const change of CHANGES) {
  test(`${change.named}, answered after a switch of Context, is said nowhere there, and quietly on coming back, its way back working`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const call = await changeOut(screen, change);
    await screen.leave();
    const says = change.says(screen);
    const times = await timesSaid(page, new RegExp(change.of));
    const focusKept = await focusMarked(page);
    await answered(page, change.tool, call);
    await expect(screen.line).toHaveText("");
    await expect(screen.attention.getByText(change.of)).toHaveCount(0);
    expect(await focusKept(), "the focus where it was").toBe(true);

    await screen.comeBack();
    await expect(screen.line).toHaveText(says);
    await expect(screen.pages).toHaveCount(0);
    expect(await holdsFocus(screen.line), "the focus on the line").toBe(false);
    await expect(attentionTab(page)).toHaveAccessibleName("Attention");
    await expect(heard(page, new RegExp(change.of))).toHaveCount(0);
    expect(await times()).toBe(0);
    await wayBackWorks(screen, change);
  });

  test(`${change.named}, answered once the person has switched away and come back, is said, and moves no focus`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const call = await changeOut(screen, change);
    await screen.leave();
    await screen.comeBack();
    await expect(screen.line).toHaveText("");
    await screen.row(GATE).focus();
    await answered(page, change.tool, call);
    await expect(screen.line).toHaveText(change.says(screen));
    await expect(screen.pages).toHaveCount(0);
    await expect(screen.row(GATE)).toBeFocused();
    await wayBackWorks(screen, change);
  });
}

for (const away of [true, false]) {
  test(`${MOVE.named}, answered ${away ? "after a switch of Context, is said nowhere there, and quietly on coming back" : "once the person has switched away and come back, is said"}`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    // The Task that stays, of another Entry, so Attention has a row on coming back.
    const call = await changeOut(screen, MOVE);
    await screen.elsewhere("record_entry", { words: "Gates", tasks: [{ title: "Hang a gate" }] });
    await screen.leave();
    if (away) {
      await answered(page, MOVE.tool, call);
      await expect(screen.line).toHaveText("");
    }
    await switchTo(page, screen.own);
    await showTab(page, testInfo, "Attention");
    await expect(screen.row("Hang a gate")).toBeVisible();
    if (!away) await answered(page, MOVE.tool, call);
    await expect(screen.line).toHaveText(MOVE.says(screen));
    expect(await holdsFocus(screen.line), "the focus on the line").toBe(false);
    await expect(attentionTab(page)).toHaveAccessibleName("Attention");
  });
}

/** Make a change and have it in: the line says it. */
async function changeMade(screen: Screen, change: Change) {
  if (change.page !== false) await screen.open(change.of);
  await change.make(screen);
  await expect(screen.said).toHaveText(change.says(screen));
}

test("a line said before a switch of Context is there on coming back, the focus not on it, and its Reopen gives the focus to the row it brings back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await changeMade(screen, DROP);
  await screen.leave();
  await expect(screen.line).toHaveText("");
  await screen.comeBack();
  await expect(screen.line).toHaveText(DROP.says(screen));
  expect(await holdsFocus(screen.line), "the focus on the line").toBe(false);
  await wayBackWorks(screen, DROP);
  await expect(screen.row(LAMP)).toBeFocused();
});

/**
 * No read of a Task the line says is in the Trash is answered from here on: on coming back, the
 * line is as the answer to its Restore left it.
 */
const onItsAnswerAlone = (page: Page) => page.route(/\/tools\/get_task$/, (route) => route.abort());

for (const { change, named } of [
  { change: DROP, named: "Reopen" },
  { change: DELETE, named: "Restore" },
]) {
  const back = change.back as NonNullable<Change["back"]>;

  test(`the line's ${named}, pressed before a switch of Context and made after it, says on coming back what it says without one`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await changeMade(screen, change);
    const call = await holdCall(page, new RegExp(`/tools/${back.tool}$`));
    await press(button(screen.said, back.label));
    await call.asked();
    await screen.leave();
    const focusKept = await focusMarked(page);
    await answered(page, back.tool, call);
    await expect(screen.line).toHaveText("");
    expect(await focusKept(), "the focus where it was").toBe(true);
    await onItsAnswerAlone(page);
    await screen.comeBack();
    await expect(screen.row(LAMP)).toBeVisible();
    await expect(screen.line).toHaveText(back.says);
    expect(await holdsFocus(screen.line), "the focus on the line").toBe(false);
  });

  test(`the line's ${named}, on its way through a switch of Context and back, is offered still, sends nothing more pressed again, and gives the row it brings back the focus`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await changeMade(screen, change);
    const sent = sentTo(page, back.tool);
    const call = await holdCall(page, new RegExp(`/tools/${back.tool}$`));
    await press(button(screen.said, back.label));
    await call.asked();
    await screen.leave();
    await screen.comeBack();
    await expect(screen.line).toHaveText(change.says(screen));
    await press(button(screen.said, back.label));
    await drawn(page);
    await answered(page, back.tool, call);
    await expect(screen.line).toHaveText(back.says);
    await expect(screen.row(LAMP)).toBeVisible();
    // Restore names no row it brings back: the list has the focus, as without a switch.
    const focused = back.label === "Reopen" ? screen.row(LAMP) : screen.list;
    await expect(focused).toBeFocused();
    expect(sent, "the calls sent").toHaveLength(1);
  });
}

test("the line's Restore, pressed before a switch of Context, of a Task restored elsewhere meanwhile, takes the line's words away", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await changeMade(screen, DELETE);
  await screen.elsewhere("restore", { id: screen.idOf(LAMP) });
  const call = await holdCall(page, /\/tools\/restore$/);
  await press(button(screen.said, "Restore"));
  await call.asked();
  await screen.leave();
  // Whether it is back is read then.
  const read = page.waitForResponse(/\/tools\/get_task$/);
  call.letGo();
  await (await read).finished();
  await drawn(page);
  await onItsAnswerAlone(page);
  await screen.comeBack();
  await expect(screen.row(LAMP)).toBeVisible();
  await expect(screen.line).toHaveText("");
});

test("the line's Try again of a Reopen and of a row's finish, pressed before a switch of Context and made after it, are said on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  // Each refused once, then tried again as the person leaves.
  const triedAgain = async (tool: string, first: () => Promise<void>) => {
    await routeOnce(page, new RegExp(`/tools/${tool}$`), refuse);
    await first();
    await expect(screen.line).toHaveText(`${REASON} Try again`);
    const call = await holdCall(page, new RegExp(`/tools/${tool}$`));
    await press(button(screen.said, "Try again"));
    await call.asked();
    await screen.leave();
    await answered(page, tool, call);
    await expect(screen.line).toHaveText("");
    await screen.comeBack();
  };
  await changeMade(screen, DROP);
  await triedAgain("reopen_task", () => press(button(screen.said, "Reopen")));
  await expect(screen.line).toHaveText(`Reopened “${LAMP}”.`);
  await expect(screen.row(LAMP)).toBeVisible();
  await triedAgain("finish_task", () => screen.round(LAMP).click());
  await expect(screen.line).toHaveText(ROW_FINISH.says(screen));
  await wayBackWorks(screen, ROW_FINISH);
});

/** Finish the lock from its row, and have it refused: the line says the reason, with Try again. */
async function lockRefused(screen: Screen) {
  await routeOnce(screen.page, /\/tools\/finish_task$/, refuse);
  await screen.round(LOCK).click();
  await expect(screen.line).toHaveText(`${REASON} Try again`);
}

test("a finish refused on the line since a Reopen was sent before a switch of Context stays said once the Reopen is made", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await changeMade(screen, DROP);
  const call = await holdCall(page, /\/tools\/reopen_task$/);
  await press(button(screen.said, "Reopen"));
  await call.asked();
  await screen.leave();
  await screen.comeBack();
  await lockRefused(screen);
  await answered(page, "reopen_task", call);
  await expect(screen.row(LAMP)).toBeVisible();
  await expect(screen.line).toHaveText(`${REASON} Try again`);
});

for (const kept of [false, true]) {
  test(`a finish refused on the line since another was sent from a Task's page stays said once that is ${kept ? "kept Unsent" : "made"}`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await screen.open(LAMP);
    const call = await holdCall(page, /\/tools\/finish_task$/, (route) =>
      kept ? route.abort() : route.continue(),
    );
    await screen.pageOf(LAMP).getByRole("checkbox", { name: LAMP, exact: true }).click();
    await call.asked();
    await button(screen.pageOf(LAMP), "Back to Attention").click();
    await lockRefused(screen);
    // Kept Unsent, it is sent again on its own, which this journey never has reach Praxis.
    if (kept) await page.route(/\/tools\/finish_task$/, (route) => route.abort());
    await answered(page, "finish_task", call);
    await expect(screen.row(LAMP)).toHaveCount(0);
    await expect(screen.line).toHaveText(`${REASON} Try again`);
  });
}

test("a finish from a row, refused once another change said meanwhile is undone and the line empty, is said on it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await holdCall(page, /\/tools\/finish_task$/, refuse);
  await screen.round(LOCK).click();
  await call.asked();
  await changeMade(screen, DELETE);
  await wayBackWorks(screen, DELETE);
  await answered(page, "finish_task", call);
  await expect(screen.line).toHaveText(`${REASON} Try again`);
});

test("of two finishes from rows, both refused, the line says the last refusal to come", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const last = "Nor now, for this journey.";
  const call = await holdCall(page, /\/tools\/finish_task$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: last } } }),
  );
  await screen.round(LAMP).click();
  await call.asked();
  await lockRefused(screen);
  await answered(page, "finish_task", call);
  await expect(screen.line).toHaveText(`${last} Try again`);
});

test("of two changes answered while another Context is shown, the line says the last to come", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const first = await changeOut(screen, DELETE);
  await screen.openFromJournal(LOCK);
  const second = await holdCall(page, /\/tools\/drop_task$/);
  await onPage(LOCK, /^Drop/)(screen);
  await second.asked();
  await screen.leave();
  await answered(page, "drop_task", second);
  await answered(page, "delete_task", first);
  await screen.comeBack();
  await expect(screen.line).toHaveText(DELETE.says(screen));
});

/** A due day of the lock's refused late, under a Drop the line says, before any switch. */
async function dropOverALateRefusal(screen: Screen) {
  await screen.open(LOCK);
  const day = await holdCall(screen.page, /\/tools\/set_task_dates$/, refuse);
  const field = screen.pageOf(LOCK).getByLabel("Due Date", { exact: true });
  await field.fill("2098-03-05");
  await field.blur();
  await day.asked();
  await button(screen.pageOf(LOCK), "Back to Attention").click();
  await expect(screen.pages).toHaveCount(0);
  await changeMade(screen, DROP);
  day.letGo();
  await expect(screen.late).toHaveText([
    `The Due Date of “${LOCK}” was not changed. ${REASON} Try again`,
  ]);
}

test("a change made in another Context, and one refused there, leave this one's line and its late refusals as they were", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await dropOverALateRefusal(screen);
  const line = (await screen.line.textContent()) as string;
  await screen.leave();
  await expect(screen.line).toHaveText("");
  await routeOnce(page, /\/tools\/finish_task$/, refuse);
  await screen.round(screen.rug).click();
  await expect(screen.line).toHaveText(`${REASON} Try again`);
  await screen.comeBack();
  await expect(screen.line).toHaveText(line);

  await switchTo(page, screen.home);
  await expect(screen.row(screen.rug)).toBeVisible();
  await screen.round(screen.rug).click();
  const rug = `Finished “${screen.rug}”. Reopen`;
  await expect(screen.line).toHaveText(rug);
  await screen.comeBack();
  await expect(screen.line).toHaveText(line);
  // And the other's is its own.
  await switchTo(page, screen.home);
  await expect(screen.line).toHaveText(rug);
});

test("a new time zone, which draws the column afresh, leaves the line said, its way back working, and says the answer to a change made before it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await changeMade(screen, DROP);
  await screen.zoneTo("Asia/Tokyo");
  await expect(screen.line).toHaveText(DROP.says(screen));
  await wayBackWorks(screen, DROP);

  const call = await changeOut(screen, DELETE);
  await screen.zoneTo("America/Lima");
  await expect(screen.line).toHaveText(`Reopened “${LAMP}”.`);
  await answered(page, DELETE.tool, call);
  await expect(screen.line).toHaveText(DELETE.says(screen));
  await wayBackWorks(screen, DELETE);
});

test("a Context deleted takes what its line says with it, and its late refusals", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await dropOverALateRefusal(screen);
  await screen.leave();
  // Retired and deleted from Settings, then listed again as one just made. The delete's and the
  // making's answers are stood in for, so the Context is there to look at what is kept of it.
  const retiring = await openSettings(page, "Contexts");
  const row = retiring
    .getByTestId("context-row")
    .filter({ has: page.getByText(screen.own, { exact: true }) });
  await behindMore(row, screen.own, "Retire");
  await accepted(page, "retire_context", () => leaveByDone(page));
  const { record: listed } = await callDeploymentTool(page, "bring_back_context", {
    id: screen.id,
  });
  const contexts = await openSettings(page, "Contexts");
  const stoodIn = (tool: string) =>
    routeOnce(page, new RegExp(`/tools/${tool}$`), (route) =>
      route.fulfill({ json: { ok: true, value: { record: listed, effects: [] } } }),
    );
  await stoodIn("delete_context");
  await behindMore(row, screen.own, "Delete…");
  const deleting = contexts.getByRole("form", { name: `Delete ${screen.own}`, exact: true });
  await deleting.getByRole("textbox").fill(screen.own);
  await button(deleting, `Delete ${screen.own} for good`).click();
  await expect(contexts.getByText(`${screen.own} is deleted for good.`)).toBeVisible();
  await stoodIn("create_context");
  await button(contexts, "New Context…").click();
  const making = contexts.getByRole("form", { name: "New Context" });
  await making.getByRole("textbox", { name: "Name", exact: true }).fill(screen.own);
  await button(making, "Make the Context").click();
  await expect(making).toHaveCount(0);
  await closeSettings(page);
  await showTab(page, testInfo, "Attention");
  await expect(screen.row(GATE)).toBeVisible();
  await expect(screen.line).toHaveText("");
  await expect(screen.late).toHaveCount(0);
});

test("a recurring finish kept Unsent through a switch of Context and back says its next Occurrence once it is sent", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const today = await todayOf(page, screen.id);
  const id = screen.idOf(LAMP);
  await screen.elsewhere("set_task_dates", { id, due_date: today });
  await screen.elsewhere("set_recurrence", { id, recurrence: { kind: "days", every: 7 } });
  // The Recurrence comes with a read of its own: finished before it, the row's Task has none.
  await expect(screen.row(LAMP)).toHaveAccessibleDescription(/Recurring/);
  // Never reaching Praxis until the person is back, each try of it too.
  const finish = /\/tools\/finish_task$/;
  await page.route(finish, (route) => route.abort());
  await screen.round(LAMP).click();
  await expect(screen.line).toHaveText(ROW_FINISH.says(screen));
  await screen.leave();
  await screen.comeBack();
  await expect(screen.line).toHaveText(ROW_FINISH.says(screen));
  await page.unroute(finish);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(screen.line).toHaveText(
    `Finished “${LAMP}”. Next due ${markDay(dayAfter(today, 7), today)}.`,
  );
});
