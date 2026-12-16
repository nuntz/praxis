import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  circleOf,
  contextOfOwn,
  dayAfter,
  enterSearch,
  entryAction,
  expect,
  onPhone,
  openJournal,
  opensPage,
  settled,
  showTab,
  slowAnimations,
  test,
  todayOf,
} from "./fixtures.ts";

// What DESIGN.md says of a record's page and a row: a page's date fields are edged by
// the `edge` ring, with a mouse a Task's round control is a 36px target and a link on a line of
// its own a 40px one, each grown round what is drawn so nothing moves, and an Attention row's open
// button pressed takes its row's hover tone instead of dimming.

/** The tokens these read, in each theme, as the browser gives a colour (design/tokens.ts). */
const EDGE = { light: "rgb(127, 134, 149)", dark: "rgb(108, 115, 130)" };
const INK = { light: "rgb(26, 29, 35)", dark: "rgb(238, 240, 244)" };
/** In light: a row's tone hovered, or pressed, on a desktop, a Project's page and a phone. */
const GROUND = "rgb(236, 238, 242)";
const SURFACE = "rgb(255, 255, 255)";
const INSET = "rgb(244, 245, 248)";

/** The in-between width and the wide one, where a desktop has a mouse alone. */
const MOUSE_WIDTHS = [1024, 1280];

/**
 * A Context holding a loose Task, a Task due in the weeks ahead, and a Project due in them that
 * holds a third, all from one Entry, with Attention in view: in between, by the top bar's button.
 */
async function rowsShown(page: Page, testInfo: TestInfo) {
  const { id } = await contextOfOwn(page, testInfo, "Rows");
  const today = await todayOf(page, id);
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: "Sweep the yard" }, { title: "Oil the gate" }, { title: "Trim the hedge" }],
  });
  const [, ahead, held] = record.tasks as { id: string }[];
  await callContextTool(page, id, "set_task_dates", {
    id: ahead?.id,
    due_date: dayAfter(today, 3),
  });
  const { record: project } = await callContextTool(page, id, "create_project", {
    name: "Garden",
    due_date: dayAfter(today, 4),
  });
  await callContextTool(page, id, "move_task", { id: held?.id, project_id: project.id });
  await page.goto("/");
  const attention = await attentionShown(page, testInfo);
  return { entry: record.id as string, attention };
}

/** Attention in view: its tab on a phone, its layer in between, its column wider. */
async function attentionShown(page: Page, testInfo: TestInfo) {
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  if (!onPhone(testInfo) && !(await attention.isVisible())) {
    await page
      .getByRole("banner")
      .getByRole("button", { name: /^Attention/ })
      .click();
  }
  await expect(attention).toBeVisible();
  return attention;
}

/** The row in Attention's sections holding `title`. */
function sectionRow(attention: Locator, section: string | RegExp, title: string) {
  return attention
    .getByRole("region", { name: section, exact: true })
    .getByRole("listitem")
    .filter({ hasText: title });
}

/** The weeks ahead, opened from Due's heading. */
async function weeksAhead(attention: Locator) {
  const toggle = attention
    .getByRole("region", { name: /^Due( \d+)?$/ })
    .getByRole("button", { name: "The weeks ahead" });
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  return attention.getByRole("region", { name: "The weeks ahead", exact: true });
}

/** A record's page opened from Attention by its row's open button. */
async function pageOf(attention: Locator, title: string) {
  await attention
    .getByRole("button", { name: opensPage(title) })
    .first()
    .click();
  const opened = attention.getByRole("dialog", { name: title });
  await settled(opened);
  return opened;
}

type Box = { x: number; y: number; width: number; height: number };

/** Where the words of `shown` are drawn, read from their text, not from the box round them. */
function wordsOf(shown: Locator): Promise<Box> {
  return shown.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().toJSON();
  });
}

/**
 * A round control's target: 36px each way, its circle at its centre, and a press at each of its
 * corners lands on it.
 */
