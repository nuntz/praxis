import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  closeSettings,
  contextOfOwn,
  expect,
  lastShown,
  makeContext,
  scrollsAsAPage,
  test,
} from "./fixtures.ts";

// The composers give the words room (section 8.2): open, the send takes a row of its own under the
// field, so a draft wraps as the Entry it becomes; the label names the Context, "In <Context>", and
// on a screen too short for the column, the focused composer is never under the tabs.

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/**
 * A column shown, by its tab where the screen has tabs: the phone's below 720px, and from 720px to
 * 1799px the side panel's, beside the Journal, which is always shown there.
 */
async function show(page: Page, tab: "Journal" | "Agent", title: string) {
  const width = page.viewportSize()?.width;
  if (width === undefined) throw new Error("The window has a width");
  const name = new RegExp(`^${tab}`);
  if (width < 720) {
    await page.getByRole("navigation", { name: "Tabs" }).getByRole("button", { name }).click();
  } else if (width < 1800 && tab === "Agent") {
    await page
      .getByRole("navigation", { name: "Side panel" })
      .getByRole("button", { name })
      .click();
  }
  const shown = column(page, title);
  await expect(shown).toBeVisible();
  return shown;
}

/** How wide the words of a label are shown, and how wide they would be uncut. */
function cutOf(words: Locator) {
  return words.evaluate((element) => ({ shown: element.clientWidth, whole: element.scrollWidth }));
}

/** How wide the first `letters` characters of a label's words are drawn. */
function widthOfStart(words: Locator, letters: number) {
  return words.evaluate((element, letters) => {
    const text = element.firstChild;
    if (!text) throw new Error("The label has words");
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, letters);
    return range.getBoundingClientRect().width;
  }, letters);
}

test("open, each composer's send takes a row of its own under its field, at its end, and the Journal's field is as wide as an Entry's words, less the composer's own inset", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Room for the words");
  await callContextTool(page, id, "record_entry", {
    words: "A long line of words, long enough to run the whole width of the column and wrap.",
  });
  await page.goto("/");
  const widths = testInfo.project.name === "phone" ? [412, 320] : [1280, 1000, 320];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    for (const [tab, title, send] of [
      ["Journal", "Journal", "Record"],
      ["Agent", "Conversation", "Send"],
    ] as const) {
      const shown = await show(page, tab, title);
      const field = shown.getByRole("textbox", {
        name: /^(Record an Entry|Message the Agent) in /,
      });
      const button = shown.getByRole("button", { name: send, exact: true });

      // Folded, it is one line: the send beside where the words will go.
      let [fieldBox, buttonBox] = [await boxOf(field), await boxOf(button)];
      expect(buttonBox.y).toBeLessThan(fieldBox.y + fieldBox.height);
      expect(buttonBox.x).toBeGreaterThanOrEqual(fieldBox.x + fieldBox.width);

      // Open, the send is under the field, at its end.
      await field.click();
      await expect(field).toBeFocused();
      [fieldBox, buttonBox] = [await boxOf(field), await boxOf(button)];
      expect(buttonBox.y, `${title} at ${width}px`).toBeGreaterThanOrEqual(
        fieldBox.y + fieldBox.height,
      );
      expect(buttonBox.x + buttonBox.width).toBeCloseTo(fieldBox.x + fieldBox.width, 0);

      if (title === "Journal") {
        const words = await boxOf(shown.getByTestId("words").first());
        // The composer's border and the inset inside it, and no more.
        expect(fieldBox.width, `the field at ${width}px`).toBeGreaterThanOrEqual(words.width - 32);
      }
      // A press on the column's own ground, beside what it holds, which takes no focus: the side
      // panel draws its column's title nothing.
      const panel = await boxOf(shown);
      await page.mouse.click(panel.x + 6, panel.y + panel.height / 2);
      await expect(field).not.toBeFocused();
    }
  }
});

/**
 * Which of a draft's words start a line in the Journal's composer, read off the field itself: the
 * draft shown a word at a time, a line more as a word wraps. The field is laid out uncapped and
 * unscrolled for the measure, then given back its draft and its height.
 */
