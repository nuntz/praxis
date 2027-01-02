import AxeBuilder from "@axe-core/playwright";
import {
  type APIRequestContext,
  type APIResponse,
  test as base,
  expect,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
  type WebSocketRoute,
} from "@playwright/test";
import {
  type Accent,
  type ClockFold,
  type ContextListing,
  conversationAddress,
  type LiveMessage,
  type MessagesPage,
  type RunCall,
  type Spend,
} from "@praxis/domain";

/** WCAG 2.2 AA, and the levels under it (section 8.11). */
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * The Contexts the journey now running made, by `makeContext()` or by the screen's own form, said by
 * `madeOnScreen()`, by id: a worker runs one journey at a time.
 */
const madeHere = new Set<string>();

/**
 * Every journey ends with an automated accessibility check of the screen as it was left, in light
 * and in dark (section 13). A journey that failed or was skipped is not checked on top, and none is
 * under load (`test:e2e:stress`), where the check took the time the journeys need, and what it
 * would find, the push's own run finds.
 */
export const test = base.extend<{
  leavesNoContext: undefined;
  accessible: undefined;
  throwsNothing: undefined;
}>({
  /**
   * The Contexts in `madeHere` are deleted once the journey that made them has ended, whether it
   * passed or not. The switcher and Settings list every Context of the one Deployment, and the
   * accessibility check takes time in step with what is listed: with over a thousand left by the
   * journeys before it, the check of one that ends on that list ran past the test's time on CI's
   * runner. First of the fixtures, so it is torn down last, its page checked, and with a
   * time of its own: in the test's, a check that ran out of it left no clean-up after it. A Context
   * that refuses to go, as one with a Run still going does, or whose deletion fails, is left and
   * said so in the run's output, and the journey stands as it ended: one only crowds the list a
   * little, and many would bring that slow check back.
   */
  leavesNoContext: [
    async ({ playwright, baseURL }, use) => {
      madeHere.clear();
      await use(undefined);
      if (madeHere.size === 0) return;
      // Its three calls, one after another, give up within the fixture's own time.
      const request = await playwright.request.newContext({
        ...(baseURL !== undefined && { baseURL }),
        timeout: 4_000,
      });
      const saidLeft = (what: string, why: string) => console.warn(`${what} left: ${why}`);
      try {
        // Listed again for its name, which the journey may have changed, and which deleting it asks.
        const listed = (await contextsListed(request)).filter(({ id }) => madeHere.has(id));
        await Promise.all(
          listed.map(async ({ id, name }) => {
            try {
              // One whose retiring is refused is refused its deletion too, which says so.
              await send(request, deploymentToolPath("retire_context"), { id });
              const gone = await send(request, deploymentToolPath("delete_context"), { id, name });
              if (!gone.ok) saidLeft(`The Context ${name} is`, JSON.stringify(gone));
            } catch (error) {
              saidLeft(`The Context ${name} may be`, String(error));
            }
          }),
        );
      } catch (error) {
        saidLeft(`The journey's ${madeHere.size} Contexts are`, String(error));
      } finally {
        await request.dispose();
      }
    },
    { auto: true, timeout: 15_000 },
  ],
  /**
   * A journey fails on an error thrown on any page of its context, with each error's message and
   * stack, though the screen looks right after it. `SettlingField` once sent a pick from its
   * cleanup as the page was torn down, Solid threw and the page stayed open, and the journey said
   * only that a dialog was not shown: the throw came to light four probe runs later. A throw is
   * thrown again outside the journey's own awaits, which Playwright takes as the test's failure and
   * stops it there, so it fails on the throw and not on what the throw left undone. A throw that
   * lands as the journey ends, after its body, fails it in teardown.
   */
  throwsNothing: [
    async ({ context }, use) => {
      const thrown: Error[] = [];
      let reported = 0;
      let rethrowing: ReturnType<typeof setTimeout> | undefined;
      const unreported = () => {
        const errors = thrown.slice(reported);
        reported = thrown.length;
        const [only] = errors;
        if (errors.length === 1 && only) return only;
        return new AggregateError(errors, `The page threw ${errors.length} times`);
      };
      context.on("weberror", (webError) => {
        const error = webError.error();
        const page = webError.page()?.url() ?? "a page closed since";
        const rethrown = new Error(`The page threw, at ${page}: ${error.name}: ${error.message}`);
        rethrown.stack = `${rethrown.message}\n${error.stack ?? "(no stack)"}`;
        thrown.push(rethrown);
        rethrowing ??= setTimeout(() => {
          throw unreported();
        });
      });
      await use(undefined);
      clearTimeout(rethrowing);
      if (thrown.length > reported) throw unreported();
    },
    { auto: true },
  ],
  accessible: [
    async ({ page }, use, testInfo) => {
      await use(undefined);
      if (testInfo.status !== "passed" || process.env.PRAXIS_E2E_STRESS) return;
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
        const found = violations.map(({ id, help, nodes }) => ({
          id,
          help,
          targets: nodes.map((node) => node.target.join(" ")),
        }));
        expect(found, `accessibility in ${colorScheme}`).toEqual([]);
      }
    },
    { auto: true },
  ],
});

export { expect };

/** DESIGN.md's `muted`, in the light theme the journeys run in. */
export const MUTED = "rgb(89, 96, 112)";

/** Whether the screen scrolls as a page: the page is taller than the window (section 8.2). */
export function scrollsAsAPage(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollHeight > document.documentElement.clientHeight,
  );
}

/** Where something shown is on the screen, and how large: a journey that measures it fails if not. */
export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("What is measured is shown");
  return box;
}

/**
 * Where several things shown are at one same moment, in the order given: told against each other,
 * what moves them all between two reads, as a list landing over them, never shows as one of them
 * moved.
 */
export async function boxesOf<T extends Locator[]>(
  page: Page,
  ...locators: T
): Promise<{ [K in keyof T]: { x: number; y: number; width: number; height: number } }> {
  const shown = await Promise.all(locators.map((locator) => locator.elementHandle()));
  const boxes = await page.evaluate(
    (elements) => elements.map((element) => element?.getBoundingClientRect().toJSON()),
    shown,
  );
  return boxes as { [K in keyof T]: { x: number; y: number; width: number; height: number } };
}

/**
 * The circle of a Task's round control, as drawn: by the control itself, by what it holds (a Task
 * found), or where the control is a target wider than its circle, after it (`::after`), as a
 * phone's Attention rows and a mouse's rows draw theirs.
 */
export function circleOf(
  control: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  return control.evaluate((input) => {
    const held = input.querySelector(".search-tick-circle");
    if (held) return held.getBoundingClientRect().toJSON();
    const own = input.getBoundingClientRect();
    const after = getComputedStyle(input, "::after");
    if (after.content === "none" || after.content === "normal") return own.toJSON();
    return {
      x: own.x + Number.parseFloat(after.left),
      y: own.y + Number.parseFloat(after.top),
      width: Number.parseFloat(after.width),
      height: Number.parseFloat(after.height),
    };
  });
}

/** What the screen drew a piece of text in, as computed: its size, line, weight and tracking. */
export async function typeOf(text: Locator) {
  return text.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      size: style.fontSize,
      line: style.lineHeight,
      weight: style.fontWeight,
      tracking: style.letterSpacing,
    };
  });
}

/**
 * Everything inside `scope`, itself included, drawn at a text size of `px`, as a person who sets
 * large text reads it, each line grown with its text. It is set on each element by script, for two
 * reasons: the screen's Content Security Policy refuses a style sheet added by `page.addStyleTag`,
 * and a part with a `font` of its own, as a Task's mark has, ignores a size set only on its line.
 * What the screen draws inside `scope` afterwards keeps its own size.
 */
export function atTextSize(scope: Locator, px: number) {
  return drawnLarger(scope, { px });
}

/** Everything inside `scope` at this many times its own size, set as `atTextSize` sets it. */
export function atTextTimes(scope: Locator, times: number) {
  return drawnLarger(scope, { times });
}

