import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  answeredWith,
  callContextTool,
  contextWith,
  drawn,
  expect,
  holdAnswers,
  holdCall,
  onPhone,
  openFold,
  openJournal,
  opensPage,
  routeOnce,
  sentTo,
  settled,
  showTab,
  test,
} from "./fixtures.ts";

// A change made from a Task's or a Project's page holds only the pages of its own record until its
// answer is in, and the answer closes only those: a page of another record, opened meanwhile from
// the Journal or a Run's fold, stays and works as any page does (section 8.3).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/** The Task and the Project the changes are made from. */
const LAMP = "Mend the lamp";
const LIGHTS = "Lights";
/** The Project's one Task, which the lamp can wait on. */
const BULB = "Change the bulb";
/** More records, whose pages are opened meanwhile. */
const LOCK = "Oil the lock";
const GATE = "Paint the gate";
const DOOR = "Sand the door";
const SHED = "Shed";
const ANA = "Ana Lima";

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it: four Loose Tasks, the first due years
 * ahead so a Recurrence can be given, a Project with one Task in it and one with none, and a Person.
 */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, BULB, LOCK, GATE, DOOR], {
    name: LIGHTS,
    holds: [BULB],
  });
  const idOf = (title: string) => tasks.find((task) => task.title === title)?.id as string;
  await callContextTool(page, id, "set_task_dates", { id: idOf(LAMP), due_date: "2098-03-05" });
  await callContextTool(page, id, "create_person", { name: ANA });
  const { record: shed } = await callContextTool(page, id, "create_project", { name: SHED });
  const changed = (kind: "task" | "project", of: string, summary: string) =>
    ({ kind, id: of, what: "changed", summary, by: "call" }) as const;
  await answeredWith(page, [
    { tool: "rename_task", result: "ok", effects: [changed("task", idOf(LOCK), LOCK)] },
    {
      tool: "rename_project",
      result: "ok",
      effects: [
        changed("project", project?.id as string, LIGHTS),
        changed("project", shed.id, SHED),
      ],
    },
  ]);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = (title: string) => attention.getByRole("button", { name: opensPage(title) });
  const pageOf = (name: string) => attention.getByRole("dialog", { name, exact: true });
  const { journal } = await openJournal(page, testInfo);
  await showTab(page, testInfo, "Attention");
  await expect(row(LAMP)).toBeVisible();

  const back = (name: string) =>
    pageOf(name).getByRole("button", { name: "Back to Attention", exact: true });
  const shown = async (name: string) => {
    await expect(pageOf(name).getByRole("textbox").first()).toHaveValue(name);
    await settled(pageOf(name));
  };
  return {
    page,
    testInfo,
    attention,
    idOf,
    row,
    pageOf,
    back,
    /** Press the Attention tab, shown already: a page open over it closes, unless it is held. */
    pressTheTab: () =>
      page
        .getByRole("navigation", { name: onPhone(testInfo) ? "Tabs" : "Side panel" })
        .getByRole("button", { name: /^Attention/ })
        .click(),
    /** Every page over Attention. */
    pages: attention.getByRole("dialog"),
    /** Call one of the Context's tools from elsewhere, as another tab does. */
    elsewhere: (tool: string, input: unknown) => callContextTool(page, id, tool, input),
    /** Open a page from its row, and wait until it is read. */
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
    /** Open a page from a Run's fold. */
    async openFromFold(name: string) {
      const answer = await openFold(page, testInfo, "2 tools used");
      await answer.getByRole("link", { name, exact: true }).click();
      await shown(name);
    },
    /** The line at Attention's top says this, its way back with it. */
    says: (words: string) =>
      expect(attention.getByRole("status").filter({ hasText: words })).toHaveText(words),
    /** The line at Attention's top says nothing. */
    saysNothing: () => expect(attention.locator(".attention-said")).toHaveText(""),
  };
}

/** Type at the end of the title of the page shown, not sent: what says it is there still, as typed. */
async function typeInTitle(shown: Locator, title: string) {
  const field = shown.getByRole("textbox").first();
  await field.press("End");
  await field.pressSequentially(" well");
  return async () => {
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(`${title} well`);
  };
}

/** Open a choice's page from a Task's, by the line that opens it. */
const choice = (task: Locator, line: RegExp) => task.getByRole("button", { name: line }).click();

/** Pick what a picker offers under this name. */
async function pick(task: Locator, field: string, name: string) {
  await task.getByRole("combobox", { name: field }).fill(name);
  await task.getByRole("option", { name }).first().click();
}

