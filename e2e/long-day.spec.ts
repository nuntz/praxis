import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  drawnAt,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// Reading a long day back in the Journal: its day's caption stays at the column's top while
// the day is in view, and its hairline runs to the column's edge; a tall Entry's toolbar stays in
// view while the Entry fills the column; and Markdown at its limits reads, nested ten levels deep,
// with filled bullets, its boxes kept on a hovered Entry, and wide code and tables that show where
// they are cut and are named.

/** Surface, in light: the panel, and what sits on `inset` turns to on a hovered Entry. */
const SURFACE = "rgb(255, 255, 255)";
/** Edge, in light: the hairline where code or a table is cut, at a control's contrast. */
const EDGE = "rgb(127, 134, 149)";
/** A hairline drawn whether it shows or not, while it does not. */
const NONE = "rgba(0, 0, 0, 0)";

/** Words that take several lines, so a few Entries of them overflow the column at any width. */
function tall(first: string, lines: number): string {
  return [first, ...Array.from({ length: lines }, (_, at) => `Line ${at + 1} of ${first}`)].join(
    "\n\n",
  );
}

/**
 * What scrolls the Journal's Entries: the box round its days, each a caption over a list of its
 * own Entries, from the first day's caption.
 */
function scrollerOf(journal: Locator): Locator {
  return journal.getByRole("heading", { level: 3 }).first().locator("xpath=../../../..");
}

/** Scroll the Journal to `top`, and wait for the frame that draws it. */
async function scrollTo(page: Page, scroller: Locator, top: number) {
  await scroller.evaluate((box, to) => {
    box.scrollTop = to;
  }, top);
  await page.evaluate(() => new Promise(requestAnimationFrame));
}

test("a long day's caption stays at the top of the Journal while its day is in view, and the next day's takes its place", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Long day");
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  for (let at = 0; at < 8; at++) {
    await callContextTool(page, id, "record_entry", {
      words: tall(`Yesterday ${at}`, 3),
      made_at: yesterday,
    });
  }
  for (let at = 0; at < 8; at++) {
    await callContextTool(page, id, "record_entry", { words: tall(`Today ${at}`, 3) });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expect(journal.getByTestId("entry").filter({ hasText: "Today 7" })).toBeVisible();
  const scroller = scrollerOf(journal);
  const today = journal.getByRole("heading", { name: "Today", exact: true });
  const yesterdayCaption = journal.getByRole("heading", { name: "Yesterday", exact: true });

  // At the top, each caption is in its place above its day's first Entry.
  await scrollTo(page, scroller, 0);
  const first = journal.getByTestId("entry").filter({ hasText: "Yesterday 0" });
  const inPlace = await boxOf(yesterdayCaption);
  expect(inPlace.y).toBeLessThan((await boxOf(first)).y);
  const firstAtTop = (await boxOf(first)).y;

  // Inside yesterday, its caption stays at the column's top, drawn over the Entries scrolled
  // under it, so nothing moves.
  await scrollTo(page, scroller, 500);
  const column = await boxOf(scroller);
  const held = await boxOf(yesterdayCaption);
  expect(held.y).toBeGreaterThanOrEqual(column.y);
  expect(held.y).toBeLessThan(column.y + 24);
  expect(await drawnAt(page, held.x + 4, held.y + held.height / 2)).toBe("Yesterday");
  // Nothing scrolled under it shows above it: from just under the column's top edge down, the
  // caption is what is drawn, with no strip of the Entries' words over it.
  expect(await drawnAt(page, held.x + 4, column.y + 2)).toBe("Yesterday");
  // Nor beside it: an Entry's box reaches 12px past the column on either side, and so does it.
  if (!onPhone(testInfo)) {
    const composer = await boxOf(journal.getByTestId("composer"));
    for (const x of [composer.x - 8, composer.x + composer.width + 8]) {
      expect(await drawnAt(page, x, held.y + held.height / 2)).toBe("Yesterday");
    }
  }
  expect((await boxOf(first)).y).toBeCloseTo(firstAtTop - 500, 0);

  // At the newest, today's caption has taken its place, and yesterday's is under it.
  await scrollTo(page, scroller, 100_000);
  const todayHeld = await boxOf(today);
  expect(todayHeld.y).toBeGreaterThanOrEqual(column.y);
  expect(todayHeld.y).toBeLessThan(column.y + 24);
  expect(await drawnAt(page, todayHeld.x + 4, todayHeld.y + todayHeld.height / 2)).toBe("Today");
});

