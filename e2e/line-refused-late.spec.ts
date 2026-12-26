import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { answered, dotOn, newTimeZone, saidNowhere } from "./coming-back.ts";
import {
  awayAndBack,
  callContextTool,
  contextWith,
  dayAfter,
  drawn,
  expect,
  heard,
  holdCall,
  markDay,
  openJournal,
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

// What the line at Attention's top offers, Reopen, Restore and Try again, pressed and refused once
// its column has gone, by a switch of Context or a new time zone, is a late refusal of its Context,
// in place of the line's words that offered it, and so is one refused before the switch (section
// 8.3). Try again of a row's finish is `e2e/row-refused-late.spec.ts`'s.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const LIGHTS = "Lights";
/** The Project's one Task. */
const BULB = "Change the bulb";
const LOCK = "Oil the lock";
const GATE = "Paint the gate";
/** A Project with no open Task, so its page offers to write its next one. */
const SHED = "Shed";
const DOOR = "Plane the shed door";
const ROOF = "Tar the shed roof";
const LATCH = "Fit the latch";

const REASON = "Not now, for this journey.";
const AGAIN = "Nor now, for this journey.";
const UNREACHED = "Praxis could not be reached: this needs the network.";
const refuse =
  (message = REASON) =>
  (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message } } });
const unreached = (route: Route) => route.abort();
/** The server makes the change, and its answer is lost. */
const answerLost = async (route: Route) => {
  await route.fetch();
  await route.abort();
};
const goesOn = (route: Route) => route.continue();

const button = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it: Loose Tasks, a Project with one Task and
 * one with none, and another Context to switch to.
 */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, BULB, LOCK, GATE], {
    name: LIGHTS,
    holds: [BULB],
  });
  await callContextTool(page, id, "create_project", { name: SHED });
  const { home, own, leave } = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  const pageOf = (name: string) => attention.getByRole("dialog", { name, exact: true });
  const { journal } = await openJournal(page, testInfo);
  await showTab(page, testInfo, "Attention");
  await expect(row(LAMP)).toBeVisible();
  const line = attention.locator(".attention-said");
  const elsewhere = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  return {
    page,
    id,
    attention,
    journal,
    line,
    /** What a change says on the line, apart from the late refusals under it. */
    said: line.locator(".attention-said-words"),
    late: attention.locator(".late-refusal"),
    idOf: (name: string) =>
      (name === LIGHTS ? project?.id : tasks.find((task) => task.title === name)?.id) as string,
    row,
    pageOf,
    round: (title: string) => attention.getByRole("checkbox", { name: title, exact: true }),
    elsewhere,
    async open(name: string) {
      await row(name).click();
      await settled(pageOf(name));
    },
    /** Open a Task's page from its title in the Journal, as of one Attention does not list. */
    async openFromJournal(title: string) {
      await showTab(page, testInfo, "Journal");
      await journal.getByRole("button", { name: opensPage(title) }).click();
      await settled(pageOf(title));
    },
    show: (tab: "Attention" | "Agent") => showTab(page, testInfo, tab),
    home,
    leave,
    /** Switch back, whichever tab is shown: Attention is not shown by coming back alone. */
    comeBack: () => switchTo(page, own),
    zoneTo: (time_zone: string) => newTimeZone(page, id, time_zone, row(GATE)),
  };
}

/** What the line offers of a change made, and what it says of it. */
type Offered = {
  /** The change made first, for the line to offer it. */
  after: string;
  of: string;
  make: (screen: Screen) => Promise<void>;
  /** What the line says of it, without what it offers. */
  says: string;
  offers: "Reopen" | "Restore";
  tool: string;
  /** Its record as a late refusal names it, and what was not done to it. */
  was: string;
  /** What the line says once it is made. */
  made: string;
};

const onPage = (of: string, name: RegExp) => async (screen: Screen) => {
  await screen.open(of);
  await screen.pageOf(of).getByRole("button", { name }).click();
};

