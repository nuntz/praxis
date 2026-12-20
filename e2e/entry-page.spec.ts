import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  asTallAsItsWords,
  atTextSize,
  atThePhonesOwnWidth,
  boxOf,
  callContextTool,
  contextOfOwn,
  drawnAsPill,
  entryAction,
  expect,
  keepsWholeAsResized,
  markDay,
  onPhone,
  openJournal,
  settled,
  spills,
  test,
  todayOf,
} from "./fixtures.ts";
import { fakeKeyboard } from "./keyboard-fake.ts";

// An Entry's page keeps to its column and to DESIGN.md at every width (section 8.4): named by its
// heading, its day said as a Task's mark says it; inside its column on the narrowest phone; Save
// its one primary, Discard in ink and not in red; on a phone on the ground, its parts on surface,
// as a Task's page is; its fields ringed in edge; 44px under a finger; and still as the person
// types in long words. Each journey has a Context of its own.

/** Ink, in light: Discard's fill. */
const INK = "rgb(26, 29, 35)";
/** Surface, in light: Discard's words, and what stands on the ground on a phone. */
const SURFACE = "rgb(255, 255, 255)";
/** Ground, in light: the page on a phone, as the column it covers is there. */
const GROUND = "rgb(236, 238, 242)";
/** Inset, in light: what sits inside a surface panel. */
const INSET = "rgb(244, 245, 248)";
/** Edge, in light: the ring round a field, 3:1 on ground, surface and inset. */
const EDGE = "rgb(127, 134, 149)";
/** Teal, in light: the accent of each journey's Context, which only the primary takes. */
const TEAL = "rgb(14, 107, 102)";
/** No fill at all: an act in text's. */
const NONE = "rgba(0, 0, 0, 0)";

/** The narrowest phone: 320px, as a 1280px screen is at 400% zoom. */
const NARROW = { width: 320, height: 640 };

/**
 * A Context of the journey's own holding one Entry with a Task, its page opened by Edit. The words
 * are `words` when given.
 */
async function pageOpened(page: Page, testInfo: TestInfo, named: string, words?: string) {
  const { id } = await contextOfOwn(page, testInfo, named);
  const said = words ?? `Plant the bulbs ${crypto.randomUUID().slice(0, 8)}`;
  const { record } = await callContextTool(page, id, "record_entry", {
    words: said,
    tasks: [{ title: "Buy the compost" }],
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(field).toBeFocused();
  await settled(opened);
  return { id, journal, entry, opened, field };
}

/** A shown thing's colour, by the property that draws it. */
function drawn(locator: Locator, property: "backgroundColor" | "color" | "boxShadow") {
  return locator.evaluate((shown, property) => getComputedStyle(shown)[property], property);
}

test("an Entry's page is named by its heading, its day as a Task's mark says it and its time, said whole on the narrowest phone", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROW);
  // Edited, so its header says so beside the time as well.
  const { id, entry, opened, field } = await pageOpened(page, testInfo, "Named page");
  await field.press("End");
  await field.pressSequentially(" by the wall");
  await opened.getByRole("button", { name: "Save", exact: true }).click();
  await expect(opened).toHaveCount(0);
  await (await entryAction(entry, "Edit", testInfo)).click();
  await settled(opened);
  const today = await todayOf(page, id);

  // Its one heading is its own, at the level under the Journal's, and names the dialog.
  const heading = opened.getByRole("heading", { level: 2 });
  await expect(heading).toHaveCount(1);
  const name = new RegExp(`^The Entry of ${markDay(today, today)}, \\d`);
  await expect(heading).toHaveAccessibleName(name);
  const said = await heading.textContent();
  if (said === null) throw new Error("The heading says when");
  await expect(opened).toHaveAccessibleName(said);
  // This year's day has no year.
  expect(said).not.toContain(today.slice(0, 4));

  // Shown whole between Back and Save, its Edited mark too, with nothing cut or covered.
  const back = await boxOf(opened.getByRole("button", { name: "Back to the Journal" }));
  const save = await boxOf(opened.getByRole("button", { name: "Save", exact: true }));
  const edited = opened.getByText("· Edited", { exact: true });
  await expect(edited).toBeVisible();
  for (const [named, said] of [
    ["the heading", heading],
    ["Edited", edited],
  ] as const) {
    const box = await boxOf(said);
    expect(box.x, named).toBeGreaterThanOrEqual(back.x + back.width);
    expect(box.x + box.width, named).toBeLessThanOrEqual(save.x);
  }
});

