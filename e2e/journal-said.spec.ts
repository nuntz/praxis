import type { Locator, Page } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  entryAction,
  expect,
  holdNext,
  markDay,
  onPhone,
  openJournal,
  test,
  todayOf,
} from "./fixtures.ts";

// What the Journal shows it also says and names (section 8.4): a status kept out of sight beside
// the lines it shows, the field told what its Entry follows up, headings at their levels, a list
// that counts its Entries, and each Entry named with its day. Each journey has a Context of its
// own, so what it reads is its own.

/** The `ink` colour, in the light the journeys run in. */
const INK = "rgb(26, 29, 35)";

/** These words, said on the page out of sight, where a screen reader hears them. */
function said(page: Page, words: string): Locator {
  return page.getByText(words, { exact: true });
}

/** How many items a list counts, as a screen reader hears it: its own, not those of lists in them. */
async function itemsCounted(list: Locator): Promise<number> {
  const tree = await list.ariaSnapshot();
  return tree.split("\n").filter((line) => /^ {2}- listitem\b/.test(line)).length;
}

test("Record and Restore are said, a Follow-up is heard with the field, and an Entry is named with its day", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Said");
  const tag = context.name.split(" ").at(-1) as string;
  const today = await todayOf(page, context.id);
  const { record: earlier } = await callContextTool(page, context.id, "record_entry", {
    words: `Earlier ${tag}`,
  });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  // Each day's list is named by its caption.
  const entries = journal.getByRole("list", { name: "Today", exact: true });
  const entry = (words: string) => journal.getByTestId("entry").filter({ hasText: words });
  await expect(entry(`Earlier ${tag}`)).toHaveCount(1);

  // Recorded, the Entry is said to be, in the Context named.
  await composer.fill(`Recorded ${tag}`);
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  await expect(entry(`Recorded ${tag}`)).toHaveCount(1);
  await expect(said(page, `Recorded in ${context.name}.`)).toHaveCount(1);

  // Following up, the field is heard with the Entry it follows up, and no longer once it does not.
  await (await entryAction(entry(`Earlier ${tag}`), "Follow up", testInfo)).click();
  await expect(composer).toHaveAccessibleDescription(`Following up “Earlier ${tag}”`);
  await journal.getByRole("button", { name: "Not a Follow-up", exact: true }).click();
  await expect(composer).toHaveAccessibleDescription("");

  // A Follow-up recorded, the Entry lists its Follow-ups under a heading a level under the day's.
  await callContextTool(page, context.id, "record_entry", {
    words: `Continued ${tag}`,
    follow_up_to: earlier.id,
  });
  const followUps = entry(`Earlier ${tag}`).getByRole("list", { name: "Follow-ups" });
  await expect(followUps.getByRole("link", { name: `Continued ${tag}` })).toBeVisible();
  await expect(journal.getByRole("heading", { name: "Today", level: 3 })).toBeVisible();
  await expect(
    entry(`Earlier ${tag}`).getByRole("heading", { name: "Follow-ups", level: 4 }),
  ).toBeVisible();

  // The list counts its Entries, and not the day's caption among them.
  await expect(journal.getByTestId("entry")).toHaveCount(3);
  expect(await itemsCounted(entries)).toBe(3);

  // Deleted and restored, Restore is said, and the focus is on the Entry, named with its day.
  const restored = entry(`Recorded ${tag}`);
  const time = await restored.locator("time").textContent();
  await (await entryAction(restored, "Delete", testInfo)).click();
  const restore = journal.getByRole("button", { name: "Restore", exact: true });
  await expect(restore).toBeFocused();
  await restore.click();
  await expect(said(page, "Restored.")).toHaveCount(1);
  await expect(restored).toBeFocused();
  await expect(restored).toHaveAccessibleName(`Entry at ${time}, ${markDay(today, today)}`);
});