async function aTargetRoundItsCircle(control: Locator, named: string) {
  const [target, circle] = [await boxOf(control), await circleOf(control)];
  expect(target.width, `${named}'s target`).toBeCloseTo(36, 0);
  expect(target.height, `${named}'s target`).toBeCloseTo(36, 0);
  expect(target.x + target.width / 2, `${named}'s circle, at its centre`).toBeCloseTo(
    circle.x + circle.width / 2,
    0,
  );
  expect(target.y + target.height / 2, `${named}'s circle, at its centre`).toBeCloseTo(
    circle.y + circle.height / 2,
    0,
  );
  const corners = await control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [
      [box.left + 1, box.top + 1],
      [box.right - 1, box.top + 1],
      [box.left + 1, box.bottom - 1],
      [box.right - 1, box.bottom - 1],
    ].map(([x, y]) => element.contains(document.elementFromPoint(x as number, y as number)));
  });
  expect(corners, `a press at each of ${named}'s corners`).toEqual([true, true, true, true]);
  return { target, circle };
}

/**
 * An Attention row's round control, a 36px target, where its 20px circle sat, 12px into the row
 * and centred on its 40px, and the row's open button beginning where the target ends, its words
 * 2px into it as they were.
 */
async function anAttentionRowsControl(row: Locator, named: string) {
  const control = row.getByRole("checkbox");
  const { target, circle } = await aTargetRoundItsCircle(control, named);
  const [shown, open] = [await boxOf(row), await boxOf(row.locator(".attention-row-open"))];
  expect(shown.height, `${named}, as high as it was`).toBeCloseTo(40, 0);
  expect(circle.width, `${named}'s circle`).toBe(20);
  expect(circle.x - shown.x, `${named}'s circle, where it sat`).toBeCloseTo(12, 0);
  expect(circle.y - shown.y, `${named}'s circle, where it sat`).toBeCloseTo(10, 0);
  expect(open.x - shown.x, `${named}'s open button, where it began`).toBeCloseTo(40, 0);
  expect(open.x, `${named}'s open button, where the target ends`).toBeCloseTo(
    target.x + target.width,
    0,
  );
  const words = await wordsOf(row.locator(".task-title"));
  expect(words.x - shown.x, `${named}'s title, where it was`).toBeCloseTo(42, 0);
}

/**
 * A Task's row under its Entry or on its page: its round control a 36px target, where its 20px
 * circle sat, and its title where it was, 32px after the circle. Under its Entry the title's
 * button begins where the target ends.
 */
async function aTaskRowsControl(row: Locator, named: string, opens: boolean) {
  const control = row.getByRole("checkbox");
  const { target, circle } = await aTargetRoundItsCircle(control, named);
  const shown = await boxOf(row);
  expect(shown.height, `${named}, as high as it was`).toBeCloseTo(56, 0);
  expect(circle.width, `${named}'s circle`).toBe(20);
  expect(circle.x - shown.x, `${named}'s circle, where it sat`).toBeCloseTo(12, 0);
  expect(circle.y - shown.y, `${named}'s circle, where it sat`).toBeCloseTo(18, 0);
  const words = await wordsOf(row.locator(".task-title"));
  expect(words.x - shown.x, `${named}'s title, where it was`).toBeCloseTo(44, 0);
  if (opens) {
    const open = await boxOf(row.getByRole("button", { name: /^Open “/ }));
    expect(open.x, `${named}'s title's button, where the target ends`).toBeCloseTo(
      target.x + target.width,
      0,
    );
  }
}

