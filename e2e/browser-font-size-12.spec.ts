import type { Locator } from "@playwright/test";
import { aContextInUse, browserFontSize, eachSection, KITCHEN, RENT } from "./browser-font-size.ts";
import {
  enterSearch,
  entryAction,
  expect,
  onPhone,
  openJournal,
  opensPage,
  settled,
  showTab,
  test,
  typeOf,
} from "./fixtures.ts";

// The screen with the browser's own font size at 12px, smaller than the usual 16px: the text is
// smaller, and still no field a finger types in is under 16px, or iOS zooms the page into it, and
// one whose words wrap keeps its lines apart (DESIGN.md's Do on text fields).

test.use(browserFontSize(12));

for (const [turned, size] of [
  ["upright", { width: 412, height: 839 }],
  ["held sideways", { width: 844, height: 390 }],
] as const) {
  test(`with the browser's font size at 12px, every field a finger types in is 16px at least, on a phone ${turned}`, async ({
    page,
  }, testInfo) => {
    test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
    const { entry, name } = await aContextInUse(page, testInfo, "Small text");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    await page.setViewportSize(size);
    const at = `${size.width}px wide`;
    /** Each field shown in `scope`, at 16px at least, and how many there are. */
    const held = async (scope: Locator, shown: string) => {
      const sizes = await scope
        .locator(
          "input:not([type=checkbox], [type=radio], [type=file]):visible, textarea:visible, select:visible",
        )
        .evaluateAll((fields) =>
          fields.map((field) => ({
            field: `${field.tagName.toLowerCase()}.${field.className} "${field.getAttribute("aria-label")}"`,
            size: Number.parseFloat(getComputedStyle(field).fontSize),
          })),
        );
      expect
        .soft(
          sizes.filter((each) => each.size < 16),
          `${shown}, ${at}`,
        )
        .toEqual([]);
      return sizes.length;
    };
    /** One field by name, so one no longer found is not passed over. */
    const heldAlone = async (field: Locator, named: string) => {
      const drawn = await typeOf(field);
      const drawnAt = Number.parseFloat(drawn.size);
      expect.soft(drawnAt, `${named}, ${at}`).toBeGreaterThanOrEqual(16);
      // Words that wrap keep a line that holds them, where the style's own is smaller by now.
      if (await field.evaluate((element) => element instanceof HTMLTextAreaElement)) {
        const line = Number.parseFloat(drawn.line);
        expect
          .soft(line / drawnAt, `the line of ${named} to its size, ${at}`)
          .toBeGreaterThanOrEqual(1.25);
      }
    };

    await page.goto("/");
    // The text itself is smaller: a Task's title in Attention, 15px at the usual size.
    await showTab(page, testInfo, "Attention");
    const row = attention.getByText(RENT, { exact: true }).first();
    expect((await typeOf(row)).size, at).toBe("11.25px");

    for (const [title, field] of [
      [RENT, "Title"],
      [KITCHEN, "Name"],
    ] as const) {
      await attention
        .getByRole("button", { name: opensPage(title) })
        .first()
        .click();
      const opened = attention.getByRole("dialog", { name: title });
      await settled(opened);
      await heldAlone(
        opened.getByRole("textbox", { name: field, exact: true }),
        `the title of ${title}'s page`,
      );
      expect(await held(opened, `${title}'s page`)).toBeGreaterThan(1);
      await opened.getByRole("button", { name: "Back to Attention", exact: true }).click();
    }

    await showTab(page, testInfo, "Agent");
    await heldAlone(
      page.getByRole("textbox", { name: /^Message the Agent in / }),
      "the Conversation's composer",
    );
    const { journal, composer } = await openJournal(page, testInfo);
    await heldAlone(composer, "the Journal's composer");
    const shownEntry = journal.locator(`#entry-${entry}`);
    await shownEntry.getByRole("button", { name: `Dates for ${RENT}`, exact: true }).click();
    expect(await held(shownEntry, "a Task's dates")).toBe(2);

    await (await entryAction(shownEntry, "Edit", testInfo)).click();
    const opened = journal.getByRole("dialog");
    await settled(opened);
    await heldAlone(opened.locator(".entry-page-words"), "an Entry's words on its page");
    await heldAlone(opened.locator(".entry-page-add input"), "the field that adds a Task");
    await opened.getByRole("button", { name: "Back to the Journal", exact: true }).click();
    await expect(opened).toHaveCount(0);

    // An Entry not sent yet is edited in the Journal, in an editor of its own.
    await page.route(/\/tools\/record_entry$/, (route) => route.abort("internetdisconnected"));
    await composer.fill("Met the plumber");
    await journal.getByRole("button", { name: "Record", exact: true }).click();
    const unsent = journal.getByTestId("unsent-entry").first();
    await (await entryAction(unsent, "Edit", testInfo)).click();
    await heldAlone(
      unsent.getByRole("textbox", { name: "The Entry's words" }),
      "an Entry's words in its editor",
    );
    await unsent.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.unroute(/\/tools\/record_entry$/);

    await heldAlone(await enterSearch(page), "the search");
    await journal
      .getByRole("group", { name: "Narrow the search" })
      .getByRole("button", { name: "Any time" })
      .click();
    expect(await held(journal.getByRole("dialog", { name: "Time" }), "the search's days")).toBe(2);

    await page.goto("/");
    await eachSection(page, name, async (section, shown, fields) => {
      expect(await held(shown, section), `${section}'s fields`).toBe(fields);
    });
  });
}
