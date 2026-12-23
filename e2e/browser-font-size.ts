import type { Page, PlaywrightWorkerOptions, TestInfo } from "@playwright/test";
import { typography } from "../apps/pwa/src/design/tokens.ts";
import {
  callContextTool,
  contextOfOwn,
  dayAfter,
  drawn,
  entryAction,
  expect,
  openJournal,
  openSettings,
  opensPage,
  settled,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";

// What the journeys at another font size of the browser's share, each size a spec file of its own,
// since a browser is launched with it: `browser-font-size-12`, `-20` and `-32.spec.ts`. It is the
// setting a person changes, never a size set on the root or on elements, which would pass with the
// type in px too (DESIGN.md, the Browser's Size Rule).

type LaunchOptions = PlaywrightWorkerOptions["launchOptions"];

/**
 * The launch options of a browser whose own font size is `px`, for `test.use()`. Chrome reads the
 * last `--blink-settings` alone, so what Playwright gives a headless one there is said again: that
 * it has a mouse, without which no Entry shows its toolbar.
 */
export function browserFontSize(px: number) {
  return {
    launchOptions: async (
      { launchOptions }: { launchOptions: LaunchOptions },
      use: (options: LaunchOptions) => Promise<void>,
    ) => {
      const mouse =
        "primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4";
      const args = [
        ...(launchOptions?.args ?? []),
        `--blink-settings=${mouse},defaultFontSize=${px}`,
      ];
      await use({ ...launchOptions, args });
    },
  };
}

/** A Task's, a Project's and an Entry's words every one of these journeys finds. */
export const RENT = "Pay the rent";
export const KITCHEN = "Renovate the kitchen";

/** A Context of the journey's own, with something in each column and on each page. */
export async function aContextInUse(page: Page, testInfo: TestInfo, named: string) {
  const context = await contextOfOwn(page, testInfo, named);
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const today = await todayOf(page, context.id);
  const { record: person } = await call("create_person", { name: "Priya Raman" });
  const { record: project } = await call("create_project", { name: KITCHEN });
  const { record: entry } = await call("record_entry", {
    words: "# Notes from the call\n\nCalled about the tiles.\n\n- One item\n\n> A quote",
    tasks: [
      { title: RENT },
      { title: "Choose the tiles for the kitchen floor" },
      { title: "Ask Aleksandra for the samples" },
      { title: "Renew the passport" },
    ],
  });
  const [rent, tiles, samples] = entry.tasks as { id: string }[];
  await call("set_task_dates", { id: rent?.id, due_date: "2020-01-06" });
  await call("set_recurrence", { id: rent?.id, recurrence: { kind: "days", every: 14 } });
  await call("delegate_task", { id: rent?.id, person_id: person.id });
  await call("move_task", { id: rent?.id, project_id: project.id });
  await call("set_task_dates", { id: tiles?.id, due_date: today });
  await call("set_task_dates", { id: samples?.id, due_date: dayAfter(today, 5) });
  await call("send_message", { words: "Record: Errands" });
  return { ...context, entry: entry.id as string };
}

/**
 * Each part of the main screen and each page over it, opened in turn as the person opens it, with
 * `look` given what is shown.
 */
export async function eachPage(
  page: Page,
  testInfo: TestInfo,
  entry: string,
  look: (shown: string) => Promise<void>,
) {
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await showTab(page, testInfo, "Attention");
  await expect(
    attention.getByRole("button", { name: opensPage("Renew the passport") }),
  ).toBeVisible();
  await look("Attention");
  for (const [shown, title] of [
    ["the Task's page", RENT],
    ["the Project's page", KITCHEN],
  ] as const) {
    await attention
      .getByRole("button", { name: opensPage(title) })
      .first()
      .click();
    const opened = attention.getByRole("dialog", { name: title });
    await settled(opened);
    await look(shown);
    await opened.locator(".inspector-page").evaluate((body) => {
      body.scrollTop = body.scrollHeight;
    });
    await look(`${shown}, at its end`);
    await opened.getByRole("button", { name: "Back to Attention", exact: true }).click();
    await expect(opened).toHaveCount(0);
  }
  await showTab(page, testInfo, "Agent");
  const messages = page
    .getByRole("region", { name: "Conversation" })
    .getByRole("list", { name: "Messages" });
  await expect(messages.getByText("Recorded.")).toBeVisible();
  await look("the Conversation");
  const { journal } = await openJournal(page, testInfo);
  const shownEntry = journal.locator(`#entry-${entry}`);
  await expect(shownEntry).toBeVisible();
  await look("the Journal");
  await shownEntry.getByRole("button", { name: `Dates for ${RENT}`, exact: true }).click();
  await look("a Task's dates in the Journal");
  await (await entryAction(shownEntry, "Edit", testInfo)).click();
  const opened = journal.getByRole("dialog");
  await settled(opened);
  await look("the Entry's page");
  await opened.getByRole("button", { name: "Back to the Journal", exact: true }).click();
  await expect(opened).toHaveCount(0);
}

/**
 * The text drawn at another size, or on another line, than a type style's grown in step with the
 * browser's font size, each as "words, size/line". A field a finger types in is never under 16px.
 */
export async function offItsStyle(page: Page, px: number): Promise<string[]> {
  await drawn(page);
  const styles = Object.values(typography).map(({ size, line }) => ({
    size: (size * px) / 16,
    line: (line * px) / 16,
  }));
  return page.evaluate((styles) => {
    const near = (one: number, other: number) => Math.abs(one - other) < 0.02;
    const found = new Set<string>();
    for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
      const field = element.matches("input:not([type=checkbox]), textarea, select");
      const words = field
        ? `the field ${element.id} ${element.getAttribute("aria-label")}`
        : [...element.childNodes]
            .filter((node) => node.nodeType === Node.TEXT_NODE)
            .map((node) => node.textContent?.trim())
            .join("");
      if (!words || !element.checkVisibility({ visibilityProperty: true })) continue;
      const box = element.getBoundingClientRect();
      if (box.width <= 1 || element.closest("option")) continue;
      const drawnAs = getComputedStyle(element);
      const size = Number.parseFloat(drawnAs.fontSize);
      const line = Number.parseFloat(drawnAs.lineHeight);
      // A field keeps the line of what it is in, or its own height, so its size is what is told.
      const inStep = styles.some(
        (style) => near(style.size, size) && (field || near(style.line, line)),
      );
      if (!inStep) {
        found.add(`${words.slice(0, 40)}, ${drawnAs.fontSize}/${drawnAs.lineHeight}`);
      }
    }
    return [...found];
  }, styles);
}