const DROPPED: Offered = {
  after: "a Task dropped",
  of: LAMP,
  make: onPage(LAMP, /^Drop/),
  says: `Dropped “${LAMP}”.`,
  offers: "Reopen",
  tool: "reopen_task",
  was: `“${LAMP}” was not reopened.`,
  made: `Reopened “${LAMP}”.`,
};
const DELETED: Offered = {
  after: "a Task deleted",
  of: LAMP,
  make: onPage(LAMP, /^Delete/),
  says: `“${LAMP}” is in the Trash.`,
  offers: "Restore",
  tool: "restore",
  was: `“${LAMP}” was not restored.`,
  made: "",
};
const FINISHED: Offered = {
  ...DROPPED,
  after: "a Task finished from its row",
  make: ({ round }) => round(LAMP).click(),
  says: `Finished “${LAMP}”.`,
};
const OFFERED: Offered[] = [
  DROPPED,
  FINISHED,
  {
    after: "a Project finished",
    of: LIGHTS,
    make: onPage(LIGHTS, /^Finish/),
    says: `Finished ${LIGHTS}. Its 1 open Task was dropped, and stays dropped if it is reopened.`,
    offers: "Reopen",
    tool: "reopen_project",
    was: `${LIGHTS} was not reopened.`,
    made: `Reopened ${LIGHTS}.`,
  },
  DELETED,
  {
    after: "a Project deleted",
    of: LIGHTS,
    make: onPage(LIGHTS, /^Delete/),
    says: `${LIGHTS} is in the Trash. Its Tasks stay, in no Project.`,
    offers: "Restore",
    tool: "restore",
    was: `${LIGHTS} was not restored.`,
    made: "",
  },
];

/** The change made, the line saying it with what it offers. */
async function offered(screen: Screen, { make, says, offers }: Offered) {
  await make(screen);
  await expect(screen.line).toHaveText(`${says} ${offers}`);
}

const callOf = (tool: string) => new RegExp(`/tools/${tool}$`);

/** Press what the line offers, as the keyboard does, its call held until it is let go. */
async function pressed(
  screen: Screen,
  label: string,
  tool: string,
  ends: (route: Route) => Promise<void> = refuse(),
) {
  const call = await holdCall(screen.page, callOf(tool), ends);
  await press(button(screen.said, label));
  await call.asked();
  return call;
}

async function press(control: Locator) {
  await control.focus();
  await control.press("Enter");
}

/** What the line offers pressed, and refused at once: the line says the reason alone. */
async function refusedOnLine(screen: Screen, { offers, tool }: Offered) {
  await routeOnce(screen.page, callOf(tool), refuse());
  await press(button(screen.said, offers));
  await expect(screen.line).toHaveText(`${REASON} Try again`);
}

/**
 * Come back with Attention behind another tab: what was refused is marked and read out once, and
 * once Attention is shown it is all the line says.
 */
async function lateOnComingBack(screen: Screen, says: string, tries = " Try again") {
  const { page, line, said } = screen;
  await screen.show("Agent");
  const times = await timesSaid(page, says);
  await screen.comeBack();
  await expect(heard(page, says)).toBeVisible();
  await dotOn(page, true);
  await screen.show("Attention");
  await expect(line).toHaveText(`${says}${tries}`);
  await expect(said).toHaveCount(0);
  await dotOn(page, false);
  expect(await times()).toBe(1);
}

/** The late refusal's Try again reaches its own Context, and once made the line says what it says. */
async function madeAgain({ page, id, late, line, row }: Screen, { tool, of, made }: Offered) {
  const sent = page.waitForRequest(callOf(tool));
  await press(button(late, "Try again"));
  expect((await sent).url()).toContain(`/contexts/${id}/`);
  await expect(line).toHaveText(made);
  await expect(row(of)).toBeVisible();
}

for (const change of OFFERED) {
  const { after, of, offers, tool, was } = change;

  test(`${offers} of ${after}, refused after a switch of Context, is said nowhere there, and by name in place of the line's words on coming back, its Try again working`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    const call = await pressed(screen, offers, tool);
    await screen.leave();
    await answered(page, tool, call);
    await saidNowhere(page, of);
    await lateOnComingBack(screen, `${was} ${REASON}`);
    await madeAgain(screen, change);
  });
}

