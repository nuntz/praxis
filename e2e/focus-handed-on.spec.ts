import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  belowKeptClear,
  boxOf,
  callContextTool,
  contextOfOwn,
  drawn,
  drawnAt,
  expect,
  makeContext,
  onPhone,
  openJournal,
  opensPage,
  outlineCut,
  test,
} from "./fixtures.ts";

// In the Journal, what removes or disables itself hands the keyboard's focus on, so the next Tab
// goes on from where the person was and a screen reader keeps its place (section 8.4). Each act is
// made from the keyboard, as the person who needs it makes it, then the journey says where the
// focus is. Each journey has a Context of its own, so the Entries it reads are its own.

/**
 * A Context of the journey's own holding these Entries, oldest first, each `lines` taller, its
 * Journal open on them.
 */
async function journalWith(
  page: Page,
  testInfo: TestInfo,
  named: string,
  words: string[],
  lines = 0,
) {
  const context = await contextOfOwn(page, testInfo, named);
  const tag = crypto.randomUUID().slice(0, 8);
  const records: { id: string }[] = [];
  for (const each of words) {
    records.push(
      (
        await callContextTool(page, context.id, "record_entry", {
          words: tall(`${each} ${tag}`, lines),
        })
      ).record,
    );
  }
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const shown = (each: string) =>
    journal.getByTestId("entry").filter({ hasText: `${each} ${tag}` });
  const newest = words.at(-1);
  if (newest) await expect(shown(newest)).toHaveCount(1);
  return { context, records, tag, journal, composer, shown };
}

/** The button behind which an Entry's rest of actions are: More, or a touch screen's one button. */
function moreOf(entry: Locator, testInfo: TestInfo): Locator {
  return onPhone(testInfo)
    ? entry.getByRole("button", { name: "Actions for this Entry", exact: true })
    : entry
        .getByRole("toolbar", { name: "Entry actions", exact: true })
        .getByRole("button", { name: /^More: / });
}

/** Choose an action from an Entry's menu by the keyboard: Enter on its button, Enter on the item. */
async function chooseFromMore(page: Page, entry: Locator, name: string, testInfo: TestInfo) {
  await moreOf(entry, testInfo).focus();
  await page.keyboard.press("Enter");
  const item = entry.getByRole("menu").getByRole("menuitem", { name, exact: true });
  await item.focus();
  await page.keyboard.press("Enter");
}

/** Words that take several lines, so a column of a few overflows at desktop and phone width. */
function tall(first: string, lines: number): string {
  return [first, ...Array.from({ length: lines }, (_, at) => `Line ${at + 1} of ${first}`)].join(
    "\n\n",
  );
}

test("Mark Standing and Unmark Standing leave the focus on the button their menu opened from", async ({
  page,
}, testInfo) => {
  const { shown } = await journalWith(page, testInfo, "Standing focus", ["Keep this in mind"]);
  const entry = shown("Keep this in mind");
  const more = moreOf(entry, testInfo);

  const marking = page.waitForResponse(/\/tools\/mark_standing$/);
  await chooseFromMore(page, entry, "Mark Standing", testInfo);
  expect((await (await marking).json()).ok).toBe(true);
  await expect(entry.getByText("Standing", { exact: true })).toBeVisible();
  await expect(more).toBeFocused();

  const unmarking = page.waitForResponse(/\/tools\/unmark_standing$/);
  await chooseFromMore(page, entry, "Unmark Standing", testInfo);
  expect((await (await unmarking).json()).ok).toBe(true);
  await expect(entry.getByText("Standing", { exact: true })).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("Jump to latest puts the focus in the Journal's composer, the window not scrolled", async ({
  page,
}, testInfo) => {
  const words = Array.from({ length: 12 }, (_, at) => `Entry ${at + 1}`);
  const { context, tag, journal, composer, shown } = await journalWith(
    page,
    testInfo,
    "Jump focus",
    words,
    3,
  );
  await expect(journal.getByTestId("entry")).toHaveCount(12);

  // Scrolled up, an Entry recorded elsewhere arrives below, and the pill says so.
  await shown("Entry 1").scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await callContextTool(page, context.id, "record_entry", { words: `Arrived ${tag}` });
  const pill = journal.getByRole("button", { name: "1 new · Jump to latest", exact: true });
  await expect(pill).toBeVisible();

  const scrolled = await page.evaluate(() => window.scrollY);
  await pill.focus();
  await page.keyboard.press("Enter");
  await expect(pill).toHaveCount(0);
  await expect(shown("Arrived")).toBeInViewport();
  await expect(composer).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test("Not a Follow-up and Not for a Project put the focus in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { context, journal, composer, shown } = await journalWith(page, testInfo, "Unchosen", [
    "Followed up",
  ]);
  const { record: project } = await callContextTool(page, context.id, "create_project", {
    name: `Garden ${context.id.slice(0, 4)}`,
  });

  // Follow up chosen from the keyboard, then put away from it.
  if (onPhone(testInfo)) await chooseFromMore(page, shown("Followed up"), "Follow up", testInfo);
  else {
    const toolbar = shown("Followed up").getByRole("toolbar", { name: "Entry actions" });
    await toolbar.getByRole("button", { name: "Follow up", exact: true }).focus();
    await page.keyboard.press("Enter");
  }
  await expect(composer).toBeFocused();
  const notFollowUp = journal.getByRole("button", { name: "Not a Follow-up", exact: true });
  await notFollowUp.focus();
  await page.keyboard.press("Enter");
  await expect(notFollowUp).toHaveCount(0);
  await expect(composer).toBeFocused();

  // Aimed at the Project from its page in Attention, then the aim put away.
  if (onPhone(testInfo)) {
    await page
      .getByRole("navigation", { name: "Tabs" })
      .getByRole("button", { name: /^Attention/ })
      .click();
  }
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage(project.name) })
    .click();
  await attention
    .getByRole("dialog", { name: project.name })
    .getByRole("button", { name: /^Write its next Task/ })
    .click();
  await expect(composer).toBeFocused();
  const notFor = journal.getByRole("button", { name: "Not for this Project", exact: true });
  await notFor.focus();
  await page.keyboard.press("Enter");
  await expect(notFor).toHaveCount(0);
  await expect(composer).toBeFocused();
});

