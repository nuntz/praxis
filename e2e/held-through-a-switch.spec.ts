import type { Page, Route, TestInfo } from "@playwright/test";
import {
  attentionTab,
  awayAndBack,
  callContextTool,
  contextWith,
  drawn,
  expect,
  holdCall,
  opensPage,
  sentTo,
  settled,
  showTab,
  test,
} from "./fixtures.ts";

// A change made from a Task's or a Project's page holds its record's pages until its answer is in,
// through a switch of Context and back too, and the answer then does in the page shown what it
// does without one (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const GATE = "Paint the gate";
/** A Project with no Task, so its move takes nothing with it. */
const LIGHTS = "Lights";

const REASON = "Not now, for this journey.";
const refuse = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: REASON } } });

type Screen = Awaited<ReturnType<typeof overAttention>>;

/** A Context of the journey's own, the screen opened on it, and another to switch to. */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks } = await contextWith(page, testInfo, [LAMP, GATE], {
    name: LIGHTS,
    holds: [],
  });
  // Due years ahead, so a Recurrence can be given.
  const lamp = tasks.find((task) => task.title === LAMP)?.id;
  await callContextTool(page, id, "set_task_dates", { id: lamp, due_date: "2098-03-05" });
  const away = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  const pageOf = (name: string) => attention.getByRole("dialog", { name, exact: true });
  await showTab(page, testInfo, "Attention");
  await expect(row(GATE)).toBeVisible();
  const line = attention.locator(".attention-said");
  return {
    ...away,
    page,
    line,
    late: attention.locator(".late-refusal"),
    row,
    pageOf,
    pages: attention.getByRole("dialog"),
    back: (name: string) =>
      pageOf(name).getByRole("button", { name: "Back to Attention", exact: true }),
    async open(name: string) {
      await row(name).click();
      await expect(pageOf(name).getByRole("textbox").first()).toHaveValue(name);
      await settled(pageOf(name));
    },
    /** Switch to the other Context and back. */
    async awayAndBack() {
      await away.leave();
      await away.comeBack();
    },
    /** Give the Context another time zone, until its column is drawn afresh. */
    async newTimeZone() {
      await line.evaluate((element) => element.setAttribute("data-before", ""));
      await callContextTool(page, id, "set_time_zone", { time_zone: "Asia/Tokyo" });
      await expect(attention.locator("[data-before]")).toHaveCount(0);
      await expect(row(GATE)).toBeVisible();
    },
  };
}

/** A change made from a page of `of`, which holds its pages. */
type Change = {
  named: string;
  of: string;
  tool: string;
  make: (screen: Screen) => Promise<void>;
  /** What the line says once it is in. */
  says: (screen: Screen) => string | RegExp;
};

const press = (of: string, name: RegExp) => (screen: Screen) =>
  screen.pageOf(of).getByRole("button", { name }).click();

const DELETE: Change = {
  named: "a Task's Delete",
  of: LAMP,
  tool: "delete_task",
  make: press(LAMP, /^Delete/),
  says: () => `“${LAMP}” is in the Trash. Restore`,
};
const FINISH: Change = {
  named: "a Project's Finish",
  of: LIGHTS,
  tool: "finish_project",
  make: press(LIGHTS, /^Finish/),
  says: () => `Finished ${LIGHTS}. Reopen`,
};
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
  says: ({ home }) => new RegExp(`^“${LIGHTS}” moved to ${home}, with `),
};
const RECURRENCE: Change = {
  named: "a Recurrence chosen",
  of: LAMP,
  tool: "set_recurrence",
  async make(screen) {
    await press(LAMP, /^Recurrence /)(screen);
    await press(LAMP, /^Every day$/)(screen);
  },
  says: () => "",
};
const TURN: Change = {
  named: "a Task turned into a Project",
  of: LAMP,
  tool: "make_project_from_task",
  make: press(LAMP, /^Turn into a Project/),
  says: () => "",
};

/** Make a change from its record's page, the call held before it reaches the server. */
async function changeOut(screen: Screen, change: Change, ends?: typeof refuse) {
  await screen.open(change.of);
  const call = await holdCall(screen.page, new RegExp(`/tools/${change.tool}$`), ends);
  await change.make(screen);
  await call.asked();
  return call;
}

/** Let a held call go, until the screen has shown its answer. */
async function answered({ page }: Screen, { tool }: Change, call: { letGo: () => void }) {
  const answer = page.waitForResponse(new RegExp(`/tools/${tool}$`));
  call.letGo();
  await (await answer).finished();
  await drawn(page);
}