async function drawnLarger(scope: Locator, to: { px: number } | { times: number }) {
  await scope.evaluate((root, to) => {
    const elements = [root, ...root.querySelectorAll<HTMLElement | SVGElement>("*")];
    // Each read before any is set, since a size set on one changes what its children inherit.
    const drawn = elements.map((element) => {
      const style = getComputedStyle(element);
      return { element, size: Number.parseFloat(style.fontSize), line: style.lineHeight };
    });
    for (const { element, size: was, line } of drawn) {
      const size = "px" in to ? to.px : was * to.times;
      element.style.setProperty("font-size", `${size}px`, "important");
      if (line.endsWith("px") && was > 0) {
        const grown = (Number.parseFloat(line) * size) / was;
        // Not `important`, which an accessibility check reads as spacing a person cannot change.
        element.style.setProperty("line-height", `${grown}px`);
      }
    }
  }, to);
}

/**
 * What in the page and in this column spills past the screen's right edge, or scrolls sideways.
 * The edge is the Device's, since a phone's browser widens the page's own to fit what spills, and
 * zooms out to show it all: what the page measures of itself then always fits. `scrolling` are the
 * one-line fields whose words here are longer than they are, which each holds within itself, and
 * `cutShort` says that the column cuts lines short with an ellipsis, as a composer's label is, which
 * holds its overflow by design.
 */
export async function spills(
  page: Page,
  column: Locator,
  { scrolling = [], cutShort = false }: { scrolling?: Locator[]; cutShort?: boolean } = {},
) {
  const width = page.viewportSize()?.width;
  if (!width) throw new Error("The phone has a width");
  const fields = await Promise.all(scrolling.map((field) => field.elementHandle()));
  const within = (
    region: Element,
    { width, fields, cutShort }: { width: number; fields: unknown[]; cutShort: boolean },
  ) => {
    const named = (element: Element) =>
      `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 40)}"`;
    const found: string[] = [];
    if (document.documentElement.scrollWidth > width) {
      found.push(`the page, ${document.documentElement.scrollWidth}px wide in ${width}px`);
    }
    for (const element of [region, ...region.querySelectorAll("*")]) {
      const box = element.getBoundingClientRect();
      // Nothing shown, or a name kept for a screen reader alone, in a box of a pixel.
      if (box.width <= 1 && box.height <= 1) continue;
      // Search's chips are one row that scrolls sideways on a phone, by design (section 8.4).
      if (element.closest('[aria-label="Narrow the search"]')) continue;
      if (box.right > width + 0.5) found.push(`${named(element)} ends at ${box.right}px`);
      if (cutShort && getComputedStyle(element).textOverflow === "ellipsis") continue;
      if (fields.includes(element)) continue;
      if (element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0) {
        found.push(`${named(element)} scrolls sideways`);
      }
    }
    return found;
  };
  return column.evaluate(within, { width, fields, cutShort });
}

/** Which of these targets reach into one another, a switch's grown round its pill. */
export async function overlapping(targets: Locator[]): Promise<string[]> {
  const boxes = await Promise.all(
    targets.map(async (each) => {
      const box = await boxOf(each);
      const reach = await each.evaluate((element) =>
        element.getAttribute("role") === "switch"
          ? Number.parseFloat(getComputedStyle(element, "::before").height)
          : 0,
      );
      const grown = Math.max(0, (reach - box.height) / 2);
      return { named: `${each}`, ...box, y: box.y - grown, height: box.height + 2 * grown };
    }),
  );
  return boxes.flatMap((one, at) =>
    boxes
      .slice(at + 1)
      .filter(
        (other) =>
          one.x < other.x + other.width &&
          other.x < one.x + one.width &&
          one.y < other.y + other.height &&
          other.y < one.y + one.height,
      )
      .map((other) => `${one.named} and ${other.named}`),
  );
}

/**
 * A field drawn as tall as its words: nothing cut, nothing scrolled inside it, and no more room
 * than they take, read with the field at the height its words alone give it for a moment. Retried
 * a while, since a field may be sized again only after the layout that changed it.
 */
export async function asTallAsItsWords(field: Locator, named: string) {
  await expect(async () => {
    const drawn = await field.evaluate((area: HTMLTextAreaElement) => {
      const { clientHeight, scrollTop } = area;
      const height = area.style.height;
      area.style.height = "auto";
      const needed = area.scrollHeight;
      area.style.height = height;
      return { clientHeight, scrollTop, needed };
    });
    expect(drawn.scrollTop, `${named}, scrolled inside it`).toBe(0);
    expect(drawn.clientHeight, `${named}, as tall as its words`).toBe(drawn.needed);
  }).toPass({ timeout: 2_000 });
}

/** The phone's own width a page is opened at, the narrowest it is drawn at, and a wider one. */
const RESIZED = {
  own: { width: 390, height: 800 },
  narrowest: { width: 320, height: 800 },
  wider: { width: 600, height: 800 },
};

/** Open a page at the phone's own width before `keepsWholeAsResized` draws it at others. */
export function atThePhonesOwnWidth(page: Page) {
  return page.setViewportSize(RESIZED.own);
}

/**
 * A field on a page opened at the phone's own width stays as tall as its words while the page is
 * open: as opened, then drawn at 320px with twice its text size, on more lines, then widened to
 * 600px, on fewer, giving the room back (DESIGN.md, the One Line Rule).
 */
export async function keepsWholeAsResized(scope: Locator, field: Locator) {
  const page = scope.page();
  await asTallAsItsWords(field, "The field, as opened");
  const opened = await boxOf(field);

  const size = await field.evaluate((area) => Number.parseFloat(getComputedStyle(area).fontSize));
  await atTextSize(scope, size * 2);
  await page.setViewportSize(RESIZED.narrowest);
  await asTallAsItsWords(field, "The field, at 320px and twice its size");
  const large = await boxOf(field);
  expect(large.height, "the field, on more lines").toBeGreaterThan(opened.height);

  await page.setViewportSize(RESIZED.wider);
  await asTallAsItsWords(field, "The field, widened");
  expect((await boxOf(field)).height, "the field, on fewer lines").toBeLessThan(large.height);
}

/**
 * A quiet button as it is drawn everywhere (DESIGN.md, Buttons): a pill in `surface` with a `rule`
 * edge, its word in ink at 700 with no underline, at the button's height. In light.
 */
export async function drawnAsPill(button: Locator, testInfo: TestInfo, named: string) {
  const look = await button.evaluate((shown) => {
    const style = getComputedStyle(shown);
    return {
      fill: style.backgroundColor,
      edge: `${style.borderTopWidth} ${style.borderTopColor}`,
      round: style.borderTopLeftRadius,
      word: style.color,
      weight: style.fontWeight,
      underline: style.textDecorationLine,
    };
  });
  expect(look, named).toEqual({
    fill: "rgb(255, 255, 255)",
    edge: "1px rgb(213, 217, 224)",
    round: "999px",
    word: "rgb(26, 29, 35)",
    weight: "700",
    underline: "none",
  });
  expect((await boxOf(button)).height, `${named}'s height`).toBe(onPhone(testInfo) ? 44 : 40);
}

/**
 * A fold as it is drawn everywhere (DESIGN.md, Buttons): words in meta at 600 with no fill and no
 * underline, in muted unless `ink`, then its chevron, down while it is shut and up once it is open.
 * In light.
 */
export async function drawnAsFold(
  fold: Locator,
  named: string,
  { open, ink = false, filled = false }: { open: boolean; ink?: boolean; filled?: boolean },
) {
  const { fill, ...look } = await fold.evaluate((shown) => {
    const style = getComputedStyle(shown);
    const last = shown.lastElementChild;
    const turned = last && getComputedStyle(last).transform;
    return {
      fill: style.backgroundColor,
      type: `${style.fontWeight} ${style.fontSize}/${style.lineHeight}`,
      word: style.color,
      underline: style.textDecorationLine,
      chevron: last?.matches("svg.fold-chevron") && (turned === "none" ? "down" : "up"),
    };
  });
  expect(look, named).toEqual({
    type: "600 13px/18px",
    word: ink ? "rgb(26, 29, 35)" : MUTED,
    underline: "none",
    chevron: open ? "up" : "down",
  });
  if (!filled) expect(fill, `${named}'s fill`).toBe("rgba(0, 0, 0, 0)");
}

/**
 * An act that ends a line of text, as it is drawn everywhere (DESIGN.md, Buttons and the 44px Rule):
 * the one word in its line at 600, underlined, at the line's own size, its target a finger's or a
 * mouse's both ways, and its line no taller than its text.
 */