/** A change made from a page that holds it until the answer is in. */
type Changed = {
  named: string;
  /** The record it is made from. */
  of: string;
  tool: string;
  make: (from: Locator) => Promise<void>;
  /** What the line at Attention's top says once it is in, if anything. */
  says?: string;
};

const DELETE: Changed = {
  named: "a Task's Delete",
  of: LAMP,
  tool: "delete_task",
  make: (from) => from.getByRole("button", { name: /^Delete/ }).click(),
  says: `“${LAMP}” is in the Trash. Restore`,
};

const DROP: Changed = {
  named: "a Task's Drop",
  of: LAMP,
  tool: "drop_task",
  make: (from) => from.getByRole("button", { name: /^Drop/ }).click(),
  says: `Dropped “${LAMP}”. Reopen`,
};

const FINISH: Changed = {
  named: "a Project's Finish",
  of: LIGHTS,
  tool: "finish_project",
  make: (from) => from.getByRole("button", { name: /^Finish/ }).click(),
  says: `Finished ${LIGHTS}. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen`,
};

const PROJECT_DELETE: Changed = {
  named: "a Project's Delete",
  of: LIGHTS,
  tool: "delete_project",
  make: (from) => from.getByRole("button", { name: /^Delete/ }).click(),
  says: `${LIGHTS} is in the Trash. Its Tasks stay, in no Project. Restore`,
};

/** The changes that end with the record gone from Attention, which close its pages. */
const ENDS: Changed[] = [
  DELETE,
  DROP,
  FINISH,
  {
    named: "a Project's Drop",
    of: LIGHTS,
    tool: "drop_project",
    make: (from) => from.getByRole("button", { name: /^Drop/ }).click(),
    says: `Dropped ${LIGHTS}. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen`,
  },
  PROJECT_DELETE,
];

/** The choices, and how the Task's page shows what was chosen. */
const CHOICES: (Changed & { line: RegExp; chosen: RegExp })[] = [
  {
    named: "a Recurrence",
    of: LAMP,
    tool: "set_recurrence",
    line: /^Recurrence /,
    make: async (from) => {
      await choice(from, /^Recurrence /);
      await from.getByRole("button", { name: "Every day", exact: true }).click();
    },
    chosen: /^Recurrence Every day/,
  },
  {
    named: "a Person it is Delegated to",
    of: LAMP,
    tool: "delegate_task",
    line: /^Delegated to /,
    make: async (from) => {
      await choice(from, /^Delegated to /);
      await pick(from, "Find a Person", ANA);
    },
    chosen: /^Delegated to Ana Lima/,
  },
  {
    named: "what it waits on",
    of: LAMP,
    tool: "wait_on",
    line: /^Waits on /,
    make: async (from) => {
      await choice(from, /^Waits on /);
      await pick(from, "Find a Task or Project to wait on", BULB);
    },
    says: `“${LAMP}” waits on “${BULB}”, and leaves Attention until that ends.`,
    chosen: /^Waits on Change the bulb/,
  },
  {
    named: "its Project",
    of: LAMP,
    tool: "move_task",
    line: /^Project /,
    make: async (from) => {
      await choice(from, /^Project /);
      await pick(from, "Find a Project", SHED);
    },
    chosen: /^Project Shed/,
  },
];

const TURNED: Changed = {
  named: "a Task turned into a Project",
  of: LAMP,
  tool: "make_project_from_task",
  make: (from) => from.getByRole("button", { name: /^Turn into a Project/ }).click(),
  says: `“${LAMP}” is now a Project.`,
};

/** Make a change from its record's page, opened from its row, its answer held. */
async function changeUnanswered(screen: Screen, change: Changed) {
  await screen.open(change.of);
  const answer = await holdAnswers(screen.page, change.tool);
  await change.make(screen.pageOf(change.of));
  await answer.sent({});
  return {
    /** Let the answer in, and wait until the screen has it. */
    async comes() {
      const has = screen.page.waitForResponse(new RegExp(`/tools/${change.tool}$`));
      await answer.stop();
      await (await has).finished();
      if (change.says) await screen.says(change.says);
    },
  };
}

for (const change of [...ENDS, ...CHOICES, TURNED]) {
  test(`the answer to ${change.named} leaves a Task's page opened meanwhile from the Journal open, its focus in it`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const answer = await changeUnanswered(screen, change);
    await screen.openFromJournal(LOCK);
    const stillTyping = await typeInTitle(screen.pageOf(LOCK), LOCK);
    await answer.comes();
    if (!change.says) await screen.saysNothing();
    await stillTyping();
    await expect(screen.pages).toHaveCount(1);
  });
}

