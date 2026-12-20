import type { Locator, Page } from "@playwright/test";
import {
  atTextSize,
  boxOf,
  callContextTool,
  closeSettings,
  contextOfOwn,
  drawn,
  drawnAsPill,
  endsItsLine,
  entryAction,
  expect,
  lastShown,
  leaveByDone,
  makeContext,
  onPhone,
  openJournal,
  openSettings,
  ringedRoundItsWords,
  ringedRoundThePill,
  sentTo,
  showSection,
  targetsApart,
  test,
} from "./fixtures.ts";

// Deleting sends a record to the Trash, with what cannot exist without it, and restoring brings
// it all back (sections 3.8 and 8.6). A Context of the journey's own, so its Trash is its own.

test("the person deletes an Entry, sees it and its Task in the Trash, and restores it", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, {
    name: `Painting ${testInfo.project.name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, id);
  const [words, title, about] = [`Paint the hall ${tag}`, `Buy paint ${tag}`, `Colours ${tag}`];
  const { record: entry } = await callContextTool(page, id, "record_entry", {
    words,
    tasks: [{ title }],
  });
  await callContextTool(page, id, "record_entry", {
    words: about,
    links: [{ to: { kind: "task", id: entry.tasks[0].id } }],
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const deleted = journal.getByTestId("entry").filter({ hasText: words });
  const linking = journal.getByTestId("entry").filter({ hasText: about });
  await expect(linking.getByRole("listitem").filter({ hasText: `#${title}` })).toHaveText(
    `#${title}`,
  );

  // No asking first: what is deleted is put back from the Trash.
  const deleting = page.waitForResponse(/\/tools\/delete_entry$/);
  await (await entryAction(deleted, "Delete", testInfo)).click();
  expect((await (await deleting).json()).ok).toBe(true);
  await expect(deleted).toHaveCount(0);
  await expect(journal.getByRole("checkbox", { name: title })).toHaveCount(0);
  // A link to what went is kept, dormant, and the words that hold it never change.
  await expect(linking.getByRole("listitem").filter({ hasText: `#${title}` })).toHaveText(
    `#${title}, deleted`,
  );

  const trash = await openSettings(page, "Trash");
  const item = trash.getByTestId("trash-item");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText(`Entry ${words}`);
  await expect(item).toContainText(`With it: Task ${title}`);
  await expect(item.getByText(/^Deleted .+ · Stays until .+ 20\d\d$/)).toBeVisible();
  await expect(trash.getByText(/^Praxis cannot reach a file you downloaded/)).toBeVisible();
  // What the Agent quoted stays in the Conversation until the person clears it (section 3.8).
  await expect(
    trash.getByText(
      /The Conversation keeps what the Agent quoted of a record removed here until you clear it, in this Context's settings\.$/,
    ),
  ).toBeVisible();

  const restoring = page.waitForResponse(/\/tools\/restore$/);
  await item.getByRole("button", { name: "Restore", exact: true }).click();
  expect((await (await restoring).json()).ok).toBe(true);
  await expect(trash.getByRole("status")).toHaveText(
    `“${words}” and 1 Task are back in the Journal.`,
  );
  await expect(trash.getByText("The Trash is empty.")).toBeVisible();

  // Back together: the Entry with its Task, and the link to it no longer deleted.
  await closeSettings(page);
  await openJournal(page, testInfo);
  await expect(deleted).toHaveCount(1);
  await expect(deleted.getByRole("checkbox", { name: title, exact: true })).toBeVisible();
  await expect(linking.getByRole("listitem").filter({ hasText: `#${title}` })).toHaveText(
    `#${title}`,
  );
});