export async function endsItsLine(act: Locator, testInfo: TestInfo, named: string) {
  const { wide, high, lines, ...look } = await act.evaluate((shown) => {
    const line = shown.parentElement;
    if (!line) throw new Error("An act in text ends a line");
    const [own, its] = [getComputedStyle(shown), getComputedStyle(line)];
    const { width, height } = shown.getBoundingClientRect();
    const room =
      line.clientHeight - Number.parseFloat(its.paddingTop) - Number.parseFloat(its.paddingBottom);
    return {
      wide: width,
      high: height,
      lines: room / Number.parseFloat(its.lineHeight),
      underline: own.textDecorationLine,
      weights: `${own.fontWeight} in ${its.fontWeight}`,
      itsSize: own.fontSize === its.fontSize,
    };
  });
  expect(look, named).toEqual({ underline: "underline", weights: "600 in 400", itsSize: true });
  if (!onPhone(testInfo)) {
    await act.hover();
    await expect(act, `${named}, hovered`).toHaveCSS("text-decoration-thickness", "2px");
    await act.page().mouse.move(0, 0);
  }
  const target = onPhone(testInfo) ? 44 : 40;
  expect(high, `${named}'s target`).toBeGreaterThanOrEqual(target - 0.1);
  expect(wide, `${named}'s target, across`).toBeGreaterThanOrEqual(target);
  expect(Math.abs(lines - Math.round(lines)), `${named}'s line, ${lines} lines high`).toBeLessThan(
    0.06,
  );
}

/**
 * The ring of an act in text or a fold that has the focus, round its words as they are drawn, not
 * its target (DESIGN.md, Focus): with a mouse the 24px it is drawn at least, its target grown round
 * that, and on a touch screen its line, which its target is grown round.
 */
export async function ringedRoundItsWords(target: Locator, testInfo: TestInfo, named: string) {
  const { ring, line } = await target.evaluate((shown) => {
    const { outlineStyle, height } = getComputedStyle(shown, "::after");
    if (outlineStyle !== "solid") throw new Error("Its ring is drawn after it");
    const { lineHeight } = getComputedStyle(shown);
    return { ring: Number.parseFloat(height), line: Number.parseFloat(lineHeight) };
  });
  expect(ring, `${named}'s ring`).toBeCloseTo(onPhone(testInfo) ? line : Math.max(24, line), 1);
}

/**
 * A focused quiet pill is ringed round all of it (DESIGN.md, Buttons): the ring is the pill's own
 * outline, 2px off its edge, so it is as high as the pill and clear of its words on both sides,
 * and nothing cuts it.
 */
export async function ringedRoundThePill(pill: Locator, testInfo: TestInfo, named: string) {
  const cut = await outlineCut(pill);
  const { beside, ...ring } = await pill.evaluate((shown) => {
    const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(shown);
    const box = shown.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(shown);
    const words = range.getBoundingClientRect();
    return {
      outline: `${outlineStyle} ${outlineWidth}, ${outlineOffset} off`,
      high: box.height,
      beside: [words.left - box.left, box.right - words.right],
    };
  });
  expect(ring, `${named}'s ring`).toEqual({
    outline: "solid 2px, 2px off",
    high: onPhone(testInfo) ? 44 : 40,
  });
  // space-4 in from each side, and the edge's 1px: the pill is no wider than its words and that.
  for (const side of beside)
    expect(side, `${named}'s words, from the ring's side`).toBeCloseTo(17, 0);
  expect(cut, `${named}'s ring, cut`).toBe(0);
}

/**
 * The target of an act in text or a fold with a mouse, 40px high, grown round its line (DESIGN.md,
 * the 44px Rule): its words, and where its line ends, are where they are with the target drawn at
 * its old 24px, as it was before it grew. The page's policy takes no style sheet of the journey's, so the target's
 * own style draws it so for the measure.
 */
export async function grownRoundItsLine(target: Locator, named: string) {
  expect((await boxOf(target)).height, `${named}'s target`).toBe(40);
  const [grown, before] = await target.evaluate((shown) => {
    const placed = () => {
      const range = document.createRange();
      range.selectNodeContents(shown);
      const line = shown.parentElement;
      if (!line) throw new Error("What is grown is drawn on a line");
      return {
        words: range.getBoundingClientRect().top,
        lineEnds: line.getBoundingClientRect().bottom,
      };
    };
    const asGrown = placed();
    try {
      shown.style.setProperty("--target-grown", "0px", "important");
      shown.style.setProperty("min-height", "24px", "important");
      return [asGrown, placed()];
    } finally {
      shown.style.removeProperty("--target-grown");
      shown.style.removeProperty("min-height");
    }
  });
  expect(grown, `${named}'s words and its line`).toEqual(before);
}

/** Two targets on neighbouring lines that only meet, the one under never reaching into the one over. */
export async function targetsApart(over: Locator, under: Locator, named: string) {
  const above = await boxOf(over);
  expect((await boxOf(under)).y, named).toBeGreaterThanOrEqual(above.y + above.height - 0.5);
}

/**
 * The words of what is drawn on top at a point, as the person sees it there: what sticks or is
 * drawn over a scroller is checked by what shows at the edge it covers, not by its box alone.
 */
export function drawnAt(page: Page, x: number, y: number): Promise<string> {
  return page.evaluate(([atX, atY]) => document.elementFromPoint(atX, atY)?.textContent ?? "", [
    x,
    y,
  ] as const);
}

/**
 * Whether `target` is what is drawn on top at its middle, as `drawnAt()` asks of a point, for a
 * control with no words to tell it by, as an icon button: nothing sticking over it, as a day's
 * caption, covers it there.
 */
export function drawnOn(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const drawn = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return drawn !== null && element.contains(drawn);
  });
}

/**
 * What a triple-click on `target` selects, as a long press on a phone selects a word and its line:
 * the words of a button are not text to select, so it selects none of them. Each of its three
 * clicks presses the target, so a fold is left open after it.
 */
export async function tripleClickSelects(target: Locator): Promise<string> {
  await target.click({ clickCount: 3 });
  return target.page().evaluate(() => getSelection()?.toString() ?? "");
}

/**
 * How far below the top of Attention's column its first section starts, read while its said line
 * says nothing: the room the line is given while it says something comes on top of it.
 */
export async function firstSectionAt(attention: Locator): Promise<number> {
  const column = await boxOf(attention.locator(".attention-body"));
  return (await boxOf(attention.locator(".attention-section").first())).y - column.y;
}

/**
 * Attention scrolled to its top while its said line says something: its first section starts as
 * far below the line as it starts below the column's top at rest (`atRest`, from
 * `firstSectionAt`), so the room is the line's height, no less and no more, and its heading is
 * what is drawn there, not the line.
 */
export async function clearOfSaidLine(page: Page, attention: Locator, atRest: number) {
  const said = attention.getByRole("status").first();
  const first = attention.locator(".attention-section").first();
  await attention.locator(".attention-body").evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect
    .poll(async () => {
      const line = await boxOf(said);
      return Math.round((await boxOf(first)).y - (line.y + line.height));
    })
    .toBe(Math.round(atRest));
  const heading = first.getByRole("heading").first();
  const top = await boxOf(heading);
  const drawn = await drawnAt(page, top.x + top.width / 2, top.y + 1);
  expect(drawn).not.toBe("");
  await expect(heading).toContainText(drawn);
}

/**
 * The name of the part of a Task's or a Project's row in Attention that opens its page, found by
 * its title: "Open “<title>”", then the mark the row leads with, which changes with its state.
 */
export function opensPage(title: string): RegExp {
  return new RegExp(`^Open “${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}”`);
}

/** The months as a mark and a dated day write them, short. */
export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * A day as a Task's or a Project's mark says it whatever the Device's locale (section 8.3): "28
 * Nov", with its year, "28 Nov 2027", only when it is not in the year of `today`.
 */