for (const change of [DROPPED, DELETED]) {
  const { offers, tool, was, of } = change;

  test(`the line's ${offers}, refused after a switch of Context, is read out once on coming back with Attention shown, and has no dot`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    const call = await pressed(screen, offers, tool);
    await screen.leave();
    await answered(page, tool, call);
    const says = `${was} ${REASON}`;
    const times = await timesSaid(page, says);
    await screen.comeBack();
    await expect(screen.line).toHaveText(`${says} Try again`);
    await expect(heard(page, says)).toBeVisible();
    await dotOn(page, false);
    await screen.leave();
    await screen.comeBack();
    await expect(screen.line).toHaveText(`${says} Try again`);
    await drawn(page);
    expect(await times()).toBe(1);
  });

  test(`the line's ${offers}, left with no answer after a switch of Context, says it may have been made, its Try again working`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    const call = await pressed(screen, offers, tool, unreached);
    await screen.leave();
    await answered(page, tool, call);
    await saidNowhere(page, of);
    await lateOnComingBack(screen, `${was.replace("was not", "may not have been")} ${UNREACHED}`);
    await madeAgain(screen, change);
  });

  test(`Try again of the line's ${offers}, refused after a switch of Context, is said nowhere there, and by name with the new reason on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    await refusedOnLine(screen, change);
    const call = await pressed(screen, "Try again", tool, refuse(AGAIN));
    await screen.leave();
    await answered(page, tool, call);
    await saidNowhere(page, of);
    await lateOnComingBack(screen, `${was} ${AGAIN}`);
    await madeAgain(screen, change);
  });

  test(`the line's ${offers} refused before a switch of Context is said by name on coming back, once, with no dot and not read out, its Try again working`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    await refusedOnLine(screen, change);
    const times = await timesSaid(page, new RegExp(of));
    await screen.leave();
    await saidNowhere(page, of);
    await screen.show("Agent");
    await screen.comeBack();
    await drawn(page);
    await dotOn(page, false);
    await screen.show("Attention");
    await expect(screen.line).toHaveText(`${was} ${REASON} Try again`);
    await expect(screen.said).toHaveCount(0);
    await dotOn(page, false);
    expect(await times()).toBe(0);
    await madeAgain(screen, change);
  });

  test(`the line's ${offers} refused behind another tab, and not seen before a switch of Context, is marked and read out once on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    const call = await pressed(screen, offers, tool);
    await screen.show("Agent");
    await expect(screen.attention).toBeHidden();
    await answered(page, tool, call);
    await screen.leave();
    await saidNowhere(page, of);
    await lateOnComingBack(screen, `${was} ${REASON}`);
  });

  test(`the line's ${offers}, on its way through a switch of Context and back, gives way to its refusal, the focus kept on the line`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, change);
    const call = await pressed(screen, offers, tool);
    await screen.leave();
    await screen.comeBack();
    await expect(screen.line).toHaveText(`${change.says} ${offers}`);
    await button(screen.said, offers).focus();
    await answered(page, tool, call);
    await expect(screen.line).toHaveText(`${was} ${REASON} Try again`);
    await expect(screen.said).toHaveCount(0);
    // Seen as it comes, it is marked nowhere.
    await dotOn(page, false);
    await expect
      .poll(() => screen.line.evaluate((line) => line.contains(document.activeElement)))
      .toBe(true);
  });
}

test("the line's Reopen, refused after a new time zone, is said by name in place of the line's words, its Try again working", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DROPPED);
  const call = await pressed(screen, DROPPED.offers, DROPPED.tool);
  await screen.zoneTo("Asia/Tokyo");
  await answered(page, DROPPED.tool, call);
  await expect(screen.line).toHaveText(`${DROPPED.was} ${REASON} Try again`);
  await expect(screen.said).toHaveCount(0);
  await dotOn(page, false);
  await madeAgain(screen, DROPPED);
});

test("the line's Reopen, refused with its Task's page open on coming back, is said there as the page's own, the line's words gone", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DROPPED);
  const call = await pressed(screen, DROPPED.offers, DROPPED.tool);
  await screen.leave();
  await screen.comeBack();
  await screen.openFromJournal(LAMP);
  await answered(page, DROPPED.tool, call);
  await expect(screen.pageOf(LAMP).getByRole("alert")).toHaveText(REASON);
  await expect(screen.late).toHaveCount(0);
  await button(screen.pageOf(LAMP), "Back to Attention").click();
  await expect(screen.line).toHaveText("");
});

