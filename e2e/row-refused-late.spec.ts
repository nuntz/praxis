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
  opensPage,
  routeOnce,
  settled,
  showTab,
  switchTo,
  test,
  timesSaid,
  todayOf,
} from "./fixtures.ts";

// A Task's finish from a row of Attention or the weeks ahead, refused once the column it was sent
// from has gone, by a switch of Context or a new time zone, is a late refusal of its Context, and so
// is one the line said before the switch (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const LOCK = "Oil the lock";
const GATE = "Paint the gate";

const REASON = "Not now, for this journey.";
const AGAIN = "Nor now, for this journey.";
const refuse =
  (message = REASON) =>
  (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message } } });
const FINISH = /\/tools\/finish_task$/;

/** What a late refusal of the lamp's finish says, as it is read out. */
const named = (why = REASON) => `“${LAMP}” was not finished. ${why}`;
/** Why a Try again sends nothing yet. */
const WAITS = "Another change to this Task is on its way to Praxis: try again once it is in.";
const FINISHED = `Finished “${LAMP}”. Reopen`;

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it: three Loose Tasks, and another Context
 * to switch to.
 */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks } = await contextWith(page, testInfo, [LAMP, LOCK, GATE]);
  const { own, leave } = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  await showTab(page, testInfo, "Attention");
  await expect(row(LAMP)).toBeVisible();
  const line = attention.locator(".attention-said");
  const elsewhere = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  return {
    page,
    id,
    attention,
    line,
    /** What a change says on the line, apart from the late refusals under it. */
    said: line.locator(".attention-said-words"),
    late: attention.locator(".late-refusal"),
    idOf: (title: string) => tasks.find((task) => task.title === title)?.id as string,
    row,
    pageOf: (name: string) => attention.getByRole("dialog", { name, exact: true }),
    round: (title: string) => attention.getByRole("checkbox", { name: title, exact: true }).first(),
    elsewhere,
    show: (tab: "Attention" | "Agent") => showTab(page, testInfo, tab),
    leave,
    /** Switch back, whichever tab is shown: Attention is not shown by coming back alone. */
    comeBack: () => switchTo(page, own),
    zoneTo: (time_zone: string) => newTimeZone(page, id, time_zone, row(GATE)),
  };
}

const tryAgain = (within: Locator) =>
  within.getByRole("button", { name: "Try again", exact: true });

/** Finish the lamp from its row, or what `from` finds, its call held until it is let go. */
async function finishOut(screen: Screen, ends = refuse(), from = screen.round(LAMP)) {
  const call = await holdCall(screen.page, FINISH, ends);
  await from.click();
  await call.asked();
  return call;
}

/** Finish the lamp from its row, and have it refused: the line says the reason alone. */
async function refusedOnLine(screen: Screen) {
  await routeOnce(screen.page, FINISH, refuse());
  await screen.round(LAMP).click();
  await expect(screen.line).toHaveText(`${REASON} Try again`);
}

/** Press the line's Try again, its call held until it is let go. */
async function againOut(screen: Screen, ends: (route: Route) => Promise<void>) {
  const call = await holdCall(screen.page, FINISH, ends);
  await tryAgain(screen.said).click();
  await call.asked();
  return call;
}

/** The late refusal's Try again reaches its own Context, and once made the line says the finish. */
async function finishedAgain({ page, id, late, line, said, row }: Screen, says = FINISHED) {
  const sent = page.waitForRequest(FINISH);
  await tryAgain(late.filter({ hasText: LAMP })).click();
  expect((await sent).url()).toContain(`/contexts/${id}/`);
  await expect(said).toHaveText(says);
  await expect(line).toHaveText(says);
  // A recurring one's next Occurrence has a row of its own.
  if (says === FINISHED) await expect(row(LAMP)).toHaveCount(0);
}

/** How Attention is left as the person switches, and whether its tab has the dot on coming back. */
const ATTENTION_LEFT = [
  { left: "behind another tab", at: "Agent", dot: true },
  { left: "shown", at: "Attention", dot: false },
] as const;

