import type { Page, TestInfo } from "@playwright/test";
import { ADD, pageOpen, SAVE, TYPED, WORDS } from "./entry-page-kept.ts";
import {
  behindMore,
  callDeploymentTool,
  contextRow,
  entryAction,
  expect,
  leaveByDone,
  openJournal,
  openSettings,
  retireFromRow,
  showTab,
  switchTo,
  test,
} from "./fixtures.ts";
import { controlled, releaseButton, stageRelease } from "./release-staging.ts";

// What other Contexts keep and a reload would lose is named in the Release button's box, each with
// its Context (section 8.8), and in the form that deletes a Context (section 10.4).

/** The Release button's box. */
const box = (page: Page) =>
  page.getByRole("alertdialog", { name: "A reload would lose what only this screen holds:" });

/** An Entry's page open, words changed and a title typed, with a service worker for a Release. */
async function typedOnPage(page: Page, testInfo: TestInfo) {
  const screen = await pageOpen(page, testInfo);
  await controlled(page);
  await SAVE.type(screen);
  await ADD.type(screen);
  return screen;
}

/** Press the Release button, and give the lines of its box, shut again. */
async function linesOf(page: Page) {
  await releaseButton(page).click();
  await expect(box(page)).toBeVisible();
  const lines = await box(page).getByRole("listitem").allTextContents();
  await box(page).getByRole("button", { name: "Not yet", exact: true }).click();
  return lines;
}

test("the Release button's box names what another Context keeps of an Entry's page and of Unsent Entries' editors, by its name as it is now, once each", async ({
  page,
}, testInfo) => {
  const { id, own, home, opened, title, journal, leavePage, discard } = await typedOnPage(
    page,
    testInfo,
  );
  await stageRelease(page, "kept-losses");
  await expect(releaseButton(page)).toBeVisible();
  // The one shown is not named.
  expect(await linesOf(page)).toEqual([
    "Your changes to an Entry's words, not saved",
    "Your new Task for an Entry, not added",
  ]);
  await switchTo(page, home);
  await expect(opened).toHaveCount(0);
  expect(await linesOf(page)).toEqual([
    `Your changes to an Entry's words in ${own}, not saved`,
    `Your new Task for an Entry in ${own}, not added`,
  ]);

  // Renamed, it is named anew.
  const renamed = `Attic ${own}`;
  // The page's Entry is read once the live channel is open, which brings the new name.
  const read = page.waitForResponse(new RegExp(`/contexts/${id}/tools/get_entry$`));
  await switchTo(page, own);
  await read;
  await callDeploymentTool(page, "rename_context", { id, name: renamed });
  await switchTo(page, renamed);
  await switchTo(page, home);
  expect(await linesOf(page)).toEqual([
    `Your changes to an Entry's words in ${renamed}, not saved`,
    `Your new Task for an Entry in ${renamed}, not added`,
  ]);

  // Two Unsent Entries with words typed are one line, once the page holds nothing.
  await switchTo(page, renamed);
  await title.fill("");
  await leavePage.click();
  await discard.click();
  await expect(opened).toHaveCount(0);
  await page.context().setOffline(true);
  const composer = journal.getByRole("textbox", { name: /^Record an Entry in / });
  const unsent = journal.getByTestId("unsent-entry");
  for (const at of [0, 1]) {
    await composer.fill(`Unsent ${at}`);
    await journal.getByRole("button", { name: "Record", exact: true }).click();
    await expect(unsent).toHaveCount(at + 1);
    await (await entryAction(unsent.nth(at), "Edit", testInfo)).click();
    await unsent.nth(at).getByRole("textbox", { name: "The Entry's words" }).fill(`Typed ${at}`);
  }
  await switchTo(page, home);
  const lines = await linesOf(page);
  expect(lines.filter((line) => line.includes("Unsent Entry"))).toEqual([
    `Your changes to an Unsent Entry in ${renamed}, not saved`,
  ]);
});

test("a retired Context's Delete form names what was typed on an Entry's page there, live, and deleted, its lines leave the Release button's box", async ({
  page,
}, testInfo) => {
  const { own, home, field } = await typedOnPage(page, testInfo);
  const contexts = await openSettings(page, "Contexts");
  const form = contexts.getByRole("form", { name: `Delete ${own}`, exact: true });
  const said = form.getByText(/^You typed here and did not save/);
  const bringBack = async () => {
    await openSettings(page, "Contexts");
    await behindMore(contextRow(page, own), own, "Bring back");
    await expect(contextRow(page, own).getByText(/Retired/)).toHaveCount(0);
    await leaveByDone(page);
    await switchTo(page, own);
    await showTab(page, testInfo, "Journal");
  };
  const deleting = async () => {
    await openSettings(page, "Contexts");
    await behindMore(contextRow(page, own), own, "Delete…");
  };

  await retireFromRow(page, own);
  await deleting();
  await expect(said).toHaveText(
    `You typed here and did not save: your changes to an Entry's words and your new Task for an Entry. Bring ${own} back first to keep them.`,
  );
  await form.getByRole("button", { name: "Keep it" }).click();
  await leaveByDone(page);

  // Brought back, its page is there; with one thing left, the form names that alone.
  await bringBack();
  await expect(field).toHaveValue(TYPED);
  await field.fill(WORDS);
  await openSettings(page, "Contexts");
  await retireFromRow(page, own);
  await deleting();
  await expect(said).toHaveText(
    `You typed here and did not save: your new Task for an Entry. Bring ${own} back first to keep them.`,
  );

  // The box counts it still, until the Context is deleted.
  await stageRelease(page, "kept-deleted");
  await expect(releaseButton(page)).toBeVisible();
  expect(await linesOf(page)).toContain(`Your new Task for an Entry in ${own}, not added`);
  await form.getByRole("textbox", { name: `Type ${own} to delete it`, exact: true }).fill(own);
  await form.getByRole("button", { name: `Delete ${own} for good`, exact: true }).click();
  await expect(contexts.getByText(`${own} is deleted for good.`, { exact: true })).toBeVisible();
  await leaveByDone(page);
  await switchTo(page, home);
  // Something else to lose, so there is a box to look in.
  const { composer } = await openJournal(page, testInfo);
  await composer.fill("Half a thought");
  expect(await linesOf(page)).toEqual(["Your words in the Journal's composer"]);
});

test("a retired Context's Delete form says nothing of what was typed where nothing was", async ({
  page,
}, testInfo) => {
  const { own, opened, leavePage, discard } = await typedOnPage(page, testInfo);
  await leavePage.click();
  await discard.click();
  await expect(opened).toHaveCount(0);
  const contexts = await openSettings(page, "Contexts");
  await retireFromRow(page, own);
  await openSettings(page, "Contexts");
  await behindMore(contextRow(page, own), own, "Delete…");
  const form = contexts.getByRole("form", { name: `Delete ${own}`, exact: true });
  await expect(form).toBeVisible();
  await expect(form.getByText(/You typed here/)).toHaveCount(0);
});
