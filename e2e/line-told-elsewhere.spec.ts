import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import {
  attentionTab,
  callContextTool,
  callDeploymentTool,
  contextWith,
  dayAfter,
  drawn,
  expect,
  heard,
  holdCall,
  makeContext,
  markDay,
  opensPage,
  routeOnce,
  settled,
  showTab,
  switchTo,
  test,
  timesSaid,
  todayOf,
  zonesApart,
} from "./fixtures.ts";

// What Attention's line is told with no change of its own answered, a finish kept Unsent and sent
// or Tasks made but not put in their Project, told while another Context is shown: said on the line
// of its own Context, there on coming back (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const GATE = "Paint the gate";
/** A Project with no open Task, so its page offers to write its next one. */
const SHED = "Shed";
const DOOR = "Plane the shed door";
/** The one Task of the Context switched to. */
const RUG = "Beat the rug";

const REASON = "Not now, for this journey.";
const refuse = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: REASON } } });

const button = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });

type Screen = Awaited<ReturnType<typeof overAttention>>;

/** A Context of the journey's own, the screen opened on it, and another to switch to, with a Task. */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, GATE], {
    name: SHED,
    holds: [],
  });
  const { items } = await callDeploymentTool(page, "list_contexts", {});
  const own = items.find((context: { id: string }) => context.id === id).name as string;
  const home = `Home ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`;
  const other = await makeContext(page, { name: home, time_zone: "UTC", accent: "plum" });
  await callContextTool(page, other.id, "record_entry", { words: "Rugs", tasks: [{ title: RUG }] });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  await showTab(page, testInfo, "Attention");
  await expect(row(GATE)).toBeVisible();
  const show = async (context: string, title: string) => {
    await switchTo(page, context);
    await showTab(page, testInfo, "Attention");
    await expect(row(title)).toBeVisible();
  };
  return {
    page,
    id,
    lamp: tasks.find((task) => task.title === LAMP)?.id as string,
    shed: project?.id as string,
    attention,
    line: attention.locator(".attention-said"),
    row,
    round: (title: string) => attention.getByRole("checkbox", { name: title, exact: true }),
    /** Switch to the other Context, until Attention shows it. */
    leave: () => show(home, RUG),
    /** Switch back, until Attention shows its rows again. */
    comeBack: () => show(own, SHED),
  };
}

/**
 * What `told` tells of `title` while the other Context is shown is said nowhere there and moves no
 * focus, and on coming back is there as `says`, quietly: no dot, nothing read out, no focus.
 */
async function saidOnComingBack(
  screen: Screen,
  title: string,
  told: () => Promise<void>,
  says: string | (() => Promise<string>),
) {
  const { page, line, attention } = screen;
  await screen.leave();
  const times = await timesSaid(page, new RegExp(title));
  const focused = await page.evaluateHandle(() => document.activeElement);
  await told();
  await expect(line).toHaveText("");
  await expect(page.getByText(title)).toHaveCount(0);
  await expect(attentionTab(page)).toHaveAccessibleName("Attention");
  expect(
    await focused.evaluate((element) => element === document.activeElement),
    "the focus where it was",
  ).toBe(true);

  await screen.comeBack();
  await expect(line).toHaveText(typeof says === "string" ? says : await says());
  await expect(attentionTab(page)).toHaveAccessibleName("Attention");
  await expect(heard(page, new RegExp(title))).toHaveCount(0);
  expect(await times(), "times read out").toBe(0);
  expect(
    await line.evaluate((element) => element.contains(document.activeElement)),
    "the focus on the line",
  ).toBe(false);
  await expect(attention.locator(".late-refusal")).toHaveCount(0);
}

/**
 * Finish the lamp from its row, made to repeat a week after it is closed, no call of it reaching
 * Praxis until it is let through: kept Unsent, the line offers Reopen.
 */
