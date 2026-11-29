import { describe, expect, test } from "bun:test";
import { shownAboveKeyboard } from "../src/above-keyboard.ts";

// What of a column is shown above a phone's on-screen keyboard, from the visual viewport's reading.
// Playwright's phone emulation has no keyboard (section 13), so iOS's own readings are given here
// as the real-phone loop read them.

/** A phone's column, the whole of its screen: 844px tall from the top. */
const column = { top: 0, bottom: 844 };

describe("shownAboveKeyboard", () => {
  test("iOS, having scrolled the page under its keyboard, shows the column from the screen's top", () => {
    // As the real-phone loop read it: pageTop 330, scrollY 330, and offsetTop 330, from the page's top.
    const shown = shownAboveKeyboard(column, { pageTop: 330, scrollY: 330, height: 384, scale: 1 });
    expect(shown).toEqual({ top: 0, bottom: 384 });
  });

  test("a browser that follows the standard shows the column from its offsetTop", () => {
    // offsetTop 70, which is pageTop less scrollY: the visual viewport 70px down the layout one.
    const below = { top: 56, bottom: 844 };
    const shown = shownAboveKeyboard(below, { pageTop: 400, scrollY: 330, height: 384, scale: 1 });
    expect(shown).toEqual({ top: 70, bottom: 454 });
  });

  test("a column wholly under the keyboard has nothing shown, at its top", () => {
    const low = { top: 500, bottom: 844 };
    expect(shownAboveKeyboard(low, { pageTop: 0, scrollY: 0, height: 384, scale: 1 })).toEqual({
      top: 500,
      bottom: 500,
    });
  });

  test("a page pinched in has none of the column under the keyboard, wherever it is panned", () => {
    expect(shownAboveKeyboard(column, { pageTop: 500, scrollY: 0, height: 200, scale: 2 })).toEqual(
      column,
    );
    expect(shownAboveKeyboard(column, { pageTop: 120, scrollY: 0, height: 200, scale: 2 })).toEqual(
      column,
    );
  });

  test("a scale a hair over 1, as WebKit gives after a rotation, is a rounding, not a pinch", () => {
    // The keyboard up, as in iOS's reading above, with the scale read as 1.005.
    const shown = shownAboveKeyboard(column, {
      pageTop: 330,
      scrollY: 330,
      height: 384,
      scale: 1.005,
    });
    expect(shown).toEqual({ top: 0, bottom: 384 });
  });
});