test("from 720px up, a day's hairline runs to the column's edge, ending where the Entries' hairlines end", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's Entries are cards with no hairline between them.");
  const { id } = await contextOfOwn(page, testInfo, "Day edge");
  await callContextTool(page, id, "record_entry", { words: "Swept the yard" });
  await callContextTool(page, id, "record_entry", { words: "Mended the fence" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  // The caption's line, the heading and the hairline after it.
  const day = journal.getByRole("heading", { name: "Today", exact: true }).locator("xpath=..");
  const entry = journal.getByTestId("entry").filter({ hasText: "Mended the fence" });
  await expect(entry).toBeVisible();
  // The hairline fills what the caption's line leaves of its content box.
  const hairlineEnd = await day.evaluate((caption) => {
    const box = caption.getBoundingClientRect();
    return box.right - Number.parseFloat(getComputedStyle(caption).paddingRight);
  });
  // The Entries' hairline, drawn in the last Entry's box, over it.
  const entryEnd = await entry.evaluate(
    (shown) =>
      shown.getBoundingClientRect().right -
      Number.parseFloat(getComputedStyle(shown, "::before").right),
  );
  expect(hairlineEnd).toBeCloseTo(entryEnd, 0);
  const composer = await boxOf(journal.getByTestId("composer"));
  expect(hairlineEnd, "the column's edge").toBeCloseTo(composer.x + composer.width, 0);
});

test("with a pointer, a tall Entry's toolbar stays in view under its day's caption while the Entry fills the column, and never leaves the Entry", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a touch screen the one button stays in the Entry's head.");
  const { id } = await contextOfOwn(page, testInfo, "Tall Entry");
  await callContextTool(page, id, "record_entry", { words: tall("A very long Entry", 60) });
  await callContextTool(page, id, "record_entry", { words: "Short after it" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "A very long Entry" });
  await expect(entry).toBeVisible();
  const scroller = scrollerOf(journal);
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  const caption = journal.getByRole("heading", { name: "Today", exact: true });

  // Scrolled into its middle and hovered there, its toolbar is in view, under the caption.
  const whole = await boxOf(entry);
  const column = await boxOf(scroller);
  const top = await scroller.evaluate((box) => box.scrollTop);
  await scrollTo(page, scroller, top + (whole.y - column.y) + whole.height / 2);
  const before = await boxOf(entry);
  await page.mouse.move(column.x + column.width / 2, column.y + column.height / 2);
  await expect(toolbar).toBeVisible();
  const shown = await boxOf(toolbar);
  const held = await boxOf(caption);
  expect(held.y).toBeGreaterThanOrEqual(column.y);
  expect(shown.y).toBeGreaterThanOrEqual(held.y + held.height);
  expect(shown.y + shown.height).toBeLessThanOrEqual(column.y + column.height);
  expect(shown.x + shown.width).toBeLessThanOrEqual(before.x + before.width);
  // Drawn over the Entry, so nothing moved as it showed.
  expect((await boxOf(entry)).y).toBeCloseTo(before.y, 0);

  // Scrolled to the Entry's end, the toolbar stays inside the Entry.
  const end = await boxOf(entry);
  const now = await scroller.evaluate((box) => box.scrollTop);
  await scrollTo(page, scroller, now + (end.y + end.height - column.y) - 70);
  await page.mouse.move(column.x + column.width / 2, (await boxOf(entry)).y + end.height - 20);
  await expect(toolbar).toBeVisible();
  const last = await boxOf(entry);
  expect((await boxOf(toolbar)).y + (await boxOf(toolbar)).height).toBeLessThanOrEqual(
    last.y + last.height,
  );
});

/** Whether two boxes on the screen share some of their area. */
function overlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * A tall Entry scrolled until `target`, a control in it, is where its toolbar is held, under the
 * day's caption, and hovered there, so the toolbar is drawn over the control. The screen is left so
 * for the accessibility check, whose target size the toolbar would fail were it pinned over a
 * control too small to press beside it.
 */
async function scrolledUnderToolbar(page: Page, journal: Locator, entry: Locator, target: Locator) {
  const scroller = scrollerOf(journal);
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  const caption = journal.getByRole("heading", { name: "Today", exact: true });
  await expect(target).toBeVisible();
  // Hovered first at its middle, the toolbar shows where it is held.
  const whole = await boxOf(entry);
  const column = await boxOf(scroller);
  const top = await scroller.evaluate((box) => box.scrollTop);
  await scrollTo(page, scroller, top + (whole.y - column.y) + whole.height / 2);
  await page.mouse.move(column.x + column.width / 2, column.y + column.height / 2);
  await expect(toolbar).toBeVisible();
  const held = await boxOf(toolbar);
  // The control brought to where the toolbar is held, its middle at the toolbar's.
  const at = await boxOf(target);
  const now = await scroller.evaluate((box) => box.scrollTop);
  await scrollTo(page, scroller, now + at.y + at.height / 2 - (held.y + held.height / 2));
  await page.mouse.move(column.x + column.width / 2, column.y + column.height / 2);
  await expect(toolbar).toBeVisible();
  expect((await boxOf(caption)).y).toBeGreaterThanOrEqual(column.y);
  expect(overlap(await boxOf(toolbar), await boxOf(target))).toBe(true);
}