for (const { left, at, dot } of ATTENTION_LEFT) {
  test(`a finish from a row refused after a switch of Context is said nowhere there, and by name on coming back with Attention ${left}, read out once, ${dot ? "with the" : "and no"} dot, its Try again finishing it`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    // A due day of the lock's is out with it, and refused late too.
    await screen.row(LOCK).click();
    const day = await holdCall(page, /\/tools\/set_task_dates$/, refuse());
    const lock = screen.pageOf(LOCK);
    await settled(lock);
    await lock.getByLabel("Due Date", { exact: true }).fill("2098-03-05");
    await lock.getByLabel("Due Date", { exact: true }).blur();
    await day.asked();
    await lock.getByRole("button", { name: "Back to Attention", exact: true }).click();
    const call = await finishOut(screen);
    await screen.leave();
    const dated = page.waitForResponse(/\/tools\/set_task_dates$/);
    day.letGo();
    await (await dated).finished();
    await answered(page, "finish_task", call);
    await saidNowhere(page, LAMP);

    await screen.show(at);
    // The region says the lock's beside it.
    const times = await timesSaid(page, new RegExp(LAMP));
    await screen.comeBack();
    await expect(heard(page, new RegExp(LAMP))).toBeVisible();
    await dotOn(page, dot);
    await screen.show("Attention");
    await expect(screen.late).toHaveText([
      `The Due Date of “${LOCK}” was not changed. ${REASON} Try again`,
      `${named()} Try again`,
    ]);
    await expect(screen.said).toHaveCount(0);
    await dotOn(page, false);
    // Said once: not read out on coming back again.
    await screen.leave();
    await screen.comeBack();
    await expect(screen.late).toHaveCount(2);
    await drawn(page);
    expect(await times()).toBe(1);

    await tryAgain(screen.late.first()).click();
    await expect(screen.late).toHaveCount(1);
    await finishedAgain(screen);
  });
}

test("a finish from a row of a Task deleted elsewhere, refused after a switch of Context, is said by name on coming back, with no Try again", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await finishOut(screen, (route) => route.continue());
  await screen.elsewhere("delete_task", { id: screen.idOf(LAMP) });
  await screen.leave();
  await answered(page, "finish_task", call);
  await saidNowhere(page, LAMP);
  await screen.comeBack();
  await expect(screen.line).toHaveText(named("No such Task in this Context."));
  await expect(tryAgain(screen.attention)).toHaveCount(0);
});

test("a recurring Task's finish from a row, refused after a switch of Context, says its next Occurrence once its Try again is made", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const today = await todayOf(page, screen.id);
  const id = screen.idOf(LAMP);
  await screen.elsewhere("set_task_dates", { id, due_date: today });
  await screen.elsewhere("set_recurrence", { id, recurrence: { kind: "days", every: 7 } });
  await expect(screen.row(LAMP)).toHaveAccessibleName(/Due today/);
  await expect(screen.row(LAMP)).toHaveAccessibleDescription(/Recurring/);
  const call = await finishOut(screen);
  await screen.leave();
  await answered(page, "finish_task", call);
  await screen.comeBack();
  await expect(screen.line).toHaveText(`${named()} Try again`);
  await finishedAgain(
    screen,
    `Finished “${LAMP}”. Next due ${markDay(dayAfter(today, 7), today)}.`,
  );
});

test("a finish from the weeks ahead, refused after a switch of Context, is said nowhere there, and by name on coming back, read out once, with the dot", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await finishOut(screen, refuse(), await inTheWeeksAhead(screen));
  await screen.leave();
  await answered(page, "finish_task", call);
  await saidNowhere(page, LAMP);
  await screen.show("Agent");
  const times = await timesSaid(page, named());
  await screen.comeBack();
  await expect(heard(page, named())).toBeVisible();
  await dotOn(page, true);
  await screen.show("Attention");
  await expect(screen.line).toHaveText(`${named()} Try again`);
  await dotOn(page, false);
  expect(await times()).toBe(1);
  await finishedAgain(screen);
});

