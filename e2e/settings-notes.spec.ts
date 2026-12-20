import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  CONTEXTS_SECTIONS,
  callContextTool,
  contextOfOwn,
  DEPLOYMENTS_SECTIONS,
  expect,
  lastShown,
  makeContext,
  onPhone,
  openSettings,
  showSection,
  test,
} from "./fixtures.ts";

// A section's notes keep to 65 characters a line (DESIGN.md, Navigation, Settings), counted in the
// characters each line holds as drawn, since a width in `ch` is in zeros, wider than most letters.

/** The most characters a line of a note holds (DESIGN.md). */
const LINE = 65;

/** How many notes each of the current Context's sections shows. */
const NOTES: Record<(typeof CONTEXTS_SECTIONS)[number], number> = {
  General: 1,
  "Brief and Review": 1,
  // With the size of what stands.
  "Standing Entries": 2,
  Changes: 1,
  // With what went with an item, how long it stays, and what Emptying cannot reach.
  Trash: 4,
  "Conversation and search": 1,
};

const notesOf = (section: Locator) => section.locator(".settings-note");

/**
 * Each line of every note's words as drawn, read letter by letter from where each one stands. All
 * in one look: a note may go between two, as "No outside agent is connected." does once another
 * journey connects one.
 */
function linesOfNotes(section: Locator) {
  return notesOf(section).evaluateAll((notes) =>
    notes.flatMap((shown) => {
      const lines: { bottom: number; words: string }[] = [];
      const texts = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
        const words = text.textContent ?? "";
        for (let at = 0; at < words.length; at++) {
          const letter = document.createRange();
          letter.setStart(text, at);
          letter.setEnd(text, at + 1);
          const box = letter.getBoundingClientRect();
          if (box.width === 0) continue;
          const line = lines.at(-1);
          // A letter whose top is under the line's foot starts the next.
          if (line && box.top < line.bottom - 1) line.words += words[at];
          else lines.push({ bottom: box.bottom, words: words[at] ?? "" });
        }
      }
      return lines.map(({ words }) => words.trim());
    }),
  );
}

/** Every note a section shows, at least `atLeast` of them, has no line over 65 characters. */
async function keepsToItsLine(section: Locator, named: string, atLeast = 1) {
  await expect(notesOf(section).nth(atLeast - 1), `${named}'s notes`).toBeVisible();
  for (const line of await linesOfNotes(section)) {
    expect(line.length, `${named}: "${line}"`).toBeLessThanOrEqual(LINE);
  }
}

/**
 * A Context of the journey's own, the screen opened on it, with a standing Entry, so Standing
 * Entries says its size, and an Entry in the Trash with a long-titled Task that went with it.
 */
async function contextWithEachNote(page: Page, name: string) {
  const { id } = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  const { record: kept } = await callContextTool(page, id, "record_entry", {
    words: "Repaint the hallway",
  });
  await callContextTool(page, id, "mark_standing", { id: kept.id });
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "The boiler is loud",
    tasks: [
      {
        title:
          "Ask the plumber on Elm Street whether the boiler can be fitted in the hall before the end of the winter",
      },
    ],
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  await lastShown(page, id);
  await page.goto("/");
}

for (const [named, prefix] of [
  ["a short", "S"],
  // In narrow letters, so more of them fit a line.
  ["a long", "Building the little library in the hill village"],
] as const) {
  test(`with ${named} name, no line of a note in the Context's sections is longer than 65 characters on a desktop, and at 390px each section's note takes the column's width`, async ({
    page,
  }, testInfo) => {
    if (onPhone(testInfo)) await page.setViewportSize({ width: 390, height: 844 });
    await contextWithEachNote(page, `${prefix} ${crypto.randomUUID().slice(0, 8)}`);
    await openSettings(page, "General");
    for (const name of CONTEXTS_SECTIONS) {
      const section = await showSection(page, name);
      const opening = notesOf(section).first();
      if (onPhone(testInfo)) {
        await expect(opening).toBeVisible();
        // The screen but its 16px gutter each side.
        expect((await boxOf(opening)).width, `${name}'s note`).toBe(390 - 2 * 16);
        continue;
      }
      for (const width of [1280, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        await keepsToItsLine(section, `${name} at ${width}px`, NOTES[name]);
      }
    }
  });
}

test("no line of a note in the Deployment's sections is longer than 65 characters on a desktop", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "a phone's column is narrower than 65 characters");
  await contextOfOwn(page, testInfo, "Notes");
  await page.goto("/");
  await openSettings(page, "Contexts");
  for (const name of DEPLOYMENTS_SECTIONS) {
    const section = await showSection(page, name);
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await keepsToItsLine(section, `${name} at ${width}px`);
    }
  }
});