test("an Entry's page says Saved in a status that was there all along", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Saved");
  const tag = context.name.split(" ").at(-1) as string;
  await callContextTool(page, context.id, "record_entry", { words: `Kept ${tag}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: `Kept ${tag}` });
  await (await entryAction(entry, "Edit", testInfo)).click();
  const dialog = page.getByRole("dialog", { name: /^The Entry of / });
  const words = dialog.getByRole("textbox", { name: "The Entry's words", exact: true });

  // The status is on the page before anything is said, so its words are announced as they come.
  const status = dialog.getByRole("status");
  await expect(status).toHaveText("");

  // Words typed while the save is out stay to save, and Saved is said.
  const saving = await holdNext(page, /\/tools\/edit_entry$/);
  await words.press("End");
  await words.pressSequentially(", once");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await saving.asked();
  await words.pressSequentially(" more");
  await saving.release();
  await expect(status).toHaveText("Saved. What you typed since is not saved yet.");
});

test("an open picker says how many it offers and how to choose, its highlight ringed in ink", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Picker");
  const tag = context.name.split(" ").at(-1) as string;
  for (const name of [`Ada-${tag}`, `Adam-${tag}`]) {
    await callContextTool(page, context.id, "create_person", { name });
  }
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons" });

  // Nothing it lists holds what was typed, and it says so.
  const typedOn = `x-${tag}`;
  await composer.pressSequentially(`Met @Ada${typedOn}`);
  await expect(persons.getByRole("option")).toHaveCount(1);
  await expect(
    said(page, `No Person found for “Ada${typedOn}”. Down to choose a new one, Enter to pick.`),
  ).toHaveCount(1);

  // Back to what two Persons hold, it says how many it offers.
  for (const _ of typedOn) await composer.press("Backspace");
  await expect(persons.getByRole("option")).toHaveCount(3);
  await expect(
    said(page, "2 Persons, and a new one. Up and Down to choose, Enter to pick."),
  ).toHaveCount(1);

  // The highlighted choice is drawn by a 2px ink ring inside it, beside its tint, as the focus
  // stays in the field. The screen is left so, its highlight shown.
  const highlighted = persons.getByRole("option", { selected: true });
  await expect(highlighted).toHaveCount(1);
  await expect(highlighted).toHaveCSS("outline-style", "solid");
  await expect(highlighted).toHaveCSS("outline-width", "2px");
  await expect(highlighted).toHaveCSS("outline-offset", "-2px");
  await expect(highlighted).toHaveCSS("outline-color", INK);
  await expect(composer).toBeFocused();
});

test("`@` in a Context with no Persons says so where it is typed, and how to make one", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "No one");
  const tag = context.name.split(" ").at(-1) as string;
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons" });
  const none = "No Person to choose. Type a name after the @ to make one.";
  const shown = journal.getByTestId("picker-none");

  // Nothing to offer, the picker says so on the screen as well as out of sight.
  await composer.pressSequentially("Met @");
  await expect(shown).toHaveText(none);
  await expect(shown).toBeVisible();
  await expect(persons).toBeHidden();
  await expect(said(page, none)).toHaveCount(2);

  // A name typed, it offers to make one, and says nothing more.
  await composer.pressSequentially(`Ada-${tag}`);
  await expect(persons.getByRole("option", { name: `New Person “Ada-${tag}”` })).toBeVisible();
  await expect(shown).toHaveCount(0);

  // Escape puts the line away as it does the picker.
  for (const _ of `Ada-${tag}`) await composer.press("Backspace");
  await expect(shown).toHaveText(none);
  await composer.press("Escape");
  await expect(shown).toHaveCount(0);
  await expect(composer).toHaveValue("Met @");

  // A new `@` says it again, and the screen is left so, the line shown.
  await composer.pressSequentially(" and @");
  await expect(shown).toHaveText(none);
  await expect(shown).toBeVisible();
});

test("on a touch screen, each Follow-up link is 44px high and they are a target apart", async ({
  page,
}, testInfo) => {
  test.skip(
    !onPhone(testInfo),
    "A desktop's pointer is fine, and the links keep the line's height.",
  );
  const context = await contextOfOwn(page, testInfo, "Reach");
  const tag = context.name.split(" ").at(-1) as string;
  const { record: earlier } = await callContextTool(page, context.id, "record_entry", {
    words: `Earlier ${tag}`,
  });
  for (const words of [`First on ${tag}`, `Second on ${tag}`]) {
    await callContextTool(page, context.id, "record_entry", { words, follow_up_to: earlier.id });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const links = journal
    .getByTestId("entry")
    .filter({ hasText: `Earlier ${tag}` })
    .getByRole("list", { name: "Follow-ups" })
    .getByRole("link");
  await expect(links).toHaveCount(2);
  const boxes = await Promise.all([links.nth(0).boundingBox(), links.nth(1).boundingBox()]);
  const [first, second] = boxes;
  if (!first || !second) throw new Error("A Follow-up link is not drawn.");
  expect(first.height).toBeGreaterThanOrEqual(44);
  expect(second.height).toBeGreaterThanOrEqual(44);
  expect(second.y + second.height / 2 - (first.y + first.height / 2)).toBeGreaterThanOrEqual(44);
});