export function markDay(day: string, today: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return `${date} ${MONTHS[month - 1]}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${year}`}`;
}

/** The day `days` after a day, by the calendar. */
export function dayAfter(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

/** The day an instant falls on in a zone, `YYYY-MM-DD`. */
export function dayIn(at: number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);
}

/** The Device's time zone, and a Context's zone where now falls on another day. */
export type ZonesApart = { device: string; zone: string };

/**
 * A zone for a Context where the next ten minutes fall on another day than on the Device, and the
 * Device's zone: the project's, or, in the ten minutes before its midnight, a zone hours from its
 * own. Across the Device's midnight no zone on Earth is on neither of its two days, so the Device
 * stands elsewhere until it is past. None of these zones keeps summer time, so a day in each is 24
 * hours: Kiritimati is 14 hours ahead of UTC, Pago Pago 11 behind, Tokyo 9 ahead and Kolkata 5½.
 */
export function zonesApart(projectZone: string, now: number): ZonesApart {
  for (const device of [projectZone, "Asia/Tokyo", "Asia/Kolkata"]) {
    const zone = ["Pacific/Pago_Pago", "Pacific/Kiritimati"].find((each) =>
      [now, now + 10 * 60 * 1000].every((at) => dayIn(at, each) !== dayIn(at, device)),
    );
    if (zone !== undefined) return { device, zone };
  }
  throw new Error(`No zone on another day than ${projectZone} now, nor than its stand-ins`);
}

/**
 * The journeys whose Context is on another day than the Device: each takes the two zones from
 * `zonesApart`, and its page is in the Device's, which is the project's away from its midnight. A
 * journey that takes none has its page in that zone all the same, so a file of days journeys runs
 * every one of them under it.
 */
export const testOnDaysApart = test.extend<{ zonesApart: ZonesApart }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads which fixtures it takes from it.
  zonesApart: async ({}, use, testInfo) => {
    await use(zonesApart(testInfo.project.use.timezoneId as string, Date.now()));
  },
  timezoneId: async ({ zonesApart: chosen }, use) => {
    await use(chosen.device);
  },
});

/** Today in a Context, by its settings, as the server keeps it there. */
export async function todayOf(page: Page, id: string): Promise<string> {
  const { today } = await callContextTool(page, id, "get_settings", {});
  if (typeof today !== "string") throw new Error("The Context's settings say its today");
  return today;
}

/** A write the screen sends as `act` does, once its answer is in: it was accepted. */
export async function accepted(page: Page, tool: string, act: () => Promise<void>) {
  const answer = page.waitForResponse(new RegExp(`/tools/${tool}$`));
  await act();
  expect((await (await answer).json()).ok).toBe(true);
}

/**
 * What the Conversation says out of sight, through the screen's one region (section 8.11), found
 * only where a screen reader hears it: drawn, and under nothing made inert, so words in a column
 * hidden behind a phone's tab or the side panel's are never found. Words given as a
 * string are the region's whole; as a pattern, any of it.
 */
export function heard(page: Page, words: string | RegExp): Locator {
  const whole =
    typeof words === "string"
      ? new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)
      : words;
  return page
    .locator("[aria-live]:not([inert] *)")
    .filter({ visible: true })
    .filter({ hasText: whole });
}

/**
 * From now, how many times the screen's regions have come to say `words`: each saying of them
 * counts, the same words said again too. Words given as a string are the region's whole; as a
 * pattern, any of it.
 */
export async function timesSaid(
  page: Page,
  words: string | RegExp,
): Promise<() => Promise<number>> {
  const key = `said-${crypto.randomUUID()}`;
  const pattern = typeof words === "string" ? null : { source: words.source, flags: words.flags };
  await page.evaluate(
    ({ key, words, pattern }) => {
      const counts = window as unknown as Record<string, number>;
      counts[key] = 0;
      const says = (text: string) =>
        pattern === null ? text === words : new RegExp(pattern.source, pattern.flags).test(text);
      for (const region of document.querySelectorAll("[aria-live]")) {
        new MutationObserver(() => {
          if (says(region.textContent ?? "")) counts[key] = (counts[key] ?? 0) + 1;
        }).observe(region, { childList: true, characterData: true, subtree: true });
      }
    },
    { key, words: typeof words === "string" ? words : "", pattern },
  );
  return async () => {
    const said = await page.evaluate(
      (key) => (window as unknown as Record<string, number | undefined>)[key],
      key,
    );
    // A count the page lost, as one reloaded since loses it, fails as missing rather than as none.
    if (said === undefined) throw new Error(`The page no longer counts what is said (${key})`);
    return said;
  };
}

/** Two frames, so what a read changed is drawn. */
export function drawn(page: Page) {
  return page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

/** Whether a journey runs on a phone, which shows one column at a time behind three tabs. */
export function onPhone(testInfo: TestInfo): boolean {
  return testInfo.project.name === "phone";
}

/** The focus is on nothing, as after a press on what takes none. */
export async function onNothing(page: Page) {
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
}

/** Two frames drawn, so what a key, a press or a read did meanwhile has been drawn too. */
export const twoFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

/**
 * A column brought into view by its tab: on a phone, which shows one column at a time, by the
 * phone's; from 720px to 1799px by the side panel's, which shows Attention or the Agent's beside
 * the Journal, always in view, as on a phone held sideways. From 1800px every column is in view
 * already. A tab's name begins with its column's, and may go on with its count or its marks.
 */
export async function showTab(
  page: Page,
  testInfo: TestInfo,
  tab: "Attention" | "Journal" | "Agent",
) {
  const name = new RegExp(`^${tab}`);
  if (onPhone(testInfo) && !sidePanelShown(page)) {
    await page.getByRole("navigation", { name: "Tabs" }).getByRole("button", { name }).click();
    return;
  }
  if (tab === "Journal" || !sidePanelShown(page)) return;
  // Shown already, as Attention stays beside the Journal, it is not pressed again: Attention's
  // tab would take it back to its list.
  const button = page.getByRole("navigation", { name: "Side panel" }).getByRole("button", { name });
  if ((await button.getAttribute("aria-current")) !== "true") await button.click();
}

/**
 * The Agent tab at the window's width now: the side panel's, of the column shown, from 720px to
 * 1799px; the phone's below. Its name begins with "Agent", and goes on with its marks.
 */
export function agentTab(page: Page): Locator {
  return tabsNow(page).getByRole("button", { name: /^Agent/ });
}

/** The Attention tab, as `agentTab()` finds the Agent's: its name goes on with its count and mark. */
export function attentionTab(page: Page): Locator {
  return tabsNow(page).getByRole("button", { name: /^Attention/ });
}

/** The tabs at the window's width now, the side panel's or the phone's. */
const tabsNow = (page: Page) =>
  page.getByRole("navigation", { name: sidePanelShown(page) ? "Side panel" : "Tabs" });

/** Whether the window is as wide as the side panel's, from 720px to 1799px (ADR 0029). */
export function sidePanelShown(page: Page): boolean {
  const width = page.viewportSize()?.width;
  if (width === undefined) throw new Error("The window has a width");
  return width >= 720 && width < 1800;
}

/**
 * Where `a` and the skip link to Attention land, and the focus with no row left to take it: from
 * 720px to 1799px the side panel's Attention tab, named with its count, since Attention's heading
 * is drawn nothing there; wider, and on a phone, Attention's heading.
 */
export function attentionLanding(page: Page): Locator {
  return sidePanelShown(page)
    ? page
        .getByRole("navigation", { name: "Side panel" })
        .getByRole("button", { name: /^Attention/ })
    : page
        .getByRole("region", { name: "Attention", exact: true })
        .getByRole("heading", { name: "Attention", exact: true, level: 2 });
}

/** The Journal column, brought into view first on a phone, where the screen opens on Attention. */
export async function openJournal(page: Page, testInfo: TestInfo) {
  await showTab(page, testInfo, "Journal");
  const journal = page.getByRole("region", { name: "Journal" });
  return { journal, composer: journal.getByRole("textbox", { name: /^Record an Entry in / }) };
}

/**
 * The Journal's search field, the search entered as the person enters it, so its chips show
 * (section 8.4): on a phone by the button beside the Journal's title, which gives the field the
 * caret; wider, by the field in the Journal's header. Entered already, it stays as it is.
 */
export async function enterSearch(page: Page): Promise<Locator> {
  const journal = page.getByRole("region", { name: "Journal" });
  const name = "Search this Context";
  const shownField = journal.getByRole("searchbox", { name, exact: true });
  const button = journal.getByRole("button", { name: "Open the search", exact: true });
  await expect(button.or(shownField)).toBeVisible();
  await ((await button.isVisible()) ? button : shownField).click();
  await expect(shownField).toBeFocused();
  // Found hidden too, so what it holds can be read once the search ends and a phone hides it.
  return journal.getByRole("searchbox", { name, exact: true, includeHidden: true });
}

/** A preset of the search's time chip picked from its picker, the chip not set before. */
export async function pickTime(page: Page, name: "Today" | "Last 7 days" | "Last 30 days") {
  const journal = page.getByRole("region", { name: "Journal" });
  await enterSearch(page);
  await journal
    .getByRole("group", { name: "Narrow the search" })
    .getByRole("button", { name: "Any time" })
    .click();
  await journal.getByRole("dialog", { name: "Time" }).getByRole("button", { name }).click();
}

/** An Entry's actions its toolbar shows, where the Device has a pointer that hovers. */
const FREQUENT = ["Edit", "Add a Task", "Follow up"];

/**
 * One of an Entry's actions, reached as the person reaches it (section 8.4): on the desktop, in
 * the toolbar the Entry shows under the pointer, Standing, Move, Delete and Discard behind its
 * More; on the
 * phone, in the menu behind its one button. The toolbar or the menu is left showing it.
 */
export async function entryAction(
  entry: Locator,
  name:
    | "Edit"
    | "Add a Task"
    | "Follow up"
    | "Mark Standing"
    | "Unmark Standing"
    | "Move"
    | "Delete"
    | "Discard",
  testInfo: TestInfo,
): Promise<Locator> {
  if (onPhone(testInfo)) {
    await entry.getByRole("button", { name: "Actions for this Entry", exact: true }).click();
    return entry.getByRole("menu").getByRole("menuitem", { name, exact: true });
  }
  await entry.hover();
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  if (FREQUENT.includes(name)) return toolbar.getByRole("button", { name, exact: true });
  await toolbar.getByRole("button", { name: /^More: / }).click();
  return toolbar.getByRole("menu").getByRole("menuitem", { name, exact: true });
}

/**
 * An Entry's page, opened over the Journal by the Entry's Edit, the caret in its words, once it has
 * faded in: what is on it, and the question it asks before what is at stake is left.
 */
export async function openEntryPage(page: Page, entry: Locator, testInfo: TestInfo) {
  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(field).toBeFocused();
  await settled(opened);
  const asked = opened.getByRole("alertdialog");
  return {
    opened,
    field,
    back: opened.getByRole("button", { name: "Back to the Journal" }),
    save: opened.getByRole("button", { name: "Save", exact: true }),
    asked,
    keep: asked.getByRole("button", { name: "Keep editing", exact: true }),
    discard: asked.getByRole("button", { name: "Discard them", exact: true }),
  };
}

/**
 * Open Settings from the top bar's gear at one of its sections, as the person does: from the
 * sections beside the one shown on a desktop, from the list of them on a phone (section 8.6).
 */
export async function openSettings(page: Page, section: string) {
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
  return showSection(page, section);
}

/**
 * Show another section of Settings open, from the list of sections, back to it first on a phone,
 * by the way back in the section's own header.
 */
export async function showSection(page: Page, section: string) {
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  const toList = page.getByRole("link", { name: "Settings", exact: true });
  await expect(sections.or(toList)).toBeVisible();
  if (await toList.isVisible()) await toList.click();
  await sections.getByRole("link", { name: section, exact: true }).click();
  const shown = page.getByRole("region", { name: section, exact: true });
  await expect(shown).toBeVisible();
  return shown;
}

/** Put Settings away with Escape, back to the main screen as it was left. */
export async function closeSettings(page: Page) {
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }),
  ).toBeVisible();
}

/**
 * Put Settings away with Done, which sends what is marked whatever holds the focus: marking puts
 * it on Keep it, where Escape keeps (ADR 0027, ADR 0028).
 */
export async function leaveByDone(page: Page) {
  const banner = page.getByRole("banner");
  await banner.getByRole("button", { name: "Done", exact: true }).click();
  await expect(banner.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
}

/** A Context's row in the section of Settings that lists them, found by its name. */
export function contextRow(page: Page, name: string): Locator {
  return page.getByTestId("context-row").filter({ has: page.getByText(name, { exact: true }) });
}

/** Retire a Context from its row in Settings, open on Contexts, and leave, which sends it. */
export async function retireFromRow(page: Page, name: string) {
  await behindMore(contextRow(page, name), name, "Retire");
  // It says what else ends with it, and names nothing of what was typed there.
  await expect(
    contextRow(page, name).getByText("Retires when you leave Contexts. Nothing else ends.", {
      exact: true,
    }),
  ).toBeVisible();
  await accepted(page, "retire_context", () => leaveByDone(page));
}

/** What the screen sends to any of these tools from now on, in order. */
export function sentTo(page: Page, ...tools: string[]): Record<string, unknown>[] {
  const sent: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (tools.some((tool) => request.url().endsWith(`/tools/${tool}`))) {
      sent.push(request.postDataJSON());
    }
  });
  return sent;
}

/** The current Context's sections of Settings, and the Deployment's, as the screen names them. */
export const CONTEXTS_SECTIONS = [
  "General",
  "Brief and Review",
  "Standing Entries",
  "Changes",
  "Trash",
  "Conversation and search",
] as const;
export const DEPLOYMENTS_SECTIONS = [
  "Contexts",
  "Connections",
  "Devices",
  "Spend",
  "Backups and Export",
] as const;

/**
 * Choose an act behind the More of the Context, the Connection or the Device of this name, with a
 * press, as the person does, or from the keyboard.
 */
export async function behindMore(
  row: Locator,
  name: string,
  act: string,
  by: "press" | "keyboard" = "press",
) {
  const more = row.getByRole("button", { name: `More for ${name}`, exact: true });
  const chosen = row
    .page()
    .getByRole("menu", { name: `More for ${name}`, exact: true })
    .getByRole("menuitem", { name: act, exact: true });
  for (const control of [more, chosen]) {
    if (by === "press") await control.click();
    else await control.press("Enter");
  }
}

/**
 * Answer the screen that the Deployment has no Context, as it is before its first, which only the
 * setup's first run sees. The journey blocks the service worker, which would answer past the route.
 */
export function noContexts(page: Page) {
  return page.route(/\/tools\/list_contexts$/, (route) =>
    route.fulfill({ json: { ok: true, value: { items: [] } } }),
  );
}

/** This Device's Offline Copy switch, in Devices. */
export function offlineCopySwitch(devices: Locator) {
  return devices.getByRole("switch", { name: "Offline Copy on this Device", exact: true });
}

/** What this browser keeps as its Offline Copy, as stored. */
export function keptCopy(page: Page) {
  return page.evaluate(() => localStorage.getItem("praxis.offline"));
}

/** The Contexts this browser's Offline Copy holds, by id. */
export async function contextsHeld(page: Page): Promise<string[]> {
  const kept = JSON.parse((await keptCopy(page)) ?? "null") as {
    contexts: { id: string }[];
  } | null;
  if (kept === null) return [];
  return kept.contexts.map((context) => context.id);
}

/**
 * Switch the Offline Copy on here, and wait until it holds these Contexts: the shared Deployment
 * holds those of every journey running too, which it goes on fetching, the one last shown first.
 */
export async function keepCopyHere(page: Page, contexts: string[]) {
  const devices = await openSettings(page, "Devices");
  await offlineCopySwitch(devices).click();
  await expect(offlineCopySwitch(devices)).toBeChecked();
  await expect
    .poll(async () => {
      const held = await contextsHeld(page);
      return contexts.filter((id) => !held.includes(id));
    })
    .toEqual([]);
  return devices;
}

/** The Context switcher's button in the top bar, named for the Context shown. */
export const switcherOf = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: /^Context: / });

/** The Context switcher's list, a menu, while it is open. */
export const contextMenu = (page: Page) =>
  page.getByRole("banner").getByRole("menu", { name: "Contexts" });

/** Tap a Notification of a Context, as the service worker tells the window open of it. */
export function tapNotification(page: Page, context: string) {
  return page.evaluate((open) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { open } }));
  }, conversationAddress(context));
}

/** Switch Context in the top bar, as the person does, and wait until it is current. */
export async function switchTo(page: Page, name: string) {
  const switcher = switcherOf(page);
  await switcher.click();
  await contextMenu(page).getByRole("menuitemradio", { name }).click();
  await expect(switcher).toHaveAccessibleName(`Context: ${name}`);
}

/**
 * Another Context to switch to from the journey's own, this one, holding one Task: the ways there
 * and back, each until Attention shows that Task's row, or the row of `stays`, one of the own's, the
 * names of both, and that Task's title.
 */
export async function awayAndBack(page: Page, testInfo: TestInfo, id: string, stays: string) {
  const { items } = await callDeploymentTool(page, "list_contexts", {});
  const own = items.find((context: { id: string }) => context.id === id).name as string;
  const home = `Home ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`;
  const other = await makeContext(page, { name: home, time_zone: "UTC", accent: "plum" });
  const rug = "Beat the rug";
  await callContextTool(page, other.id, "record_entry", { words: "Rugs", tasks: [{ title: rug }] });
  const show = async (context: string, title: string) => {
    await switchTo(page, context);
    await showTab(page, testInfo, "Attention");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    await expect(attention.getByRole("button", { name: opensPage(title) }).first()).toBeVisible();
  };
  return { home, own, rug, leave: () => show(home, rug), comeBack: () => show(own, stays) };
}

/** Where a Deployment tool is called. */
const deploymentToolPath = (tool: string) => `/api/deployment/tools/${tool}`;

/** Call a tool, at the Deployment's address or at a Context's: its answer, a refusal included. */
async function send(request: APIRequestContext, path: string, input: unknown) {
  return (await request.post(path, { data: input })).json();
}

/** Call a tool that is to accept: what it gives. */
async function valueFrom(request: APIRequestContext, path: string, input: unknown) {
  const result = await send(request, path, input);
  expect(result, `${path} answered`).toMatchObject({ ok: true });
  return result.value;
}

/** Every Run in a Context, newest first: one for each Message made. */
export async function runsIn(page: Page, id: string): Promise<{ ended: string | null }[]> {
  return (await callContextTool(page, id, "list_runs", {})).items;
}

/** Every Context of the Deployment, the retired ones too, in the order they were made. */
async function contextsListed(request: APIRequestContext): Promise<ContextListing[]> {
  return (await valueFrom(request, deploymentToolPath("list_contexts"), {})).items;
}

/** Call a tool as the screen does, signed in as its page is. */
function post(page: Page, path: string, input: unknown) {
  return valueFrom(page.request, path, input);
}

/**
 * The Context every journey shares unless it makes its own: the first made, by the setup
 * (first-context.setup.ts), in Blue.
 */
export async function sharedContext(page: Page): Promise<ContextListing> {
  const first = (await contextsListed(page.request)).find((context) => !context.retired);
  if (!first) throw new Error("The setup makes the first Context before any journey");
  return first;
}

/**
 * Make a Context of this journey's own, so what it changes is no other journey's. It is deleted
 * once the journey has ended (`leavesNoContext`).
 */
export async function makeContext(
  page: Page,
  made: { name: string; time_zone: string; accent: Accent },
): Promise<ContextListing> {
  const { record } = await callDeploymentTool(page, "create_context", made);
  madeHere.add(record.id);
  return record;
}

/**
 * Say that the journey made the Context of this name by the screen's own form, once it is made, so
 * it is deleted after it as `makeContext()`'s are.
 */
export async function madeOnScreen(page: Page, name: string) {
  const made = (await contextsListed(page.request)).find((context) => context.name === name);
  if (!made) throw new Error(`${name} is listed once made`);
  madeHere.add(made.id);
}

/**
 * Make a Context of this journey's own, named for what it holds and the project it runs in, in UTC
 * unless another zone is given, and open the screen on it, as `lastShown()` does.
 */
export async function contextOfOwn(
  page: Page,
  testInfo: TestInfo,
  named: string,
  time_zone = "UTC",
): Promise<ContextListing> {
  const made = await makeContext(page, {
    name: `${named} ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone,
    accent: "teal",
  });
  await lastShown(page, made.id);
  return made;
}

