import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  answeredWith,
  callContextTool,
  contextWith,
  expect,
  holdAnswers,
  holdCall,
  onPhone,
  openFold,
  openJournal,
  opensPage,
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
/** Two more records, whose pages are opened meanwhile. */
const LOCK = "Oil the lock";
const GATE = "Paint the gate";
const SHED = "Shed";
const ANA = "Ana Lima";

type Screen = Awaited<ReturnType<typeof overAttention>>;

/**
 * A Context of the journey's own, the screen opened on it: three Loose Tasks, the first due years
 * ahead so a Recurrence can be given, a Project with one Task in it and one with none, and a Person.
 */
async function overAttention(page: Page, testInfo: TestInfo) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, BULB, LOCK, GATE], {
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

/** Put the caret in the title or name of the page shown: what it answers with holds it. */
async function inTitle(shown: Locator) {
  const title = shown.getByRole("textbox").first();
  await title.focus();
  return title;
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

/** The changes that end with the record gone from Attention, which close its pages. */
const ENDS: Changed[] = [
  {
    named: "a Task's Delete",
    of: LAMP,
    tool: "delete_task",
    make: (from) => from.getByRole("button", { name: /^Delete/ }).click(),
    says: `“${LAMP}” is in the Trash. Restore`,
  },
  {
    named: "a Task's Drop",
    of: LAMP,
    tool: "drop_task",
    make: (from) => from.getByRole("button", { name: /^Drop/ }).click(),
    says: `Dropped “${LAMP}”. Reopen`,
  },
  {
    named: "a Project's Finish",
    of: LIGHTS,
    tool: "finish_project",
    make: (from) => from.getByRole("button", { name: /^Finish/ }).click(),
    says: `Finished ${LIGHTS}. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen`,
  },
  {
    named: "a Project's Drop",
    of: LIGHTS,
    tool: "drop_project",
    make: (from) => from.getByRole("button", { name: /^Drop/ }).click(),
    says: `Dropped ${LIGHTS}. Its 1 open Task was dropped, and stays dropped if it is reopened. Reopen`,
  },
  {
    named: "a Project's Delete",
    of: LIGHTS,
    tool: "delete_project",
    make: (from) => from.getByRole("button", { name: /^Delete/ }).click(),
    says: `${LIGHTS} is in the Trash. Its Tasks stay, in no Project. Restore`,
  },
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
    /** Let the answer in, and wait until the screen has read Attention for it. */
    async comes() {
      const read = screen.page.waitForRequest(/\/tools\/view_attention$/);
      await answer.stop();
      await read;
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
    const title = await inTitle(screen.pageOf(LOCK));
    await answer.comes();
    if (!change.says) await screen.saysNothing();
    await expect(title).toBeFocused();
    await expect(screen.pages).toHaveCount(1);
    await expect(title).toHaveValue(LOCK);
  });
}
