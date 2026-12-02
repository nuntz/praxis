import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./released.ts";

// Every size and line height in the screen's stylesheet comes from a type token (`--type-<name>`,
// `--size-<name>`, `--line-<name>`), or is relative to what it sits in (`inherit`, `em`), so text in
// one role is drawn the same in each column. A Task's page's fields, an Entry's page's words and
// the composers' line were once typed in px, a copy of a token's value that a change to the token
// would have left behind.
//
// The one px value is the touch screen's floor, DESIGN.md's Do: a field a finger can reach is 16px
// or larger, so the page does not zoom. It is no role's size, and stays as DESIGN.md writes it.
//
// It reads the stylesheet as written, its comments left out, and only `font-size` and
// `line-height` declarations: the `font` shorthand takes a token everywhere already.

const styles = readFileSync(join(root, "apps/pwa/src/styles.css"), "utf8");

/** The touch screen's floor for a field, written once with the `!important` it needs. */
const FLOOR = "font-size: 16px !important";

/** Each `font-size` or `line-height` declared other than from a token or relative, as written. */
function typedSizes(css: string): string[] {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...uncommented.matchAll(/(?<![\w-])(?:font-size|line-height)\s*:\s*([^;}]+)/g)]
    .filter(([declaration, value]) => {
      if (declaration.trim() === FLOOR) return false;
      const written = value?.trim().replace(/\s*!important$/, "") ?? "";
      return !/^(var\(--(type|size|line)-[\w-]+\)|inherit|[\d.]+(em|lh)|normal)$/.test(written);
    })
    .map(([declaration]) => declaration.trim());
}

test("every size and line height in the screen's stylesheet is a type token, relative, or the touch floor", () => {
  expect(typedSizes(styles)).toEqual([]);
});

test("a size or line height typed in px or rem is reported; tokens, relative values, the floor and comments are not", () => {
  const css = `
    /* Once typed: font-size: 17px; */
    .words code { font-size: 0.88em; }
    .composer textarea { line-height: var(--line-words); }
    .entry-page-words { font-size: var(--size-words); }
    .stamp { line-height: 1lh; } .row { line-height: inherit; }
    :is(input, textarea) { font-size: 16px !important; }
    .said { line-height: 18px; }
    .field { font-size: 1rem; }
    .page-add input { font-size: 16px; }
  `;
  expect(typedSizes(css)).toEqual(["line-height: 18px", "font-size: 1rem", "font-size: 16px"]);
});
