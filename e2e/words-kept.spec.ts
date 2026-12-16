import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  entryAction,
  expect,
  holdCall,
  makeContext,
  openJournal,
  switchTo,
  test,
} from "./fixtures.ts";

// The person's words are never lost (section 8.4): not those typed while an Entry is on its way,
// nor those of one refused once the person is in another Context, nor those unsaved on an Entry's page while its Entry is deleted, moved or changed elsewhere. A
// change made elsewhere is a write from outside this page, as from another tab; each journey has a
// Context of its own, so the Entries it reads are its own.

/** Every Entry recorded in a Context, oldest first, as Praxis keeps it. */
async function wordsKept(page: Page, id: string): Promise<string[]> {
  const { items } = await callContextTool(page, id, "list_entries", {});
  return (items as { words: string }[]).map((entry) => entry.words).toReversed();
}

test("Entries typed and sent while the one before is still on its way are each recorded once, in order, with no words lost", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Quick sends");
  // The first Entry is on its way until the journey lets it go, as on a slow network: the
  // person types and sends the next two meanwhile.
  let letGo!: () => void;
  const gate = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  const asked: string[] = [];
  await page.route(/\/tools\/record_entry$/, async (route) => {
    asked.push(route.request().postDataJSON().words);
    await gate;
    await route.continue();
  });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const record = journal.getByRole("button", { name: "Record", exact: true });

  const words = ["Rang the plumber", "Booked the van", "Asked about the deposit"];
  for (const [at, each] of words.entries()) {
    await composer.fill(each);
    if (at === 1) await composer.press("ControlOrMeta+Enter");
    else await record.click();
    // The composer empties as it sends, ready for the next before the last is made.
    await expect(composer).toHaveValue("");
  }
  // A send asked for while one is on its way waits for it.
  expect(asked).toEqual([words[0]]);

  letGo();
  await expect(journal.getByTestId("entry").getByTestId("words")).toHaveText(words);
  await expect.poll(() => wordsKept(page, id)).toEqual(words);
  expect(asked).toEqual(words);
});

test("an Entry refused comes back to the composer with its links, ahead of what was typed since, a blank line between", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Refused send");
  const tag = crypto.randomUUID().slice(0, 8);
  const [cy, dee] = [`Cy-${tag}`, `Dee-${tag}`];
  // The first send is refused, once the person has typed on.
  let refuse!: () => void;
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  await page.route(
    /\/tools\/record_entry$/,
    async (route) => {
      await refused;
      await route.fulfill({
        json: { ok: false, error: { code: "invalid_input", message: "Praxis refused it." } },
      });
    },
    { times: 1 },
  );
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons" });

  await composer.pressSequentially(`Met @${cy}`);
  await persons.getByRole("option", { name: `New Person “${cy}”` }).click();
  await composer.press("ControlOrMeta+Enter");
  await expect(composer).toHaveValue("");
  await composer.pressSequentially(`Then @${dee}`);
  await persons.getByRole("option", { name: `New Person “${dee}”` }).click();

  refuse();
  await expect(journal.getByRole("alert")).toHaveText("Praxis refused it.");
  await expect(composer).toHaveValue(`Met @${cy} \n\nThen @${dee} `);

  // Sent again, it keeps both links: the one sent and the one typed since.
  await composer.press("ControlOrMeta+Enter");
  const met = journal.getByTestId("entry").filter({ hasText: `Met @${cy}` });
  await expect(met.getByRole("listitem")).toHaveText([`@${cy}`, `@${dee}`]);
  await expect.poll(() => wordsKept(page, id)).toEqual([`Met @${cy} \n\nThen @${dee} `]);
});