const RECURRENCE = CHOICES[0] as (typeof CHOICES)[number];

for (const [what, name] of [
  ["a Task's page", LOCK],
  ["a Project's page", SHED],
] as const) {
  test(`the answer to a Task's Delete leaves ${what} opened meanwhile from a Run's fold open, its focus in it`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const answer = await changeUnanswered(screen, DELETE);
    await screen.openFromFold(name);
    const stillTyping = await typeInTitle(screen.pageOf(name), name);
    await answer.comes();
    await stillTyping();
    await expect(screen.pages).toHaveCount(1);
  });
}

/**
 * Make a change from its record's page, opened from its row, the call held before it reaches the
 * server: the record stays as it was, so its page can be opened again, until the call is let go.
 */
async function changeOnItsWay(
  screen: Screen,
  change: Changed,
  ends?: Parameters<typeof holdCall>[2],
) {
  await screen.open(change.of);
  const call = await holdCall(screen.page, new RegExp(`/tools/${change.tool}$`), ends);
  await change.make(screen.pageOf(change.of));
  await call.asked();
  return call;
}

/** The page of the Task `name` is held: it neither goes back, opens a choice nor sends anything. */
async function isHeld(screen: Screen, name: string) {
  const { page, pageOf, back } = screen;
  const held = pageOf(name);
  await expect(back(name)).toBeDisabled();
  await expect(held.getByRole("button", { name: /^Drop/ })).toBeDisabled();
  await expect(held.getByRole("button", { name: /^Delete/ })).toBeDisabled();
  await expect(held.getByRole("button", { name: /^Turn into a Project/ })).toBeDisabled();
  await choice(held, /^Delegated to /);
  await expect(held.getByRole("heading", { name: "Delegated to", exact: true })).toHaveCount(0);
  await held.getByRole("textbox").first().press("Escape");
  await expect(held).toBeVisible();
  await screen.pressTheTab();
  await expect(held).toBeVisible();
  await page.goBack();
  // The browser goes forward to the page's entry again.
  await expect.poll(() => page.evaluate(() => history.state?.pages)).toBe(1);
  await expect(held).toBeVisible();
}

test("a Task's page opened again from the Journal over another's, while its Delete is on its way, is held, and closes once the answer is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, DELETE);
  await screen.openFromJournal(LOCK);
  await screen.openFromJournal(LAMP);
  await isHeld(screen, LAMP);
  call.letGo();
  await expect(screen.pages).toHaveCount(0);
  await screen.says(DELETE.says as string);
});

test("a Task's page held while its Drop is on its way, and opened again from the Journal once another's was closed, is held still, sends no second Drop, and closes once the answer is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const drops = sentTo(page, "drop_task");
  const call = await changeOnItsWay(screen, DROP);
  await isHeld(screen, LAMP);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await screen.openFromJournal(LAMP);
  await isHeld(screen, LAMP);
  call.letGo();
  await expect(screen.pages).toHaveCount(0);
  await screen.says(DROP.says as string);
  expect(drops).toHaveLength(1);
});

test("a Project's page opened again from a Run's fold once another's was closed, while its Finish is on its way, closes once the answer is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, FINISH);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await screen.openFromFold(LIGHTS);
  await expect(screen.back(LIGHTS)).toBeDisabled();
  call.letGo();
  await expect(screen.pages).toHaveCount(0);
  await screen.says(FINISH.says as string);
});

test("a Project's page opened again from a Run's fold, which finds the Project gone while its Delete is unanswered, says nothing of it and stays until the answer is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  let made!: () => void;
  const isMade = new Promise<void>((resolve) => {
    made = resolve;
  });
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  let deleteNow!: () => void;
  const deletes = new Promise<void>((resolve) => {
    deleteNow = resolve;
  });
  const call = await changeOnItsWay(screen, PROJECT_DELETE, async (route) => {
    await deletes;
    const response = await route.fetch();
    made();
    await answered;
    await route.fulfill({ response });
  });
  call.letGo();
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);

  // The link finds the Project here, and the page it opens reads it once it is gone.
  let reads = 0;
  await page.route(/\/tools\/get_project$/, async (route) => {
    reads += 1;
    if (reads > 1) {
      deleteNow();
      await isMade;
    }
    await route.continue();
  });
  const foundGone = page.waitForResponse(
    async (response) =>
      response.url().endsWith("/tools/get_project") && !(await response.json()).ok,
  );
  const fold = await openFold(page, testInfo, "2 tools used");
  await fold.getByRole("link", { name: LIGHTS, exact: true }).click();
  await (await foundGone).finished();
  await drawn(page);
  await expect(screen.pages).toHaveCount(1);
  await expect(screen.pages.getByRole("alert")).toHaveCount(0);
  await expect(screen.pages.getByRole("button", { name: /^Back to / })).toBeDisabled();
  answer();
  await expect(screen.pages).toHaveCount(0);
  await screen.says(PROJECT_DELETE.says as string);
});