test("the line's Reopen, another change said on the line since, is said by name under that change once refused after a switch of Context", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DROPPED);
  const call = await pressed(screen, DROPPED.offers, DROPPED.tool);
  await screen.round(GATE).click();
  await expect(screen.line).toHaveText(`Finished “${GATE}”. Reopen`);
  await screen.leave();
  await answered(page, DROPPED.tool, call);
  await screen.comeBack();
  await expect(screen.said).toHaveText(`Finished “${GATE}”. Reopen`);
  await expect(screen.late).toHaveText(`${DROPPED.was} ${REASON} Try again`);
});

test("a Reopen left with no answer, then refused by its Try again, may still have been made, as said on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DROPPED);
  await routeOnce(page, callOf(DROPPED.tool), unreached);
  await press(button(screen.said, "Reopen"));
  await expect(screen.line).toHaveText(`${UNREACHED} Try again`);
  await routeOnce(page, callOf(DROPPED.tool), refuse());
  await press(button(screen.said, "Try again"));
  await expect(screen.line).toHaveText(`${REASON} Try again`);
  await screen.leave();
  await screen.comeBack();
  await expect(screen.line).toHaveText(`“${LAMP}” may not have been reopened. ${REASON} Try again`);
});

test("the line's Restore, refused after a switch of Context, its Task restored elsewhere meanwhile, says nothing on coming back, with no dot and nothing read out", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DELETED);
  await screen.elsewhere("restore", { id: screen.idOf(LAMP) });
  const call = await pressed(screen, "Restore", "restore", goesOn);
  await screen.leave();
  // Whether it is back is read then.
  const read = page.waitForResponse(/\/tools\/get_task$/);
  call.letGo();
  await (await read).finished();
  await drawn(page);
  // The line's words went with that: no read on coming back takes them away.
  await page.route(/\/tools\/get_task$/, unreached);
  await screen.show("Agent");
  const times = await timesSaid(page, new RegExp(LAMP));
  await screen.comeBack();
  await drawn(page);
  await dotOn(page, false);
  await screen.show("Attention");
  await expect(screen.row(LAMP)).toBeVisible();
  await expect(screen.line).toHaveText("");
  expect(await times()).toBe(0);
});

for (const { how, ends, says } of [
  { how: "restored elsewhere since", ends: refuse(), says: `${DELETED.was} ${REASON}` },
  {
    how: "whose first answer was lost",
    ends: answerLost,
    says: `“${LAMP}” may not have been restored. ${UNREACHED}`,
  },
]) {
  test(`Try again of a Restore refused late, of a Task ${how}, says nothing, and the refusal goes`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, DELETED);
    const call = await pressed(screen, "Restore", "restore", ends);
    await screen.leave();
    await answered(page, "restore", call);
    await screen.comeBack();
    await expect(screen.line).toHaveText(`${says} Try again`);
    if (ends !== answerLost) await screen.elsewhere("restore", { id: screen.idOf(LAMP) });
    await expect(screen.row(LAMP)).toBeVisible();
    const again = page.waitForResponse(callOf("restore"));
    await press(button(screen.late, "Try again"));
    expect(await (await again).json()).toMatchObject({ error: { code: "not_found" } });
    await expect(screen.line).toHaveText("");
    await dotOn(page, false);
  });
}

test("the line's Restore of a Task removed for good, refused after a switch of Context, is said by name on coming back, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DELETED);
  await screen.elsewhere("remove_for_good", { id: screen.idOf(LAMP) });
  const call = await pressed(screen, "Restore", "restore", goesOn);
  await screen.leave();
  const read = page.waitForResponse(/\/tools\/get_task$/);
  call.letGo();
  await (await read).finished();
  await drawn(page);
  await lateOnComingBack(screen, `${DELETED.was} No such record in this Context's Trash.`, "");
});

