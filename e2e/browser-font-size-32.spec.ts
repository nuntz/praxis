import type { Page } from "@playwright/test";
import {
  aContextInUse,
  browserFontSize,
  drawnWrongThroughout,
  eachPage,
  eachSection,
  outOfReach,
  RENT,
  textInStep,
} from "./browser-font-size.ts";
import {
  agentTab,
  boxOf,
  drawn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  opensPage,
  settled,
  showTab,
  test,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

// The screen with the browser's own font size at 32px, twice the usual one (DESIGN.md, the
// Browser's Size Rule): the text is twice its size and nothing else is, so every box round it, and
// every line two things share, is held here to what it holds.

test.use(browserFontSize(32));

textInStep(32);

/**
 * The narrowest phone, a phone its tabs' names still share one line on, and a width of each layout
 * with a mouse.
 */
const SIZES = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 860 },
  { width: 1280, height: 860 },
  { width: 1800, height: 860 },
];

/** Reports what is drawn wrong now, and goes on, so one run names every place. */
async function wellDrawn(page: Page, shown: string) {
  expect.soft(await drawnWrongThroughout(page), shown).toEqual([]);
}

/** As `wellDrawn()`, and every control shown can be pressed, where no picker is open over others. */
async function wellDrawnAndReached(page: Page, shown: string) {
  await wellDrawn(page, shown);
  expect.soft(await outOfReach(page), `${shown}, each control in reach`).toEqual([]);
}

for (const size of SIZES) {
  const at = `with the browser's font size at 32px, at ${size.width}px`;
  const elsewhere = "The phone's Device has the narrowest width, and the desktop's the others.";

  test(`${at}, no text is cut, over other text or past its panel, on the main screen and its pages`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo) !== size.width < 720, elsewhere);
    await page.setViewportSize(size);
    const { entry } = await aContextInUse(page, testInfo, "Large pages");
    await page.goto("/");
    await eachPage(page, testInfo, entry, (shown) => wellDrawnAndReached(page, shown));
  });

  test(`${at}, no text is cut, over other text or past its panel, with search open and with a Call in progress`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo) !== size.width < 720, elsewhere);
    await page.setViewportSize(size);
    await fakeVoice(page);
    const { name } = await aContextInUse(page, testInfo, "Large search");
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    const field = await enterSearch(page);
    await wellDrawnAndReached(page, "search, nothing typed");
    await field.fill("kitchen");
    await expect(journal.getByText(/^Found \d/)).toBeVisible();
    await wellDrawnAndReached(page, "search, with what it found");
    await journal
      .getByRole("group", { name: "Narrow the search" })
      .getByRole("button", { name: "Any time" })
      .click();
    await expect(journal.getByRole("dialog", { name: "Time" })).toBeVisible();
    await wellDrawn(page, "search, its time picker open");

    await page.goto("/");
    await showTab(page, testInfo, "Agent");
    const conversation = page.getByRole("region", { name: "Conversation", exact: true });
    const release = await holdTheCall(testInfo);
    try {
      await conversation
        .getByRole("button", { name: `Start a Call with the Agent in ${name}`, exact: true })
        .click();
      const controls = conversation.getByRole("region", { name: `Call in ${name}`, exact: true });
      const end = controls.getByRole("button", { name: /^End/ });
      await expect(end).toBeVisible();
      await expect(end).toBeInViewport({ ratio: 1 });
      await wellDrawnAndReached(page, "a Call in progress");
      if (size.width < 720) {
        // The Call's mark stays at the Agent icon's shoulder, its middle at the icon's top.
        const agent = agentTab(page);
        const mark = await boxOf(agent.locator(".call-mark"));
        const icon = await boxOf(agent.locator(":scope > svg"));
        expect.soft(mark.y + mark.height / 2, "the Call's mark").toBeGreaterThan(icon.y - 5);
        expect.soft(mark.y + mark.height / 2, "the Call's mark").toBeLessThan(icon.y + 5);
      }
      await showTab(page, testInfo, "Attention");
      await wellDrawnAndReached(page, "a Call in progress, Attention shown");
      await showTab(page, testInfo, "Agent");
      await end.click();
      await expect(controls).toHaveCount(0);
    } finally {
      release();
    }
  });

  test(`${at}, no text is cut, over other text or past its panel, in each section of Settings`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo) !== size.width < 720, elsewhere);
    await page.setViewportSize(size);
    const { name } = await aContextInUse(page, testInfo, "Large Settings");
    await page.goto("/");
    await eachSection(page, name, (section) => wellDrawnAndReached(page, section));
  });
}