for (const change of CHOICES) {
  test(`a Task's page opened again from the Journal while ${change.named} is on its way stays open once the answer is in, showing it`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const call = await changeOnItsWay(screen, change);
    await screen.openFromJournal(LAMP);
    await expect(screen.back(LAMP)).toBeDisabled();
    // The reads that would show it are held: what is shown is the answer's own.
    const reads = await holdAnswers(page, "get_task");
    call.letGo();
    await expect(screen.pageOf(LAMP).getByRole("button", { name: change.chosen })).toBeVisible();
    await reads.stop();
    await expect(screen.back(LAMP)).toBeEnabled();
    if (change.says) await screen.says(change.says);
    await expect(screen.pages).toHaveCount(1);
  });
}

test("a Task's page opened again from the Journal once another's was closed, while a Recurrence chosen for it is on its way, stays open once the answer is in, showing it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, RECURRENCE);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await screen.openFromJournal(LAMP);
  await expect(screen.back(LAMP)).toBeDisabled();
  // The reads that would show it are held: what is shown is the answer's own.
  const reads = await holdAnswers(page, "get_task");
  call.letGo();
  await expect(screen.pageOf(LAMP).getByRole("button", { name: RECURRENCE.chosen })).toBeVisible();
  await reads.stop();
  await expect(screen.back(LAMP)).toBeEnabled();
});

test("the page of the Project a Task was turned into takes the place of the Task's page opened again meanwhile from the Journal, and nothing is said", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, TURNED);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await screen.openFromJournal(LAMP);
  // The read that would show it is held: what is shown is the answer's own.
  const reads = await holdAnswers(page, "get_project");
  call.letGo();
  const made = screen.pageOf(LAMP);
  await expect(made.getByRole("list", { name: `Tasks in ${LAMP}` })).toBeVisible();
  await reads.stop();
  await screen.saysNothing();
  await settled(made);
});

for (const change of [DELETE, TURNED]) {
  test(`the answer to ${change.named} once another Task's page was opened and closed opens no page, moves no focus, and is said`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const { pages, row, back } = screen;
    const answer = await changeUnanswered(screen, change);
    await screen.openFromJournal(LOCK);
    await back(LOCK).click();
    await expect(pages).toHaveCount(0);
    // Opened from its own row, it gives that row the focus back.
    await screen.open(LOCK);
    await back(LOCK).click();
    await expect(pages).toHaveCount(0);
    await expect(row(LOCK)).toBeFocused();
    await answer.comes();
    await expect(row(LOCK)).toBeFocused();
    await expect(pages).toHaveCount(0);
  });
}

test("the answer to a Task's Delete once another Task's page was opened and closed leaves a third's open, its focus in it", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const answer = await changeUnanswered(screen, DELETE);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await screen.openFromJournal(GATE);
  const stillTyping = await typeInTitle(screen.pageOf(GATE), GATE);
  await answer.comes();
  await stillTyping();
  await expect(screen.pages).toHaveCount(1);
});

test("while a Task's Delete is on its way, another Task's page closes by its Back, Escape, the browser's Back and the Attention tab", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, DELETE);
  const lock = screen.pageOf(LOCK);
  for (const close of [
    () => screen.back(LOCK).click(),
    () => lock.getByRole("textbox").first().press("Escape"),
    () => page.goBack(),
    () => screen.pressTheTab(),
  ]) {
    await screen.openFromJournal(LOCK);
    await close();
    await expect(screen.pages).toHaveCount(0);
  }
  call.letGo();
  await screen.says(DELETE.says as string);
});