test("on the narrowest phone, an Entry's page and everything on it stay inside its column", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROW);
  const { journal, opened } = await pageOpened(page, testInfo, "Narrow page");
  await expect(opened.getByRole("button", { name: "Add", exact: true })).toBeVisible();

  const column = await boxOf(journal);
  const past = await opened.evaluate((dialog, right) => {
    const found: string[] = [];
    for (const element of [dialog, ...dialog.querySelectorAll("*")]) {
      const box = element.getBoundingClientRect();
      // A name kept for a screen reader alone, in a box of a pixel.
      if (box.width <= 1 && box.height <= 1) continue;
      if (box.right > right + 0.5) {
        const named = `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}"`;
        found.push(`${named} ends at ${box.right}px`);
      }
    }
    return found;
  }, column.x + column.width);
  expect(past).toEqual([]);
});

test("on the narrowest phone, an Entry's page's text ends whole: the add-a-Task placeholder in an ellipsis, its hints on no word alone", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await page.setViewportSize(NARROW);
  const { opened } = await pageOpened(page, testInfo, "Whole text page");
  const adds = opened.getByRole("textbox", { name: "New Task for this Entry" });
  await expect(adds).toHaveAttribute("placeholder", "Add a Task to this Entry");

  // A placeholder is drawn where a script cannot measure it, so its words are measured as the
  // field's value, in the same font, and taken out again before anything is drawn or asked.
  const { needs, has } = await adds.evaluate((input: HTMLInputElement) => {
    input.value = input.placeholder;
    const widths = { needs: input.scrollWidth, has: input.clientWidth };
    input.value = "";
    return widths;
  });
  // Too long for its field at 320px, it is cut with an ellipsis, not mid-letter.
  expect(needs).toBeGreaterThan(has);
  await expect(adds).toHaveCSS("text-overflow", "ellipsis");

  // Both hints, above its Tasks and under them, end on no word alone, as search's notes do.
  const hints = opened.locator(".entry-page-hint");
  await expect(hints).toHaveCount(2);
  for (const hint of await hints.all()) await expect(hint).toHaveCSS("text-wrap-style", "pretty");
});

test("Save is an Entry's page's one primary: Add is an act in text, and Discard them an ink pill, not red", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const { opened, field } = await pageOpened(page, testInfo, "One primary");
  await field.press("End");
  await field.pressSequentially(" by the wall");

  const save = opened.getByRole("button", { name: "Save", exact: true });
  expect(await drawn(save, "backgroundColor")).toBe(TEAL);
  const add = opened.getByRole("button", { name: "Add", exact: true });
  expect(await drawn(add, "backgroundColor")).toBe(NONE);
  expect(await drawn(add, "color")).toBe(INK);
  await expect(add).toHaveCSS("text-decoration-line", "underline");

  // Enter in the field that adds a Task still adds it.
  const task = opened.getByRole("textbox", { name: "New Task for this Entry" });
  const answer = page.waitForResponse(/\/tools\/add_task$/);
  await task.fill("Rake the bed");
  await task.press("Enter");
  expect((await (await answer).json()).ok).toBe(true);
  await expect(opened.getByRole("list", { name: "Tasks" }).getByRole("checkbox")).toHaveCount(2);

  await opened.getByRole("button", { name: "Back to the Journal" }).click();
  const discard = opened
    .getByRole("alertdialog", { name: "Your changes are not saved" })
    .getByRole("button", { name: "Discard them", exact: true });
  await expect(discard).toBeVisible();
  expect(await drawn(discard, "backgroundColor")).toBe(INK);
  expect(await drawn(discard, "color")).toBe(SURFACE);
  await expect(discard).toHaveCSS("border-radius", "999px");
  expect((await boxOf(discard)).height).toBe(onPhone(testInfo) ? 44 : 40);
  // The answer that loses nothing is a button as plainly as the one that does, and beside it.
  const keep = opened.getByRole("button", { name: "Keep editing", exact: true });
  await drawnAsPill(keep, testInfo, "Keep editing");
  expect((await boxOf(keep)).y, "both answers on one line").toBe((await boxOf(discard)).y);
});