/** The lamp Deferred, so listed in the weeks ahead alone, and they opened: its round control there. */
async function inTheWeeksAhead({ page, id, idOf, elsewhere, attention, row }: Screen) {
  const today = await todayOf(page, id);
  await elsewhere("set_task_dates", { id: idOf(LAMP), defer_date: dayAfter(today, 3) });
  await expect(row(LAMP)).toHaveCount(0);
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  return attention
    .getByRole("region", { name: "The weeks ahead", exact: true })
    .getByRole("checkbox", { name: LAMP, exact: true });
}

for (const ahead of [false, true]) {
  test(`a finish from ${ahead ? "the weeks ahead" : "a row"}, refused after a new time zone, is said by name on the line, its Try again finishing it`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const from = ahead ? await inTheWeeksAhead(screen) : undefined;
    const call = await finishOut(screen, refuse(), from);
    await screen.zoneTo("Asia/Tokyo");
    await answered(page, "finish_task", call);
    await expect(screen.line).toHaveText(`${named()} Try again`);
    // Seen as it comes, it is announced there and marked nowhere.
    await dotOn(page, false);
    await expect(heard(page, new RegExp(LAMP))).toHaveCount(0);
    await finishedAgain(screen);
  });
}

test("a finish from a row refused with its Task's page open on coming back is said there as the page's own, the reason alone", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await finishOut(screen);
  await screen.leave();
  await screen.comeBack();
  await screen.row(LAMP).click();
  await settled(screen.pageOf(LAMP));
  await answered(page, "finish_task", call);
  await expect(screen.pageOf(LAMP).getByRole("alert")).toHaveText(REASON);
  await expect(screen.late).toHaveCount(0);
});

for (const { how, away } of [
  { how: "a switch of Context", away: true },
  { how: "a new time zone", away: false },
]) {
  test(`a finish from a row refused on the line before ${how} is said by name after it, once, with no dot and not read out, its Try again finishing it`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await refusedOnLine(screen);
    const times = await timesSaid(page, new RegExp(LAMP));
    if (away) {
      await screen.leave();
      await saidNowhere(page, LAMP);
      // Behind another tab too, as it was seen before the switch.
      await screen.show("Agent");
      await screen.comeBack();
      await drawn(page);
      await dotOn(page, false);
      await screen.show("Attention");
    } else await screen.zoneTo("Asia/Tokyo");
    await expect(screen.line).toHaveText(`${named()} Try again`);
    await dotOn(page, false);
    // Heard already, it is no alert on a page opened over it.
    await screen.row(LOCK).click();
    await settled(screen.pageOf(LOCK));
    await expect(screen.late).toHaveText(`${named()} Try again`);
    await expect(screen.attention.getByRole("alert")).toHaveCount(0);
    await screen
      .pageOf(LOCK)
      .getByRole("button", { name: "Back to Attention", exact: true })
      .click();
    expect(await times()).toBe(0);
    await finishedAgain(screen);
  });
}

