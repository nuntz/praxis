import type { Page, TestInfo } from "@playwright/test";
import { answered, newTimeZone } from "./coming-back.ts";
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
  holdNext,
  openJournal,
  opensPage,
  routeOnce,
  sentTo,
  settled,
  showTab,
  test,
  timesSaid,
  todayOf,
} from "./fixtures.ts";

// Attention's line saying a record is in the Trash is kept through a switch of Context: on coming
// back, its words and their Restore go where the record was restored meanwhile (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const LOCK = "Oil the lock";
const LIGHTS = "Lights";

type Case = { named: string; kind: "task" | "project"; deferred: boolean };
const TASK: Case = { named: "a Task", kind: "task", deferred: false };
const CASES: Case[] = [
  TASK,
  { named: "a Deferred Task", kind: "task", deferred: true },
  { named: "a Project", kind: "project", deferred: false },
];

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it, and another to switch to. The Task or the
 * Project to delete has its page open: a Deferred Task's, which Attention does not list, from the
 * Journal.
 */
async function overAttention(page: Page, testInfo: TestInfo, { kind, deferred }: Case) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, LOCK], {
    name: LIGHTS,
    holds: [],
  });
  const record = (kind === "task" ? tasks[0]?.id : project?.id) as string;
  const name = kind === "task" ? LAMP : LIGHTS;
  if (deferred) {
    const defer_date = dayAfter(await todayOf(page, id), 30);
    await callContextTool(page, id, "set_task_dates", { id: record, defer_date });
  }
  const { leave, comeBack } = await awayAndBack(page, testInfo, id, LOCK);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const { journal } = await openJournal(page, testInfo);
  if (!deferred) await showTab(page, testInfo, "Attention");
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) }).first();
  const inJournal = journal.getByRole("button", { name: opensPage(name) }).first();
  await (deferred ? inJournal : row(name)).click();
  const opened = attention.getByRole("dialog", { name, exact: true });
  await settled(opened);
  const line = attention.locator(".attention-said");
  const read = new RegExp(`/contexts/${id}/tools/get_${kind}$`);
  const says =
    kind === "task"
      ? `“${LAMP}” is in the Trash. Restore`
      : `${LIGHTS} is in the Trash. Its Tasks stay, in no Project. Restore`;
  const reads = sentTo(page, `get_${kind}`);
  return {
    page,
    id,
    name,
    attention,
    line,
    says,
    /** The list, which has the focus once a Restore is made. */
    list: attention.locator(".attention-list"),
    restore: line.getByRole("button", { name: "Restore", exact: true }),
    lock: row(LOCK),
    /** The read of the record itself. */
    read,
    reads,
    leave,
    comeBack,
    elsewhere: (tool: string) => callContextTool(page, id, tool, { id: record }),
    pressDelete: () => opened.getByRole("button", { name: /^Delete/ }).click(),
    /** Delete it from its page: the line says it is in the Trash. */
    async deleted() {
      await opened.getByRole("button", { name: /^Delete/ }).click();
      await expect(line).toHaveText(says);
    },
    /** Come back, the read of the record held, until the line says what it said. */
    async comeBackReading() {
      const held = await holdNext(page, read);
      reads.length = 0;
      await comeBack();
      await expect.poll(() => reads.length, "the reads of it").toBe(1);
      await held.served();
      await expect(line).toHaveText(says);
      return held;
    },
  };
}

/** The answer to the read of the record itself, once the screen has shown it. */
async function whileRead({ page, read }: Screen, act: () => Promise<void>) {
  const answer = page.waitForResponse(read);
  await act();
  await (await answer).finished();
  await drawn(page);
}

for (const of of CASES) {
  test(`the line saying ${of.named} is in the Trash, restored elsewhere while another Context is shown, says nothing on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo, of);
    await screen.deleted();
    await screen.leave();
    await screen.elsewhere("restore");
    await screen.comeBack();
    await expect(screen.line).toHaveText("");
    await expect(attentionTab(page)).toHaveAccessibleName("Attention");
  });

  test(`the line saying ${of.named} is in the Trash, still there, says so on coming back, and its Restore works`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo, of);
    await screen.deleted();
    await screen.leave();
    await whileRead(screen, screen.comeBack);
    await expect(screen.line).toHaveText(screen.says);
    await screen.restore.click();
    await expect(screen.line).toHaveText("");
    expect((await screen.elsewhere(`get_${of.kind}`)).id).toBeTruthy();
  });
}

for (const from of ["on a row", "on nothing"]) {
  test(`the line's words going on coming back, the Task found back, leave the focus ${from}, and are not read out`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo, TASK);
    await screen.deleted();
    await screen.leave();
    await screen.elsewhere("restore");
    const held = await screen.comeBackReading();
    const times = await timesSaid(page, new RegExp(LAMP));
    await screen.lock.focus();
    if (from === "on nothing") await screen.lock.blur();
    const focused = from === "on a row" ? screen.lock : page.locator("body");
    await held.release();
    await expect(screen.line).toHaveText("");
    await drawn(page);
    await expect(focused).toBeFocused();
    await expect(heard(page, new RegExp(LAMP))).toHaveCount(0);
    expect(await times(), "times read out").toBe(0);
  });
}