test("an Entry's page's question keeps its two answers together, under its words where they have no room beside them, at 320px, on a phone's side and at twice the text size", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Each size is a phone's.");
  const { opened, field } = await pageOpened(page, testInfo, "Answers together");
  await field.fill("Plant the bulbs by the wall");
  await opened.getByRole("button", { name: "Back to the Journal" }).click();
  const asked = opened.getByRole("alertdialog", { name: "Your changes are not saved" });
  const keep = asked.getByRole("button", { name: "Keep editing", exact: true });
  const discard = asked.getByRole("button", { name: "Discard them", exact: true });

  for (const [at, size] of [
    ["at 320px", NARROW],
    ["on its side", { width: 844, height: 390 }],
  ] as const) {
    await page.setViewportSize(size);
    const [first, second] = [await boxOf(keep), await boxOf(discard)];
    expect(second.y, `one line ${at}`).toBe(first.y);
    expect(second.x - (first.x + first.width), `space-3 apart ${at}`).toBeCloseTo(12, 0);
  }

  // At twice the text size and 320px one goes under the other, both whole inside the question.
  await page.setViewportSize(NARROW);
  await atTextSize(opened, 32);
  const [box, first, second] = [await boxOf(asked), await boxOf(keep), await boxOf(discard)];
  expect(second.y, "space-2 apart").toBeCloseTo(first.y + first.height + 8, 0);
  expect(second.x, "where the first starts").toBeCloseTo(first.x, 0);
  for (const answer of [first, second]) {
    expect(answer.x, "inside the question").toBeGreaterThanOrEqual(box.x);
    expect(answer.x + answer.width, "inside the question").toBeLessThanOrEqual(box.x + box.width);
  }
  expect(await spills(page, opened)).toEqual([]);
});

test("the question asked before leaving an Entry's page never covers its header on a phone's side at a large text size: the page scrolls to both", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Each size is a phone's side.");
  const { opened, field } = await pageOpened(page, testInfo, "Header clear");
  await field.fill("Plant the bulbs by the wall");
  const back = opened.getByRole("button", { name: "Back to the Journal" });
  const save = opened.getByRole("button", { name: "Save", exact: true });
  const asked = opened.getByRole("alertdialog", { name: "Your changes are not saved" });
  await back.click();
  await expect(asked).toBeVisible();

  for (const [width, height, px] of [
    [844, 390, 28],
    [740, 360, 20],
    [740, 360, 32],
  ] as const) {
    const at = `${width} by ${height}, ${px}px text`;
    await page.setViewportSize({ width, height });
    await atTextSize(opened, px);
    const question = await boxOf(asked);
    const header = await Promise.all([back, save].map(boxOf));
    for (const control of header) {
      expect
        .soft(control.y + control.height, `header over the question, ${at}`)
        .toBeLessThanOrEqual(question.y);
    }
    // Each is brought whole into view inside the page, which is all that scrolls.
    for (const part of [save, asked.getByRole("button", { name: "Discard them", exact: true })]) {
      await part.scrollIntoViewIfNeeded();
      await expect.soft(part, at).toBeInViewport({ ratio: 1 });
      await expect
        .soft(page.getByRole("banner"), `the top bar, ${at}`)
        .toBeInViewport({ ratio: 1 });
    }
  }
});