test("an Entry deleted in the Journal is said with Restore, which has the focus and brings it back with its Task", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, {
    name: `Hallway ${testInfo.project.name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, id);
  const [summary, title] = [`Paint the hall ${tag}`, `Buy paint ${tag}`];
  const { record: entry } = await callContextTool(page, id, "record_entry", {
    words: `${summary}\nTwo coats, the second after a day`,
    tasks: [{ title }],
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const shown = journal.locator(`[id="entry-${entry.id}"]`);
  await expect(shown.getByRole("checkbox", { name: title, exact: true })).toBeVisible();
  // The status line is in the page before anything is said, and only its words change, so a
  // screen reader announces each.
  const line = journal.getByRole("status");
  await expect(line).toHaveText("");
  const element = await line.elementHandle();
  const stillThere = () => element?.evaluate((each) => each.isConnected);

  const deleting = page.waitForResponse(/\/tools\/delete_entry$/);
  await (await entryAction(shown, "Delete", testInfo)).click();
  expect((await (await deleting).json()).ok).toBe(true);
  await expect(shown).toHaveCount(0);
  // Said as a Follow-up names it, by its summary, with the way back, which has the focus.
  await expect(line).toHaveText(`“${summary}” is in the Trash. Restore`);
  const restore = line.getByRole("button", { name: "Restore", exact: true });
  await expect(restore).toBeFocused();
  expect(await stillThere()).toBe(true);

  // With no network it is refused as Attention's Restore is, and stays said.
  await page.context().setOffline(true);
  await page.keyboard.press("Enter");
  await expect(journal.getByRole("alert")).toHaveText(
    "Praxis could not be reached: this needs the network.",
  );
  await expect(line).toHaveText(`“${summary}” is in the Trash. Restore`);
  await expect(shown).toHaveCount(0);
  await page.context().setOffline(false);

  const restoring = page.waitForResponse(/\/tools\/restore$/);
  await restore.click();
  expect((await (await restoring).json()).ok).toBe(true);
  // Back with what went with it, and the focus on it, as the line it was said on empties.
  await expect(shown.getByRole("checkbox", { name: title, exact: true })).toBeVisible();
  await expect(shown).toBeFocused();
  await expect(line).toHaveText("");
  await expect(journal.getByRole("alert")).toHaveCount(0);
  expect(await stillThere()).toBe(true);

  // Deleted again, the journey ends on the line saying so, as the accessibility check sees it.
  await (await entryAction(shown, "Delete", testInfo)).click();
  await expect(restore).toBeFocused();
});

/** Record an Entry with these words and send it to the Trash, by call. */
async function trashed(page: Page, id: string, words: string, titles: string[] = []) {
  const { record } = await callContextTool(page, id, "record_entry", {
    words,
    tasks: titles.map((title) => ({ title })),
  });
  return (await callContextTool(page, id, "delete_entry", { id: record.id })).record;
}

/** The record ids in the Context's Trash, newest delete first, by call. */
async function inTheTrash(page: Page, id: string): Promise<string[]> {
  const { items } = await callContextTool(page, id, "list_trash", {});
  return items.map((item: { record: { id: string } }) => item.record.id);
}

/** What removes for good, by itself or with the whole Trash. */
const REMOVALS = ["remove_for_good", "empty_trash"];

test("the Trash's box, its note and Empty the Trash stand space-2 apart", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Spacing");
  await trashed(page, id, `Spaced ${tag}`);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const box = await trash.getByRole("list", { name: "In the Trash" }).boundingBox();
  const note = await trash.getByText(/^Praxis cannot reach a file you downloaded/).boundingBox();
  const emptyButton = trash.getByRole("button", { name: "Empty the Trash", exact: true });
  const empty = await emptyButton.boundingBox();
  if (!box || !note || !empty) throw new Error("All three are shown");
  // DESIGN.md, Spacing: controls stand `space-2`, 8px, from their neighbours.
  expect(Math.round(note.y - (box.y + box.height))).toBe(8);
  expect(Math.round(empty.y - (note.y + note.height))).toBe(8);
  // It and an item's Restore are quiet buttons; what removes one item for good is words.
  await drawnAsPill(emptyButton, testInfo, "Empty the Trash");
  await drawnAsPill(
    trash.getByRole("button", { name: "Restore", exact: true }),
    testInfo,
    "Restore",
  );
  await expect(trash.getByRole("button", { name: "Remove for good", exact: true })).toHaveCSS(
    "text-decoration-line",
    "underline",
  );
});

test("a quiet button's focus ring goes round the whole pill, in the bar, in a row and on the page", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Ringed");
  await trashed(page, id, `Ringed ${crypto.randomUUID().slice(0, 8)}`);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  for (const [named, pill] of [
    ["Done", page.getByRole("button", { name: "Done", exact: true })],
    ["Restore", trash.getByRole("button", { name: "Restore", exact: true })],
    ["Empty the Trash", trash.getByRole("button", { name: "Empty the Trash", exact: true })],
  ] as const) {
    // Back on it by the keyboard, since the press that opened Settings left its focus unringed.
    await pill.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await ringedRoundThePill(pill, testInfo, named);
  }
});

/** The words in `line` drawn on more than one line each, broken in two where they had to wrap. */
const wordsBroken = (line: Locator) =>
  line.evaluate((shown) => {
    const text = shown.firstChild;
    if (!(text instanceof Text)) throw new Error("The line is words alone");
    return [...text.data.matchAll(/\S+/g)]
      .filter(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        return range.getClientRects().length > 1;
      })
      .map(([word]) => word);
  });

test("Remove for good, the line once it is marked and Keep it stay inside their item's box, apart from Restore, at twice the text size, from a wide screen to the narrowest phone", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Large text");
  // As much as a row names, its widest letters among them, with a break in it and with none.
  const named = ["Repaint the hallway before the guests come, and ask which blue", "W".repeat(80)];
  for (const words of named) await trashed(page, id, words);

  // 720 is the narrowest the removal stands at the row's end, beside the sections' list.
  for (const width of [1280, 1024, 720, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const trash = await openSettings(page, "Trash");
    const items = trash.getByTestId("trash-item");
    for (const words of named) {
      const item = items.filter({ hasText: words });
      const restore = item.getByRole("button", { name: "Restore", exact: true });
      /** Inside the box's own edges, 18px each side, and clear of Restore. */
      const inside = async (shown: Locator, what: string) => {
        // Its words: the target of an act that ends a line reaches a little past them.
        const box = await shown.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { x, y, width, height } = range.getBoundingClientRect();
          return { x, y, width, height };
        });
        const [row, back] = [await boxOf(item), await boxOf(restore)];
        const at = `${words.slice(0, 7)} at ${width}px: ${what}`;
        expect(box.x, `${at}, its start`).toBeGreaterThanOrEqual(row.x + 18 - 0.5);
        expect(box.x + box.width, `${at}, its end`).toBeLessThanOrEqual(
          row.x + row.width - 18 + 0.5,
        );
        expect(box.y, `${at}, its top`).toBeGreaterThanOrEqual(row.y);
        expect(box.y + box.height, `${at}, its foot`).toBeLessThanOrEqual(row.y + row.height);
        expect(
          box.x >= back.x + back.width || box.y >= back.y + back.height,
          `${at}, apart from Restore`,
        ).toBe(true);
      };
      const remove = item.getByRole("button", { name: "Remove for good", exact: true });
      await atTextSize(item, 32);
      await inside(remove, "Remove for good");

      // The last one marked stays so, as the accessibility check sees it.
      await remove.click();
      const marked = item.getByText("Removed for good when you leave the Trash", { exact: true });
      const keep = item.getByRole("button", { name: "Keep it", exact: true });
      await expect(keep).toBeVisible();
      await atTextSize(item, 32);
      await inside(marked, "the marked line");
      await inside(keep, "Keep it");
      expect(await wordsBroken(marked), `the marked line's words broken at ${width}px`).toEqual([]);
    }
  }
});

