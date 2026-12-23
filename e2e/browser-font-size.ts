import type { Locator, Page, PlaywrightWorkerOptions, TestInfo } from "@playwright/test";
import { typography } from "../apps/pwa/src/design/tokens.ts";
import {
  CONTEXTS_SECTIONS,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  DEPLOYMENTS_SECTIONS,
  dayAfter,
  drawn,
  entryAction,
  expect,
  openJournal,
  opensPage,
  settled,
  showSection,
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

/** The Task and the Project whose pages these journeys open, by title and name. */
export const RENT = "Pay the rent";
export const KITCHEN = "Renovate the kitchen";

const STANDING = "Kept in mind";
const DELETED = "Thrown away";

type Section = (typeof CONTEXTS_SECTIONS | typeof DEPLOYMENTS_SECTIONS)[number];

/**
 * Each section of Settings: what it shows once what it reads has come, in a Context of `named`
 * made by `aContextInUse()`, and how many fields a finger types in it has then.
 */
const SECTIONS: Record<Section, { once: (named: string) => string | RegExp; fields: number }> = {
  General: { once: () => "Where this Device is now", fields: 1 },
  "Brief and Review": { once: () => "Weekly Review", fields: 3 },
  "Standing Entries": { once: () => STANDING, fields: 0 },
  Changes: { once: () => "Task dates set", fields: 1 },
  Trash: { once: () => DELETED, fields: 0 },
  "Conversation and search": { once: () => "The index", fields: 0 },
  Contexts: { once: (named) => named, fields: 0 },
  Connections: { once: (named) => `Agent of ${named}`, fields: 0 },
  Devices: { once: () => "Notifications on this Device", fields: 0 },
  Spend: { once: () => /\$\d+\.\d\d of \$\d/, fields: 1 },
  "Backups and Export": { once: () => "Last Backup", fields: 0 },
};

/**
 * Settings opened, and each of its sections shown in turn, `look` given each once what it reads has
 * come: before that a section is drawn with its heading alone, and nothing in it could be wrong.
 */
export async function eachSection(
  page: Page,
  named: string,
  look: (section: Section, shown: Locator, fields: number) => Promise<void>,
) {
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
  for (const section of [...CONTEXTS_SECTIONS, ...DEPLOYMENTS_SECTIONS]) {
    const shown = await showSection(page, section);
    const { once, fields } = SECTIONS[section];
    await expect(shown, section).toContainText(once(named));
    await expect(shown, section).not.toContainText("Reading…");
    await look(section, shown, fields);
  }
}

/** A Context of the journey's own, with something in each column and on each page. */
export async function aContextInUse(page: Page, testInfo: TestInfo, named: string) {
  const context = await contextOfOwn(page, testInfo, named);
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const today = await todayOf(page, context.id);
  // A row for each section of Settings that lists something.
  const { record: standing } = await call("record_entry", { words: STANDING });
  await call("mark_standing", { id: standing.id });
  const { record: deleted } = await call("record_entry", { words: DELETED });
  await call("delete_entry", { id: deleted.id });
  await callDeploymentTool(page, "create_connection", {
    name: `Agent of ${context.name}`,
    context_id: context.id,
    reading_only: false,
  });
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
    if (title === RENT) {
      await opened.getByRole("button", { name: /^Waits on Nothing/ }).click();
      await expect(
        opened.getByRole("combobox", { name: "Find a Task or Project to wait on" }),
      ).toBeVisible();
      await settled(opened);
      await look("what the Task can wait on");
      await opened.getByRole("button", { name: `Back to ${RENT}`, exact: true }).click();
    }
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
 * browser's font size, each as "words, size/line".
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
    // A field's own words are in no text node: what it holds, or its placeholder. Focused, Chrome
    // cuts them with no ellipsis whatever its style, so the style is what is told.
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) throw new Error("The browser measures text on a canvas");
    for (const field of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input:not([type=checkbox], [type=radio], [type=file], [type=date], [type=time]), select",
    )) {
      if (!shown(field) || field.getBoundingClientRect().width <= 1) continue;
      const style = getComputedStyle(field);
      const words =
        field instanceof HTMLSelectElement
          ? field.selectedOptions[0]?.text
          : field.value || field.placeholder;
      if (!words || style.textOverflow === "ellipsis") continue;
      pen.font = style.font;
      const room =
        field.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      if (pen.measureText(words).width > room + 1) found.add(`cut in its field: "${words}"`);
    }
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

