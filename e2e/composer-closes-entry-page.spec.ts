import type { Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  entryAction,
  expect,
  holdLiveChanges,
  installedApp,
  openJournal,
  opensPage,
  settled,
  showTab,
  test,
} from "./fixtures.ts";

// The ways to the Journal's composer from elsewhere, a Project's next Task, a share or the
// shortcut, `r` and the skip link, and `/` to the search, close an Entry's page open over the
// Journal as a link does, asking first when something is at stake, and end a phone's search screen,
// then give the caret (sections 8.3, 8.4, 8.9 and 8.11). Each journey has a Context of its own.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/**
 * The screen opened on a Context of the journey's own, holding an Entry with a Task and a Project
 * with no Task, whose page in Attention offers its next Task.
 */
async function journalBesideAProject(page: Page, testInfo: TestInfo, named: string) {
  const { id } = await contextOfOwn(page, testInfo, named);
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Buy the nails ${tag}`;
  const words = `Mend the fence ${tag}`;
  const { record } = await callContextTool(page, id, "record_entry", { words, tasks: [{ title }] });
  await callContextTool(page, id, "create_project", { name: "Roof" });
  const changes = await holdLiveChanges(page);
  const launch = await installedApp(page);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  // By its id, since it is under an Entry's page, or a phone's search, for some of a journey.
  const composer = page.locator("#new-entry");
  const row = journal.locator(`[id="entry-${record.id}"]`);
  await expect(row).toBeVisible();

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const roof = attention.getByRole("dialog", { name: "Roof" });
  const nextTask = roof.getByRole("button", { name: /^Write its next Task/ });
  /** Press “Write its next Task” on the Project's page, opened from its row unless it is open. */
  async function writeNextTask() {
    await showTab(page, testInfo, "Attention");
    if (!(await roof.isVisible())) {
      await attention.getByRole("button", { name: opensPage("Roof") }).click();
    }
    await nextTask.click();
  }
  return {
    id,
    tag,
    entry: { row, id: record.id, version: record.version, words, title },
    journal,
    attention,
    composer,
    aimed: page.getByText("Next Task for Roof"),
    nextTask,
    writeNextTask,
    launch,
    changes,
  };
}

/** The same, with the Entry's page opened over the Journal by its Edit. */
async function pageOpenBesideAProject(page: Page, testInfo: TestInfo, named: string) {
  const beside = await journalBesideAProject(page, testInfo, named);
  await (await entryAction(beside.entry.row, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(field).toBeFocused();
  await settled(opened);
  const asked = opened.getByRole("alertdialog");
  return {
    ...beside,
    opened,
    field,
    back: opened.getByRole("button", { name: "Back to the Journal" }),
    save: opened.getByRole("button", { name: "Save", exact: true }),
    asked,
    keep: asked.getByRole("button", { name: "Keep editing", exact: true }),
    discard: asked.getByRole("button", { name: "Discard them", exact: true }),
    /** Change the words, so leaving the page would lose something. */
    async type() {
      await field.press("End");
      await field.pressSequentially(" by the wall");
      return `${beside.entry.words} by the wall`;
    },
  };
}

test("“Write its next Task” closes an Entry's page with nothing unsaved, and the composer is aimed and has the caret", async ({
  page,
}, testInfo) => {
  const { opened, composer, aimed, writeNextTask } = await pageOpenBesideAProject(
    page,
    testInfo,
    "Aim closes",
  );
  await writeNextTask();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(aimed).toBeVisible();
  await drawn(page);
  await expect(composer).toBeFocused();
  await expect(composer).toBeInViewport();
});
