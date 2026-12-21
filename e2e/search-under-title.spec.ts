import type { Locator } from "@playwright/test";
import { atTextSize, boxOf, expect, onPhone, test } from "./fixtures.ts";

// From 1024px the search's field stands at the end of the Journal's header, on its title's
// line; when the title and the field do not both fit on that line, as at twice the text size, the
// field goes to a line of its own under the title, as wide as it is beside it, so it never covers
// the title and its placeholder is whole (section 8.4; DESIGN.md, the One Line Rule). From 720px to
// 1023px it is always on a line of its own under the title, the column's width.

type Box = { x: number; y: number; width: number; height: number };

/** Whether two boxes share any of the screen. */
function overlap(one: Box, other: Box): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

/** How wide the field's placeholder is drawn, in its own type, and the room its input gives it. */
function placeholderRoom(field: Locator) {
  return field.evaluate((input: HTMLInputElement) => {
    const measure = document.createElement("canvas").getContext("2d");
    if (!measure) throw new Error("A canvas measures the placeholder");
    measure.font = getComputedStyle(input).font;
    return { drawn: measure.measureText(input.placeholder).width, room: input.clientWidth };
  });
}

/** The size a piece of text is drawn at. */
function sizeOf(text: Locator) {
  return text.evaluate((shown) => Number.parseFloat(getComputedStyle(shown).fontSize));
}

test("from 1024px the field is on the Journal's title's line at its end, and at twice the text size it goes under the title, as wide, its placeholder whole while it is focused", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone the field is a screen of its own, opened by a button.");
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    // The first Context, whose short name the placeholder holds whole at twice its size.
    await page.goto("/");
    const journal = page.getByRole("region", { name: "Journal" });
    const title = journal.getByRole("heading", { name: "Journal", exact: true });
    const field = journal.getByRole("searchbox", { name: "Search this Context", exact: true });
    // The pill the person sees as the field, round its input.
    const pill = field.locator("..");
    await expect(field).toBeVisible();

    // At the usual text size the field is at the header's end, its line centred on the title's:
    // the end of the Journal's column of words, the panel's inset in at 1024px, and at 1280px
    // where the column of 680px centred in the 785px panel ends (DESIGN.md Layout).
    const column = await boxOf(journal);
    const titled = await boxOf(title);
    const beside = await boxOf(pill);
    expect(beside.width, `the field's width at ${width}px`).toBeCloseTo(300, 0);
    expect(
      column.x + column.width - (beside.x + beside.width),
      `the field's inset from the column's end at ${width}px`,
    ).toBeCloseTo(width === 1024 ? 28 : 52.4, 0);
    expect(
      beside.y + beside.height / 2,
      `the field's middle, on the title's line, at ${width}px`,
    ).toBeCloseTo(titled.y + titled.height / 2, 0);
    expect(overlap(beside, titled), `the field over the title at ${width}px`).toBe(false);

    // At twice the text size, the field stays on the title's line where the grown title ends short
    // of it, as at 1024px, and goes under the title where it would reach it, as at 1280px.
    const titleSize = await sizeOf(title);
    const fieldSize = await sizeOf(field);
    await atTextSize(title, titleSize * 2);
    await atTextSize(journal.getByRole("search"), fieldSize * 2);
    await field.focus();
    await expect(async () => {
      const grownTitle = await boxOf(title);
      const shown = await boxOf(pill);
      expect(overlap(shown, grownTitle), `the field over the grown title at ${width}px`).toBe(
        false,
      );
      if (grownTitle.x + grownTitle.width < beside.x) {
        expect(shown.y, `the field, on the title's line at ${width}px`).toBeCloseTo(beside.y, 0);
      } else {
        expect(shown.y, `the field, under the title at ${width}px`).toBeGreaterThanOrEqual(
          grownTitle.y + grownTitle.height,
        );
      }
      expect(shown.width, `the field's width at twice the text size at ${width}px`).toBeCloseTo(
        beside.width,
        0,
      );
    }).toPass({ timeout: 2_000 });
    const room = await placeholderRoom(field);
    expect(room.drawn, `the placeholder, whole in the field at ${width}px`).toBeLessThanOrEqual(
      room.room,
    );
  }
});

test("from 720px to 1023px the field is always on a line of its own under the Journal's title, the column's width, and using it moves nothing", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone the field is a screen of its own, opened by a button.");
  await page.goto("/");
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  const title = journal.getByRole("heading", { name: "Journal", exact: true });
  const field = journal.getByRole("searchbox", { name: "Search this Context", exact: true });
  const pill = field.locator("..");
  await expect(field).toBeVisible();
  for (const width of [720, 768, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    const column = await boxOf(journal);
    const titled = await boxOf(title);
    const rest = await boxOf(pill);
    expect(rest.y, `the field under the title at ${width}px`).toBeGreaterThanOrEqual(
      titled.y + titled.height,
    );
    expect(rest.x, `the field's start at ${width}px`).toBeCloseTo(column.x + 20, 0);
    expect(rest.width, `the field's width at ${width}px`).toBeCloseTo(column.width - 40, 0);

    await field.fill("Northwind renewal");
    await expect(journal.getByRole("group", { name: "Narrow the search" })).toBeVisible();
    expect(await boxOf(pill), `the field in use at ${width}px`).toEqual(rest);
    // What is asked shows whole, beside the clear button and the Esc key cap.
    expect(
      await field.evaluate((input) => input.scrollWidth - input.clientWidth),
      `the words asked, past the field at ${width}px`,
    ).toBeLessThanOrEqual(0);
    await field.press("Escape");
    await expect(field).toHaveValue("");
  }
});