test("a Task's and a Project's page edge their date fields by the 1px inset ring in edge, in light and dark, focused in the 2px ink ring", async ({
  page,
}, testInfo) => {
  const { attention } = await rowsShown(page, testInfo);
  const widths = onPhone(testInfo) ? [null] : [1280, 1024];
  for (const width of widths) {
    if (width) await page.setViewportSize({ width, height: 800 });
    await attentionShown(page, testInfo);
    for (const record of ["Garden", "Sweep the yard"]) {
      const opened = await pageOf(attention, record);
      // A Project has a Due Date alone, a Task a Defer Date as well.
      const fields = ["Due Date", ...(record === "Garden" ? [] : ["Defer Date"])].map((label) =>
        opened.getByLabel(label, { exact: true }),
      );
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme });
        for (const [at, field] of fields.entries()) {
          const named = `${record}'s date field ${at + 1} in ${theme} at ${width ?? "a phone's"} width`;
          await expect(field, named).toHaveCSS(
            "box-shadow",
            `${EDGE[theme]} 0px 0px 0px 1px inset`,
          );
          await field.focus();
          await expect(field, `${named}, focused`).toHaveCSS("outline", `2px solid ${INK[theme]}`);
          await expect(field, `${named}, focused`).toHaveCSS("outline-offset", "2px");
        }
      }
      await page.emulateMedia({ colorScheme: "light" });
      await opened.getByRole("button", { name: /^Back/ }).click();
      await expect(opened).toBeHidden();
    }
  }
});