for (const seen of [false, true]) {
  test(`a finish from a row refused behind another tab, ${seen ? "then seen" : "and not seen"} before a switch of Context, is ${seen ? "neither marked nor read out" : "marked, and read out once,"} on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const call = await finishOut(screen);
    await screen.show("Agent");
    await expect(screen.attention).toBeHidden();
    await answered(page, "finish_task", call);
    if (seen) {
      await screen.show("Attention");
      await expect(screen.line).toHaveText(`${REASON} Try again`);
    }
    await screen.leave();
    await saidNowhere(page, LAMP);
    await screen.show("Agent");
    const times = await timesSaid(page, named());
    await screen.comeBack();
    if (!seen) await expect(heard(page, named())).toBeVisible();
    await drawn(page);
    await dotOn(page, !seen);
    await screen.show("Attention");
    await expect(screen.line).toHaveText(`${named()} Try again`);
    await dotOn(page, false);
    expect(await times()).toBe(seen ? 0 : 1);
  });
}

for (const { left, at, dot } of ATTENTION_LEFT) {
  test(`the line's Try again of a row's finish, refused after a switch of Context, is said nowhere there, and by name with the new reason on coming back with Attention ${left}, read out once, ${dot ? "with the" : "and no"} dot`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await refusedOnLine(screen);
    const call = await againOut(screen, refuse(AGAIN));
    await screen.leave();
    await answered(page, "finish_task", call);
    await saidNowhere(page, LAMP);
    await screen.show(at);
    const times = await timesSaid(page, named(AGAIN));
    await screen.comeBack();
    await expect(heard(page, named(AGAIN))).toBeVisible();
    await dotOn(page, dot);
    await screen.show("Attention");
    await expect(screen.line).toHaveText(`${named(AGAIN)} Try again`);
    await dotOn(page, false);
    expect(await times()).toBe(1);
    await finishedAgain(screen);
  });
}

for (const made of [false, true]) {
  test(`the line's Try again of a row's finish, on its way through a switch of Context and back, is said by name, busy, until it is ${made ? "made" : "refused"}`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await refusedOnLine(screen);
    const call = await againOut(screen, made ? (route) => route.continue() : refuse(AGAIN));
    await screen.leave();
    await screen.comeBack();
    await expect(screen.line).toHaveText(`${named()} Try again`);
    await expect(tryAgain(screen.late)).toHaveAttribute("aria-busy", "true");
    await answered(page, "finish_task", call);
    await expect(screen.line).toHaveText(made ? FINISHED : `${named(AGAIN)} Try again`);
    if (!made) {
      await expect(tryAgain(screen.late)).not.toHaveAttribute("aria-busy");
      await finishedAgain(screen);
    }
  });
}

test("the line's Try again of a row's finish, another change said on the line since, is said by name under that change once refused after a switch of Context", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedOnLine(screen);
  const call = await againOut(screen, refuse(AGAIN));
  await screen.round(GATE).click();
  await expect(screen.line).toHaveText(`Finished “${GATE}”. Reopen`);
  await screen.leave();
  await answered(page, "finish_task", call);
  await screen.comeBack();
  await expect(screen.said).toHaveText(`Finished “${GATE}”. Reopen`);
  await expect(screen.late).toHaveText(`${named(AGAIN)} Try again`);
});

test("a finish refused on the line, its Try again waiting on another finish of its Task from its page, is said no more once that is made", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedOnLine(screen);
  await screen.row(LAMP).click();
  const lamp = screen.pageOf(LAMP);
  await settled(lamp);
  const call = await finishOut(
    screen,
    (route) => route.continue(),
    lamp.getByRole("checkbox", { name: LAMP, exact: true }),
  );
  await lamp.getByRole("button", { name: "Back to Attention", exact: true }).click();
  await tryAgain(screen.said).click();
  await expect(screen.line).toHaveText(`${WAITS} Try again`);
  await answered(page, "finish_task", call);
  await expect(screen.row(LAMP)).toHaveCount(0);
  await expect(screen.line).toHaveText("");
});

test("a finish refused before a switch of Context, its Try again waiting on a Drop sent under it, is said no more once that is made", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  await refusedOnLine(screen);
  await screen.row(LAMP).click();
  await settled(screen.pageOf(LAMP));
  const call = await holdCall(page, /\/tools\/drop_task$/);
  await screen.pageOf(LAMP).getByRole("button", { name: /^Drop/ }).click();
  await call.asked();
  await screen.leave();
  await screen.comeBack();
  await tryAgain(screen.late).click();
  await expect(screen.line).toHaveText(`${named(WAITS)} Try again`);
  await answered(page, "drop_task", call);
  await expect(screen.line).toHaveText(`Dropped “${LAMP}”. Reopen`);
  await expect(screen.late).toHaveCount(0);
});

for (const held of [false, true]) {
  test(`a finish from a row refused on the line, and another from a row ${held ? "sent since and made after it" : "made since"}, is said no more after a switch of Context`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await refusedOnLine(screen);
    const call = held ? await holdCall(page, FINISH) : null;
    await screen.round(LOCK).click();
    await call?.asked();
    if (!call) await expect(screen.line).toHaveText(`Finished “${LOCK}”. Reopen`);
    await screen.leave();
    if (call) await answered(page, "finish_task", call);
    await screen.comeBack();
    await expect(screen.line).toHaveText(`Finished “${LOCK}”. Reopen`);
    await expect(screen.late).toHaveCount(0);
  });
}