test("on a phone's side with the keyboard up, the field that adds a Task shows whole above it as it takes the focus, at a large text size too", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a touch screen has an on-screen keyboard.");
  const keyboard = await fakeKeyboard(page);
  const { opened, field } = await pageOpened(page, testInfo, "Keyboard up");
  await page.setViewportSize({ width: 844, height: 390 });
  const task = opened.getByRole("textbox", { name: "New Task for this Entry" });

  for (const px of [null, 32]) {
    const at = px === null ? "at the screen's own text size" : `at ${px}px text`;
    await keyboard.raiseToShare(1);
    if (px !== null) await atTextSize(opened, px);
    await field.focus();
    const top = await keyboard.raiseToShare(0.5);
    await task.focus();
    await task.scrollIntoViewIfNeeded();
    await expect.soft(task, at).toBeInViewport({ ratio: 1 });
    const box = await boxOf(task);
    expect.soft(box.y + box.height, `above the keyboard, ${at}`).toBeLessThanOrEqual(top);
  }
});

test("leaving an Entry's page, by Back or by Save, with a Task typed and not added asks first, its line naming what is at stake, and Discard them makes no Task", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Task not added");
  const words = `Plant the bulbs ${crypto.randomUUID().slice(0, 8)}`;
  const { record } = await callContextTool(page, id, "record_entry", {
    words,
    tasks: [{ title: "Buy the compost" }],
  });
  const adds: string[] = [];
  page.on("request", (request) => {
    if (/\/tools\/add_task$/.test(request.url())) adds.push(request.url());
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const editor = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  const task = opened.getByRole("textbox", { name: "New Task for this Entry" });
  const back = opened.getByRole("button", { name: "Back to the Journal" });
  const asked = opened.getByRole("alertdialog");

  // A title typed and then emptied is nothing at stake: Back leaves at once.
  await (await entryAction(entry, "Add a Task", testInfo)).click();
  await expect(task).toBeFocused();
  await task.fill("Water the bulbs");
  await task.fill("");
  await back.click();
  await expect(opened).toHaveCount(0);

  // A title typed and not added: Back asks first, naming the Task, and Keep editing puts the caret
  // back in the field that holds it.
  await (await entryAction(entry, "Add a Task", testInfo)).click();
  await expect(task).toBeFocused();
  await task.fill("Water the bulbs");
  await back.click();
  await expect(asked).toBeVisible();
  // Named for what is at stake, as its line is: no words are changed.
  await expect(asked).toHaveAccessibleName("Your new Task is not added");
  await expect(asked).toHaveAccessibleDescription("Your new Task is not added.");
  await asked.getByRole("button", { name: "Keep editing" }).click();
  await expect(task).toBeFocused();
  await expect(task).toHaveValue("Water the bulbs");

  // The words changed too: the line names both, and Keep editing puts the caret in the words.
  await editor.press("End");
  await editor.pressSequentially(" by the wall");
  await page.keyboard.press("Escape");
  await expect(asked).toHaveAccessibleName(
    "Your changes are not saved and your new Task is not added",
  );
  await expect(asked).toHaveAccessibleDescription(
    "Your changes to the words are not saved, and your new Task is not added.",
  );
  await asked.getByRole("button", { name: "Keep editing" }).click();
  await expect(editor).toBeFocused();

  // Save keeps the words, and the page, which still has the Task at stake, asks about it before it
  // closes (SPEC 8.4).
  const save = opened.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(asked).toHaveAccessibleDescription("Your new Task is not added.");
  await expect(opened).toBeVisible();
  await expect(entry.getByTestId("words")).toHaveText(`${words} by the wall`);

  // So does Save pressed while the question is already asked, of both: the words are saved, and
  // the Task is still asked about, never dropped.
  await asked.getByRole("button", { name: "Keep editing" }).click();
  await editor.press("End");
  await editor.pressSequentially(" and the shed");
  await back.click();
  await expect(asked).toHaveAccessibleDescription(
    "Your changes to the words are not saved, and your new Task is not added.",
  );
  await save.click();
  await expect(entry.getByTestId("words")).toHaveText(`${words} by the wall and the shed`);
  await expect(asked).toHaveAccessibleDescription("Your new Task is not added.");
  await expect(opened).toBeVisible();

  // Discard them drops the Task: back in the Journal, the focus on the action that opened the
  // page, and no Task made.
  await asked.getByRole("button", { name: "Discard them", exact: true }).click();
  await expect(opened).toHaveCount(0);
  await expect(
    onPhone(testInfo)
      ? entry.getByRole("button", { name: "Actions for this Entry", exact: true })
      : entry
          .getByRole("toolbar", { name: "Entry actions", exact: true })
          .getByRole("button", { name: "Add a Task", exact: true }),
  ).toBeFocused();
  await expect(entry.getByTestId("words")).toHaveText(`${words} by the wall and the shed`);
  await expect(entry.getByRole("checkbox")).toHaveCount(1);
  expect(adds).toHaveLength(0);
});

test("an Entry's page's Back and Save are 40px with a mouse, as a Task's page's Back is, and 44px on a touch screen", async ({
  page,
}, testInfo) => {
  const { opened } = await pageOpened(page, testInfo, "Page targets");
  const high = onPhone(testInfo) ? 44 : 40;
  const back = opened.getByRole("button", { name: "Back to the Journal" });
  const save = opened.getByRole("button", { name: "Save", exact: true });
  expect((await boxOf(back)).height, "Back").toBe(high);
  expect((await boxOf(save)).height, "Save").toBe(high);
});

test("on a touch screen, an Entry's page's Back, Discard them and the field that adds a Task are 44px", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { opened, field } = await pageOpened(page, testInfo, "Touch page");
  const back = opened.getByRole("button", { name: "Back to the Journal" });
  const task = opened.getByRole("textbox", { name: "New Task for this Entry" });
  expect((await boxOf(back)).height, "Back").toBeGreaterThanOrEqual(44);
  expect((await boxOf(task)).height, "the field that adds a Task").toBeGreaterThanOrEqual(44);

  await field.press("End");
  await field.pressSequentially(" by the wall");
  await back.click();
  const discard = opened.getByRole("button", { name: "Discard them", exact: true });
  await expect(discard).toBeVisible();
  expect((await boxOf(discard)).height, "Discard them").toBeGreaterThanOrEqual(44);
});