test("30 Tasks that went with an Entry fold into one line, which the keyboard opens and closes in place, Remove for good in view with Restore on a phone", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Folding");
  const titles = Array.from({ length: 30 }, (_, n) => `Paint wall ${n + 1} of the hallway ${tag}`);
  await trashed(page, id, `Repaint the hallway ${tag}`, titles);
  if (onPhone(testInfo)) await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const item = trash.getByTestId("trash-item");
  const restore = item.getByRole("button", { name: "Restore", exact: true });
  const remove = item.getByRole("button", { name: "Remove for good", exact: true });
  await expect(item.getByText(/^With it: /)).toHaveText("With it: 30 Tasks");
  // Closed at first, its Tasks take no room: the item's two acts are on the screen as it opens.
  const listed = item.getByRole("listitem");
  await expect(listed).toHaveCount(0);
  await expect(restore).toBeInViewport({ ratio: 1 });
  await expect(remove).toBeInViewport({ ratio: 1 });

  // From Restore, Tab reaches the fold, which Enter opens and Space closes, the focus staying.
  const fold = item.locator("summary");
  // Its chevron ends its words, as every fold's does.
  await expect(fold.locator("> :last-child")).toHaveClass(/fold-chevron/);
  await restore.focus();
  await page.keyboard.press("Tab");
  await expect(fold).toBeFocused();
  await ringedRoundItsWords(fold, testInfo, "The fold");
  await page.keyboard.press("Enter");
  await expect(listed).toHaveText(titles.map((title) => `Task ${title}`));
  await expect(fold).toBeFocused();
  await page.keyboard.press("Space");
  await expect(listed).toHaveCount(0);
  await expect(fold).toBeFocused();

  // A target of its own, which falls short of Restore's over it (DESIGN.md, the 44px Rule).
  expect((await boxOf(fold)).height, "the fold's target").toBe(onPhone(testInfo) ? 44 : 40);
  await targetsApart(restore, fold, "Restore over the fold");

  // The list read again, as another item is deleted, the fold stays open and keeps the focus, and
  // the journey ends on it open, as the accessibility check sees it.
  await page.keyboard.press("Enter");
  await trashed(page, id, `Fix the gate ${tag}`);
  await expect(item).toHaveCount(2);
  await expect(listed).toHaveCount(30);
  await expect(fold).toBeFocused();
});