test("with a mouse, a Task's round control is a 36px target round its circle wherever it is drawn, and nothing moves", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  await page.emulateMedia({ colorScheme: "light" });
  const { attention, entry } = await rowsShown(page, testInfo);
  for (const width of MOUSE_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const at = `at ${width}px`;
    await attentionShown(page, testInfo);

    await anAttentionRowsControl(sectionRow(attention, "Loose", "Sweep the yard"), `A row ${at}`);
    const ahead = (await weeksAhead(attention)).getByRole("listitem").filter({
      hasText: "Oil the gate",
    });
    await anAttentionRowsControl(ahead, `A row of the weeks ahead ${at}`);

    const garden = await pageOf(attention, "Garden");
    await anAttentionRowsControl(
      garden.getByRole("listitem").filter({ hasText: "Trim the hedge" }),
      `A row of a Project's page ${at}`,
    );

    // A Task's page: its 22px circle 6px down the title's line and 30px before its field, which
    // the target ends before.
    const hedge = await pageOf(attention, "Trim the hedge");
    const control = hedge.getByRole("checkbox", { name: "Trim the hedge", exact: true });
    const { target, circle } = await aTargetRoundItsCircle(control, `A Task's page's ${at}`);
    const title = await boxOf(hedge.getByRole("textbox", { name: "Title", exact: true }));
    expect(circle.width, `A Task's page's circle ${at}`).toBe(22);
    expect(title.x - circle.x, `A Task's page's circle ${at}, where it sat`).toBeCloseTo(30, 0);
    expect(circle.y - title.y, `A Task's page's circle ${at}, where it sat`).toBeCloseTo(6, 0);
    expect(target.x + target.width, `A Task's page's target ${at}`).toBeLessThanOrEqual(
      title.x + 0.5,
    );
    await hedge.getByRole("button", { name: /^Back/ }).click();
    await expect(hedge).toBeHidden();
    await garden.getByRole("button", { name: /^Back/ }).click();
    await expect(garden).toBeHidden();
    // In between, Attention's layer is shut, so the Journal under it is in view.
    if (width < 1200) {
      await page.keyboard.press("Escape");
      await expect(attention).toBeHidden();
    }

    // Under its Entry in the Journal, and on its Entry's page.
    const { journal } = await openJournal(page, testInfo);
    const shown = journal.locator(`[id="entry-${entry}"]`);
    await aTaskRowsControl(
      shown.getByRole("listitem").filter({ hasText: "Sweep the yard" }),
      `A row under its Entry ${at}`,
      true,
    );
    await (await entryAction(shown, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    await settled(opened);
    await aTaskRowsControl(
      opened.getByRole("listitem").filter({ hasText: "Sweep the yard" }),
      `A row on its Entry's page ${at}`,
      false,
    );
    await opened.getByRole("button", { name: /^Back/ }).click();
    await expect(opened).toBeHidden();

    // A Task found: its circle 10px into the hit and 11px down it, its link 44px in.
    const field = await enterSearch(page);
    await field.fill("Sweep the yard");
    const hit = journal.getByTestId("search-hit").filter({ hasText: "Sweep the yard" }).first();
    await expect(hit).toBeVisible();
    const tick = hit.getByRole("button", { name: "Finish “Sweep the yard”" });
    const found = await aTargetRoundItsCircle(tick, `A Task found's ${at}`);
    const [whole, link] = [await boxOf(hit), await boxOf(hit.getByRole("link"))];
    expect(found.circle.x - whole.x, `A Task found's circle ${at}, where it sat`).toBeCloseTo(
      10,
      0,
    );
    expect(found.circle.y - whole.y, `A Task found's circle ${at}, where it sat`).toBeCloseTo(
      11,
      0,
    );
    expect(link.x - whole.x, `A Task found's link ${at}, where it began`).toBeCloseTo(44, 0);
    expect(found.target.x + found.target.width, `A Task found's target ${at}`).toBeLessThanOrEqual(
      link.x + 0.5,
    );
    await field.fill("");
    await page.keyboard.press("Escape");
  }
});

test.describe(() => {
  // Its route stands in for the server's answer, and a request from a page the service worker
  // controls goes past it once it has claimed the page, as it may by then under load.
  test.use({ serviceWorkers: "block" });

  test("with a mouse, a standing Notice's link and a Task page's From its Entry are 40px targets grown round their lines, their words where they were", async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
    // The shared Deployment has no such Notice for real, so the screen is told of one.
    await page.route(/\/list_notices$/, async (route) => {
      const answer = await route.fetch();
      await route.fulfill({
        response: answer,
        json: { ok: true, value: { items: [{ kind: "no_backup", last_made: null }] } },
      });
    });
    const { attention } = await rowsShown(page, testInfo);
    for (const width of MOUSE_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const at = `at ${width}px`;
      await attentionShown(page, testInfo);

      const link = attention
        .getByTestId("standing-notice")
        .getByRole("link", { name: "See Backups and Export" });
      await expect(link).toBeVisible();
      expect((await boxOf(link)).height, `the Notice's link ${at}`).toBeCloseTo(40, 0);
      // Its words 10px under the Notice's and 14px of the card under them, as they were.
      const placed = await link.evaluate((shown) => {
        const words = shown.parentElement?.querySelector(".standing-notice-words");
        const whole = shown.closest(".standing-notice");
        if (!words || !whole) throw new Error("The Notice has its words and its link");
        const range = document.createRange();
        range.selectNodeContents(shown);
        const line = range.getBoundingClientRect();
        return {
          under: Math.round(line.top - words.getBoundingClientRect().bottom),
          above: Math.round(whole.getBoundingClientRect().bottom - line.bottom),
        };
      });
      expect(placed, `the Notice's link's words ${at}`).toEqual({ under: 10, above: 14 });

      const opened = await pageOf(attention, "Sweep the yard");
      const origin = opened.getByRole("link", { name: "From its Entry", exact: true });
      expect((await boxOf(origin)).height, `From its Entry ${at}`).toBeCloseTo(40, 0);
      // Its words 1px into its 18px line, and the figure round it 46px high: as they were, with
      // the 1px line above and below the Entry's words where they would be cut, drawn unseen.
      const line = await origin.evaluate((shown) => {
        const figure = shown.closest("figure");
        if (!figure) throw new Error("From its Entry heads its figure");
        const range = document.createRange();
        range.selectNodeContents(shown);
        const words = range.getBoundingClientRect();
        const whole = figure.getBoundingClientRect();
        return { top: Math.round(words.top - whole.top), figure: Math.round(whole.height) };
      });
      expect(line, `From its Entry's words ${at}`).toEqual({ top: 1, figure: 46 });
      await opened.getByRole("button", { name: /^Back/ }).click();
      await expect(opened).toBeHidden();
    }
  });
});