/**
 * What the screen draws wrong at a large text size: text cut with no ellipsis, past the box it is
 * drawn in or past the screen, text over other text, and a control past the screen's edge. Text
 * scrolled out of a column is not cut, and a row that scrolls sideways by design, as the search's
 * chips do on a phone, holds what is past its edge.
 */
export async function drawnWrong(page: Page): Promise<string[]> {
  await drawn(page);
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found = new Set<string>();
    const texts: { words: string; element: Element; box: DOMRect }[] = [];
    const sideways = '[aria-label="Narrow the search"], [data-testid="words"], .words';
    // The words an origin's link cuts by design, the skip links, drawn once the keyboard is on them,
    // and the Conversation's header while the Call's own stands in for it, kept for a screen reader.
    const leftOut =
      ".skip-links, .inspector-origin-words, option, .peer:has(> .call-bar) > .peer-header";
    const shown = (element: Element) =>
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      !element.closest(leftOut);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      const words = node.textContent?.trim().slice(0, 40);
      if (!words || !element || !shown(element)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) {
        if (line.width < 1) continue;
        let { left, right, top, bottom } = line;
        // Cut short with an ellipsis, on one line or at the last of several.
        let ellipsis = false;
        for (let up: Element | null = element; up; up = up.parentElement) {
          const style = getComputedStyle(up);
          const box = up.getBoundingClientRect();
          // Kept for a screen reader alone, in a box of a pixel.
          if (box.width <= 1 && box.height <= 1) {
            right = left;
            break;
          }
          ellipsis ||= style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none";
          const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";
          const pastSide = right > box.right + 1 || left < box.left - 1;
          const pastEnd = bottom > box.bottom + 1.5 || top < box.top - 1.5;
          const boxed =
            style.display !== "inline" &&
            up !== document.body &&
            (style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.borderTopStyle !== "none");
          const of = `"${words}" by ${up.tagName.toLowerCase()}.${up.className}`;
          if (style.overflowX === "visible") {
            if (pastSide && boxed && !ellipsis) found.add(`past the side: ${of}`);
          } else {
            if (pastSide && !ellipsis && !up.closest(sideways)) found.add(`cut at the side: ${of}`);
            left = Math.max(left, box.left);
            right = Math.min(right, box.right);
          }
          if (style.overflowY === "visible") {
            if (pastEnd && boxed && !ellipsis) found.add(`past the end: ${of}`);
          } else {
            if (pastEnd && !ellipsis && !scrolls(style.overflowY)) found.add(`cut across: ${of}`);
            top = Math.max(top, box.top);
            bottom = Math.min(bottom, box.bottom);
          }
          if (right <= left || bottom <= top || style.position === "fixed") break;
        }
        if (right - left < 1 || bottom - top < 1) continue;
        if (right > width + 0.5 && !element.closest(sideways)) {
          found.add(`past the screen: "${words}"`);
        }
        texts.push({ words, element, box: new DOMRect(left, top, right - left, bottom - top) });
      }
    }
    // What is drawn over the rest of its column on purpose has a layer of its own.
    const layer = (element: Element) =>
      element.closest(
        "[role=dialog], [role=menu], [role=toolbar], .day, .attention-said, .chip-picker",
      );
    texts.forEach((one, at) => {
      for (const other of texts.slice(at + 1)) {
        if (one.element.contains(other.element) || other.element.contains(one.element)) continue;
        if (layer(one.element) !== layer(other.element)) continue;
        const across =
          Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
        const down =
          Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
        if (across > 2 && down > 5) found.add(`"${one.words}" over "${other.words}"`);
      }
    });
    for (const control of document.querySelectorAll("button, a, input, textarea, select")) {
      if (!shown(control) || control.closest(sideways)) continue;
      const box = control.getBoundingClientRect();
      if (box.width <= 1) continue;
      if (box.right > width + 0.5 || box.left < -0.5) {
        const named = `${control.id} "${control.getAttribute("aria-label")}" ${control.textContent}`;
        found.add(`a control past the screen: ${control.tagName.toLowerCase()} ${named}`);
      }
    }
    return [...found];
  });
}

/** The journey that every text and its line grow in step, for a spec at one browser font size. */
export function textInStep(px: number) {
  test(`with the browser's font size at ${px}px, every text and its line are ${px}/16 of their size at 16px, on the main screen, a Task's, a Project's and an Entry's page and in Settings`, async ({
    page,
  }, testInfo) => {
    const { entry } = await aContextInUse(page, testInfo, `In step ${px}`);
    await page.goto("/");
    await eachPage(page, testInfo, entry, async (shown) => {
      expect.soft(await offItsStyle(page, px), shown).toEqual([]);
    });
    await openSettings(page, "General");
    expect.soft(await offItsStyle(page, px), "Settings").toEqual([]);
  });
}