/**
 * What `drawnWrong()` finds as each part that scrolls is read from its top to its end, a step short
 * of what it shows at a time, each put back where it was.
 */
export async function drawnWrongThroughout(page: Page): Promise<string[]> {
  const found = new Set(await drawnWrong(page));
  // Held as elements, not by their place in the page, which moves as a late read lands.
  const scrollers = await page.evaluateHandle(() =>
    [...document.body.querySelectorAll("*")].filter((element) => {
      const { overflowY } = getComputedStyle(element);
      return (
        (overflowY === "auto" || overflowY === "scroll") &&
        element.scrollHeight > element.clientHeight + 1 &&
        element.clientHeight > 0 &&
        element.checkVisibility({ visibilityProperty: true }) &&
        !element.matches("textarea") &&
        !element.closest("[inert]")
      );
    }),
  );
  for (const held of (await scrollers.getProperties()).values()) {
    const scroller = held.asElement();
    if (!scroller) continue;
    const was = await scroller.evaluate((element) => {
      const { scrollTop } = element;
      element.scrollTop = 0;
      return scrollTop;
    });
    for (let further = true; further; ) {
      for (const wrong of await drawnWrong(page)) found.add(wrong);
      // At its end, or gone from the page, it goes no further.
      further = await scroller.evaluate((element) => {
        const { scrollTop } = element;
        element.scrollTop += element.clientHeight * 0.8;
        return element.scrollTop > scrollTop;
      });
    }
    await scroller.evaluate((element, was) => {
      element.scrollTop = was;
    }, was);
  }
  return [...found];
}

/**
 * The controls a press cannot reach: each brought into view as a person scrolls to it, then what is
 * drawn at its middle is something else, or it was brought there by moving a box that hides what runs
 * past it, which a person cannot scroll. One in a column a page covers is not the person's to press.
 */
export async function outOfReach(page: Page): Promise<string[]> {
  await drawn(page);
  return page.evaluate(() => {
    const found: string[] = [];
    for (const control of document.querySelectorAll("button, a, input, textarea, select")) {
      if (!control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if (control.closest("[inert], .skip-links")) continue;
      if (control.getBoundingClientRect().width <= 1) continue;
      const hiding: { up: Element; left: number; top: number }[] = [];
      for (let up = control.parentElement; up; up = up.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(up);
        if (overflowX === "hidden" || overflowY === "hidden") {
          hiding.push({ up, left: up.scrollLeft, top: up.scrollTop });
        }
      }
      control.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const named = `${control.id} "${control.getAttribute("aria-label")}" ${control.textContent}`;
      const moved = hiding.find(({ up, left, top }) => {
        const { overflowX, overflowY } = getComputedStyle(up);
        return (
          (overflowX === "hidden" && up.scrollLeft !== left) ||
          (overflowY === "hidden" && up.scrollTop !== top)
        );
      });
      if (moved) {
        moved.up.scrollTo({ left: moved.left, top: moved.top, behavior: "instant" });
        found.push(`${control.tagName.toLowerCase()} ${named} is cut by ${moved.up.className}`);
        continue;
      }
      // A link that wraps is pressed on its first line: its box's middle may be between its lines.
      const box = control.getClientRects()[0] ?? control.getBoundingClientRect();
      const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (at && (control.contains(at) || at.closest("label")?.contains(control))) continue;
      const over = at ? `${at.tagName.toLowerCase()}.${at.getAttribute("class")}` : "nothing";
      found.push(`${control.tagName.toLowerCase()} ${named} is under ${over}`);
    }
    return found;
  });
}

/** The journey that every text and its line grow in step, for a spec at one browser font size. */
export function textInStep(px: number) {
  test(`with the browser's font size at ${px}px, every text and its line are ${px}/16 of their size at 16px, on the main screen, a Task's, a Project's and an Entry's page and in Settings`, async ({
    page,
  }, testInfo) => {
    const { entry, name } = await aContextInUse(page, testInfo, `In step ${px}`);
    await page.goto("/");
    await eachPage(page, testInfo, entry, async (shown) => {
      expect.soft(await offItsStyle(page, px), shown).toEqual([]);
    });
    await eachSection(page, name, async (section) => {
      expect.soft(await offItsStyle(page, px), section).toEqual([]);
    });
  });
}