test("while a Task's Delete is on its way, another Task's page is dropped, deleted and turned into a Project as any is", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const { pageOf, pages, says } = screen;
  const call = await changeOnItsWay(screen, DELETE);
  await screen.openFromJournal(LOCK);
  await DROP.make(pageOf(LOCK));
  await expect(pages).toHaveCount(0);
  await says(`Dropped “${LOCK}”. Reopen`);
  await screen.openFromJournal(GATE);
  await DELETE.make(pageOf(GATE));
  await expect(pages).toHaveCount(0);
  await says(`“${GATE}” is in the Trash. Restore`);
  await screen.openFromJournal(DOOR);
  await TURNED.make(pageOf(DOOR));
  const made = pageOf(DOOR).getByRole("list", { name: `Tasks in ${DOOR}` });
  await expect(made).toBeVisible();
  call.letGo();
  await says(DELETE.says as string);
  await expect(made).toBeVisible();
  await settled(pageOf(DOOR));
});

test("while a Task's Delete is on its way, each choice of another Task's opens, and one chosen is sent and shown", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, DELETE);
  await screen.openFromJournal(LOCK);
  const lock = screen.pageOf(LOCK);
  for (const [line, title] of [
    [/^Recurrence /, "Recurrence"],
    [/^Delegated to /, "Delegated to"],
    [/^Waits on /, "Waits on"],
    [/^Project /, "Project"],
  ] as const) {
    await choice(lock, line);
    await expect(lock.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await lock.getByRole("button", { name: `Back to ${LOCK}`, exact: true }).click();
  }
  await choice(lock, /^Project /);
  await pick(lock, "Find a Project", SHED);
  const chosen = lock.getByRole("button", { name: /^Project Shed/ });
  await expect(chosen).toBeFocused();
  call.letGo();
  await screen.says(DELETE.says as string);
  await expect(chosen).toBeFocused();
});

for (const first of ["the first", "the second"]) {
  test(`changes made from two Tasks' pages, ${first} answered first, each close only their own Task's page`, async ({
    page,
  }, testInfo) => {
    const screen = await overAttention(page, testInfo);
    const { pageOf, pages, back, says } = screen;
    const deleted = await changeOnItsWay(screen, DELETE);
    await screen.openFromJournal(LOCK);
    const dropped = await holdCall(page, /\/tools\/drop_task$/);
    await DROP.make(pageOf(LOCK));
    await dropped.asked();
    const lockSaid = `Dropped “${LOCK}”. Reopen`;
    if (first === "the first") {
      deleted.letGo();
      await says(DELETE.says as string);
      await expect(back(LOCK)).toBeDisabled();
      dropped.letGo();
      await expect(pages).toHaveCount(0);
      await says(lockSaid);
    } else {
      dropped.letGo();
      await expect(pages).toHaveCount(0);
      await says(lockSaid);
      await screen.openFromJournal(LAMP);
      await expect(back(LAMP)).toBeDisabled();
      deleted.letGo();
      await expect(pages).toHaveCount(0);
      await says(DELETE.says as string);
    }
  });
}

test("while a Task's Delete is on its way, another Task's page whose Task is deleted elsewhere closes and says so, without waiting for the answer", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const call = await changeOnItsWay(screen, DELETE);
  await screen.openFromJournal(LOCK);
  await screen.elsewhere("delete_task", { id: screen.idOf(LOCK) });
  await expect(screen.pages).toHaveCount(0);
  await screen.says(`“${LOCK}” is in the Trash. Restore`);
  call.letGo();
  await screen.says(DELETE.says as string);
});

test("a Task's Drop refused once its page was opened again from the Journal, another's closed since, is said on that page, which has the focus from when it opened and is held no more", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const message = "Not dropped, for this journey.";
  const call = await changeOnItsWay(screen, DROP, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message } } }),
  );
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await screen.openFromJournal(LAMP);
  // Its Back turned off while it is held, the page itself has the focus.
  await expect(screen.pageOf(LAMP)).toBeFocused();
  call.letGo();
  await expect(screen.pageOf(LAMP).getByRole("alert")).toHaveText(message);
  await expect(screen.back(LAMP)).toBeEnabled();
  await expect(screen.pageOf(LAMP)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(screen.pages).toHaveCount(0);
});

test("a finish refused from a row while a Recurrence chosen before it is on its way stays said, with Try again, once that answer is in", async ({
  page,
}, testInfo) => {
  const screen = await overAttention(page, testInfo);
  const message = "Not finished, for this journey.";
  const answer = await changeUnanswered(screen, RECURRENCE);
  await screen.openFromJournal(LOCK);
  await screen.back(LOCK).click();
  await expect(screen.pages).toHaveCount(0);
  await routeOnce(page, /\/tools\/finish_task$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message } } }),
  );
  await screen.attention.getByRole("checkbox", { name: GATE, exact: true }).click();
  await screen.says(`${message} Try again`);
  await answer.comes();
  await screen.says(`${message} Try again`);
});