/** `target` held pressed, `read` taken meanwhile, and the press let go away from it. */
async function whilePressed<T>(page: Page, target: Locator, read: () => Promise<T>): Promise<T> {
  await target.hover();
  await page.mouse.down();
  try {
    return await read();
  } finally {
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
}

/** An Attention row's open button pressed: not dimmed, its row on the tone it takes hovered. */
async function pressedTakesItsTone(page: Page, row: Locator, tone: string, named: string) {
  const open = row.locator("button.attention-row-open");
  await whilePressed(page, open, async () => {
    await expect(open, `${named}'s open button, pressed`).toHaveCSS("opacity", "1");
    await expect(row, `${named}, its open button pressed`).toHaveCSS("background-color", tone);
  });
}

test("an Attention row's open button pressed takes its row's hover tone, not dimmed, in the sections, the weeks ahead and on a Project's page, while its round control pressed dims", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const { attention } = await rowsShown(page, testInfo);
  // A desktop's sections step to ground and a Project's page to surface; a phone's to inset.
  const phone = onPhone(testInfo);
  const row = sectionRow(attention, "Loose", "Sweep the yard");
  await pressedTakesItsTone(page, row, phone ? INSET : GROUND, "A row of Loose");
  const control = row.getByRole("checkbox");
  await whilePressed(page, control, async () => {
    await expect(control, "A row's round control, pressed").toHaveCSS("opacity", "0.7");
  });
  await expect(control).not.toBeChecked();

  const ahead = (await weeksAhead(attention)).getByRole("listitem").filter({ hasText: "Garden" });
  await pressedTakesItsTone(
    page,
    ahead,
    phone ? INSET : GROUND,
    "A Project's row in the weeks ahead",
  );

  const garden = await pageOf(attention, "Garden");
  const held = garden.getByRole("listitem").filter({ hasText: "Trim the hedge" });
  await pressedTakesItsTone(page, held, phone ? INSET : SURFACE, "A row of a Project's page");
  const heldControl = held.getByRole("checkbox");
  await whilePressed(page, heldControl, async () => {
    await expect(heldControl, "A Project page's round control, pressed").toHaveCSS(
      "opacity",
      "0.7",
    );
  });
});

/** How a press lifting from `target` is drawn in the first frame after it lifts. */
interface Lifted {
  /** Its opacity in that frame. */
  opacity: number;
  /** The fade it is drawn back by, if any: its length and its curve. */
  fade: string | null;
}

/** `target` pressed, and let go away from it: how the first frame after the lift draws it. */
async function lifted(page: Page, target: Locator): Promise<Lifted> {
  await target.hover();
  await page.mouse.down();
  await expect(target, "pressed").toHaveCSS("opacity", "0.7");
  const watch = await target.evaluateHandle((element) => {
    const drawn = new Promise<Lifted>((resolve) => {
      const look = () => {
        if (element.matches(":active")) {
          requestAnimationFrame(look);
          return;
        }
        const fading = element
          .getAnimations()
          .find(
            (animation): animation is CSSTransition =>
              animation instanceof CSSTransition && animation.transitionProperty === "opacity",
          );
        const timing = fading?.effect?.getComputedTiming();
        resolve({
          opacity: Number(getComputedStyle(element).opacity),
          fade: timing ? `${timing.duration}ms ${timing.easing}` : null,
        });
      };
      requestAnimationFrame(look);
    });
    return { drawn };
  });
  await page.mouse.move(1, 1);
  await page.mouse.up();
  return watch.evaluate((watching) => watching.drawn);
}

test("a row's round control pressed dims to 70% as the press lands and fades back over 160ms on ease-out as it lifts, and at once with reduced motion", async ({
  page,
}, testInfo) => {
  const { attention } = await rowsShown(page, testInfo);
  const control = sectionRow(attention, "Loose", "Sweep the yard").getByRole("checkbox");
  // Ten times slower, so a frame drawn late under load still finds the fade under way.
  await slowAnimations(page);

  const fading = await lifted(page, control);
  expect(fading.opacity, "the first frame after the lift, still dimmed").toBeLessThan(1);
  expect(fading.opacity, "the first frame after the lift, no dimmer than pressed").toBeGreaterThan(
    0.69,
  );
  expect(fading.fade, "the fade back").toBe("160ms cubic-bezier(0.23, 1, 0.32, 1)");
  await expect(control, "once faded back").toHaveCSS("opacity", "1");

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await lifted(page, control),
    "with reduced motion, the first frame after the lift",
  ).toEqual({ opacity: 1, fade: null });
  await expect(control).not.toBeChecked();
});
