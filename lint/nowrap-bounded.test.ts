import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./released.ts";

// Text the screen keeps on one line never runs past its box: each `white-space: nowrap` or `pre`
// rule bounds what it keeps there, in the same rule, by an `overflow` that cuts or scrolls it, or
// its selector is listed below with why it needs none (DESIGN.md, Layout). A `text-overflow` or a
// `max-width` alone is no bound: the one cuts nothing while overflow is visible, and the line runs
// past the other's width. Once each part of a
// search hit's line was kept to one line with no bound, and at twice the text size on a 320px phone
// Attention's flag ran 75px past its card: no journey draws text larger than the screen's own sizes,
// so only review caught it. A rule added unbounded is bounded or listed with its reason, the reason
// checked with the text at twice its size at 320px (`atTextSize()` in `e2e/fixtures.ts`).
//
// It reads the stylesheet as written, its comments left out, rule by rule: a bound set in another
// rule for the same element, or on an ancestor, is a reason to list, never read as a bound.

const styles = readFileSync(join(root, "apps/pwa/src/styles.css"), "utf8");

/** The unbounded rules that need no bound, by selector as written, and why. */
const NEEDS_NO_BOUND: Record<string, string> = {
  ".words :is(th, td.figure)":
    "a table's header cells and figures stay inside the table's scroller, which scrolls sideways what is wider than its column (e2e/targets-and-tables.spec.ts)",
  ".attention-row-part":
    "a part of a row's mark, kept whole on its line: the row makes room for it, and puts the mark under its title where even its second line runs past the row (roomFor in AttentionRows.tsx, e2e/worst-case.spec.ts)",
  "button.record-button":
    "one short word beside its icon, which stays inside its composer at twice its size at 320px (e2e/worst-case.spec.ts)",
  ".entry-page-edited":
    "two short words, and the box holding them is never narrower than they are: an Entry's page puts Save on a line of its own first (e2e/worst-case.spec.ts)",
};

/** A declaration that bounds what is kept on one line: what runs past is cut, or scrolls. */
const BOUND = /(?<![\w-])overflow(?:-x|-inline)?\s*:\s*(?!visible\b)[\w-]/;

/**
 * A declaration that keeps text on one line: `white-space`, or the `text-wrap` it is shorthand of,
 * at `nowrap` or `pre`, never `pre-wrap` or `pre-line`.
 */
const ONE_LINE = /(?<![\w-])(?:white-space|text-wrap(?:-mode)?)\s*:[^;}]*\b(?:nowrap|pre)\b(?!-)/;

/** The selector of each rule keeping text on one line with no bound, unless it is listed. */
function unbounded(css: string, listed: Record<string, string>): string[] {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  // The innermost blocks: a rule inside an at-rule is read with its own selector alone.
  return [...uncommented.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => ONE_LINE.test(body ?? ""))
    .filter(([, , body]) => !BOUND.test(body ?? ""))
    .map(([, selector]) => (selector ?? "").trim().replace(/\s+/g, " "))
    .filter((selector) => !(selector in listed));
}

test("every rule in the screen's stylesheet that keeps text on one line bounds it, or is listed with why it needs no bound", () => {
  expect(unbounded(styles, NEEDS_NO_BOUND)).toEqual([]);
});

test("each rule the list names keeps text on one line with no bound, so a reason outlives no rule", () => {
  const unlisted = unbounded(styles, {});
  expect(Object.keys(NEEDS_NO_BOUND).filter((selector) => !unlisted.includes(selector))).toEqual(
    [],
  );
});

test("a bounded rule passes, an unlisted unbounded one fails, and a listed one passes", () => {
  const css = `
    /* A comment is not read: .gone { white-space: nowrap; } */
    .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .scrolls { overflow-x: auto; white-space: pre; }
    .shown { overflow: visible; white-space: nowrap; }
    .narrow { max-width: 40%; white-space: nowrap; }
    .ellipsis { text-overflow: ellipsis; text-wrap: nowrap; }
    .preformatted { white-space: pre; }
    .kept { white-space: pre-wrap; }
    .flag,
    .mark   > .part { white-space: nowrap; }
    .row { flex-wrap: nowrap; }
    @media (width < 720px) {
      .listed { white-space: nowrap; }
      .wrapped { white-space: normal; }
    }
  `;
  const unlisted = [".shown", ".narrow", ".ellipsis", ".preformatted", ".flag, .mark > .part"];
  expect(unbounded(css, { ".listed": "short enough" })).toEqual(unlisted);
  expect(unbounded(css, {})).toEqual([...unlisted, ".listed"]);
});