test("an Entry refused once the person has switched Context comes back to its own Context's composer, with its links and Follow-up, and the refusal is said there", async ({
  page,
}, testInfo) => {
  const here = await contextOfOwn(page, testInfo, "Refused away");
  const elsewhere = await makeContext(page, {
    name: `Away ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
  const tag = crypto.randomUUID().slice(0, 8);
  const cy = `Cy-${tag}`;
  const { record: earlier } = await callContextTool(page, here.id, "record_entry", {
    words: `Earlier ${tag}`,
  });
  // The send is refused only once the person is in the other Context.
  let refuse!: () => void;
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  await page.route(
    /\/tools\/record_entry$/,
    async (route) => {
      await refused;
      await route.fulfill({
        json: { ok: false, error: { code: "invalid_input", message: "Praxis refused it." } },
      });
    },
    { times: 1 },
  );
  await page.goto("/");
  let { journal, composer } = await openJournal(page, testInfo);
  const earlierShown = journal.locator(`[id="entry-${earlier.id}"]`);
  await (await entryAction(earlierShown, "Follow up", testInfo)).click();
  await composer.pressSequentially(`Met @${cy}`);
  await journal
    .getByRole("listbox", { name: "Persons" })
    .getByRole("option", { name: `New Person “${cy}”` })
    .click();
  await composer.press("ControlOrMeta+Enter");
  await expect(composer).toHaveValue("");

  // In the other Context, the person writes on; the refusal comes while they are there.
  await switchTo(page, elsewhere.name);
  ({ journal, composer } = await openJournal(page, testInfo));
  await expect(composer).toHaveAccessibleName(`Record an Entry in ${elsewhere.name}`);
  await composer.fill("Then the van");
  const answered = page.waitForResponse(/\/tools\/record_entry$/);
  refuse();
  await answered;

  // Back in its own Context, the words are in the composer ahead of the draft brought along, the
  // Follow-up and its link with them, and the refusal is said.
  await switchTo(page, here.name);
  ({ journal, composer } = await openJournal(page, testInfo));
  await expect(journal.getByRole("alert")).toHaveText("Praxis refused it.");
  await expect(composer).toHaveValue(`Met @${cy} \n\nThen the van`);
  await expect(composer).toHaveAccessibleDescription(`Following up “Earlier ${tag}” Links @${cy}`);

  // Sent again, it keeps its link and its Follow-up.
  await composer.press("ControlOrMeta+Enter");
  // Found by the Follow-up it names, since the earlier Entry lists it, words and all, once read.
  const met = journal.getByTestId("entry").filter({ hasText: `Follows up “Earlier ${tag}”` });
  await expect(met).toContainText(`Met @${cy}`);
  await expect(met.getByRole("list", { name: "Mentions and References" })).toHaveText(`@${cy}`);
});

test("two Entries sent in quick succession and refused once the person has switched Context come back to their own Context's composer in the order sent, each with its link", async ({
  page,
}, testInfo) => {
  const here = await contextOfOwn(page, testInfo, "Refused two");
  const elsewhere = await makeContext(page, {
    name: `Away ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
  const tag = crypto.randomUUID().slice(0, 8);
  const [cy, dee] = [`Cy-${tag}`, `Dee-${tag}`];
  // The first send is refused only once the person is in the other Context, and the second, sent
  // while the first was on its way and going once it is answered, is refused too.
  let refuse!: () => void;
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  const asked: string[] = [];
  await page.route(
    /\/tools\/record_entry$/,
    async (route) => {
      asked.push(route.request().postDataJSON().words);
      await refused;
      await route.fulfill({
        json: { ok: false, error: { code: "invalid_input", message: "Praxis refused it." } },
      });
    },
    { times: 2 },
  );
  await page.goto("/");
  let { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons" });
  await composer.pressSequentially(`Met @${cy}`);
  await persons.getByRole("option", { name: `New Person “${cy}”` }).click();
  await composer.press("ControlOrMeta+Enter");
  await expect(composer).toHaveValue("");
  await composer.pressSequentially(`Rang @${dee}`);
  await persons.getByRole("option", { name: `New Person “${dee}”` }).click();
  await composer.press("ControlOrMeta+Enter");
  await expect(composer).toHaveValue("");
  await expect.poll(() => asked).toEqual([`Met @${cy} `]);

  await switchTo(page, elsewhere.name);
  ({ journal, composer } = await openJournal(page, testInfo));
  await expect(composer).toHaveAccessibleName(`Record an Entry in ${elsewhere.name}`);
  await composer.fill("Then the van");
  refuse();
  await expect.poll(() => asked).toEqual([`Met @${cy} `, `Rang @${dee} `]);

  // Back in their own Context, both are in the composer in the order sent, ahead of the draft.
  await switchTo(page, here.name);
  ({ journal, composer } = await openJournal(page, testInfo));
  await expect(journal.getByRole("alert")).toHaveText("Praxis refused it.");
  await expect(composer).toHaveValue(`Met @${cy} \n\nRang @${dee} \n\nThen the van`);

  // Sent again, the one Entry keeps both links, each on its words.
  await composer.press("ControlOrMeta+Enter");
  const met = journal.getByTestId("entry").filter({ hasText: `Met @${cy}` });
  const links = met.getByRole("list", { name: "Mentions and References" });
  await expect(links.getByRole("listitem")).toHaveText([`@${cy}`, `@${dee}`]);
  await expect
    .poll(() => wordsKept(page, here.id))
    .toEqual([`Met @${cy} \n\nRang @${dee} \n\nThen the van`]);
});

/** A Context of the journey's own holding one Entry, its page open on its words, with some typed. */
async function editing(page: Page, testInfo: TestInfo, named: string) {
  const { id } = await contextOfOwn(page, testInfo, named);
  const words = `Plant the bulbs ${crypto.randomUUID().slice(0, 8)}`;
  const { record } = await callContextTool(page, id, "record_entry", { words });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(field).toBeFocused();
  return {
    id,
    entry: record as { id: string; version: number },
    words,
    journal,
    shown: entry,
    opened,
    field,
    save: opened.getByRole("button", { name: "Save", exact: true }),
  };
}

/**
 * An Entry's page with words typed, whose Entry is sent to the Trash elsewhere: the words stay, it
 * says so with Restore, and Save is off.
 */
async function trashedElsewhere(page: Page, testInfo: TestInfo, named: string) {
  const editingIt = await editing(page, testInfo, named);
  const { id, entry, words, shown, opened, field, save } = editingIt;
  await field.pressSequentially(" before the frost");
  await expect(save).toBeEnabled();

  await callContextTool(page, id, "delete_entry", { id: entry.id });
  const said = opened.getByText("Sent to the Trash elsewhere. Your words are kept here.");
  await expect(said).toBeVisible();
  await expect(opened.getByRole("button", { name: "Restore", exact: true })).toBeVisible();
  await expect(shown).toHaveCount(0);
  await expect(field).toHaveValue(`${words} before the frost`);
  await expect(field).toBeFocused();
  await expect(save).toBeDisabled();
  return { ...editingIt, said };
}

test("an Entry's page whose Entry is sent to the Trash elsewhere keeps the words typed and says so, with Restore", async ({
  page,
}, testInfo) => {
  await trashedElsewhere(page, testInfo, "Trashed");
});

test("Restore on an Entry's page whose Entry was sent to the Trash elsewhere turns Save back on, and the words are saved", async ({
  page,
}, testInfo) => {
  const { words, shown, opened, field, save, said } = await trashedElsewhere(
    page,
    testInfo,
    "Restored",
  );
  await opened.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(said).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(opened).toHaveCount(0);
  await expect(shown.getByTestId("words")).toHaveText(`${words} before the frost`);
});

test("an Entry's page whose Entry moves to another Context elsewhere keeps the words typed and says so, with no Restore", async ({
  page,
}, testInfo) => {
  const { id, entry, words, opened, field, save } = await editing(page, testInfo, "Moved away");
  const elsewhere = await makeContext(page, {
    name: `Elsewhere ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
  await field.pressSequentially(" by the gate");

  const record = { kind: "entry", id: entry.id };
  const { unit } = await callContextTool(page, id, "get_move_unit", record);
  await callDeploymentTool(page, "move_record", {
    from: id,
    to: elsewhere.id,
    record,
    unit: (unit as { id: string }[]).map((moving) => moving.id),
  });
  await expect(
    opened.getByText("Moved to another Context elsewhere. Your words are kept here."),
  ).toBeVisible();
  await expect(opened.getByRole("button", { name: "Restore" })).toHaveCount(0);
  await expect(field).toHaveValue(`${words} by the gate`);
  await expect(save).toBeDisabled();
});

test("an Entry's page takes the newer words while nothing is changed on it, and with a change made says at once that Save would be refused", async ({
  page,
}, testInfo) => {
  const { id, entry, words, journal, opened, field, save } = await editing(
    page,
    testInfo,
    "Changed",
  );

  // Nothing changed on the page: it takes the newer words and Version as they arrive.
  const newer = `${words}, and the tulips`;
  await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    words: newer,
    version: entry.version,
  });
  await expect(field).toHaveValue(newer);
  await expect(opened).toContainText("Edited");
  await field.pressSequentially(" too");
  await save.click();
  await expect(opened).toHaveCount(0);
  const { version } = await callContextTool(page, id, "get_entry", { id: entry.id });

  // With a change made, it says at once that the Entry changed elsewhere, and Save is off.
  const {
    field: again,
    save: saveAgain,
    opened: page2,
  } = await reopen(page, journal, entry.id, testInfo);
  await again.pressSequentially(" in pots");
  await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    words: `${newer} too, in rows`,
    version,
  });
  await expect(page2.getByRole("alert")).toContainText("changed elsewhere");
  await expect(saveAgain).toBeDisabled();
  await expect(again).toHaveValue(`${newer} too in pots`);
  expect((await callContextTool(page, id, "get_entry", { id: entry.id })).words).toBe(
    `${newer} too, in rows`,
  );
});

test("after a save refused as stale, Save is off and the words stay, never saved over the newer Version", async ({
  page,
}, testInfo) => {
  const { id, entry, words, opened, field, save } = await editing(page, testInfo, "Stale");
  await field.pressSequentially(" mine");
  // Changed elsewhere while the save is on its way, so it arrives against an older Version.
  const held = await holdCall(page, /\/tools\/edit_entry$/);
  await save.click();
  await held.asked();
  await callContextTool(page, id, "edit_entry", {
    id: entry.id,
    words: `${words} theirs`,
    version: entry.version,
  });
  const answered = page.waitForResponse(/\/tools\/edit_entry$/);
  held.letGo();
  expect((await (await answered).json()).error.code).toBe("stale");

  await expect(opened.getByRole("alert")).toContainText("changed elsewhere");
  await expect(save).toBeDisabled();
  await expect(field).toHaveValue(`${words} mine`);
  expect((await callContextTool(page, id, "get_entry", { id: entry.id })).words).toBe(
    `${words} theirs`,
  );
});

/** The Entry's page opened again on its words, from its row. */
async function reopen(page: Page, journal: Locator, id: string, testInfo: TestInfo) {
  await (await entryAction(journal.locator(`[id="entry-${id}"]`), "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(field).toBeFocused();
  await field.press("End");
  return { opened, field, save: opened.getByRole("button", { name: "Save", exact: true }) };
}
