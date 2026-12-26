import type { Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextWith,
  dayAfter,
  expect,
  openJournal,
  opensPage,
  routeOnce,
  sentTo,
  settled,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";

// Restore pressed on the line at Attention's top for a record restored elsewhere meanwhile, refused
// as not found: the record is back, as was wanted, so nothing is said of it (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const LIGHTS = "Lights";
const NOT_IN_THE_TRASH = "No such record in this Context's Trash.";

type Kind = "task" | "project";
type Screen = Awaited<ReturnType<typeof deleted>>;

/**
 * A Context of the journey's own, a Task or a Project of it deleted from its page, so the line says
 * it is in the Trash. A Deferred Task, which Attention does not list, is opened from the Journal.
 */
async function deleted(page: Page, testInfo: TestInfo, kind: Kind, deferred = false) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, "Oil the lock"], {
    name: LIGHTS,
    holds: [],
  });
  const record = (kind === "task" ? tasks[0]?.id : project?.id) as string;
  const name = kind === "task" ? LAMP : LIGHTS;
  if (deferred) {
    const defer_date = dayAfter(await todayOf(page, id), 30);
    await callContextTool(page, id, "set_task_dates", { id: record, defer_date });
  }
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const { journal } = await openJournal(page, testInfo);
  if (!deferred) await showTab(page, testInfo, "Attention");
  await (deferred ? journal : attention)
    .getByRole("button", { name: opensPage(name) })
    .first()
    .click();
  const opened = attention.getByRole("dialog", { name, exact: true });
  await settled(opened);
  await opened.getByRole("button", { name: /^Delete/ }).click();
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  const line = attention.locator(".attention-said");
  const says = `${kind === "task" ? `“${LAMP}”` : LIGHTS} is in the Trash.${
    kind === "task" ? "" : " Its Tasks stay, in no Project."
  } Restore`;
  await expect(line).toHaveText(says);
  return {
    page,
    line,
    says,
    /** The list, which has the focus once a Restore is made. */
    list: attention.locator(".attention-list"),
    /** Its row, where Attention lists it. */
    row: attention.getByRole("button", { name: opensPage(name) }),
    listed: !deferred,
    read: `get_${kind}`,
    elsewhere: (tool: string) => callContextTool(page, id, tool, { id: record }),
    /** Press what the line offers, as the keyboard does, and wait for the answer to its Restore. */
    async press(offered: "Restore" | "Try again") {
      const button = line.getByRole("button", { name: offered, exact: true });
      await button.focus();
      const answered = page.waitForResponse(/\/tools\/restore$/);
      await page.keyboard.press("Enter");
      await (await answered).finished();
    },
  };
}

/** Restored elsewhere, and read again by Attention where it lists it: the line stays as it was. */
async function backElsewhere(screen: Screen) {
  await screen.elsewhere("restore");
  if (screen.listed) await expect(screen.row).toBeVisible();
  await expect(screen.line).toHaveText(screen.says);
}

for (const { named, kind, deferred } of [
  { named: "a Task", kind: "task", deferred: false },
  { named: "a Deferred Task", kind: "task", deferred: true },
  { named: "a Project", kind: "project", deferred: false },
] as const) {
  test(`Restore of ${named} restored elsewhere meanwhile says nothing, and leaves the focus where a Restore made does`, async ({
    page,
  }, testInfo) => {
    const screen = await deleted(page, testInfo, kind, deferred);
    await backElsewhere(screen);
    const reads = sentTo(page, screen.read);
    await screen.press("Restore");
    await expect(screen.line).toHaveText("");
    await expect(screen.list).toBeFocused();
    expect(reads, "the reads of it").toHaveLength(1);
  });

  test(`Restore of ${named} in the Trash still brings it back, says nothing and gives the list the focus`, async ({
    page,
  }, testInfo) => {
    const screen = await deleted(page, testInfo, kind, deferred);
    await screen.press("Restore");
    await expect(screen.line).toHaveText("");
    await expect(screen.list).toBeFocused();
    if (screen.listed) await expect(screen.row).toBeVisible();
  });
}

test("Restore of a Task removed for good is refused, with Try again", async ({
  page,
}, testInfo) => {
  const screen = await deleted(page, testInfo, "task");
  await screen.elsewhere("remove_for_good");
  await screen.press("Restore");
  await expect(screen.line).toHaveText(`${NOT_IN_THE_TRASH} Try again`);
  await screen.press("Try again");
  await expect(screen.line).toHaveText(`${NOT_IN_THE_TRASH} Try again`);
});

test("Restore of a Task back already that cannot be read is refused, and its Try again, once it can, says nothing", async ({
  page,
}, testInfo) => {
  const screen = await deleted(page, testInfo, "task");
  await backElsewhere(screen);
  await routeOnce(page, /\/tools\/get_task$/, (route) => route.abort());
  await screen.press("Restore");
  await expect(screen.line).toHaveText(`${NOT_IN_THE_TRASH} Try again`);
  await expect(screen.line.getByRole("button", { name: "Try again" })).toBeFocused();
  await screen.press("Try again");
  await expect(screen.line).toHaveText("");
  await expect(screen.list).toBeFocused();
});

test("Restore refused by any other code says why, the Task back already or not, and reads nothing", async ({
  page,
}, testInfo) => {
  const screen = await deleted(page, testInfo, "task");
  await backElsewhere(screen);
  const reads = sentTo(page, screen.read);
  // In the words of one not found: the code alone tells them apart.
  await routeOnce(page, /\/tools\/restore$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: NOT_IN_THE_TRASH } } }),
  );
  await screen.press("Restore");
  await expect(screen.line).toHaveText(`${NOT_IN_THE_TRASH} Try again`);
  expect(reads).toEqual([]);
});