/** The lamp, made to repeat, finished from its row and kept Unsent: the calls that send it, let through. */
async function recurringKeptUnsent(screen: Screen) {
  const { page } = screen;
  const today = await todayOf(page, screen.id);
  const id = screen.idOf(LAMP);
  await screen.elsewhere("set_task_dates", { id, due_date: today });
  await screen.elsewhere("set_recurrence", { id, recurrence: { kind: "days", every: 7 } });
  // The Recurrence comes with a read of its own: finished before it, the row's Task has none.
  await expect(screen.row(LAMP)).toHaveAccessibleDescription(/Recurring/);
  const finish = callOf("finish_task");
  await page.route(finish, (route) => route.abort());
  await screen.round(LAMP).click();
  await expect(screen.line).toHaveText(`Finished “${LAMP}”. Reopen`);
  await page.unroute(finish);
  return { today, finish };
}

test("a Reopen refused while a recurring finish is on its way says its next Occurrence on coming back once the finish is in, with no Try again to reopen it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const { today, finish } = await recurringKeptUnsent(screen);
  const call = await holdCall(page, finish);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await call.asked();
  await press(button(screen.said, "Reopen"));
  await expect(screen.line).toHaveText(
    "Its finish is on its way to Praxis: Reopen it once it is in. Try again",
  );
  await screen.leave();
  await answered(page, "finish_task", call);
  await screen.comeBack();
  await expect(screen.line).toHaveText(
    `Finished “${LAMP}”. Next due ${markDay(dayAfter(today, 7), today)}.`,
  );
  await expect(screen.line.getByRole("button")).toHaveCount(0);
});

test("a Reopen refused once a recurring finish kept Unsent was refused, its Task deleted elsewhere, is said by name on coming back, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const { finish } = await recurringKeptUnsent(screen);
  await screen.elsewhere("delete_task", { id: screen.idOf(LAMP) });
  const sent = page.waitForResponse(finish);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect((await (await sent).json()).ok).toBe(false);
  await drawn(page);
  await press(button(screen.said, "Reopen"));
  const why = "No such Task in this Context.";
  await expect(screen.line).toHaveText(`${why} Try again`);
  await screen.leave();
  await screen.comeBack();
  await expect(screen.line).toHaveText(`${DROPPED.was} ${why}`);
  await expect(screen.line.getByRole("button")).toHaveCount(0);
});

/** Two Tasks made by an Entry aimed at the Shed, neither put in it, as each `ends`: the line says so. */
async function notPutIn(screen: Screen, ends = [refuse(), refuse()]) {
  const { page, journal, pageOf } = screen;
  await screen.open(SHED);
  await pageOf(SHED)
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
  await expect(composer).toBeFocused();
  await composer.fill(`The shed leaks\n[] ${DOOR}\n[] ${ROOF}`);
  await eachMove(page, ends);
  await button(journal, "Record").click();
  await screen.show("Attention");
  await button(pageOf(SHED), "Back to Attention").click();
  await expect(screen.said).toHaveText(`${NEITHER} Try again`);
}

/** How the next moves end, in the order they are sent. */
async function eachMove(page: Page, ends: ((route: Route) => Promise<void>)[]) {
  let sent = 0;
  await routeOnce(page, MOVE, (route) => ends[sent++]?.(route), ends.length);
}

/** Try again of both pressed and refused at once: the line says so, naming them, then the last why. */
async function neitherAgain(screen: Screen, ends = [refuse(), refuse()], why = REASON) {
  await eachMove(screen.page, ends);
  await press(button(screen.said, "Try again"));
  await expect(screen.line).toHaveText(`${NEITHER} ${why} Try again`);
}
const MOVE = callOf("move_task");
const NEITHER = `“${DOOR}” and “${ROOF}” were made but not put in ${SHED}.`;
const notIn = (title: string, why = REASON) => `“${title}” was not put in ${SHED}. ${why}`;
const mayNotBeIn = (title: string, why = REASON) =>
  `“${title}” may not have been put in ${SHED}. ${why}`;