test.describe(() => {
  // Its route stands in for the server's answer, and a request from a page the service worker
  // controls goes past it once it has claimed the page, as it may by then under load.
  test.use({ serviceWorkers: "block" });

  test("what went with an item is counted by kind, each listed by its kind and summary once opened, and one record is named with no fold, no name past its line", async ({
    page,
  }, testInfo) => {
    const tag = crypto.randomUUID().slice(0, 8);
    const { id } = await contextOfOwn(page, testInfo, "Counting");
    // A name with no break in it, its widest letters among them, beside an ordinary one.
    const unbroken = "W".repeat(80);
    const titles = [`Buy paint ${tag}`, unbroken];
    await trashed(page, id, `Repaint the hallway ${tag}`, titles);
    await trashed(page, id, `Fix the gate ${tag}`, [unbroken]);
    // No delete takes an Entry with it today, so two are added to what the Trash answers.
    const entries = [`Which blue ${tag}`, `The second coat ${tag}`];
    await page.route(/\/tools\/list_trash$/, async (route) => {
      const response = await route.fetch();
      const answer = await response.json();
      for (const item of answer.value.items) {
        if (item.went_with.length < 2) continue;
        item.went_with.unshift(
          ...entries.map((summary) => ({ kind: "entry", id: crypto.randomUUID(), summary })),
        );
      }
      await route.fulfill({ response, json: answer });
    });

    await page.goto("/");
    const trash = await openSettings(page, "Trash");
    const items = trash.getByTestId("trash-item");
    const one = items.filter({ hasText: `Fix the gate ${tag}` });
    const alone = one.getByText(/^With it: /);
    await expect(alone).toHaveText(`With it: Task ${unbroken}`);
    const past = (line: Locator) =>
      line.evaluate((shown) => Math.max(0, shown.scrollWidth - shown.clientWidth));
    expect(await past(alone), "the one record's name, past its line").toBe(0);
    await expect(one.locator("summary")).toHaveCount(0);

    const several = items.filter({ hasText: `Repaint the hallway ${tag}` });
    const fold = several.locator("summary");
    await expect(fold).toHaveText("With it: 2 Entries and 2 Tasks");
    await fold.click();
    await expect(several.getByRole("listitem")).toHaveText([
      ...entries.map((summary) => `Entry ${summary}`),
      ...titles.map((title) => `Task ${title}`),
    ]);
    const last = several.getByRole("listitem").last();
    expect(await past(last), "the last record's name, past its line").toBe(0);
  });
});