test("with a pointer, a link in a tall Entry's words scrolls under its toolbar and stays a target the toolbar leaves room to press", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a touch screen the one button stays in the Entry's head.");
  const { id } = await contextOfOwn(page, testInfo, "Tall link");
  // A link whose words fill its line, so the toolbar at the line's end is over it, as wide as the
  // Journal beside the side panel at 1280px is.
  const link =
    "the plan for the shed, the fence, the gate and the path down to the road, past the pond, the orchard and the old barn";
  const words = `${tall("A tall Entry with a link", 30)}\n\nSee [${link}](https://example.com/plan)\n\n${tall("And more after it", 30)}`;
  await callContextTool(page, id, "record_entry", { words });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry");
  await scrolledUnderToolbar(page, journal, entry, entry.getByRole("link", { name: link }));
});

test("with a pointer, a Task's control in a tall Entry scrolls under its toolbar and stays a target the toolbar leaves room to press", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a touch screen the one button stays in the Entry's head.");
  const { id } = await contextOfOwn(page, testInfo, "Tall Task");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: tall("A tall Entry with Tasks", 40),
  });
  // Rows enough after the one under the toolbar that the Entry's end does not push it up, and a
  // tall Entry after it, so the column scrolls the row as far as the toolbar.
  const titles = ["Sand", "Paint", "Hang", "Oil", "Latch"].map((doing) => `${doing} the door`);
  for (const title of titles) {
    await callContextTool(page, id, "add_task", { entry_id: record.id, title });
  }
  await callContextTool(page, id, "record_entry", { words: tall("And another after it", 30) });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "A tall Entry with Tasks" });
  // The Task's control at the row's end, where the toolbar is held.
  const control = entry.getByRole("button", { name: "Dates for Paint the door", exact: true });
  await scrolledUnderToolbar(page, journal, entry, control);
});

test("a list nested ten levels keeps a readable width at every level at 320px, with filled bullets", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's to show.");
  const { id } = await contextOfOwn(page, testInfo, "Nested");
  const levels = Array.from(
    { length: 10 },
    (_, level) => `${"  ".repeat(level)}- Level ${level + 1} of the list`,
  );
  await callContextTool(page, id, "record_entry", { words: levels.join("\n") });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const words = journal.getByTestId("words");
  const deepest = words.getByRole("listitem").filter({ hasText: /^Level 10 of the list$/ });
  await expect(deepest).toBeVisible();

  // Its words keep a line of their own, not a letter or two to a line.
  expect((await boxOf(deepest)).width).toBeGreaterThan(80);
  for (const list of await words.getByRole("list").all()) {
    await expect(list).toHaveCSS("list-style-type", "disc");
  }
});

test("on a hovered Entry, a Reference, inline code and a code block turn surface, as its Task rows do", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only a pointer that hovers puts an Entry on inset.");
  const { id } = await contextOfOwn(page, testInfo, "Boxes");
  await callContextTool(page, id, "record_entry", {
    words: "Ran `make clean` for the shed\n\n```\nmake all\n```",
    links: [{ to: { kind: "new_project", name: "Shed" } }],
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "make clean" });
  const reference = entry
    .getByRole("list", { name: "Mentions and References", exact: true })
    .getByRole("listitem");
  const inline = entry.getByRole("code").filter({ hasText: "make clean" });
  const block = entry.getByRole("region", { name: "Code", exact: true });
  await expect(block).toBeVisible();

  await entry.hover();
  for (const box of [reference, inline, block]) {
    await expect(box).toHaveCSS("background-color", SURFACE);
  }
  // Given the focus with the pointer away, the same.
  await page.mouse.move(0, 0);
  await entry.focus();
  for (const box of [reference, inline, block]) {
    await expect(box).toHaveCSS("background-color", SURFACE);
  }
});

test("wide code and a 12-column table are named, and show a hairline where they are cut while more lies beyond", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Wide");
  const columns = Array.from({ length: 12 }, (_, at) => `Column ${at + 1}`);
  const table = [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    `| ${columns.map((_, at) => `Cell ${at + 1}`).join(" | ")} |`,
  ].join("\n");
  const code = `\`\`\`\n${"const wide = 'one line that runs on and on past its box'; ".repeat(4)}\n\`\`\``;
  await callContextTool(page, id, "record_entry", { words: `${code}\n\n${table}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry");

  for (const name of ["Code", "Table"]) {
    const region = entry.getByRole("region", { name, exact: true });
    await expect(region).toBeVisible();
    // At its start, more lies at its end, where it is cut.
    await expect(region).toHaveCSS("border-right-color", EDGE);
    await expect(region).toHaveCSS("border-left-color", NONE);
    // Scrolled to its end, it is cut at its start instead.
    await region.evaluate((box) => {
      box.scrollLeft = box.scrollWidth;
    });
    await expect(region).toHaveCSS("border-left-color", EDGE);
    await expect(region).toHaveCSS("border-right-color", NONE);
  }
});