function fieldBreaks(field: Locator) {
  return field.evaluate((shown) => {
    if (!(shown instanceof HTMLTextAreaElement)) throw new Error("The composer's field");
    const [draft, height, overflow] = [shown.value, shown.style.height, shown.style.overflow];
    const words = draft.split(" ");
    const line = Number.parseFloat(getComputedStyle(shown).lineHeight);
    shown.style.overflow = "hidden";
    shown.style.height = "0px";
    const starts: number[] = [];
    let lines = 1;
    for (let at = 1; at < words.length; at++) {
      shown.value = words.slice(0, at + 1).join(" ");
      const now = Math.round(shown.scrollHeight / line);
      if (now > lines) starts.push(at);
      lines = now;
    }
    Object.assign(shown, { value: draft });
    Object.assign(shown.style, { height, overflow });
    return { starts, width: shown.clientWidth };
  });
}

/**
 * Which of an Entry's words start a line, by where each is drawn, its paragraph laid out at `width`
 * for the measure when one is given, then given back its own.
 */
function entryBreaks(words: Locator, width?: number) {
  return words.evaluate((shown, width) => {
    const paragraphs = shown.querySelectorAll("p");
    const [paragraph] = paragraphs;
    const node = paragraph?.firstChild;
    if (!paragraph || paragraphs.length !== 1 || !(node instanceof Text)) {
      throw new Error("One paragraph of text");
    }
    const own = paragraph.style.width;
    if (width !== undefined) paragraph.style.width = `${width}px`;
    const starts: number[] = [];
    let [at, top] = [0, Number.NEGATIVE_INFINITY];
    for (const [index, word] of node.data.split(" ").entries()) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + word.length);
      const drawn = range.getClientRects()[0];
      if (!drawn) throw new Error("A word is drawn");
      if (index > 0 && drawn.top > top + 1) starts.push(index);
      top = drawn.top;
      at += word.length + 1;
    }
    const measured = paragraph.clientWidth;
    paragraph.style.width = own;
    return { starts, width: measured };
  }, width);
}

test("a draft of several lines in the Journal's composer breaks its lines where the Entry recorded from it does, as wide as the field", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Where lines break");
  await page.goto("/");
  const widths = testInfo.project.name === "phone" ? [412] : [1280, 1000];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    const shown = await show(page, "Journal", "Journal");
    const field = shown.getByRole("textbox", { name: /^Record an Entry in / });
    const tag = crypto.randomUUID().slice(0, 8);
    const draft = `Walked ${tag} round the allotment before the rain and found the brassicas netted at last, the onions lifted and drying along the fence, the water butt half full, and a note from the neighbour about sharing a delivery of manure in spring if the committee agrees to the new rota for the gate and the shed keys, which it may not.`;
    await field.fill(draft);
    const drafted = await fieldBreaks(field);
    expect(drafted.starts.length, `the draft at ${width}px`).toBeGreaterThanOrEqual(2);

    await shown.getByRole("button", { name: "Record", exact: true }).click();
    const entry = shown.getByTestId("entry").filter({ hasText: tag });
    await expect(entry).toBeVisible();
    const words = entry.getByTestId("words");
    // Set alike, the draft wraps as its Entry would at the field's width. The two widths are up to
    // about 30px apart, which the annotation says, so the Entry is measured at the field's.
    const atField = await entryBreaks(words, drafted.width);
    expect(drafted.starts, `the lines at ${width}px`).toEqual(atField.starts);

    const own = await entryBreaks(words);
    const alike = JSON.stringify(own.starts) === JSON.stringify(drafted.starts);
    testInfo.annotations.push({
      type: "widths",
      description: `${width}px: field ${drafted.width}px, an Entry's words ${own.width}px; lines ${alike ? "alike" : "apart"} at their own widths`,
    });
  }
});