test("Restore by keyboard says what came back where it stood, and the focus goes to it", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Restoring");
  const [older, newer] = [`Repaint the hallway ${tag}`, `Fix the gate ${tag}`];
  await trashed(page, id, older, [`Buy paint ${tag}`, `Sand the walls ${tag}`]);
  await trashed(page, id, newer);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const item = trash.getByTestId("trash-item").filter({ hasText: older });
  const restore = item.getByRole("button", { name: "Restore", exact: true });
  // Each act is told apart by what it acts on, and none is ever disabled.
  await expect(restore).toHaveAccessibleDescription(`Entry ${older}`);
  await expect(item.getByRole("button", { name: "Remove for good" })).toHaveAccessibleDescription(
    `Entry ${older}`,
  );

  await restore.focus();
  const restoring = page.waitForResponse(/\/tools\/restore$/);
  await page.keyboard.press("Enter");
  expect((await (await restoring).json()).ok).toBe(true);
  const said = trash.getByRole("status");
  await expect(said).toHaveText(`“${older}” and 2 Tasks are back in the Journal.`);
  await expect(said).toBeFocused();
  await expect(item).toHaveCount(0);
  await expect(trash.getByTestId("trash-item")).toHaveCount(1);
  await expect(trash.locator("button:disabled")).toHaveCount(0);
});

test("Remove for good waits until the Trash is left, and Keep it takes it back", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Removing");
  const [kept, removed] = [`Kept after all ${tag}`, `Gone for good ${tag}`];
  const keptItem = await trashed(page, id, kept);
  const removedItem = await trashed(page, id, removed);
  const sent = sentTo(page, ...REMOVALS);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const row = (words: string) => trash.getByTestId("trash-item").filter({ hasText: words });

  // Marked, it stays, says so, and the focus goes to the way back.
  await row(kept).getByRole("button", { name: "Remove for good" }).click();
  await expect(row(kept)).toContainText("Removed for good when you leave the Trash");
  const keep = row(kept).getByRole("button", { name: "Keep it", exact: true });
  await expect(keep).toBeFocused();
  await endsItsLine(keep, testInfo, "Keep it");
  await keep.click();
  await expect(row(kept).getByRole("button", { name: "Remove for good" })).toBeFocused();
  await expect(row(kept)).not.toContainText("Removed for good when you leave the Trash");

  await row(removed).getByRole("button", { name: "Remove for good" }).click();
  await expect(row(removed).getByRole("button", { name: "Keep it", exact: true })).toBeFocused();
  expect(sent).toEqual([]);
  expect(await inTheTrash(page, id)).toEqual([removedItem.record.id, keptItem.record.id]);

  // Another section opened, the one marked is sent, and the one kept stays.
  const removing = page.waitForResponse(/\/tools\/remove_for_good$/);
  await showSection(page, "General");
  expect((await (await removing).json()).ok).toBe(true);
  expect(sent).toHaveLength(1);
  expect(await inTheTrash(page, id)).toEqual([keptItem.record.id]);

  // Marked again, the journey ends on the mark, as the accessibility check sees it.
  const again = await showSection(page, "Trash");
  await expect(again.getByTestId("trash-item")).toHaveCount(1);
  await row(kept).getByRole("button", { name: "Remove for good" }).click();
  await expect(row(kept).getByRole("button", { name: "Keep it", exact: true })).toBeFocused();
});