test("an Entry's page is drawn as a Task's page is: on a phone on the ground, its fields and Tasks on surface, each field ringed in edge", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const { opened, field } = await pageOpened(page, testInfo, "Grounds page");
  const task = opened.getByRole("list", { name: "Tasks" }).getByRole("listitem").first();
  const adds = opened.getByRole("textbox", { name: "New Task for this Entry" });
  const addRow = opened.getByRole("listitem").filter({
    has: page.getByRole("textbox", { name: "New Task for this Entry" }),
  });

  // Wider, the page is a surface panel, and what is on it inset, a step off it.
  const phone = onPhone(testInfo);
  expect(await drawn(opened, "backgroundColor"), "the page").toBe(phone ? GROUND : SURFACE);
  expect(await drawn(field, "backgroundColor"), "the words").toBe(phone ? SURFACE : INSET);
  expect(await drawn(task, "backgroundColor"), "a Task").toBe(phone ? SURFACE : INSET);
  expect(await drawn(addRow, "backgroundColor"), "the field that adds a Task").toBe(SURFACE);

  // A field's edge is a 1px ring in edge, 3:1 on what it is drawn on, the focus's 2px ink once in it.
  await adds.blur();
  await field.blur();
  for (const [named, ringed] of [
    ["the words", field],
    ["the field that adds a Task", addRow],
  ] as const) {
    expect(await drawn(ringed, "boxShadow"), named).toBe(`${EDGE} 0px 0px 0px 1px inset`);
  }
});

