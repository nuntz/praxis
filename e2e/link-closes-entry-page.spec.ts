import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  closeSettings,
  contextOfOwn,
  drawn,
  entryAction,
  expect,
  holdLiveChanges,
  holdNext,
  onPhone,
  openJournal,
  openSettings,
  opensPage,
  routeOnce,
  settled,
  showTab,
  test,
} from "./fixtures.ts";

// A link followed from elsewhere into the Journal closes an Entry's page open there as its Back
// does, asking first when something is at stake, then goes on to what it leads to, which takes the
// focus (section 8.4). Each journey has a Context of its own.

/**
 * A Context of the journey's own holding two Entries, the first with a Task: the page of the one
 * `over` names opened by Edit, and the Task's page in Attention, whose “From its Entry” leads to
 * the first.
 */
async function pageOpenBesideALink(
  page: Page,
  testInfo: TestInfo,
  named: string,
  over: "another Entry" | "its own Entry" = "another Entry",
) {
  const { id } = await contextOfOwn(page, testInfo, named);
  const tag = crypto.randomUUID().slice(0, 8);
  const title = `Buy the compost ${tag}`;
  const origin = await callContextTool(page, id, "record_entry", {
    words: `Plant the bulbs ${tag}`,
    tasks: [{ title }],
  });
  const words = `Mend the fence ${tag}`;
  const other = await callContextTool(page, id, "record_entry", { words });
  const changes = await holdLiveChanges(page);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${origin.record.id}"]`);
  const another = journal.locator(`[id="entry-${other.record.id}"]`);
  const covered = over === "another Entry" ? another : entry;
  await (await entryAction(covered, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(field).toBeFocused();
  await settled(opened);

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  /** Follow “From its Entry” on the Task's page, opened from its row the first time. */
  async function followLink() {
    await showTab(page, testInfo, "Attention");
    const link = attention
      .getByRole("dialog", { name: title })
      .getByRole("link", { name: "From its Entry" });
    if (!(await link.isVisible())) {
      await attention.getByRole("button", { name: opensPage(title) }).click();
    }
    await link.click();
  }
  const asked = opened.getByRole("alertdialog");
  return {
    id,
    originId: origin.record.id,
    entry,
    another: { row: another, id: other.record.id, version: other.record.version, words },
    opened,
    field,
    task: opened.getByRole("textbox", { name: "New Task for this Entry" }),
    save: opened.getByRole("button", { name: "Save", exact: true }),
    asked,
    keep: asked.getByRole("button", { name: "Keep editing", exact: true }),
    discard: asked.getByRole("button", { name: "Discard them", exact: true }),
    followLink,
    changes,
  };
}

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/** The page is closed, and the Entry the link leads to is in view with the focus, and keeps it. */
async function wentOnTo(page: Page, opened: Locator, entry: Locator) {
  await expect(opened).toHaveCount(0);
  await expect(entry).toBeFocused();
  await drawn(page);
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
}

test("“From its Entry” closes another Entry's page with nothing unsaved, and the Entry is in view with the focus", async ({
  page,
}, testInfo) => {
  const { entry, opened, followLink } = await pageOpenBesideALink(page, testInfo, "Link closes");
  await followLink();
  await wentOnTo(page, opened, entry);
});

test("“From its Entry” of the Entry whose own page is open closes the page, and the Entry has the focus", async ({
  page,
}, testInfo) => {
  const { entry, opened, followLink } = await pageOpenBesideALink(
    page,
    testInfo,
    "Link to its own",
    "its own Entry",
  );
  await followLink();
  await wentOnTo(page, opened, entry);
});

test("with words not saved, a link into the Journal asks first: Keep editing and Escape keep the page and drop the link, and Discard them goes on to the Entry", async ({
  page,
}, testInfo) => {
  const { entry, another, opened, field, asked, keep, discard, followLink } =
    await pageOpenBesideALink(page, testInfo, "Link asks");
  await field.press("End");
  await field.pressSequentially(" by the wall");

  for (const stay of [() => keep.click(), () => page.keyboard.press("Escape")]) {
    await followLink();
    // On a phone the Journal's tab is shown, or Keep editing could not take the focus.
    await expect(asked).toHaveAccessibleName("Your changes are not saved");
    await expect(keep).toBeFocused();
    await stay();
    await expect(asked).toHaveCount(0);
    await drawn(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(`${another.words} by the wall`);
  }

  // The link dropped is not gone on to later: Back, answered by Discard them, is Back alone.
  await opened.getByRole("button", { name: "Back to the Journal" }).click();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await expect(another.row.locator(":focus")).toHaveCount(1);
  await drawn(page);
  await expect(another.row.locator(":focus")).toHaveCount(1);

  await (await entryAction(another.row, "Edit", testInfo)).click();
  await field.press("End");
  await field.pressSequentially(" at last");
  await followLink();
  await expect(keep).toBeFocused();
  // Followed again with the question up, it asks still: only an answer discards the words.
  await followLink();
  await expect(keep).toBeFocused();
  await discard.click();
  await wentOnTo(page, opened, entry);
  await expect(another.row.getByTestId("words")).toHaveText(another.words);
});

test("with words not saved, Save answers a link's question: the words are saved, and the link goes on to the Entry", async ({
  page,
}, testInfo) => {
  const { entry, another, opened, field, save, keep, followLink } = await pageOpenBesideALink(
    page,
    testInfo,
    "Link saves",
  );
  await field.press("End");
  await field.pressSequentially(" by the wall");
  await followLink();
  await expect(keep).toBeFocused();
  await save.click();
  await wentOnTo(page, opened, entry);
  await expect(another.row.getByTestId("words")).toHaveText(`${another.words} by the wall`);
});

test("a Task typed and not added is asked about before a link goes on, after a Save of the words too, and once added the link goes on", async ({
  page,
}, testInfo) => {
  const { entry, another, opened, field, task, save, asked, keep, followLink } =
    await pageOpenBesideALink(page, testInfo, "Link and Task");
  await field.press("End");
  await field.pressSequentially(" by the wall");
  await task.fill("Buy the nails");
  await followLink();
  await expect(asked).toHaveAccessibleName(
    "Your changes are not saved and your new Task is not added",
  );
  await save.click();
  await expect(asked).toHaveAccessibleName("Your new Task is not added");
  await expect(keep).toBeFocused();
  await opened.getByRole("button", { name: "Add", exact: true }).click();
  await wentOnTo(page, opened, entry);
  await expect(another.row.getByRole("checkbox", { name: "Buy the nails" })).toBeVisible();
  await expect(another.row.getByTestId("words")).toHaveText(`${another.words} by the wall`);
});

test("with a link's question up, an edit that puts the words back drops the link and keeps the page, and Back asks for itself before it discards", async ({
  page,
}, testInfo) => {
  const { another, opened, field, keep, asked, discard, followLink } = await pageOpenBesideALink(
    page,
    testInfo,
    "Link and edits",
  );
  await field.press("End");
  await field.pressSequentially("x");
  await followLink();
  await expect(keep).toBeFocused();
  await field.press("End");
  await field.press("Backspace");
  await expect(asked).toHaveCount(0);
  await drawn(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(another.words);

  // One press of Back discards nothing: it asks, in the link's place.
  await field.pressSequentially(" by the wall");
  await followLink();
  await expect(keep).toBeFocused();
  await opened.getByRole("button", { name: "Back to the Journal" }).click();
  await expect(keep).toBeFocused();
  await expect(field).toHaveValue(`${another.words} by the wall`);
  await discard.click();
  await expect(opened).toHaveCount(0);
  await drawn(page);
  await expect(another.row.locator(":focus")).toHaveCount(1);
});

test("a link followed while a Save is out goes on once the words are saved", async ({
  page,
}, testInfo) => {
  const { entry, another, opened, field, save, keep, followLink } = await pageOpenBesideALink(
    page,
    testInfo,
    "Link mid-save",
  );
  await field.press("End");
  await field.pressSequentially(" by the wall");
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await save.click();
  await saving.served();
  await followLink();
  await expect(keep).toBeFocused();
  await saving.release();
  await wentOnTo(page, opened, entry);
  await expect(another.row.getByTestId("words")).toHaveText(`${another.words} by the wall`);
});

/**
 * A Save out and a link followed over its page, the Journal then left by `leave` before the words
 * are saved, so the page closes for the link under a column not shown.
 */
async function closedWhileHidden(
  page: Page,
  testInfo: TestInfo,
  named: string,
  leave: () => Promise<unknown>,
) {
  const over = await pageOpenBesideALink(page, testInfo, named);
  await over.field.press("End");
  await over.field.pressSequentially(" by the wall");
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await over.save.click();
  await saving.served();
  await over.followLink();
  await expect(over.keep).toBeFocused();
  await leave();
  await expect(over.keep).toBeHidden();
  await saving.release();
  await expect(page.locator(".entry-page")).toHaveCount(0);
  await drawn(page);
  return over;
}

test("a page closed for a link while Settings hides the Journal goes on to the Entry once the Journal is shown again", async ({
  page,
}, testInfo) => {
  const { entry, opened } = await closedWhileHidden(page, testInfo, "Link under Settings", () =>
    openSettings(page, "Trash"),
  );
  await closeSettings(page);
  await wentOnTo(page, opened, entry);
});

test("on a phone, a page closed for a link under another tab leaves that tab shown, and goes on once the Journal's is", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone hides the Journal behind another tab.");
  const { entry, opened } = await closedWhileHidden(page, testInfo, "Link under a tab", () =>
    showTab(page, testInfo, "Agent"),
  );
  await expect(page.getByRole("region", { name: "Conversation" })).toBeVisible();
  await openJournal(page, testInfo);
  await wentOnTo(page, opened, entry);
});

test("on a phone, a link that waits for the Journal to be shown never takes the caret from its composer, reached by its key", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone hides the Journal behind another tab.");
  await closedWhileHidden(page, testInfo, "Link and composer", () =>
    showTab(page, testInfo, "Agent"),
  );
  const composer = page.getByRole("textbox", { name: /^Record an Entry in / });
  await page.keyboard.press("r");
  await expect(composer).toBeFocused();
  // Two frames drawn: the column is heard shown again, and a link gone on to would have the focus.
  await drawn(page);
  await drawn(page);
  await expect(composer).toBeFocused();
});

test("a Save answered after its page was discarded for a link leaves the page opened since, and its words", async ({
  page,
}, testInfo) => {
  const { entry, another, opened, field, save, keep, discard, followLink } =
    await pageOpenBesideALink(page, testInfo, "Late save");
  await field.press("End");
  await field.pressSequentially(" by the wall");
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await save.click();
  await saving.served();
  await followLink();
  await expect(keep).toBeFocused();
  await discard.click();
  await wentOnTo(page, opened, entry);

  await (await entryAction(entry, "Edit", testInfo)).click();
  await expect(field).toBeFocused();
  await field.press("End");
  await field.pressSequentially(" in rows");
  const typed = await field.inputValue();
  await saving.release();
  await drawn(page);
  await expect(another.row.getByTestId("words")).toHaveText(`${another.words} by the wall`);
  await expect(field).toHaveValue(typed);
  await expect(field).toBeFocused();
});

test("a Save not reached, then one refused, keeps the page, its words, the question and the link, and Discard them goes on to the Entry", async ({
  page,
}, testInfo) => {
  const { id, entry, another, opened, field, save, asked, discard, followLink, changes } =
    await pageOpenBesideALink(page, testInfo, "Link refused");
  await field.press("End");
  await field.pressSequentially(" by the wall");
  const typed = `${another.words} by the wall`;
  await followLink();
  await expect(asked).toBeVisible();

  await routeOnce(page, /\/tools\/edit_entry$/, (route) => route.abort());
  await save.click();
  await expect(opened.getByRole("alert")).toContainText("Praxis could not be reached");
  await expect(asked).toBeVisible();
  await expect(field).toHaveValue(typed);

  // Changed elsewhere, unheard here, so the Save is sent and refused.
  changes.hold();
  await callContextTool(page, id, "edit_entry", {
    id: another.id,
    words: `${another.words} today`,
    version: another.version,
  });
  await save.click();
  await expect(opened.getByRole("alert")).toContainText("This Entry was changed elsewhere");
  await expect(asked).toBeVisible();
  await expect(field).toHaveValue(typed);
  await expect(save).toBeDisabled();

  await discard.click();
  await wentOnTo(page, opened, entry);
  changes.release();
  await expect(another.row.getByTestId("words")).toHaveText(`${another.words} today`);
});

test("a link to an Entry deleted since closes the page all the same, and the focus is not lost", async ({
  page,
}, testInfo) => {
  const { id, originId, entry, another, opened, field, keep, discard, followLink } =
    await pageOpenBesideALink(page, testInfo, "Link to none");
  await field.press("End");
  await field.pressSequentially(" by the wall");
  await followLink();
  await expect(keep).toBeFocused();
  await callContextTool(page, id, "delete_entry", { id: originId });
  await expect(entry).toHaveCount(0);
  // The Task gone with it, its page in Attention closes and takes the focus to Restore, before the
  // question is answered here.
  await expect(
    page
      .getByRole("region", { name: "Attention", exact: true, includeHidden: true })
      .getByRole("button", { name: "Restore", includeHidden: true }),
  ).toBeAttached();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await drawn(page);
  await expect(another.row.locator(":focus")).toHaveCount(1);
});
