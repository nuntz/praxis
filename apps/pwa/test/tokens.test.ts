import { describe, expect, test } from "bun:test";
import { ACCENTS as DOMAIN_ACCENTS } from "@praxis/domain";
import {
  ACCENTS,
  type ColorToken,
  colors,
  moreContrast,
  type Theme,
  tokensCss,
  typography,
} from "../src/design/tokens.ts";

// Every text pairing the design system names, in light and in dark, is at least 4.5:1 (WCAG 2.2
// AA, section 8.11). The screen's own accessibility check sees only the accent it shows, so the
// six accents are checked here, each against the grounds its usage note puts it on.

/** WCAG 2.2's relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const channel = (at: number) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

const tints = ACCENTS.map((accent) => `${accent}-tint` as const);

/** Each text colour, and the grounds it is named on. */
const pairings: [ColorToken, ColorToken[]][] = [
  ["ink", ["ground", "surface", "inset", "notice", "match", ...tints]],
  ["muted", ["ground", "surface", "inset"]],
  // Overdue on a row of Attention, and on that row hovered, a step off inset to ground's tone.
  ["warn", ["ground", "surface", "inset"]],
  // The "Jump to latest" pill and a set search chip, the reverse of ink on surface.
  ["surface", ["ink"]],
  // A composer's label, a Mention, and Record's word while it has nothing to send.
  ...ACCENTS.map((accent): [ColorToken, ColorToken[]] => [accent, ["surface", `${accent}-tint`]]),
  ...ACCENTS.map((accent): [ColorToken, ColorToken[]] => ["on-accent", [accent]]),
  // The End Call button's icon, on its solid warn: warn's one fill.
  ["on-accent", ["warn"]],
];

const cases = (["light", "dark"] as Theme[]).flatMap((theme) =>
  pairings.flatMap(([text, grounds]) => grounds.map((ground) => [theme, text, ground] as const)),
);

describe("every text pairing is at least 4.5:1", () => {
  test.each(cases)("in %s, %s on %s", (theme, text, ground) => {
    expect(contrast(colors[text][theme], colors[ground][theme])).toBeGreaterThanOrEqual(4.5);
  });
});

// A composer's send with nothing to send is the accent's icon on the accent's tint, with no fill of
// its own: a mark the person must still see, so at least 3:1, WCAG 2.2's bar for a non-text mark.
// The accent's 4.5:1 as text on its tint implies it today; it is its own bar should that one change.
// Record's word beside it is the accent as text on its tint, among the pairings above.
const atRestCases = (["light", "dark"] as Theme[]).flatMap((theme) =>
  ACCENTS.map((accent) => [theme, accent] as const),
);

describe("a composer's send with nothing to send", () => {
  test.each(atRestCases)("in %s, %s's icon on its tint is at least 3:1", (theme, accent) => {
    expect(contrast(colors[accent][theme], colors[`${accent}-tint`][theme])).toBeGreaterThanOrEqual(
      3,
    );
  });
});

// A composer's 1.5px border and its focus ring are the accent, and on a phone the composer stands
// on the ground, so the accent there is a mark the person must see: at least 3:1, WCAG 2.2's bar
// for a non-text mark. Each accent measures 5.03:1 at least today; this is its own bar.
describe("a composer's border and focus ring on a phone", () => {
  test.each(atRestCases)("in %s, %s on ground is at least 3:1", (theme, accent) => {
    expect(contrast(colors[accent][theme], colors.ground[theme])).toBeGreaterThanOrEqual(3);
  });
});

test("a known pairing measures as WCAG gives it", () => {
  // Black on white is 21:1 and a colour on itself 1:1, by the formula's own ends.
  expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21);
  expect(contrast("#2B55C4", "#2B55C4")).toBe(1);
});

describe("the accents", () => {
  test("are the set the Deployment tools take", () => {
    expect([...ACCENTS]).toEqual([...DOMAIN_ACCENTS]);
  });
});

// Asked for more contrast, a hairline is the edge of what stands above what is under it, such as
// Attention over the Journal in between: at least 3:1, WCAG 2.2's bar for a non-text mark, on every
// ground it is drawn on.
const hairlineCases = (["light", "dark"] as Theme[]).flatMap((theme) =>
  (["ground", "surface", "inset"] as const).map((ground) => [theme, ground] as const),
);

// An empty field shows nothing but its edge, so the edge is the mark that says a field is there:
// at least 3:1, WCAG 2.2's bar for a non-text mark, against the surface round it and the inset
// ground inside it (section 8.11). A field on an Entry's page is one too, its ring between its
// fill and the page round it: inset within surface from 720px up, and on a phone surface within
// the ground. So is a date field on a Task's or a Project's page: surface within its line's inset
// from 720px up, and on a phone inset within its line's surface. The same `edge` draws where a
// table or a code block in the words is cut: a code block's inset on one side of it, and the
// surface or the phone's ground round the words on the other, so a cut is seen and never read as
// the whole.
const fieldEdgeCases = (["light", "dark"] as Theme[]).flatMap((theme) =>
  (["ground", "surface", "inset"] as const).map((ground) => [theme, ground] as const),
);

describe("a field's edge, and a cut table's or code block's", () => {
  test.each(fieldEdgeCases)("in %s, against %s, is at least 3:1", (theme, ground) => {
    expect(contrast(colors.edge[theme], colors[ground][theme])).toBeGreaterThanOrEqual(3);
  });
});

describe("a hairline, with more contrast asked for", () => {
  test.each(hairlineCases)("in %s, on %s, is at least 3:1", (theme, ground) => {
    const hairline = colors[moreContrast.rule][theme];
    expect(contrast(hairline, colors[ground][theme])).toBeGreaterThanOrEqual(3);
  });
});

// Text follows the browser's own font size, and nothing else does (DESIGN.md, the Browser's Size
// Rule): at its usual 16px each rem is the px its style names.
test("each type style's size and line are written in rem, a sixteenth of its px, and every space and corner in px", () => {
  const written = new Map(
    [...tokensCss().matchAll(/--([\w-]+): ([^;]+);/g)].map(([, name, value]) => [name, value]),
  );
  for (const [name, { size, line }] of Object.entries(typography)) {
    expect(written.get(`size-${name}`), name).toBe(`${size / 16}rem`);
    expect(written.get(`line-${name}`), name).toBe(`${line / 16}rem`);
    expect(written.get(`type-${name}`), name).toContain(` ${size / 16}rem/${line / 16}rem `);
  }
  for (const name of ["space-4", "panel-inset", "radius-md", "radius-pill"]) {
    expect(written.get(name), name).toMatch(/^\d+px$/);
  }
});