test("Escape on Keep it takes the item's mark off and stays in the Trash, and Escape again leaves, with nothing removed", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Keeping");
  const item = await trashed(page, id, `Never mind ${tag}`);
  const sent = sentTo(page, ...REMOVALS);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const remove = trash.getByRole("button", { name: "Remove for good", exact: true });
  const keep = trash.getByRole("button", { name: "Keep it", exact: true });
  await remove.click();
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await expect(keep).toHaveCount(0);
  await expect(trash).toBeVisible();

  // The next one leaves, with nothing marked to send.
  await closeSettings(page);
  expect(sent).toEqual([]);
  expect(await inTheTrash(page, id)).toEqual([item.record.id]);
});

test("Escape on Keep them takes the whole Trash's mark off and stays in the Trash, and Escape again leaves, with nothing removed", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Keeping all");
  const first = await trashed(page, id, `First ${tag}`);
  const second = await trashed(page, id, `Second ${tag}`);
  const sent = sentTo(page, ...REMOVALS);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const empty = trash.getByRole("button", { name: "Empty the Trash", exact: true });
  const keepThem = trash.getByRole("button", { name: "Keep them", exact: true });
  await empty.click();
  await expect(keepThem).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(empty).toBeFocused();
  await expect(keepThem).toHaveCount(0);
  await expect(trash.getByText("Removed for good when you leave the Trash")).toHaveCount(0);

  await closeSettings(page);
  expect(sent).toEqual([]);
  expect(await inTheTrash(page, id)).toEqual([second.record.id, first.record.id]);
});

test("Escape held down on Keep it takes that item's mark off and no more: Settings stays, and the other item marked is not sent", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Held down");
  await trashed(page, id, `Marked ${tag}`);
  await trashed(page, id, `Minded ${tag}`);
  const sent = sentTo(page, ...REMOVALS);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const row = (words: string) => trash.getByTestId("trash-item").filter({ hasText: words });
  const remove = (words: string) =>
    row(words).getByRole("button", { name: "Remove for good", exact: true });
  const keep = (words: string) => row(words).getByRole("button", { name: "Keep it", exact: true });
  await remove("Marked").click();
  await remove("Minded").click();
  await expect(keep("Minded")).toBeFocused();
  await page.keyboard.down("Escape");
  await expect(remove("Minded")).toBeFocused();
  // Held, the key comes again and again.
  for (let repeat = 0; repeat < 3; repeat++) await page.keyboard.down("Escape");
  await drawn(page);
  await page.keyboard.up("Escape");
  await expect(trash).toBeVisible();
  await expect(keep("Marked")).toBeVisible();
  expect(sent).toEqual([]);
  expect(await inTheTrash(page, id)).toHaveLength(2);
});

test("an item marked above one marked already takes the focus on its own Keep it, where Escape keeps it alone", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Marked above");
  for (const words of ["Lower", "Upper"]) await trashed(page, id, `${words} ${tag}`);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const row = (words: string) => trash.getByTestId("trash-item").filter({ hasText: words });
  const remove = (words: string) =>
    row(words).getByRole("button", { name: "Remove for good", exact: true });
  const keep = (words: string) => row(words).getByRole("button", { name: "Keep it", exact: true });
  await remove("Lower").click();
  await expect(keep("Lower")).toBeFocused();
  await remove("Upper").click();
  await expect(keep("Upper")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(remove("Upper")).toBeFocused();
  await expect(keep("Lower")).toBeVisible();
});

test("Escape with an item marked and the focus elsewhere in the Trash leaves, and the removal is sent", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Leaving");
  await trashed(page, id, `Gone for good ${tag}`);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  await trash.getByRole("button", { name: "Remove for good", exact: true }).click();
  await expect(trash.getByRole("button", { name: "Keep it", exact: true })).toBeFocused();
  await trash.getByRole("button", { name: "Restore", exact: true }).focus();
  const removing = page.waitForResponse(/\/tools\/remove_for_good$/);
  await closeSettings(page);
  expect((await (await removing).json()).ok).toBe(true);
  expect(await inTheTrash(page, id)).toEqual([]);
});

