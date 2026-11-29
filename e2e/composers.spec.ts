import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  expect,
  lastShown,
  makeContext,
  test,
} from "./fixtures.ts";

// The composers give the words room (section 8.2): open, the send takes a row of its own under the
// field, so a draft wraps as the Entry it becomes; the label names the Context, "In <Context>", and
// on a screen too short for the column, the focused composer is never under the tabs.

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** A column shown, by its tab where the screen is narrow enough to have tabs, below 720px. */
async function show(page: Page, tab: "Journal" | "Agent", title: string) {
  const width = page.viewportSize()?.width;
  if (width === undefined) throw new Error("The window has a width");
  if (width < 720) {
    await page
      .getByRole("navigation", { name: "Columns" })
      .getByRole("button", { name: new RegExp(`^${tab}`) })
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
      await shown.getByRole("heading", { name: title, exact: true }).click();
      await expect(field).not.toBeFocused();
    }
  }
});

test("each composer's label names the Context, In <Context> and To the Agent in <Context>, and a long name is cut at its end, never before it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`;
  const long = `Allotment and the long road behind the shed by the river ${tag}`;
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
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto("/");
  const tabs = page.getByRole("navigation", { name: "Columns" });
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
    await field.fill("");
    await page.evaluate(() => window.scrollTo(0, 0));
  }
});