test("with the browser's font size at 32px on a 320px phone, the Call button is whole in the Conversation's header, each tab's name inside its tab, each value on a Task's page readable, and a Task's date whole in the Journal", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone has the tabs at the bottom.");
  await page.setViewportSize({ width: 320, height: 640 });
  const { name } = await aContextInUse(page, testInfo, "Large phone");
  await page.goto("/");

  const tabs = page.getByRole("navigation", { name: "Tabs" });
  await drawn(page);
  for (const named of ["Attention", "Journal", "Agent"]) {
    const tab = await boxOf(tabs.getByRole("button", { name: new RegExp(`^${named}`) }));
    const words = await boxOf(tabs.getByText(named, { exact: true }));
    expect.soft(words.x, `${named}'s start`).toBeGreaterThanOrEqual(tab.x);
    expect.soft(words.x + words.width, `${named}'s end`).toBeLessThanOrEqual(tab.x + tab.width);
    expect.soft(words.y, `${named}'s top`).toBeGreaterThanOrEqual(tab.y);
    expect.soft(words.y + words.height, `${named}'s foot`).toBeLessThanOrEqual(tab.y + tab.height);
  }

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage(RENT) }).click();
  const opened = attention.getByRole("dialog", { name: RENT });
  await settled(opened);
  const values = await opened.locator(".inspector-line-value").evaluateAll((shown) =>
    shown.map((value) => ({
      says: value.textContent,
      // Whole, or wide enough for a word of it before the ellipsis.
      readable:
        value.scrollWidth <= value.clientWidth ||
        value.clientWidth >= 5 * Number.parseFloat(getComputedStyle(value).fontSize),
    })),
  );
  expect(values.map(({ says }) => says)).toEqual(
    expect.arrayContaining(["Every 14 days", "Priya Raman"]),
  );
  expect.soft(values.filter(({ readable }) => !readable)).toEqual([]);
  await opened.getByRole("button", { name: "Back to Attention", exact: true }).click();

  // The day in a date field is the browser's own drawing, in no text node: its room is measured, less
  // the field's edges and its picker's button, 36px as Chrome draws it at this size.
  const { journal } = await openJournal(page, testInfo);
  await journal.getByRole("button", { name: `Dates for ${RENT}`, exact: true }).click();
  const short = await journal.getByLabel("Due Date", { exact: true }).evaluate((field) => {
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) throw new Error("The browser measures text on a canvas");
    const style = getComputedStyle(field);
    pen.font = style.font;
    const edges = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
    return pen.measureText("28/12/2020").width - (field.clientWidth - edges - 36);
  });
  expect.soft(short, "what a Task's date is cut by").toBeLessThanOrEqual(0);

  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation", exact: true });
  const button = await boxOf(
    conversation.getByRole("button", { name: `Start a Call with the Agent in ${name}` }),
  );
  const header = await boxOf(conversation.locator(".peer-header"));
  expect.soft(button.x).toBeGreaterThanOrEqual(header.x);
  expect.soft(button.x + button.width).toBeLessThanOrEqual(320 - 16);
  expect.soft(button.y).toBeGreaterThanOrEqual(header.y);
  expect.soft(button.y + button.height).toBeLessThanOrEqual(header.y + header.height);
});