test("Empty the Trash empties it as shown when the Trash is left, keeps what was deleted after, and removes nothing with no network", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Emptying");
  await trashed(page, id, `First ${tag}`);
  await trashed(page, id, `Second ${tag}`);

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const items = trash.getByTestId("trash-item");
  await expect(items).toHaveCount(2);
  await trash.getByRole("button", { name: "Empty the Trash" }).click();
  await expect(trash.getByRole("button", { name: "Keep them", exact: true })).toBeFocused();
  await expect(items.filter({ hasText: "Removed for good when you leave the Trash" })).toHaveCount(
    2,
  );

  // Deleted after, on another Device, it shows unmarked, and stays.
  const later = await trashed(page, id, `Deleted after ${tag}`);
  const laterRow = items.filter({ hasText: `Deleted after ${tag}` });
  // Marked by itself meanwhile, it has its own Keep it, which takes the focus and the mark back.
  await laterRow.getByRole("button", { name: "Remove for good" }).click();
  const keepLater = laterRow.getByRole("button", { name: "Keep it", exact: true });
  await expect(keepLater).toBeFocused();
  await keepLater.click();
  await expect(laterRow.getByRole("button", { name: "Remove for good" })).toBeFocused();

  const emptying = page.waitForResponse(/\/tools\/empty_trash$/);
  await closeSettings(page);
  const emptied = await (await emptying).json();
  expect(emptied).toMatchObject({ ok: true, value: { record: { items: 2 } } });
  expect(await inTheTrash(page, id)).toEqual([later.record.id]);

  // With no network, leaving removes nothing, and the screen says so.
  const again = await openSettings(page, "Trash");
  await again.getByRole("button", { name: "Remove for good" }).click();
  await page.context().setOffline(true);
  await leaveByDone(page);
  await expect(page.getByRole("alert")).toHaveText(
    "Praxis could not be reached: nothing was removed for good.",
  );
  await page.context().setOffline(false);
  expect(await inTheTrash(page, id)).toEqual([later.record.id]);
});

test("Show earlier reaches past the newest 50, and Empty the Trash empties what was never read, after Keep them takes it back once", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Paging");
  // The oldest first, then 50 more, each its own item.
  await trashed(page, id, `Oldest ${tag}`);
  for (let batch = 0; batch < 5; batch++) {
    await Promise.all(
      Array.from({ length: 10 }, (_, n) => trashed(page, id, `Item ${batch * 10 + n} ${tag}`)),
    );
  }

  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const items = trash.getByTestId("trash-item");
  await expect(items).toHaveCount(50);
  await expect(items.filter({ hasText: `Oldest ${tag}` })).toHaveCount(0);
  const earlier = trash.getByRole("button", { name: "Show earlier", exact: true });
  await earlier.click();
  await expect(items).toHaveCount(51);
  await expect(items.last()).toContainText(`Oldest ${tag}`);
  await expect(earlier).toHaveCount(0);

  // Emptying, then Keep them, takes every mark back, and the focus goes back to Empty the Trash.
  const empty = trash.getByRole("button", { name: "Empty the Trash", exact: true });
  await empty.click();
  const keepThem = trash.getByRole("button", { name: "Keep them", exact: true });
  await expect(keepThem).toBeFocused();
  await expect(keepThem).toHaveAccessibleDescription(
    "Everything in the Trash now is removed for good when you leave the Trash.",
  );
  await keepThem.click();
  await expect(empty).toBeFocused();
  await expect(items.filter({ hasText: "Removed for good when you leave the Trash" })).toHaveCount(
    0,
  );

  // Emptied as the Trash is left, it takes the oldest too.
  await empty.click();
  const emptying = page.waitForResponse(/\/tools\/empty_trash$/);
  await showSection(page, "General");
  expect(await (await emptying).json()).toMatchObject({
    ok: true,
    value: { record: { items: 51 } },
  });
  expect(await inTheTrash(page, id)).toEqual([]);

  // One more deleted and emptied, the journey ends on the Trash marked to be emptied.
  await trashed(page, id, `Last ${tag}`);
  const again = await showSection(page, "Trash");
  await again.getByRole("button", { name: "Empty the Trash", exact: true }).click();
  await expect(again.getByRole("button", { name: "Keep them", exact: true })).toBeFocused();
});