for (const which of ["one", "both"] as const) {
  test(`Try again of two Tasks not put in their Project, ${which} refused after a switch of Context, says ${which === "one" ? "that one alone" : "each"} by name on coming back, its own Try again putting it there`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await notPutIn(screen);
    // The door's is held, then the roof's follows it.
    const moves = sentTo(page, "move_task");
    const door = await pressed(
      screen,
      "Try again",
      "move_task",
      which === "one" ? goesOn : refuse(),
    );
    await screen.leave();
    await routeOnce(page, MOVE, refuse());
    await answered(page, "move_task", door);
    await expect.poll(() => moves.length).toBe(2);
    await drawn(page);
    await saidNowhere(page, "shed");

    await screen.show("Agent");
    const times = await timesSaid(page, new RegExp(ROOF));
    await screen.comeBack();
    await expect(heard(page, new RegExp(ROOF))).toBeVisible();
    await dotOn(page, true);
    await screen.show("Attention");
    await expect(screen.late).toHaveText(
      (which === "one" ? [ROOF] : [DOOR, ROOF]).map((title) => `${notIn(title)} Try again`),
    );
    await expect(screen.said).toHaveCount(0);
    await dotOn(page, false);
    expect(await times()).toBe(1);

    const sent = page.waitForRequest(MOVE);
    await press(button(screen.late.last(), "Try again"));
    expect((await sent).url()).toContain(`/contexts/${screen.id}/`);
    await expect(screen.late).toHaveCount(which === "one" ? 0 : 1);
    await expect(screen.row(SHED)).toContainText(which === "one" ? "2 actionable" : "1 actionable");
    await expect(screen.said).toHaveCount(0);
  });
}

for (const seen of [true, false]) {
  test(`Try again of Tasks not put in their Project, refused before a switch of Context and ${seen ? "seen" : "not seen"}, says each by name on coming back, ${seen ? "with no dot and not read out" : "marked and read out once"}, its own Try again putting it there`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await notPutIn(screen);
    if (seen) await neitherAgain(screen);
    else {
      const door = await pressed(screen, "Try again", "move_task");
      await screen.show("Agent");
      await expect(screen.attention).toBeHidden();
      await routeOnce(page, MOVE, refuse());
      door.letGo();
      const hidden = page.getByRole("region", {
        name: "Attention",
        exact: true,
        includeHidden: true,
      });
      await expect(hidden.locator(".attention-said")).toHaveText(`${NEITHER} ${REASON} Try again`);
    }
    await screen.leave();
    await saidNowhere(page, "shed");
    await screen.show("Agent");
    const times = await timesSaid(page, new RegExp(ROOF));
    await screen.comeBack();
    if (!seen) await expect(heard(page, new RegExp(ROOF))).toBeVisible();
    await drawn(page);
    await dotOn(page, !seen);
    await screen.show("Attention");
    await expect(screen.late).toHaveText([DOOR, ROOF].map((title) => `${notIn(title)} Try again`));
    await expect(screen.said).toHaveCount(0);
    await dotOn(page, false);
    expect(await times()).toBe(seen ? 0 : 1);
    await press(button(screen.late.first(), "Try again"));
    await expect(screen.late).toHaveText([`${notIn(ROOF)} Try again`]);
    await expect(screen.row(SHED)).toContainText("1 actionable");
  });
}

test("Try again of Tasks not put in their Project, refused once and on its way through a switch of Context and back, says each by name, busy, until its answer, then those still not put in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await notPutIn(screen);
  await neitherAgain(screen);
  const door = await pressed(screen, "Try again", "move_task", goesOn);
  await screen.leave();
  await screen.comeBack();
  await expect(screen.late).toHaveText([DOOR, ROOF].map((title) => `${notIn(title)} Try again`));
  await expect(button(screen.late.last(), "Try again")).toHaveAttribute("aria-busy", "true");
  await routeOnce(page, MOVE, refuse(AGAIN));
  door.letGo();
  await expect(screen.late).toHaveText([`${notIn(ROOF, AGAIN)} Try again`]);
  await expect(button(screen.late, "Try again")).not.toHaveAttribute("aria-busy");
  await expect(screen.said).toHaveCount(0);
});