/**
 * A Context of this journey's own for its Conversation, named for what it holds and the project it
 * runs in: `open()` opens the screen on it, its Conversation in view, on a phone by its tab, once
 * whatever the journey stands in for is routed. The tag in its name marks the journey's words.
 */
export async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `${named} ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "teal" });
  await lastShown(page, context.id);
  return {
    tag,
    name,
    id: context.id,
    open: async () => {
      await page.goto("/");
      await showTab(page, testInfo, "Agent");
      const conversation = page.getByRole("region", { name: "Conversation" });
      const composer = conversation.getByRole("textbox", {
        name: `Message the Agent in ${name}`,
        exact: true,
      });
      const sendButton = conversation.getByRole("button", { name: "Send", exact: true });
      return {
        conversation,
        composer,
        sendButton,
        messages: conversation.getByRole("list", { name: "Messages" }).getByTestId("message"),
        /** Send a Message of these words, as the person does: typed, then Send. */
        send: async (words: string) => {
          await composer.fill(words);
          await sendButton.click();
        },
      };
    },
  };
}

/**
 * A Context of this journey's own, the screen opened on it, holding these Tasks, one Entry's, and
 * with `project`, a Project of that name holding those of them it names, else all of them.
 */
export async function contextWith(
  page: Page,
  testInfo: TestInfo,
  titles: string[],
  project?: { name: string; holds?: string[] },
) {
  const { id } = await contextOfOwn(page, testInfo, "Errands");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: titles.map((title) => ({ title })),
  });
  const tasks = record.tasks as { id: string; title: string }[];
  if (!project) return { id, tasks, project: undefined };
  const { record: made } = await callContextTool(page, id, "create_project", {
    name: project.name,
  });
  for (const task of tasks) {
    if (project.holds && !project.holds.includes(task.title)) continue;
    await callContextTool(page, id, "move_task", { id: task.id, project_id: made.id });
  }
  return { id, tasks, project: made as { id: string; name: string } };
}

/**
 * The Conversation read with one Message of the person's and the Agent's answer, made these calls,
 * given through the server's answer: the journey blocks the service worker, whose own fetches would
 * miss it.
 */
export async function answeredWith(page: Page, calls: RunCall[]) {
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const at = new Date().toISOString();
    const items = [
      {
        id: "agent-message",
        from: "agent",
        words: "Done.",
        run: { id: "run", calls, ended: "answered", cost: 0.01 },
        answers: "person-message",
        clock: null,
      },
      {
        id: "person-message",
        from: "person",
        words: "Tidy up.",
        at,
        spoken: false,
        key: null,
        notice: null,
      },
    ];
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, items } } });
  });
}

/** The Agent's answer, its fold opened. */
export async function openFold(page: Page, testInfo: TestInfo, named: string) {
  await showTab(page, testInfo, "Agent");
  const answer = page
    .getByRole("region", { name: "Conversation" })
    .getByRole("list", { name: "Messages" })
    .getByTestId("message")
    .last();
  const fold = answer.getByRole("group");
  if (!(await fold.evaluate((details) => (details as HTMLDetailsElement).open))) {
    await answer.getByText(named, { exact: true }).click();
  }
  return answer;
}

/** Make these Tasks in a Context, each due long ago, so Attention counts them, fifty at a time. */
export async function overdueTasks(page: Page, id: string, titles: string[]) {
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: titles.map((title) => ({ title })),
  });
  const tasks = record.tasks as { id: string }[];
  for (let start = 0; start < tasks.length; start += 50) {
    await Promise.all(
      tasks
        .slice(start, start + 50)
        .map((task) =>
          callContextTool(page, id, "set_task_dates", { id: task.id, due_date: "2020-01-06" }),
        ),
    );
  }
}

/** Call a Deployment tool as the screen does. */
export function callDeploymentTool(page: Page, tool: string, input: unknown) {
  return post(page, deploymentToolPath(tool), input);
}

/** Call one of a Context's tools as the screen does. */
export function callContextTool(page: Page, id: string, tool: string, input: unknown) {
  return post(page, `/api/contexts/${id}/tools/${tool}`, input);
}

/**
 * Open the screen on this Context, as a browser that last showed it does. The browser keeps the
 * Context it last showed, so this stands for having switched to it before.
 */
export async function lastShown(page: Page, id: string) {
  // Once per tab: a reload finds whatever the person switched to since, as it would. Not on the
  // blank page a journey's Back reaches before Praxis, whose storage is denied: reading it threw.
  await page.addInitScript((shown) => {
    if (location.protocol === "about:") return;
    if (sessionStorage.getItem("praxis.e2e.shown")) return;
    localStorage.setItem("praxis.context", shown);
    sessionStorage.setItem("praxis.e2e.shown", "yes");
  }, id);
}

/**
 * Wait until the service worker has kept the screen, so Praxis opens with no network (section 8.8):
 * it is active only once it has.
 */
export async function screenKept(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

/**
 * Once what is shown has slid or faded in, so what is measured or checked is how it stays: its own
 * animations and those inside it, as a Task's page comes in by the page within its dialog. One
 * cancelled meanwhile, as a button's transition is when it is disabled, has settled too.
 */
export async function settled(shown: Locator) {
  await shown.evaluate((element) =>
    Promise.allSettled(
      element.getAnimations({ subtree: true }).map((animation) => animation.finished),
    ),
  );
}

/** How a target is drawn in one frame: its opacity, its filter, and its opacity's fade under way. */
export type FrameDrawn = { opacity: string; filter: string; fade: string | null };

/**
 * How `target`, which matches `still` now, as `:active` or `:disabled`, is drawn in the first
 * animation frame in which it no longer does, read in the page as that frame draws it: its fade,
 * if one is under way, as its duration and easing. Returns once the page watches, so what changes
 * it is done after; a target taken away meanwhile fails it.
 */
export async function firstFrameOut(
  target: Locator,
  still: string,
): Promise<() => Promise<FrameDrawn>> {
  const watch = await target.evaluateHandle((element, still) => {
    if (!element.matches(still)) throw new Error(`The target is not ${still} to begin with.`);
    const drawn = new Promise<FrameDrawn>((resolve, reject) => {
      const look = () => {
        if (!element.isConnected) {
          reject(new Error(`The target was taken away while ${still}.`));
        } else if (element.matches(still)) {
          requestAnimationFrame(look);
        } else {
          const style = getComputedStyle(element);
          const fading = element
            .getAnimations()
            .find(
              (animation): animation is CSSTransition =>
                animation instanceof CSSTransition && animation.transitionProperty === "opacity",
            );
          const timing = fading?.effect?.getComputedTiming();
          resolve({
            opacity: style.opacity,
            filter: style.filter,
            fade: timing ? `${timing.duration}ms ${timing.easing}` : null,
          });
        }
      };
      requestAnimationFrame(look);
    });
    // In an object, so the handle is to the watch and not to what it ends with.
    return { drawn };
  }, still);
  return () => watch.evaluate((watching) => watching.drawn);
}

/**
 * Run the page's animations ten times slower from now on, across its reloads, so a journey that
 * ends while one is still running loses nearly every run, as it does on CI's slower runner: a page
 * fading in is read by the accessibility check with its words half drawn. Chromium's alone, by
 * its devtools protocol, as every project is.
 */
export async function slowAnimations(page: Page) {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Animation.enable");
  await devtools.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
}

/**
 * Hold every answer the screen gets from a tool, so a journey can act while its read is still out,
 * as load makes it: a step that races the answer then loses on every run (docs/flaky-journeys.md).
 * Each held call is asked of the real server at once, and only its answer is held: fetched one
 * after another once released, the answers to a name typed ran past the test's time under load.
 * Released, they reach the screen in the order the calls were sent.
 */
export async function holdAnswers(page: Page, tool: string) {
  const address = new RegExp(`/tools/${tool}$`);
  const held: { route: Route; answer: Promise<APIResponse> }[] = [];
  await page.route(address, (route) => {
    const answer = route.fetch();
    // A journey that fails first leaves an answer unread, and its page closed under it.
    answer.catch(() => {});
    held.push({ route, answer });
  });
  const release = async () => {
    for (const { route, answer } of held.splice(0)) await route.fulfill({ response: await answer });
    // The screen shows what the answers bring before the journey looks.
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };
  return {
    /**
     * Wait until a call with this input is held, such as the read of the whole name typed: one
     * per character, and the screen may send more than the characters, so they are not counted.
     */
    async sent(input: Record<string, unknown>) {
      const matches = ({ route }: { route: Route }) => {
        const sent = route.request().postDataJSON() as Record<string, unknown>;
        return Object.entries(input).every(([key, value]) => sent[key] === value);
      };
      await expect.poll(() => held.some(matches)).toBe(true);
    },
    /** Let every answer held so far through. Later calls are held still. */
    release,
    /**
     * Let every answer through and hold no more. Released before unrouting: unrouting hands on a
     * held call, and fulfilling it after throws that it is handled already.
     */
    async stop() {
      await release();
      await page.unroute(address);
    },
  };
}

/**
 * Route the next call at one address, or the next `calls` of them, and pass every later one on:
 * the one way a journey routes so few, since `times` (`lint/route-once.grit`) takes its route away
 * once its calls are taken. With no route left Playwright turns its interception off as the last
 * of them ends: another call
 * still held is then answered for its journey, as where `e2e/journal-reads.spec.ts` holds a Task's
 * read and a finish at once, and under load the call the screen sends on hearing the end is
 * answered but never told of, so a journey waiting for its response waits for good, as
 * `e2e/settings-queued.spec.ts` did. Where the page reads more than one Context, as the Offline
 * Copy reads each Context's newest page, the address names the journey's own
 * (`/api/contexts/<id>/tools/<tool>`), or the call routed may be another Context's.
 */
export async function routeOnce(
  page: Page,
  address: RegExp,
  take: (route: Route) => Promise<void> | void,
  calls = 1,
) {
  let taken = 0;
  await page.route(address, async (route) => {
    if (taken === calls) return route.fallback();
    taken += 1;
    await take(route);
  });
}

/**
 * Hold the answer to the next call at one address, such as one Context's `list_tasks`, so a
 * journey changes the state a guard on the screen names while the call it races is out, as
 * `e2e/offline-copy.spec.ts` switches the Offline Copy off while its fetch waits (CODING_STANDARDS.md,
 * Reads and changes). Only that call is held: a later one at the address, such as the read again
 * a change makes the screen send once the first has landed (`e2e/changes.spec.ts`), is answered as
 * ever, as is every call elsewhere. `holdAnswers()` holds a tool's answers in every Context.
 */
export async function holdNext(page: Page, address: RegExp) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  let served!: () => void;
  const wasServed = new Promise<void>((resolve) => {
    served = resolve;
  });
  let answered!: () => void;
  const wasAnswered = new Promise<void>((resolve) => {
    answered = resolve;
  });
  await routeOnce(page, address, async (route) => {
    asked();
    const answer = await route.fetch();
    served();
    await released;
    await route.fulfill({ response: answer });
    answered();
  });
  return {
    asked: () => wasAsked,
    /** The server has answered, so the held answer is from before any write made from here on. */
    served: () => wasServed,
    /** Let the held answer through, and wait until the screen has it. */
    async release() {
      release();
      await wasAnswered;
      await page.evaluate(() => new Promise(requestAnimationFrame));
    },
  };
}

/**
 * Hold the next call at one address before it reaches the server, as `holdNext()` holds its
 * answer: for a journey that looks at the screen while a write is out, whose change the live
 * channel would otherwise bring before the answer, as a Held Change's tap is. Let go, it goes on
 * to the server, or ends as `ends` has it instead: refused, or never reaching the Worker.
 */
export async function holdCall(
  page: Page,
  address: RegExp,
  ends: (route: Route) => Promise<void> = (route) => route.continue(),
) {
  let letGo!: () => void;
  const goes = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await routeOnce(page, address, async (route) => {
    asked();
    await goes;
    await ends(route);
  });
  return {
    asked: () => wasAsked,
    /** Let the held call go on, to the server or to how it ends. */
    letGo,
  };
}

/**
 * Tell the screen the Deployment's spend has reached its cap, while `cap.reached` holds: the shared
 * Deployment is never at the cap, and reaching it for real would stop every other journey's Runs.
 * The seam tests reach it for real. Returns what the journey sets, so the cap can be reached as a
 * Run ends, or raised elsewhere.
 */
export async function capStandIn(page: Page, reached = true) {
  const cap = { reached };
  await page.route(/\/get_spend$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: Spend };
    const shown = cap.reached ? { ...value, spent: value.cap, notice: "cap_reached" } : value;
    await route.fulfill({ response: answer, json: { ok: true, value: shown } });
  });
  return cap;
}

/**
 * Stand in for the browser's launch queue, as the installed PWA has it: a launch the manifest's
 * launch handler sends to a window already open is given to the screen there, with the address it
 * was launched at, and the launch that opened the window is given too, as Chromium gives it.
 * Returns a way to launch Praxis at an address into the window open.
 */
export async function installedApp(page: Page) {
  await page.addInitScript(() => {
    type Consumer = (params: { targetURL: string }) => void;
    const opened = location.href;
    let consumer: Consumer | null = null;
    const waiting: string[] = [opened];
    const give = () => {
      while (consumer) {
        const next = waiting.shift();
        if (next === undefined) return;
        consumer({ targetURL: next });
      }
    };
    // Chromium has its own queue on every page, which gives nothing outside an installed PWA. It is
    // a getter with no setter, so assigning over it throws, and the script stops there unseen.
    Object.defineProperty(window, "launchQueue", {
      value: {
        setConsumer(given: Consumer) {
          consumer = given;
          give();
        },
      },
    });
    Object.assign(window, {
      praxisLaunch(address: string) {
        waiting.push(new URL(address, location.origin).href);
        give();
      },
    });
  });
  return (address: string) =>
    page.evaluate(
      (at) => (window as unknown as { praxisLaunch(a: string): void }).praxisLaunch(at),
      address,
    );
}

/**
 * Hold the live channel's messages that `held` picks until released, the rest let through to the
 * screen as they come. The holds below are each a way of picking.
 */
async function holdLive(page: Page, held: (heard: LiveMessage) => boolean) {
  const holding: string[] = [];
  let toScreen: ((message: string) => void) | undefined;
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    const server = socket.connectToServer();
    channel = socket;
    toScreen = (message) => socket.send(message);
    server.onMessage((message) => {
      if (!held(JSON.parse(String(message)))) return socket.send(message);
      holding.push(String(message));
    });
  });
  return {
    /** How many messages are held. */
    held: () => holding.length,
    /**
     * Let the held messages through to the screen, in the order they came: every one, or as many
     * as `count` of the first held, the rest still held.
     */
    release: (count = holding.length) => {
      for (const message of holding.splice(0, count)) toScreen?.(message);
    },
    /**
     * Drop the channel with what is held lost, as on a phone that slept while it came: the screen
     * joins again, and reads the newest Messages, which hold it. Returns once that read is answered.
     */
    lose: async () => {
      holding.length = 0;
      const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
      await channel?.close();
      await readAfresh;
    },
  };
}

/**
 * Hold every Message on the live channel until released, the person's own too, so a journey meets
 * a Message sent before the screen is brought it; with `clears`, the word that the Conversation was
 * cleared as well.
 */
export function holdMessages(page: Page, { clears = false } = {}) {
  return holdLive(
    page,
    (heard) => heard.kind === "message" || (clears && heard.kind === "cleared"),
  );
}

/** Hold the word that the Conversation was cleared on the live channel until released. */
export function holdCleared(page: Page) {
  return holdLive(page, (heard) => heard.kind === "cleared");
}

/**
 * Hold the changes the live channel brings, from `hold()` until released, so the read a change
 * makes the screen send goes out after a read the screen sends of its own, even where the change
 * would have come first. In the Journal it overtakes that read; in a view read through
 * `followedRead()`, as Attention is, it is sent once that read has ended.
 */
export async function holdLiveChanges(page: Page) {
  let holding = false;
  const live = await holdLive(page, (heard) => holding && heard.kind === "changes");
  return {
    /** Hold the changes brought from now on. */
    hold: () => {
      holding = true;
    },
    /** How many changes are held. */
    held: live.held,
    /**
     * Let the held changes through to the screen, in the order they came, and hold no more; or as
     * many as `count` of the first held, holding still.
     */
    release: (count?: number) => {
      if (count === undefined) holding = false;
      live.release(count);
    },
  };
}

/**
 * Bring a Brief or a Review on the live channel, unread unless `read`, as one comes at its minute on
 * the clock: what brings them, once the screen is open.
 */
export async function clockStandIn(page: Page) {
  let toScreen: ((message: LiveMessage) => void) | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    toScreen = (message) => socket.send(JSON.stringify(message));
  });
  return async (kind: ClockFold["kind"], read = false) => {
    await expect.poll(() => toScreen !== undefined).toBe(true);
    toScreen?.({
      kind: "message",
      message: {
        id: `${kind}-stood-in`,
        from: "agent",
        words: "One errand waits.",
        run: { id: `run-${kind}`, calls: [], ended: "answered", cost: 0 },
        answers: null,
        clock: { kind, taken: new Date().toISOString(), read, finished_since: 0 },
      },
    });
  };
}

/**
 * Hold the Agent's Messages on the live channel until released, so a journey sees the screen while
 * the Agent is at work: the journeys' scripted model answers at once, and the Worker sends nothing
 * of an answer being written.
 */
export function holdAgentMessages(page: Page) {
  return holdLive(page, (heard) => heard.kind === "message" && heard.message.from === "agent");
}

/**
 * Hold the failed Runs' Notices on the live channel until released, each on the person's Message
 * whose Run failed, so a journey moves the screen before the failure comes.
 */
export function holdFailedRuns(page: Page) {
  return holdLive(
    page,
    (heard) =>
      heard.kind === "message" && heard.message.from === "person" && heard.message.notice !== null,
  );
}

/**
 * How far below the top its column keeps clear `item` stands, in whole pixels: 0 where a focus
 * scrolled up to it stops, with the room the column keeps for the focus outline and for any caption
 * pinned over it (`scroll-padding-top`) above it; less where it is under them, cut or covered.
 */
export function belowKeptClear(item: Locator): Promise<number> {
  return item.evaluate((element) => {
    let scroller = element.parentElement;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller) throw new Error("The item is held by a box that scrolls");
    const kept = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop);
    if (Number.isNaN(kept)) throw new Error("The box that scrolls keeps room at its top");
    const top = scroller.getBoundingClientRect().top + scroller.clientTop + kept;
    // Never -0, which is not 0 to `toBe`.
    return Math.round(element.getBoundingClientRect().top - top) + 0;
  });
}

/**
 * How much of a focused control's outline is cut, on its most cut side, in whole pixels: by any
 * box round it that clips or scrolls what it holds, or by the window's edge. The outline is drawn
 * first, so a control that draws none fails here rather than measuring nothing. A Task's round
 * control wider than its circle draws it on the circle, after it (`::after`), 2px off.
 */
export async function outlineCut(control: Locator): Promise<number> {
  await expect(control).toBeFocused();
  return control.evaluate((element) => {
    const style = getComputedStyle(element);
    const own = element.getBoundingClientRect();
    const after = getComputedStyle(element, "::after");
    const onCircle = style.outlineStyle === "none" && after.outlineStyle !== "none";
    const ring = onCircle ? after : style;
    if (ring.outlineStyle === "none") throw new Error("The control draws its outline");
    const reach = Number.parseFloat(ring.outlineWidth) + Number.parseFloat(ring.outlineOffset);
    const box = onCircle
      ? new DOMRect(
          own.x + Number.parseFloat(after.left),
          own.y + Number.parseFloat(after.top),
          Number.parseFloat(after.width),
          Number.parseFloat(after.height),
        )
      : own;
    const outline = {
      top: box.top - reach,
      right: box.right + reach,
      bottom: box.bottom + reach,
      left: box.left - reach,
    };
    const edges = [{ top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth }];
    // A box placed absolutely is held by its nearest positioned ancestor, and one fixed by the
    // window: a box between them and it does not cut it, as a column's body does not cut the page
    // laid over the whole column.
    let placed = style.position;
    for (let at = element.parentElement; at; at = at.parentElement) {
      const held = getComputedStyle(at);
      if (placed === "fixed" || (placed === "absolute" && held.position === "static")) continue;
      placed = held.position;
      if (held.overflowX === "visible" && held.overflowY === "visible") continue;
      // What it holds is cut at its padding's edge, inside its border.
      const { top, left } = at.getBoundingClientRect();
      const inside = { top: top + at.clientTop, left: left + at.clientLeft };
      edges.push({
        ...inside,
        bottom: inside.top + at.clientHeight,
        right: inside.left + at.clientWidth,
      });
    }
    const cuts = edges.flatMap((edge) => [
      edge.top - outline.top,
      outline.right - edge.right,
      outline.bottom - edge.bottom,
      edge.left - outline.left,
    ]);
    return Math.max(0, Math.round(Math.max(...cuts)));
  });
}