test("the Move form's Keep it here and Escape put the focus back on the button it was opened from, and Move it on the line saying where the Entry went", async ({
  page,
}, testInfo) => {
  // Made first, so the Journal offers it to move to as it opens.
  const elsewhere = await makeContext(page, {
    name: `Elsewhere ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
  const { journal, shown } = await journalWith(page, testInfo, "Move focus", ["Mend the fence"]);
  const entry = shown("Mend the fence");
  const form = entry.getByRole("form", { name: "Move this Entry to another Context" });
  const more = moreOf(entry, testInfo);

  await chooseFromMore(page, entry, "Move", testInfo);
  await expect(form).toBeVisible();
  const keep = form.getByRole("button", { name: "Keep it here", exact: true });
  if (!onPhone(testInfo)) {
    // Hovered a quiet button is a step off what it sits on, the form's inset or surface.
    await keep.hover();
    await expect(keep).toHaveCSS("background-color", "rgb(236, 238, 242)");
  }
  await keep.focus();
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  await expect(more).toBeFocused();

  // Escape closes it as it closes the menu it was opened from.
  await chooseFromMore(page, entry, "Move", testInfo);
  const moveTo = form.getByRole("combobox", { name: "Move to" });
  await moveTo.focus();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(more).toBeFocused();

  await chooseFromMore(page, entry, "Move", testInfo);
  await moveTo.selectOption({ label: elsewhere.name });
  await expect(form.getByRole("list", { name: "What moves" }).getByRole("listitem")).toHaveCount(1);
  const moving = page.waitForResponse(/\/tools\/move_record$/);
  await form.getByRole("button", { name: "Move it", exact: true }).focus();
  await page.keyboard.press("Enter");
  expect((await (await moving).json()).ok).toBe(true);
  await expect(entry).toHaveCount(0);
  const line = journal.getByRole("status").filter({ hasText: /moved to|on its way to/ });
  await expect(line).toContainText(elsewhere.name);
  await expect(line).toBeFocused();
});

test("Show earlier Entries puts the focus on the newest of the Entries it loaded, scrolled only as far as its ring needs", async ({
  page,
}, testInfo) => {
  // A page is 50 Entries, so these five are on the page before the first shown.
  const words = [
    ...Array.from({ length: 5 }, (_, at) => `Old ${at + 1}`),
    ...Array.from({ length: 50 }, (_, at) => `Newer ${at + 1}`),
  ];
  const { journal, shown } = await journalWith(page, testInfo, "Earlier focus", words);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);

  const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
  await earlier.scrollIntoViewIfNeeded();
  await drawn(page);
  const oldestShown = shown("Newer 1");
  const before = (await boxOf(oldestShown)).y;
  await earlier.focus();
  await page.keyboard.press("Enter");
  await expect(entries).toHaveCount(55);
  await expect(shown("Old 5")).toBeFocused();
  await drawn(page);
  // It came cut by the column's top, taller than the button it took the place of, and is scrolled
  // down only as far as its ring needs: it stands at the edge the column keeps clear for the ring
  // and the day's caption pinned over the column's top, the Entry that was in view moved down with
  // it, and its ring, as the press left it, is drawn whole.
  expect(await belowKeptClear(shown("Old 5")), "Old 5, from the edge kept clear").toBe(0);
  expect((await boxOf(oldestShown)).y - before, "Newer 1, moved down with it").toBeGreaterThan(1);
  expect(await outlineCut(shown("Old 5"))).toBe(0);
});

// The room a column shows an Entry in: between the edges it keeps clear (`scroll-padding`), which
// hold the ring's reach. An Entry just under it, by 1 to 2px, is scrolled to and its ring seen
// whole; one just over it is left where it came, nothing in view moving (CODING_STANDARDS.md, the
// smallest step both sides of a threshold).
for (const [side, under] of [
  ["just under", 1.5],
  ["just over", -1.5],
] as const) {
  test(`Show earlier Entries puts the focus on an Entry ${side} the room its column shows it in, ${under > 0 ? "its ring scrolled to and seen whole" : "with nothing in view moved"}`, async ({
    page,
  }, testInfo) => {
    const context = await contextOfOwn(page, testInfo, `Earlier ${side}`);
    const tag = crypto.randomUUID().slice(0, 8);
    // The tall Entry on the page before the 50 shown, the newest of it, under an Entry of its day,
    // so its day's caption, drawn over the column's top, is not what stands just above it.
    await callContextTool(page, context.id, "record_entry", { words: `Oldest ${tag}` });
    await callContextTool(page, context.id, "record_entry", {
      words: tall(`Old tall ${tag}`, 10),
    });
    for (let at = 1; at <= 50; at++) {
      await callContextTool(page, context.id, "record_entry", { words: `Newer ${at} ${tag}` });
    }
    const opened = async () => {
      await page.goto("/");
      const { journal } = await openJournal(page, testInfo);
      const entries = journal.getByTestId("entry");
      await expect(entries).toHaveCount(50);
      const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
      await earlier.scrollIntoViewIfNeeded();
      await drawn(page);
      return { journal, entries, earlier, old: entries.filter({ hasText: `Old tall ${tag}` }) };
    };
    const room = (journal: Locator) =>
      journal.locator(".peer-body").evaluate((body) => {
        const columnStyle = getComputedStyle(body);
        return {
          kept:
            body.clientHeight -
            Number.parseFloat(columnStyle.scrollPaddingTop) -
            Number.parseFloat(columnStyle.scrollPaddingBottom),
        };
      });

    // Brought once, to read how tall the Entry is drawn and how far its ring reaches.
    const first = await opened();
    await first.earlier.focus();
    await page.keyboard.press("Enter");
    await expect(first.old).toBeFocused();
    const height = (await boxOf(first.old)).height;
    const reach = await first.old.evaluate((entry) => {
      const style = getComputedStyle(entry);
      return Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
    });

    // The window made as tall as leaves the room that much over or under the Entry.
    const size = page.viewportSize();
    if (!size) throw new Error("The journey's window has a size");
    const { kept } = await room(first.journal);
    await page.setViewportSize({
      width: size.width,
      height: size.height + Math.round(height + under - kept),
    });
    const { journal, entries, earlier, old } = await opened();
    const shown = (await room(journal)).kept - height;
    expect(shown, "the room the column shows the Entry in, less the Entry").toBeGreaterThanOrEqual(
      under > 0 ? 1 : -2,
    );
    expect(shown, "the room the column shows the Entry in, less the Entry").toBeLessThanOrEqual(
      under > 0 ? 2 : -1,
    );

    const inView = entries.filter({ hasText: `Newer 1 ${tag}` });
    const before = (await boxOf(inView)).y;
    await earlier.focus();
    await page.keyboard.press("Enter");
    await expect(entries).toHaveCount(52);
    await expect(old).toBeFocused();
    await drawn(page);
    expect((await boxOf(old)).height, "the Entry brought, as tall as it was").toBe(height);
    if (under > 0) {
      // Seen whole: its ring uncut, and the Entry itself drawn on top at its top and bottom
      // edges, with the day's caption pinned over the column above its ring.
      expect(await outlineCut(old)).toBe(0);
      const box = await boxOf(old);
      const x = box.x + box.width / 2;
      expect(await drawnAt(page, x, box.y + 1), "at the Entry's top").toContain(`Old tall ${tag}`);
      expect(await drawnAt(page, x, box.y + box.height - 1), "at the Entry's bottom").toContain(
        `Old tall ${tag}`,
      );
      const caption = await boxOf(journal.locator(".entry-day > .day").first());
      expect(caption.y + caption.height, "the day's caption, above the ring").toBeLessThanOrEqual(
        box.y - reach + 0.5,
      );
    } else {
      expect(
        Math.abs((await boxOf(inView)).y - before),
        "the Entry in view, moved",
      ).toBeLessThanOrEqual(1);
    }
  });
}

test("an Entry's page closed once its Entry has gone elsewhere puts the focus on the Entry now in its place, else the one before it", async ({
  page,
}, testInfo) => {
  const { context, records, shown } = await journalWith(page, testInfo, "Gone focus", [
    "First of three",
    "Second of three",
    "Third of three",
  ]);
  const [, second, third] = records as [{ id: string }, { id: string }, { id: string }];
  const opened = page.getByRole("dialog", { name: /^The Entry of / });

  /** Open an Entry's page, send its Entry to the Trash from elsewhere, and go back. */
  async function goneWhileOpen(entry: Locator, id: string) {
    if (onPhone(testInfo)) await chooseFromMore(page, entry, "Edit", testInfo);
    else {
      const toolbar = entry.getByRole("toolbar", { name: "Entry actions" });
      await toolbar.getByRole("button", { name: "Edit", exact: true }).focus();
      await page.keyboard.press("Enter");
    }
    await expect(opened).toBeVisible();
    await callContextTool(page, context.id, "delete_entry", { id });
    await expect(
      opened.getByText("Sent to the Trash elsewhere. Your words are kept here."),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);
  }

  await goneWhileOpen(shown("Second of three"), second.id);
  await expect(shown("Third of three")).toBeFocused();

  // The newest gone, nothing is in its place, and the one before it takes the focus.
  await goneWhileOpen(shown("Third of three"), third.id);
  await expect(shown("First of three")).toBeFocused();
});

test("an Unsent Entry's Edit puts the focus in its editor, Save and Cancel back on Edit, and Discard on the Entry in its place, else the one before it, else the composer", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Unsent focus");
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  await expect(composer).toHaveAccessibleName(/^Record an Entry in Unsent focus /);
  const tag = crypto.randomUUID().slice(0, 8);

  await page.context().setOffline(true);
  const unsent = (words: string) =>
    journal.getByTestId("unsent-entry").filter({ hasText: `${words} ${tag}` });
  for (const words of ["First kept", "Second kept", "Third kept"]) {
    await composer.fill(`${words} ${tag}`);
    await journal.getByRole("button", { name: "Record" }).click();
    await expect(unsent(words)).toHaveCount(1);
  }
  // The oldest, found by its place, since its words are in its field while it is edited.
  await expect(journal.getByTestId("unsent-entry")).toHaveCount(3);
  const first = journal.getByTestId("unsent-entry").first();
  await expect(first).toContainText(`First kept ${tag}`);
  const field = first.getByRole("textbox", { name: "The Entry's words" });
  // Where Edit is: the toolbar's own button, or on a touch screen the one button its menu opens
  // from, which stays as the editor opens.
  const edit = onPhone(testInfo)
    ? first.getByRole("button", { name: "Actions for this Entry", exact: true })
    : first
        .getByRole("toolbar", { name: "Entry actions", exact: true })
        .getByRole("button", { name: "Edit", exact: true });

  /** Open the Entry's editor by the keyboard, from its toolbar or its touch screen's menu. */
  async function openEditor() {
    if (onPhone(testInfo)) await chooseFromMore(page, first, "Edit", testInfo);
    else {
      await edit.focus();
      await page.keyboard.press("Enter");
    }
    await expect(field).toBeVisible();
  }

  await openEditor();
  if (onPhone(testInfo)) {
    // The one button stays, so the focus does, and no keyboard opens by itself.
    await expect(edit).toBeFocused();
    await expect(field).not.toBeFocused();
  } else await expect(field).toBeFocused();

  await first.getByRole("button", { name: "Cancel", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(field).toHaveCount(0);
  await expect(edit).toBeFocused();

  await openEditor();
  await field.fill(`First kept and changed ${tag}`);
  await first.getByRole("button", { name: "Save", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(first.getByText(`First kept and changed ${tag}`)).toBeVisible();
  await expect(edit).toBeFocused();

  // Discarded, the Entry now in its place takes the focus, an Unsent one too.
  await chooseFromMore(page, unsent("Second kept"), "Discard", testInfo);
  await expect(unsent("Second kept")).toHaveCount(0);
  await expect(unsent("Third kept")).toBeFocused();

  // The newest discarded, nothing is in its place, and the one before it takes the focus.
  await chooseFromMore(page, unsent("Third kept"), "Discard", testInfo);
  await expect(unsent("Third kept")).toHaveCount(0);
  await expect(first).toBeFocused();

  // The last discarded, the composer takes it.
  await chooseFromMore(page, first, "Discard", testInfo);
  await expect(journal.getByTestId("unsent-entry")).toHaveCount(0);
  await expect(composer).toBeFocused();
  await page.context().setOffline(false);
});