for (const unanswered of [DOOR, ROOF]) {
  test(`of two Tasks not put in their Project, “${unanswered}” alone left with no answer by a Try again, that one alone may have been, as said once both are refused after a switch of Context`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await notPutIn(screen);
    const tries = [DOOR, ROOF].map((title) => (title === unanswered ? unreached : refuse()));
    await neitherAgain(screen, tries, unanswered === ROOF ? UNREACHED : REASON);
    const door = await pressed(screen, "Try again", "move_task");
    await screen.leave();
    await routeOnce(page, MOVE, refuse());
    await answered(page, "move_task", door);
    await screen.comeBack();
    await expect(screen.late).toHaveText(
      [DOOR, ROOF].map(
        (title) => `${(title === unanswered ? mayNotBeIn : notIn)(title)} Try again`,
      ),
    );
  });
}

test("a Task whose first move into its Project had no answer may have been put in it, as said once its Try again is refused after a switch of Context", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await notPutIn(screen, [unreached, refuse()]);
  const door = await pressed(screen, "Try again", "move_task");
  await screen.leave();
  await routeOnce(page, MOVE, refuse());
  await answered(page, "move_task", door);
  await screen.comeBack();
  await expect(screen.late).toHaveText([
    `${mayNotBeIn(DOOR)} Try again`,
    `${notIn(ROOF)} Try again`,
  ]);
});

test("a Task put in another Project from its page, while a Try again to put it in the first is on its way, is not offered it again once that is refused", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await notPutIn(screen);
  const door = await pressed(screen, "Try again", "move_task", unreached);
  await screen.leave();
  await screen.comeBack();
  await putIn(screen, DOOR, LIGHTS);
  await expect(screen.row(LIGHTS)).toContainText("2 actionable");
  await button(screen.pageOf(DOOR), "Back to Attention").click();
  await routeOnce(page, MOVE, refuse());
  await answered(page, "move_task", door);
  await expect(screen.late).toHaveText([mayNotBeIn(DOOR, UNREACHED), `${notIn(ROOF)} Try again`]);
});

test("a Task not put in its Project by a Try again, then sent to another from its page before a switch of Context, is said on coming back with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await notPutIn(screen);
  await neitherAgain(screen);
  await routeOnce(page, MOVE, refuse(AGAIN));
  await putIn(screen, DOOR, LIGHTS);
  await expect(screen.pageOf(DOOR).getByRole("alert")).toHaveText(AGAIN);
  await screen.leave();
  await screen.comeBack();
  await expect(screen.late).toHaveText([notIn(DOOR), `${notIn(ROOF)} Try again`]);
});

test("a Task's move from its page, left with no answer once a Try again has put the Task in the Project it was made for, is said with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await notPutIn(screen);
  const move = await holdCall(page, MOVE, unreached);
  await putIn(screen, DOOR, LIGHTS);
  await move.asked();
  await screen.leave();
  await screen.comeBack();
  await press(button(screen.said, "Try again"));
  await expect(screen.line).toHaveText("");
  await expect(screen.row(SHED)).toContainText("2 actionable");
  await answered(page, "move_task", move);
  await expect(screen.line).toHaveText(
    `“${DOOR}” may not have been put in ${LIGHTS}. ${UNREACHED}`,
  );
});

/** Put a Task in a Project from its page. */
async function putIn({ open, pageOf }: Screen, title: string, project: string) {
  await open(title);
  await pageOf(title)
    .getByRole("button", { name: /^Project / })
    .click();
  await pageOf(title).getByRole("combobox", { name: "Find a Project" }).fill(project);
  await pageOf(title).getByRole("option", { name: project, exact: true }).click();
}

/** Changes made from a page while the line says what another was refused. */
const UNDER: { named: string; of: string; tool: string; make: Offered["make"]; says: RegExp }[] = [
  {
    named: "a Task's Drop",
    of: LOCK,
    tool: "drop_task",
    make: onPage(LOCK, /^Drop/),
    says: new RegExp(`^Dropped “${LOCK}”. Reopen$`),
  },
  {
    named: "a finish by a Task's round control",
    of: LOCK,
    tool: "finish_task",
    async make(screen) {
      await screen.open(LOCK);
      await screen.pageOf(LOCK).getByRole("checkbox", { name: LOCK, exact: true }).click();
    },
    says: /^$/,
  },
  {
    named: "a Project's move",
    of: LIGHTS,
    tool: "move_record",
    async make(screen) {
      const { home, pageOf } = screen;
      const from = pageOf(LIGHTS);
      await onPage(LIGHTS, /^Move to another Context/)(screen);
      await from.getByRole("combobox", { name: "Move to" }).selectOption({ label: home });
      await expect(from.getByRole("list", { name: "What moves" })).toBeVisible();
      await button(from, "Move it").click();
    },
    says: new RegExp(`^“${LIGHTS}” moved to `),
  },
];