test("a key typed in a long Entry's words leaves the page where it is, the caret in view", async ({
  page,
}, testInfo) => {
  // 20,000 characters, in paragraphs, as a long day's notes are.
  const paragraph = `${"The light came in low over the field and the hedges were still wet. ".repeat(14)}\n\n`;
  const words = paragraph.repeat(Math.ceil(20_000 / paragraph.length)).trimEnd();
  const { opened, field } = await pageOpened(page, testInfo, "Long words", words);

  // Edit puts the caret at the words' end; the page is brought to it.
  await field.press("ControlOrMeta+End");
  const before = await boxOf(field);
  await field.pressSequentially("x");
  await expect(field).toHaveValue(`${words}x`);
  const after = await boxOf(field);
  expect(after.y, "the words moved").toBe(before.y);

  // The field's end, where the caret is, is still inside the page.
  const shown = await boxOf(opened);
  expect(after.y + after.height).toBeGreaterThan(shown.y);
  expect(after.y + after.height - 40).toBeLessThan(shown.y + shown.height);
});

test("an Entry's page keeps its words whole in their field as the width or the text size changes while open", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await atThePhonesOwnWidth(page);
  // Inside the field's least height of eight lines at the phone's own size, past it at twice it.
  const words = "The light came in low over the field and the hedges were still wet. ".repeat(3);
  const { opened, field } = await pageOpened(page, testInfo, "Resized page", words.trimEnd());
  await keepsWholeAsResized(opened, field);
});

test("an Entry's words a line past what the field's least height holds grow it by that line, and give it back once gone", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
  await atThePhonesOwnWidth(page);
  const { field } = await pageOpened(page, testInfo, "A line past", "The first line");
  const least = (await boxOf(field)).height;
  const line = await field.evaluate((area) => Number.parseFloat(getComputedStyle(area).lineHeight));

  // A line at a time, as typed, until the field first grows: by that one line, its words whole.
  await field.press("End");
  let lines = 1;
  while ((await boxOf(field)).height === least) {
    expect(lines, "lines the field holds at its least").toBeLessThan(20);
    await field.press("Enter");
    lines += 1;
  }
  await asTallAsItsWords(field, "The words, a line past");
  expect((await boxOf(field)).height, "the field, a line past").toBeCloseTo(least + line, 0);

  // That line gone, the field is at its least again.
  await field.press("Backspace");
  await asTallAsItsWords(field, "The words, back inside");
  expect((await boxOf(field)).height, "the field, back inside").toBe(least);
});

test("on an Entry's page a tap on a Task's title finishes nothing, and its round control alone finishes it", async ({
  page,
}, testInfo) => {
  const { opened } = await pageOpened(page, testInfo, "Title finishes nothing");
  const title = "Buy the compost";
  const tasks = opened.getByRole("list", { name: "Tasks" });
  const control = tasks.getByRole("checkbox", { name: title, exact: true });
  const finishes: string[] = [];
  page.on("request", (request) => {
    if (/\/tools\/(finish|reopen)_task$/.test(request.url())) finishes.push(request.url());
  });

  // The title is only shown: no control of its own, and no part of the round control's target,
  // which is 44px on a touch screen.
  await expect(tasks.getByRole("button", { name: new RegExp(title) })).toHaveCount(1);
  await expect(tasks.getByRole("button", { name: new RegExp(title) })).toHaveAccessibleName(
    `Dates for ${title}`,
  );
  if (onPhone(testInfo)) {
    const box = await boxOf(control);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }

  // A label's tap would tick its control at once, before any answer, so the control is read now.
  await tasks.getByText(title, { exact: true }).click();
  await expect(control).not.toBeChecked();

  const finishing = page.waitForResponse(/\/tools\/finish_task$/);
  await control.click();
  expect((await (await finishing).json()).ok).toBe(true);
  await expect(control).toBeChecked();
  expect(finishes).toHaveLength(1);
});
