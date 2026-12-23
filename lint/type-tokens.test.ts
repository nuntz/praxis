import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./released.ts";

// Every size in the screen's stylesheet comes from a style's size token (`--size-<name>`) and every
// line height from its line token (`--line-<name>`), or is relative to what it sits in (`inherit`,
// `em`), so text in one role is drawn the same in each column. The other token of the pair, or the
// `font` shorthand's `--type-<name>`, is a mistake: a size at a line's height, or no size at all. A Task's page's fields, an Entry's page's words and
// the composers' line were once typed in px, a copy of a token's value that a change to the token
// would have left behind.
//
// The tokens are in rem, so all text follows the browser's own font size (DESIGN.md, Typography). A
// rem typed here would follow it too, and still be a copy of a token's value.
//
// The one typed value is the touch screen's floor, DESIGN.md's Do: a field a finger can reach is
// 16px or larger at any browser font size, so the page does not zoom. It is the larger of 16px and
// either the browser's own size, `1rem`, or the size token the field is drawn in, always with the
// `!important` no field's own rule may go under. A field held at that size whose words wrap holds
// its line too: the larger of its style's line token and some `em` of the field's own text.
//
// It reads the stylesheet as written, its comments left out, and only `font-size` and
// `line-height` declarations: the `font` shorthand takes a token everywhere already.

const styles = readFileSync(join(root, "apps/pwa/src/styles.css"), "utf8");

/** A value from the property's own token, or relative to what it sits in. */
const FROM_A_TOKEN = {
  "font-size": /^(var\(--size-[\w-]+\)|inherit|[\d.]+em)$/,
  "line-height": /^(var\(--line-[\w-]+\)|inherit|[\d.]+em)$/,
};

/**
 * The touch screen's floor: the larger of 16px and the browser's own size, or a style's, and for a
 * line the larger of some `em` and a style's.
 */
const FLOOR = {
  "font-size": /^max\(16px, (1rem|var\(--size-[\w-]+\))\) !important$/,
  "line-height": /^max\([\d.]+em, var\(--line-[\w-]+\)\) !important$/,
};

/** Each `font-size` or `line-height` declared other than from a token or relative, as written. */
function typedSizes(css: string): string[] {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...uncommented.matchAll(/(?<![\w-])(font-size|line-height)\s*:\s*([^;}]+)/g)]
    .filter(([, property, value]) => {
      const written = value?.trim().replace(/\s+/g, " ") ?? "";
      if (FLOOR[property as keyof typeof FLOOR].test(written)) return false;
      const own = FROM_A_TOKEN[property as keyof typeof FROM_A_TOKEN];
      return !own.test(written.replace(/ !important$/, ""));
    })
    .map(([declaration]) => declaration.trim());
}

test("every size and line height in the screen's stylesheet is a type token, relative, or the touch floor", () => {
  expect(typedSizes(styles)).toEqual([]);
});

test("a size or line height typed in px or rem, or from the other property's token, is reported; its own token, relative values, the floor and comments are not", () => {
  const css = `
    /* Once typed: font-size: 17px; */
    .words code { font-size: 0.88em; }
    .composer textarea { line-height: var(--line-words); }
    .entry-page-words { font-size: var(--size-words) !important; }
    .row { line-height: inherit; }
    :is(input, textarea) { font-size:max(16px,  1rem)  !important; }
    .title-field { font-size: max(16px, var(--size-column-title)) !important; }
    .title-field { line-height: max(1.25em, var(--line-column-title)) !important; }
    .line-floored { line-height: max(1.5em, var(--line-words)); }
    .line-in-px { line-height: max(26px, var(--line-words)) !important; }
    .stuck { font-size: 16px !important; }
    .floored { font-size: max(16px, 1rem); }
    .low { font-size: max(12px, 1rem) !important; }
    .too-large { font-size: max(16px, 1.25rem) !important; }
    .said { line-height: 18px; }
    .tall { line-height: 16px !important; }
    .field { font-size: 1rem; }
    .page-add input { font-size: 16px; }
    .at-a-line { font-size: var(--line-words); }
    .no-size { font-size: var(--type-words); }
    .at-a-size { line-height: var(--size-words); }
  `;
  expect(typedSizes(css)).toEqual([
    "line-height: max(1.5em, var(--line-words))",
    "line-height: max(26px, var(--line-words)) !important",
    "font-size: 16px !important",
    "font-size: max(16px, 1rem)",
    "font-size: max(12px, 1rem) !important",
    "font-size: max(16px, 1.25rem) !important",
    "line-height: 18px",
    "line-height: 16px !important",
    "font-size: 1rem",
    "font-size: 16px",
    "font-size: var(--line-words)",
    "font-size: var(--type-words)",
    "line-height: var(--size-words)",
  ]);
});
