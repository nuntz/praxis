import type { Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  closeSettings,
  contextOfOwn,
  drawn,
  enterSearch,
  entryAction,
  expect,
  holdLiveChanges,
  holdNext,
  installedApp,
  onPhone,
  openEntryPage,
  openJournal,
  openSettings,
  opensPage,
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

/** The same, with the Entry's page opened over the Journal by its Edit, over a draft if given. */
async function pageOpenBesideAProject(page: Page, testInfo: TestInfo, named: string, draft = "") {
  const beside = await journalBesideAProject(page, testInfo, named);
  if (draft !== "") await beside.composer.fill(draft);
  const entryPage = await openEntryPage(page, beside.entry.row, testInfo);
  return {
    ...beside,
    ...entryPage,
    /** Change the words, so leaving the page would lose something. */
    async type() {
      await entryPage.field.press("End");
      await entryPage.field.pressSequentially(" by the wall");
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

test("with words not saved, “Write its next Task” asks first: Keep editing and Escape keep the page and aim nothing, and Discard them goes on to the aimed composer", async ({
  page,
}, testInfo) => {
  const { entry, opened, field, composer, aimed, nextTask, writeNextTask, ...beside } =
    await pageOpenBesideAProject(page, testInfo, "Aim asks");
  const typed = await beside.type();

  for (const stay of [() => beside.keep.click(), () => page.keyboard.press("Escape")]) {
    await writeNextTask();
    await expect(beside.asked).toHaveAccessibleName("Your changes are not saved");
    await expect(beside.keep).toBeFocused();
    await stay();
    await expect(beside.asked).toHaveCount(0);
    await drawn(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(typed);
    await expect(aimed).toHaveCount(0);
    await showTab(page, testInfo, "Attention");
    await expect(nextTask).toBeEnabled();
  }

  await writeNextTask();
  await expect(beside.keep).toBeFocused();
  await expect(aimed).toHaveCount(0);
  await beside.discard.click();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(aimed).toBeVisible();
  await expect(entry.row.getByTestId("words")).toHaveText(entry.words);
});

test("with words not saved, Save answers the question of “Write its next Task”: the words are saved, and the composer is aimed and has the caret", async ({
  page,
}, testInfo) => {
  const { entry, opened, composer, aimed, writeNextTask, save, keep, type } =
    await pageOpenBesideAProject(page, testInfo, "Aim saves");
  const typed = await type();
  await writeNextTask();
  await expect(keep).toBeFocused();
  await save.click();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(aimed).toBeVisible();
  await expect(entry.row.getByTestId("words")).toHaveText(typed);
});

test("a Save refused with a next Task waiting keeps the page, its words and the question, and Discard them goes on to the aimed composer", async ({
  page,
}, testInfo) => {
  const { id, entry, opened, field, composer, aimed, writeNextTask, changes, ...beside } =
    await pageOpenBesideAProject(page, testInfo, "Aim refused");
  const typed = await beside.type();
  await writeNextTask();
  await expect(beside.keep).toBeFocused();
  // Changed elsewhere, unheard here, so the Save is sent and refused.
  changes.hold();
  await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    words: `${entry.words} today`,
    version: entry.version,
  });
  await beside.save.click();
  await expect(opened.getByRole("alert")).toContainText("This Entry was changed elsewhere");
  await expect(beside.asked).toBeVisible();
  await expect(field).toHaveValue(typed);
  await expect(aimed).toHaveCount(0);
  await beside.discard.click();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(aimed).toBeVisible();
  changes.release();
});

test("a page closed for a next Task while the Journal is hidden aims the composer at once, which has the caret once the Journal is shown", async ({
  page,
}, testInfo) => {
  const { opened, composer, aimed, writeNextTask, save, keep, type } = await pageOpenBesideAProject(
    page,
    testInfo,
    "Aim hidden",
  );
  await type();
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await save.click();
  await saving.served();
  await writeNextTask();
  await expect(keep).toBeFocused();
  await openSettings(page, "Trash");
  await expect(keep).toBeHidden();
  await saving.release();
  await expect(page.locator(".entry-page")).toHaveCount(0);
  await expect(aimed).toHaveCount(1);
  await closeSettings(page);
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(aimed).toBeVisible();
});

test("a link followed while a next Task's question is up takes its place: Discard them goes on to the link, and the composer is not aimed", async ({
  page,
}, testInfo) => {
  const { entry, attention, opened, aimed, writeNextTask, keep, discard, type } =
    await pageOpenBesideAProject(page, testInfo, "Aim then link");
  await type();
  await writeNextTask();
  await expect(keep).toBeFocused();
  await showTab(page, testInfo, "Attention");
  await attention.getByRole("button", { name: "Back to Attention" }).click();
  await attention.getByRole("button", { name: opensPage(entry.title) }).click();
  await attention
    .getByRole("dialog", { name: entry.title })
    .getByRole("link", { name: "From its Entry" })
    .click();
  await expect(keep).toBeFocused();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await expect(entry.row).toBeFocused();
  await drawn(page);
  await expect(entry.row).toBeFocused();
  await expect(aimed).toHaveCount(0);
});

test("r, from outside an Entry's page and from its Back, and the skip link close the page and give the composer the caret, and r held types nothing there", async ({
  page,
}, testInfo) => {
  const { entry, opened, field, back, composer } = await pageOpenBesideAProject(
    page,
    testInfo,
    "Key closes",
  );
  const gear = page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });
  const skip = page.getByRole("link", { name: "Skip to the Journal's composer" });
  const ways = [
    { from: gear, key: "r" },
    { from: back, key: "r" },
    { from: skip, key: "Enter" },
  ];
  for (const { from, key } of ways) {
    if ((await opened.count()) === 0) {
      await (await entryAction(entry.row, "Edit", testInfo)).click();
      await expect(field).toBeFocused();
    }
    await from.focus();
    // Pressed once, then twice again as its repeats while it is held.
    await page.keyboard.down(key);
    if (key === "r") {
      await page.keyboard.down(key);
      await page.keyboard.down(key);
    }
    await page.keyboard.up(key);
    await expect(opened).toHaveCount(0);
    await expect(composer).toBeFocused();
    await drawn(page);
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue("");
  }
});

test("r with words not saved asks first, held too, and Discard them gives the composer the caret", async ({
  page,
}, testInfo) => {
  const { opened, field, back, composer, asked, keep, discard, type } =
    await pageOpenBesideAProject(page, testInfo, "Key asks");
  const typed = await type();
  await back.focus();
  await page.keyboard.down("r");
  await page.keyboard.down("r");
  await expect(asked).toHaveAccessibleName("Your changes are not saved");
  await expect(keep).toBeFocused();
  await page.keyboard.down("r");
  await page.keyboard.up("r");
  await expect(keep).toBeFocused();
  await expect(field).toHaveValue(typed);
  await discard.click();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("");
});

test("Enter held on the skip link, or on “Write its next Task”, asks about words not saved, and its repeats never answer the question", async ({
  page,
}, testInfo) => {
  const { attention, opened, field, asked, keep, nextTask, type } = await pageOpenBesideAProject(
    page,
    testInfo,
    "Enter held",
  );
  const typed = await type();
  const skip = page.getByRole("link", { name: "Skip to the Journal's composer" });
  for (const from of [skip, nextTask]) {
    if (from === nextTask) {
      await showTab(page, testInfo, "Attention");
      await attention.getByRole("button", { name: opensPage("Roof") }).click();
    }
    await from.focus();
    await page.keyboard.down("Enter");
    await expect(keep).toBeFocused();
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await drawn(page);
    await expect(asked).toBeVisible();
    await expect(keep).toBeFocused();
    await expect(field).toHaveValue(typed);
    // Pressed afresh, it answers.
    await page.keyboard.press("Enter");
    await expect(asked).toHaveCount(0);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(typed);
  }
  await expect(opened).toBeVisible();
});

test("a share into the window open with an Entry's words not saved is in the composer at once, after the draft there, whichever answer is given: Keep editing and Escape leave the focus on the page, and Discard them gives the caret after it", async ({
  page,
}, testInfo) => {
  const { tag, entry, opened, field, composer, asked, keep, discard, launch, type } =
    await pageOpenBesideAProject(page, testInfo, "Share asks", "A draft");
  const typed = await type();

  let held = "A draft";
  for (const [shared, stay] of [
    [`First ${tag}`, () => keep.click()],
    [`Second ${tag}`, () => page.keyboard.press("Escape")],
  ] as const) {
    await launch(`/new-entry?text=${encodeURIComponent(shared)}`);
    await expect(asked).toHaveAccessibleName("Your changes are not saved");
    await expect(keep).toBeFocused();
    held += `\n${shared}`;
    await expect(composer).toHaveValue(held);
    await stay();
    await expect(asked).toHaveCount(0);
    await drawn(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(typed);
    await expect(composer).toHaveValue(held);
  }

  await launch(`/new-entry?text=${encodeURIComponent(`Third ${tag}`)}`);
  await expect(keep).toBeFocused();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await page.keyboard.type(", and more");
  await expect(composer).toHaveValue(`${held}\nThird ${tag}, and more`);
  await expect(entry.row.getByTestId("words")).toHaveText(entry.words);
});

test("with a share waiting on the question, Save keeps the Entry's words and the shared ones, and gives the composer the caret after them", async ({
  page,
}, testInfo) => {
  const { tag, entry, opened, composer, save, keep, launch, type } = await pageOpenBesideAProject(
    page,
    testInfo,
    "Share saves",
    "A draft",
  );
  const typed = await type();
  await launch(`/new-entry?text=${tag}`);
  await expect(keep).toBeFocused();
  await save.click();
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await page.keyboard.type(", and more");
  await expect(composer).toHaveValue(`A draft\n${tag}, and more`);
  await expect(entry.row.getByTestId("words")).toHaveText(typed);
});

test("the shortcut into the window open closes an Entry's page with nothing unsaved, and the composer has the caret", async ({
  page,
}, testInfo) => {
  const { opened, composer, launch } = await pageOpenBesideAProject(page, testInfo, "Shortcut");
  await showTab(page, testInfo, "Attention");
  await launch("/new-entry");
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await drawn(page);
  await expect(composer).toBeFocused();
  await expect(composer).toBeInViewport();
});

test("on a desktop, / closes an Entry's page and gives the search's field the caret, held too, and with words not saved it asks first", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "`/` does nothing on a phone.");
  const { entry, journal, opened, field, back, keep, discard, type } = await pageOpenBesideAProject(
    page,
    testInfo,
    "Slash closes",
  );
  const search = journal.locator("#journal-search-words");
  await back.focus();
  await page.keyboard.down("/");
  await page.keyboard.down("/");
  await page.keyboard.up("/");
  await expect(opened).toHaveCount(0);
  await expect(search).toBeFocused();
  await drawn(page);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");

  await (await entryAction(entry.row, "Edit", testInfo)).click();
  await expect(field).toBeFocused();
  await type();
  await back.focus();
  await page.keyboard.press("/");
  await expect(keep).toBeFocused();
  await expect(opened).toBeVisible();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
});