for (const { named, of, tool, make, says } of UNDER) {
  for (const back of [false, true]) {
    test(`a refusal on the line as ${named} is sent goes once that is made, ${back ? "the person having switched away and come back" : "after a switch of Context"}`, async ({
      page,
    }, testInfo) => {
      const screen = await overAttention(page, testInfo);
      // Of another Entry, so a Project's move leaves Attention a row to come back to.
      await screen.elsewhere("record_entry", { words: "Gates", tasks: [{ title: LATCH }] });
      await expect(screen.row(LATCH)).toBeVisible();
      await offered(screen, FINISHED);
      await refusedOnLine(screen, FINISHED);
      const call = await holdCall(page, callOf(tool));
      await make(screen);
      await call.asked();
      await screen.leave();
      if (back) {
        await screen.comeBack();
        await expect(screen.row(LATCH)).toBeVisible();
        await expect(screen.line).toHaveText(`${FINISHED.was} ${REASON} Try again`);
      }
      await answered(page, tool, call);
      if (!back) {
        await saidNowhere(page, of);
        await screen.comeBack();
      }
      await expect(screen.row(LATCH)).toBeVisible();
      await expect(screen.line).toHaveText(says);
      await expect(screen.late).toHaveCount(0);
    });
  }
}

test("a refusal on the line as a Task's Drop is sent stays, by name, where that is refused too after a switch of Context", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DROPPED);
  await refusedOnLine(screen, DROPPED);
  const call = await holdCall(page, callOf("drop_task"), refuse(AGAIN));
  await onPage(LOCK, /^Drop/)(screen);
  await call.asked();
  await screen.leave();
  await answered(page, "drop_task", call);
  await screen.comeBack();
  await expect(screen.late).toHaveText([
    `${DROPPED.was} ${REASON} Try again`,
    `“${LOCK}” was not dropped. ${AGAIN} Try again`,
  ]);
});

test("a refusal gone late, tried again and refused since a Task's Drop was sent, stays once that is made", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await offered(screen, DROPPED);
  await refusedOnLine(screen, DROPPED);
  const call = await holdCall(page, callOf("drop_task"));
  await onPage(LOCK, /^Drop/)(screen);
  await call.asked();
  await screen.leave();
  await screen.comeBack();
  await routeOnce(page, callOf(DROPPED.tool), refuse(AGAIN));
  await press(button(screen.late, "Try again"));
  await expect(screen.line).toHaveText(`${DROPPED.was} ${AGAIN} Try again`);
  await answered(page, "drop_task", call);
  await expect(screen.said).toHaveText(`Dropped “${LOCK}”. Reopen`);
  await expect(screen.late).toHaveText(`${DROPPED.was} ${AGAIN} Try again`);
});

for (const made of [false, true]) {
  test(`the line's Try again of a Reopen, its refusal ended by another change while it is on its way, says ${made ? "it is made" : "why it is refused again"}`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await offered(screen, DROPPED);
    await refusedOnLine(screen, DROPPED);
    const call = await pressed(screen, "Try again", DROPPED.tool, made ? goesOn : refuse(AGAIN));
    await screen.open(LOCK);
    const day = screen.pageOf(LOCK).getByLabel("Due Date", { exact: true });
    await day.fill("2098-03-05");
    await day.blur();
    await button(screen.pageOf(LOCK), "Back to Attention").click();
    await expect(screen.line).toHaveText("");
    await answered(page, DROPPED.tool, call);
    await expect(screen.line).toHaveText(made ? DROPPED.made : `${AGAIN} Try again`);
  });
}