test("each composer's label names the Context, In <Context> and To the Agent in <Context>, and a long name is cut at its end, never before it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`;
  const long = `Allotment and the long road behind the shed by the river, past the mill and the weir and the old orchard gate ${tag}`;
  const { id } = await makeContext(page, { name: long, time_zone: "UTC", accent: "moss" });
  await lastShown(page, id);
  await page.goto("/");
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [tab, title, said, named] of [
      ["Journal", "Journal", `In ${long}`, `Record an Entry in ${long}`],
      ["Agent", "Conversation", `To the Agent in ${long}`, `Message the Agent in ${long}`],
    ] as const) {
      const shown = await show(page, tab, title);
      // A screen reader, and the journeys, hear the field by the name it has always had.
      await expect(shown.getByRole("textbox", { name: named, exact: true })).toBeVisible();
      const words = shown.getByText(said, { exact: true });
      await expect(words).toBeVisible();
      // Cut at its end: what leads the name is shown, past what leads the label.
      const cut = await cutOf(words);
      expect(cut.shown).toBeLessThan(cut.whole);
      const lead = said.length - long.length;
      expect(cut.shown, `${title}'s label at ${width}px`).toBeGreaterThanOrEqual(
        await widthOfStart(words, lead + "Allotment".length),
      );
    }
  }

  // A name of six letters is shown whole, even at 320px.
  const short = `Rf${crypto.randomUUID().slice(0, 4)}`;
  const garden = await makeContext(page, { name: short, time_zone: "UTC", accent: "rust" });
  await page.evaluate((id) => localStorage.setItem("praxis.context", id), garden.id);
  await page.reload();
  for (const [tab, title, said] of [
    ["Journal", "Journal", `In ${short}`],
    ["Agent", "Conversation", `To the Agent in ${short}`],
  ] as const) {
    const shown = await show(page, tab, title);
    const cut = await cutOf(shown.getByText(said, { exact: true }));
    expect(cut.shown, `${title}'s label`).toBeGreaterThanOrEqual(cut.whole);
  }
});

test("on a screen too short for the column, as a 1280px window at 400% zoom, the focused composer is never under the tabs", async ({
  page,
}) => {
  // A 390×844 phone holds the column and its open composer, nothing set: it keeps its layout.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const opened = await show(page, "Journal", "Journal");
  await opened.getByRole("textbox", { name: /^Record an Entry in / }).focus();
  expect(await scrollsAsAPage(page), "a 390×844 phone, scrolling as a page").toBe(false);

  // Measured again as the window is resized.
  await page.setViewportSize({ width: 320, height: 256 });
  await expect
    .poll(() => scrollsAsAPage(page), { message: "320×256, scrolling as a page" })
    .toBe(true);
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  for (const [tab, title, skip, send] of [
    ["Journal", "Journal", "Skip to the Journal's composer", "Record"],
    ["Agent", "Conversation", "Skip to the Conversation's composer", "Send"],
  ] as const) {
    const shown = await show(page, tab, title);
    // The Journal's composer comes with the Context's time zone: the skip link leads to it once it is there.
    const field = shown.getByRole("textbox", { name: /^(Record an Entry|Message the Agent) in / });
    await expect(field).toBeAttached();
    // Reached from the keyboard, as one at 400% zoom reaches it: the first Tab stop.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Tab");
    await page.getByRole("link", { name: skip }).press("Enter");
    await expect(field).toBeFocused();
    await page.keyboard.type("What I am typing");
    for (const part of [field, shown.getByRole("button", { name: send, exact: true })]) {
      await expect(part).toBeInViewport({ ratio: 1 });
      const [box, under] = [await boxOf(part), await boxOf(tabs)];
      expect(box.y + box.height, `${title}'s composer`).toBeLessThanOrEqual(under.y);
    }
    expect(await scrollsAsAPage(page), `${title}, scrolling as a page`).toBe(true);
    await field.fill("");
    await page.evaluate(() => window.scrollTo(0, 0));
  }

  // So do Attention, which has no composer, and Settings: a screen under 370px tall scrolls as a
  // page whatever it shows, opened there afresh.
  await page.reload();
  await page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Attention/ })
    .click();
  await expect(page.getByRole("region", { name: "Attention", exact: true })).toBeVisible();
  await expect
    .poll(() => scrollsAsAPage(page), { message: "Attention, scrolling as a page" })
    .toBe(true);
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Settings sections" })).toBeVisible();
  await expect
    .poll(() => scrollsAsAPage(page), { message: "Settings, scrolling as a page" })
    .toBe(true);
  await closeSettings(page);
});