test("on a phone, and on a desktop with no network, / leaves an Entry's page open", async ({
  page,
}, testInfo) => {
  const { journal, opened, back } = await pageOpenBesideAProject(page, testInfo, "Slash stays");
  if (!onPhone(testInfo)) {
    await page.context().setOffline(true);
    await expect(journal.locator("#journal-search-words")).toBeDisabled();
  }
  await back.focus();
  await page.keyboard.press("/");
  await drawn(page);
  await expect(opened).toBeVisible();
  await expect(back).toBeFocused();
  await page.context().setOffline(false);
});

/** The search asked for the Entry's words, and the Entry found opened, which suspends it. */
async function suspendedSearch(page: Page, testInfo: TestInfo, named: string) {
  const beside = await journalBesideAProject(page, testInfo, named);
  const { entry, journal } = beside;
  const search = await enterSearch(page);
  await search.fill(entry.words);
  const hit = journal
    .getByRole("region", { name: "Found", includeHidden: true })
    .getByRole("link", { name: entry.words });
  await hit.click();
  await expect(entry.row).toBeFocused();
  return { ...beside, search, hit };
}

test("on a desktop, over a suspended search, Escape in an Entry's page closes only the page, and / closes it and brings the search back", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "`/` does nothing on a phone.");
  const { entry, search, hit } = await suspendedSearch(page, testInfo, "Slash suspended");
  const { opened, back } = await openEntryPage(page, entry.row, testInfo);
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await drawn(page);
  await expect(entry.row).toBeVisible();
  await expect(hit).toBeHidden();
  await expect(search).toHaveValue(entry.words);

  await (await entryAction(entry.row, "Edit", testInfo)).click();
  await back.focus();
  await page.keyboard.press("/");
  await expect(opened).toHaveCount(0);
  await expect(hit).toBeVisible();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue(entry.words);
});

