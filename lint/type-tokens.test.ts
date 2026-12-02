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
// The one px value is the touch screen's floor, DESIGN.md's Do: a field a finger can reach is 16px
// or larger, so the page does not zoom. It is written once, with the `!important` no field's own
// rule may go under, and stays as DESIGN.md writes it. A field the floor leaves out, as the field
// that adds a Task on an Entry's page is, takes its 16px from Body on a phone, the role it is drawn
// in there.
//
// It reads the stylesheet as written, its comments left out, and only `font-size` and
// `line-height` declarations: the `font` shorthand takes a token everywhere already.

const styles = readFileSync(join(root, "apps/pwa/src/styles.css"), "utf8");

/** A value from the property's own token, or relative to what it sits in. */
const FROM_A_TOKEN = {
  "font-size": /^(var\(--size-[\w-]+\)|inherit|[\d.]+em)$/,
  "line-height": /^(var\(--line-[\w-]+\)|inherit|[\d.]+em)$/,
};

/** Each `font-size` or `line-height` declared other than from a token or relative, as written. */
function typedSizes(css: string): string[] {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...uncommented.matchAll(/(?<![\w-])(font-size|line-height)\s*:\s*([^;}]+)/g)]
    .filter(([, property, value]) => {
      const written = value?.trim().replace(/\s+/g, " ") ?? "";
      // The touch screen's floor.
      if (property === "font-size" && written === "16px !important") return false;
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
    :is(input, textarea) { font-size:16px  !important; }
    .said { line-height: 18px; }
    .tall { line-height: 16px !important; }
    .field { font-size: 1rem; }
    .page-add input { font-size: 16px; }
    .at-a-line { font-size: var(--line-words); }
    .no-size { font-size: var(--type-words); }
    .at-a-size { line-height: var(--size-words); }
  `;
  expect(typedSizes(css)).toEqual([
    "line-height: 18px",
    "line-height: 16px !important",
    "font-size: 1rem",
    "font-size: 16px",
    "font-size: var(--line-words)",
    "font-size: var(--type-words)",
    "line-height: var(--size-words)",
  ]);
});
