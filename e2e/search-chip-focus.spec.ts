import type { Locator } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// On a phone the chips are one row that scrolls sideways, faded at an edge past which a chip lies,
// across the gutter and as far again. A chip that takes the focus is scrolled into the row as far
// as its ring needs to be drawn whole, clear of that fade; once a chip is set or lifted, the row is
// back at its start (section 8.4, section 8.11).

/** A Project whose name, on its chip, takes the row of chips past a phone's width. */
const ROOFING = "Battens, flashing and gutters for the outbuilding";

/** The gutter and as far again, which the row's fade crosses. */
const FADE = 32;

/** A focus ring's reach past its control: 2px drawn 2px off. */
const RING = 4;

/**
 * The focused chip's box with its ring lies inside the row's shown box and clear of the fade at
 * each edge the row can still scroll toward, where a chip lies past it.
 */
async function expectWholeInRow(chips: Locator, chip: Locator) {
  await expect(chip).toBeFocused();
  // Read until it holds, as the row's scroll may come after the focus.
  await expect
    .poll(async () => {
      const [row, box] = [await boxOf(chips), await boxOf(chip)];
      const { left, room } = await chips.evaluate((shown) => ({
        left: shown.scrollLeft,
        room: shown.scrollWidth - shown.clientWidth,
      }));
      const ring = { start: box.x - RING, end: box.x + box.width + RING };
      const from = row.x + (left > 0 ? FADE : 0);
      const to = row.x + row.width - (left < room - 0.5 ? FADE : 0);
      return ring.start >= from && ring.end <= to
        ? "whole"
        : `ring ${ring.start}–${ring.end}, clear of the fade ${from}–${to}`;
    })
    .toBe("whole");
}

test("on a phone, a chip that takes the focus is scrolled whole into the row, clear of its fade", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's chips scroll sideways.");
  const context = await contextOfOwn(page, testInfo, "Chip focus");
  await callContextTool(page, context.id, "record_entry", { words: "Felt for the shed roof" });
  await callContextTool(page, context.id, "create_project", { name: ROOFING });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await field.fill("felt");
  await expect(
    journal.getByRole("region", { name: "Found" }).getByTestId("search-hit"),
  ).toHaveCount(1);

  // Its Project chip set to a long name, the row runs past the screen, and is back at its start.
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  await journal
    .getByRole("dialog", { name: "Project" })
    .getByRole("option", { name: new RegExp(`^${ROOFING}`) })
    .click();
  const set = chips.getByRole("button", { name: `Project: ${ROOFING}, remove` });
  await expect(set).toBeVisible();
  await expect.poll(() => chips.evaluate((shown) => shown.scrollLeft)).toBe(0);
  const person = chips.getByRole("button", { name: "Person", exact: true });
  await expect(person).not.toBeInViewport({ ratio: 1 });

  // Tab on from the set chip, to the chips past the row's edge: each is scrolled whole into it.
  await set.focus();
  await page.keyboard.press("Tab");
  await expectWholeInRow(chips, person);
  await page.keyboard.press("Tab");
  await expectWholeInRow(chips, chips.getByRole("button", { name: "Author", exact: true }));
  // And back, to the set chip, which lies under the fade at the row's start.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expectWholeInRow(chips, set);

  // Lifted, the row is back at its start.
  await set.click();
  await expect(chips.getByRole("button", { name: "Project", exact: true })).toBeVisible();
  await expect.poll(() => chips.evaluate((shown) => shown.scrollLeft)).toBe(0);
});
