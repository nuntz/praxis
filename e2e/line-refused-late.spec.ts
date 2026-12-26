import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import {
  attentionTab,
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
  const { own, leave } = await awayAndBack(page, testInfo, id, GATE);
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
    leave,
    /** Switch back, whichever tab is shown: Attention is not shown by coming back alone. */
    comeBack: () => switchTo(page, own),
    /** A new time zone, until the column is drawn afresh: marked, so what is looked at after is that. */
    async zoneTo(time_zone: string) {
      await line.evaluate((before) => before.setAttribute("data-before", ""));
      await elsewhere("set_time_zone", { time_zone });
      await expect(attention.locator("[data-before]")).toHaveCount(0);
      await expect(row(GATE)).toBeVisible();
    },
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
const OFFERED: Offered[] = [
  DROPPED,
  {
    ...DROPPED,
    after: "a Task finished from its row",
    make: ({ round }) => round(LAMP).click(),
    says: `Finished “${LAMP}”.`,
  },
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

/** Let a held call go, until the screen has shown how it ended. */
async function answered(page: Page, tool: string, call: { letGo: () => void }) {
  const ended = Promise.race([
    page.waitForEvent("requestfinished", (request) => callOf(tool).test(request.url())),
    page.waitForEvent("requestfailed", (request) => callOf(tool).test(request.url())),
  ]);
  call.letGo();
  await ended;
  await drawn(page);
}

/** The Attention tab carries its dot, said in words after its name, or carries none. */
async function dotOn(page: Page, dot: boolean) {
  await expect(attentionTab(page)).toHaveAccessibleName(
    dot ? "Attention, change refused" : "Attention",
  );
  await expect(attentionTab(page).locator(".unread-mark")).toHaveCount(dot ? 1 : 0);
}

/** Nothing of `of` is said in the Context switched to, marked or read out. */
async function saidNowhere({ page, attention, line }: Screen, of: string) {
  await expect(line).toHaveText("");
  await expect(attention.getByText(of)).toHaveCount(0);
  await dotOn(page, false);
  await expect(heard(page, new RegExp(of))).toHaveCount(0);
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
    await saidNowhere(screen, of);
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
    await saidNowhere(screen, of);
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
    await saidNowhere(screen, of);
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
    await saidNowhere(screen, of);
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
    await saidNowhere(screen, of);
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

test("a Reopen refused while a recurring finish is on its way says its next Occurrence on coming back once the finish is in, with no Try again to reopen it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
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

/** Two Tasks made by an Entry aimed at the Shed, neither put in it: the line says so. */
async function notPutIn(screen: Screen) {
  const { page, journal, pageOf } = screen;
  await screen.open(SHED);
  await pageOf(SHED)
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
  await expect(composer).toBeFocused();
  await composer.fill(`The shed leaks\n[] ${DOOR}\n[] ${ROOF}`);
  await page.route(MOVE, refuse());
  await button(journal, "Record").click();
  await screen.show("Attention");
  await button(pageOf(SHED), "Back to Attention").click();
  await expect(screen.said).toHaveText(`${NEITHER} Try again`);
  await page.unroute(MOVE);
}
const MOVE = callOf("move_task");
const NEITHER = `“${DOOR}” and “${ROOF}” were made but not put in ${SHED}.`;
const notIn = (title: string) => `“${title}” was not put in ${SHED}. ${REASON}`;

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
    await saidNowhere(screen, "shed");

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

test("Try again of Tasks not put in their Project, refused before a switch of Context, is said as it was on coming back, naming them", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await notPutIn(screen);
  await page.route(MOVE, refuse());
  await press(button(screen.said, "Try again"));
  await expect(screen.line).toHaveText(`${NEITHER} ${REASON} Try again`);
  await page.unroute(MOVE);
  await screen.leave();
  await saidNowhere(screen, "shed");
  await screen.comeBack();
  await expect(screen.line).toHaveText(`${NEITHER} ${REASON} Try again`);
  await dotOn(page, false);
  await press(button(screen.said, "Try again"));
  await expect(screen.line).toHaveText("");
  await expect(screen.row(SHED)).toContainText("2 actionable");
});