/** The page of `name` is held: nothing takes it away, and none of what ends its record is sent. */
async function isHeld(screen: Screen, name: string) {
  const { page, pageOf, back } = screen;
  const held = pageOf(name);
  await expect(back(name)).toBeDisabled();
  for (const end of [/^Drop/, /^Delete/]) {
    await expect(held.getByRole("button", { name: end })).toBeDisabled();
  }
  await held.getByRole("textbox").first().press("Escape");
  await expect(held).toBeVisible();
  await attentionTab(page).click();
  await expect(held).toBeVisible();
  await page.goBack();
  // The browser goes forward to the page's entry again.
  await expect.poll(() => page.evaluate(() => history.state?.pages)).toBe(1);
  await expect(held).toBeVisible();
}

/** The page of `name` is held no more: its Back closes it. */
async function isFree(screen: Screen, name: string) {
  await expect(screen.back(name)).toBeEnabled();
  await screen.back(name).click();
  await expect(screen.pages).toHaveCount(0);
}

for (const change of [DELETE, FINISH, MOVE]) {
  test(`${change.named} out through a switch of Context and back holds its record's page opened again, and its answer closes it and is said`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const sent = sentTo(page, change.tool);
    const call = await changeOut(screen, change);
    await screen.awayAndBack();
    await screen.open(change.of);
    await isHeld(screen, change.of);
    call.letGo();
    await expect(screen.pages).toHaveCount(0);
    await expect(screen.line).toHaveText(change.says(screen));
    expect(sent, "the calls sent").toHaveLength(1);
  });
}

test("a Task's Delete refused after a switch of Context and back is said on its page opened again, held until then", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOut(screen, DELETE, refuse);
  await screen.awayAndBack();
  await screen.open(LAMP);
  await expect(screen.back(LAMP)).toBeDisabled();
  call.letGo();
  await expect(screen.pageOf(LAMP).getByRole("alert")).toHaveText(REASON);
  await expect(screen.late).toHaveCount(0);
  await isFree(screen, LAMP);
});

test("a Task's Delete out through a switch of Context and back holds no other record's page, and its answer leaves that open", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOut(screen, DELETE);
  await screen.awayAndBack();
  await screen.open(LIGHTS);
  await isFree(screen, LIGHTS);
  await screen.open(LAMP);
  await expect(screen.back(LAMP)).toBeDisabled();
  // Attention's own rows are under the page held: another's is opened from the Journal over it.
  await showTab(page, testInfo, "Journal");
  await page
    .getByRole("region", { name: "Journal" })
    .getByRole("button", { name: opensPage(GATE) })
    .click();
  await settled(screen.pageOf(GATE));
  await expect(screen.back(GATE)).toBeEnabled();
  await answered(screen, DELETE, call);
  await expect(screen.line).toHaveText(DELETE.says(screen));
  await expect(screen.pages).toHaveCount(1);
  await isFree(screen, GATE);
});

for (const { change, ends, named } of [
  { change: RECURRENCE, ends: undefined, named: "made" },
  { change: DELETE, ends: refuse, named: "refused" },
]) {
  test(`${change.named}, ${named} while another Context is shown, holds its Task's page no more on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const call = await changeOut(screen, change, ends);
    await screen.leave();
    await answered(screen, change, call);
    await screen.comeBack();
    await screen.open(LAMP);
    await isFree(screen, LAMP);
  });
}

test("the page of the Project a Task was turned into takes the place of the Task's page opened again after a switch of Context and back, and nothing is said", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOut(screen, TURN);
  await screen.awayAndBack();
  await screen.open(LAMP);
  await expect(screen.back(LAMP)).toBeDisabled();
  await answered(screen, TURN, call);
  const made = screen.pageOf(LAMP);
  await expect(made.getByRole("list", { name: `Tasks in ${LAMP}` })).toBeVisible();
  await expect(screen.pages).toHaveCount(1);
  await expect(screen.line).toHaveText("");
  await isFree(screen, LAMP);
});

test("a Task's Delete out through a new time zone holds its page opened again, and its answer closes it and is said", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOut(screen, DELETE);
  await screen.newTimeZone();
  await screen.open(LAMP);
  await isHeld(screen, LAMP);
  call.letGo();
  await expect(screen.pages).toHaveCount(0);
  await expect(screen.line).toHaveText(DELETE.says(screen));
});

test("the Try again of a Task's Delete refused late, out through a switch of Context and back, holds its page opened again, and its answer closes it and is said", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const first = await changeOut(screen, DELETE, refuse);
  await screen.leave();
  await answered(screen, DELETE, first);
  await screen.comeBack();
  const again = await holdCall(page, /\/tools\/delete_task$/);
  await screen.late.getByRole("button", { name: "Try again" }).click();
  await again.asked();
  await screen.awayAndBack();
  await screen.open(LAMP);
  await isHeld(screen, LAMP);
  again.letGo();
  await expect(screen.pages).toHaveCount(0);
  await expect(screen.line).toHaveText(DELETE.says(screen));
});