async function finishKeptUnsent(screen: Screen) {
  const { page, id, lamp } = screen;
  const today = await todayOf(page, id);
  await callContextTool(page, id, "set_task_dates", { id: lamp, due_date: today });
  await callContextTool(page, id, "set_recurrence", {
    id: lamp,
    recurrence: { kind: "interval", every: 7, unit: "days" },
  });
  // The Recurrence comes with a read of its own: finished before it, the row's Task has none.
  await expect(screen.row(LAMP)).toHaveAccessibleDescription(/Recurring/);
  const finish = /\/tools\/finish_task$/;
  await page.route(finish, (route) => route.abort());
  await screen.round(LAMP).click();
  await expect(screen.line).toHaveText(`Finished “${LAMP}”. Reopen`);
  return {
    /** Let it through, until the screen has its answer. */
    async sent() {
      await page.unroute(finish);
      const answer = page.waitForResponse(finish);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      expect((await (await answer).json()).ok).toBe(true);
      await drawn(page);
    },
  };
}

/** What the lamp's finish says once it is in: its next Occurrence, a week from today there. */
async function nextOccurrence({ page, id }: Screen) {
  const today = await todayOf(page, id);
  return `Finished “${LAMP}”. Next due ${markDay(dayAfter(today, 7), today)}.`;
}

test("a recurring finish kept Unsent, sent while another Context is shown, is said nowhere there, and says its next Occurrence on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const finish = await finishKeptUnsent(screen);
  await saidOnComingBack(screen, LAMP, finish.sent, () => nextOccurrence(screen));
  await expect(screen.line.getByRole("button")).toHaveCount(0);
});

test("a recurring finish sent while another Context is shown, after a new time zone, counts its next Occurrence's days there", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const finish = await finishKeptUnsent(screen);
  // On another day than the Context was on as the line said the finish, in UTC.
  const { zone } = zonesApart("UTC", Date.now());
  await screen.line.evaluate((line) => line.setAttribute("data-before", ""));
  await callContextTool(page, screen.id, "set_time_zone", { time_zone: zone });
  await expect(screen.attention.locator("[data-before]")).toHaveCount(0);
  await expect(screen.row(GATE)).toBeVisible();
  await saidOnComingBack(screen, LAMP, finish.sent, () => nextOccurrence(screen));
});

test("a recurring finish sent while another Context is shown leaves another change the line has said since", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const finish = await finishKeptUnsent(screen);
  await screen.row(GATE).click();
  const gate = screen.attention.getByRole("dialog", { name: GATE, exact: true });
  await settled(gate);
  await gate.getByRole("button", { name: /^Drop/ }).click();
  const dropped = `Dropped “${GATE}”. Reopen`;
  await expect(screen.line).toHaveText(dropped);
  await screen.leave();
  await finish.sent();
  await screen.comeBack();
  await expect(screen.line).toHaveText(dropped);
});

for (const { held, tool } of [
  { held: "their Entry", tool: "record_entry" },
  { held: "the move", tool: "move_task" },
]) {
  test(`Tasks made but not put in their Project, ${held} answered after a switch of Context, are said nowhere there, and on coming back, their Try again putting them there`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    await screen.row(SHED).click();
    const shed = screen.attention.getByRole("dialog", { name: SHED, exact: true });
    await settled(shed);
    await shed.getByRole("button", { name: /^Write its next Task/ }).click();
    const journal = page.getByRole("region", { name: "Journal" });
    const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
    await expect(composer).toBeFocused();
    await composer.fill(`The shed door sticks\n[] ${DOOR}`);
    const move = /\/tools\/move_task$/;
    const moved = page.waitForResponse(move);
    const call =
      tool === "move_task"
        ? await holdCall(page, move, refuse)
        : await holdCall(page, /\/tools\/record_entry$/);
    if (tool !== "move_task") await routeOnce(page, move, refuse);
    await button(journal, "Record").click();
    await call.asked();

    await saidOnComingBack(
      screen,
      DOOR,
      async () => {
        call.letGo();
        await (await moved).finished();
        await drawn(page);
      },
      `“${DOOR}” was made but not put in ${SHED}. Try again`,
    );

    const again = page.waitForResponse(move);
    await button(screen.line, "Try again").click();
    const answer = await again;
    expect(answer.url()).toContain(`/contexts/${screen.id}/`);
    expect((await answer.json()).ok).toBe(true);
    await expect(screen.line).toHaveText("");
    await expect(screen.row(SHED)).toContainText("1 actionable");
  });
}