test("with a search suspended, r closes an Entry's page and gives the composer the caret, and the search can still be brought back", async ({
  page,
}, testInfo) => {
  const { entry, composer, search, hit } = await suspendedSearch(page, testInfo, "Key suspended");
  const { opened, back } = await openEntryPage(page, entry.row, testInfo);
  await back.focus();
  await page.keyboard.press("r");
  await expect(opened).toHaveCount(0);
  await expect(composer).toBeFocused();
  await expect(hit).toBeHidden();
  await page.goBack();
  await expect(hit).toBeVisible();
  await expect(hit).toBeFocused();
  await expect(search).toHaveValue(entry.words);
});

test("a caret that waits for the Journal to be shown is dropped by a suspended search the browser's history brings back with it", async ({
  page,
}, testInfo) => {
  const { entry, search, hit } = await suspendedSearch(page, testInfo, "Key and history");
  const { field, back, save, keep } = await openEntryPage(page, entry.row, testInfo);
  await field.press("End");
  await field.pressSequentially(" by the wall");
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await save.click();
  await saving.served();
  await back.focus();
  await page.keyboard.press("r");
  await expect(keep).toBeFocused();
  await openSettings(page, "Trash");
  await saving.release();
  await expect(page.locator(".entry-page")).toHaveCount(0);

  // As the browser's own list of entries goes, past Settings and the search's in one move.
  await page.evaluate(() => history.go(-(history.state.settingsDepth + 1)));
  await expect(hit).toBeVisible();
  // Two frames drawn: the column is heard shown again, and a caret still waiting would be given.
  await drawn(page);
  await drawn(page);
  await expect(hit).toBeFocused();
  await expect(search).toHaveValue(entry.words);
});