test("the line saying a Task is in the Trash, its Delete answered after a switch of Context and restored elsewhere since, says nothing on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  const call = await holdCall(page, /\/tools\/delete_task$/);
  await screen.pressDelete();
  await call.asked();
  await screen.leave();
  await answered(page, "delete_task", call);
  await screen.elsewhere("restore");
  await screen.comeBack();
  await expect(screen.line).toHaveText("");
});

test("the line saying a Task is in the Trash stays on coming back where the Task cannot be read, and its Restore works once it can", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.leave();
  await screen.elsewhere("restore");
  await routeOnce(page, screen.read, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) => screen.read.test(request.url()));
  await screen.comeBack();
  await failed;
  await drawn(page);
  await expect(screen.line).toHaveText(screen.says);
  await screen.restore.click();
  await expect(screen.line).toHaveText("");
});

test("a new time zone, which draws the column afresh, is no coming back: the line saying a Task restored elsewhere is in the Trash stays, and nothing is read of it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.elsewhere("restore");
  screen.reads.length = 0;
  await newTimeZone(page, screen.id, "Asia/Tokyo", screen.lock);
  await drawn(page);
  await expect(screen.line).toHaveText(screen.says);
  expect(screen.reads, "the reads of it").toHaveLength(0);
});

test("a change said on the line while the Task it said was in the Trash is read, on coming back, stays said", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.leave();
  await screen.elsewhere("restore");
  const held = await screen.comeBackReading();
  await screen.attention.getByRole("checkbox", { name: LOCK, exact: true }).click();
  const finished = `Finished “${LOCK}”. Reopen`;
  await expect(screen.line).toHaveText(finished);
  await held.release();
  await drawn(page);
  await expect(screen.line).toHaveText(finished);
});

test("the Restore of a Task restored elsewhere, on its way as the person comes back, is left to its answer, which takes the line's words away", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.elsewhere("restore");
  const call = await holdCall(page, /\/tools\/restore$/);
  await screen.restore.click();
  await call.asked();
  await screen.leave();
  const held = await screen.comeBackReading();
  await held.release();
  await drawn(page);
  await expect(screen.line).toHaveText(screen.says);
  call.letGo();
  await expect(screen.line).toHaveText("");
});

test("a Task found back while another Context is shown again, by the read sent on coming back once, has the line say nothing there, and nothing on coming back again with no read of its own", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.leave();
  await screen.elsewhere("restore");
  const held = await screen.comeBackReading();
  await screen.leave();
  await held.release();
  await expect(screen.line).toHaveText("");
  // Said still, it would be read again, and stay said as that read fails.
  await page.route(screen.read, (route) => route.abort());
  await screen.comeBack();
  await expect(screen.line).toHaveText("");
  await drawn(page);
  expect(screen.reads, "the reads of it").toHaveLength(1);
});

test("a finish from a row, sent while the line says a Task is in the Trash and refused once that Task is found back, is said on the line", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.leave();
  await screen.elsewhere("restore");
  const held = await screen.comeBackReading();
  const reason = "Not now, for this journey.";
  const call = await holdCall(page, /\/tools\/finish_task$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: reason } } }),
  );
  await screen.attention.getByRole("checkbox", { name: LOCK, exact: true }).click();
  await call.asked();
  await held.release();
  await expect(screen.line).toHaveText("");
  await answered(page, "finish_task", call);
  await expect(screen.line).toHaveText(`${reason} Try again`);
});

test("the line's Restore, with the focus on it as its words go on coming back, gives the focus to the list", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo, TASK);
  await screen.deleted();
  await screen.leave();
  await screen.elsewhere("restore");
  const held = await screen.comeBackReading();
  await screen.restore.focus();
  await held.release();
  await expect(screen.line).toHaveText("");
  await expect(screen.list).toBeFocused();
});