test("on a phone, a caret that waits for the Journal's tab is dropped by a suspended search brought back behind another tab", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone hides the Journal behind another tab.");
  const { entry, attention, search, hit, writeNextTask } = await suspendedSearch(
    page,
    testInfo,
    "Aim and history",
  );
  const { field, save, keep } = await openEntryPage(page, entry.row, testInfo);
  await field.press("End");
  await field.pressSequentially(" by the wall");
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await save.click();
  await saving.served();
  await writeNextTask();
  await expect(keep).toBeFocused();
  await showTab(page, testInfo, "Attention");
  await saving.release();
  await expect(page.locator(".entry-page")).toHaveCount(0);

  // Back out of the Project's page, then back to the search, its column still hidden.
  await page.goBack();
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".journal-search")).toHaveClass(/shown/);
  await showTab(page, testInfo, "Journal");
  await expect(hit).toBeVisible();
  // Two frames drawn: the column is heard shown again, and a caret still waiting would be given.
  await drawn(page);
  await drawn(page);
  await expect(hit).toBeVisible();
  await expect(search).toHaveValue(entry.words);
});

test("on a desktop, r leaves a search that shows what it found, the composer below it, as it is", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's search is a screen of its own, which r ends.");
  const { entry, journal, composer } = await journalBesideAProject(page, testInfo, "Key and hits");
  const search = await enterSearch(page);
  await search.fill(entry.words);
  const hit = journal
    .getByRole("region", { name: "Found" })
    .getByRole("link", { name: entry.words });
  await hit.focus();
  await page.keyboard.press("r");
  await expect(composer).toBeFocused();
  await drawn(page);
  await expect(hit).toBeVisible();
  await expect(search).toHaveValue(entry.words);
});

test("on a phone, each way to the composer ends a search shown on its own screen and gives the composer the caret, with the aim or the shared words", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's search is a screen of its own.");
  const { tag, entry, journal, composer, aimed, writeNextTask, launch } =
    await journalBesideAProject(page, testInfo, "Search ends");
  const toSearch = journal.getByRole("button", { name: "Open the search", exact: true });
  const skip = page.getByRole("link", { name: "Skip to the Journal's composer" });
  const ways = [
    {
      async go() {
        await journal.getByRole("button", { name: "Back to the Journal", exact: true }).focus();
        await page.keyboard.press("r");
      },
      holds: "",
    },
    {
      // The search's screen has no top bar, and no skip link in it.
      async go() {
        await showTab(page, testInfo, "Attention");
        await skip.focus();
        await page.keyboard.press("Enter");
      },
      holds: "",
    },
    { go: () => launch("/new-entry"), holds: "" },
    { go: () => launch(`/new-entry?text=${tag}`), holds: tag },
    { go: writeNextTask, holds: tag },
  ];
  for (const { go, holds } of ways) {
    const search = await enterSearch(page);
    await search.fill(entry.words);
    await expect(journal.getByTestId("search-hit").first()).toBeVisible();
    await expect(composer).toBeHidden();
    await go();
    await expect(composer).toBeFocused();
    await expect(composer).toBeInViewport();
    await expect(composer).toHaveValue(holds);
    await expect(toSearch).toBeVisible();
    await expect(search).toHaveValue("");
  }
  await expect(aimed).toBeVisible();
});
