import type { Locator, Page, TestInfo } from "@playwright/test";
import type { MessagesPage, RunCall } from "@praxis/domain";
import {
  boxOf,
  callContextTool,
  entryAction,
  expect,
  holdAgentMessages,
  lastShown,
  makeContext,
  onPhone,
  openJournal,
  showTab,
  test,
} from "./fixtures.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

// The Journal and the Conversation open at their newest, beside their composer, and stay there as
// more arrives; scrolled away, a column keeps its place and a pill takes the person back; their own
// send always comes into view (section 8.1). Each journey makes a Context of its own, so what fills
// its columns, and in what order, is its own.

/** Words that take several lines, so a column of a few overflows at desktop and phone width. */
function tall(first: string, lines: number): string {
  return [first, ...Array.from({ length: lines }, (_, at) => `Line ${at + 1} of ${first}`)].join(
    "\n\n",
  );
}

/** Where something sits on the screen, read once it is shown. */
async function topOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("Not shown, so it has no place to read");
  return box.y;
}

/** Where something ends on the screen, read once it is shown. */
async function bottomOf(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("Not shown, so it has no place to read");
  return box.y + box.height;
}

/** The `rule` hairline, in the light the journeys run in. */
const RULE = "rgb(213, 217, 224)";

/** Scroll a column to its very top as the person does, with the wheel over what it holds. */
async function scrollToTop(page: Page, within: Locator) {
  await within.hover();
  await page.mouse.wheel(0, -100_000);
}

/** Scroll a column as the person does, until this is in view. */
async function scrollTo(page: Page, locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  // The column hears the scroll before the journey goes on.
  await page.evaluate(() => new Promise(requestAnimationFrame));
}

test("the Journal opens at its newest Entry, stays there as Entries arrive, and keeps its place scrolled up", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Newest ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  for (let at = 1; at <= 12; at++) {
    await callContextTool(page, context.id, "record_entry", {
      words: tall(`Entry ${at} ${tag}`, 3),
    });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(12);

  // It opens at its newest, the oldest out of view above, cut under the header at an edge.
  await expect(entries.last()).toBeInViewport();
  await expect(entries.first()).not.toBeInViewport();
  const cut = journal.locator(".peer-body");
  await expect(cut).toHaveCSS("border-top-color", RULE);

  // At the newest, an Entry the Agent records comes into view.
  const ask = (words: string) =>
    callContextTool(page, context.id, "send_message", { words: `Record: ${words}` });
  const agents = `The Agent's first ${tag}`;
  await ask(agents);
  await expect(entries.filter({ hasText: agents })).toBeInViewport();

  // Scrolled up, the next leaves the column where it was, and the pill says so.
  await scrollTo(page, entries.first());
  const before = await topOf(entries.first());
  const later = `The Agent's second ${tag}`;
  await ask(later);
  const pill = journal.getByRole("button", { name: "1 new · Jump to latest", exact: true });
  await expect(pill).toBeVisible();
  // Its icon and its words stand space-2 apart, as a button's do.
  await expect(pill).toHaveCSS("column-gap", "8px");
  // What arrived is said, with its count, as a screen reader does not see the pill come; once
  // the newest is seen again, nothing is.
  const arrivals = journal.getByText(/^\d+ new Entr(y|ies)\.$/);
  await expect(arrivals).toHaveText("1 new Entry.");
  await expect(entries.filter({ hasText: later })).toHaveCount(1);
  expect(await topOf(entries.first())).toBe(before);
  await expect(entries.filter({ hasText: later })).not.toBeInViewport();

  // The pill brings the newest into view, and goes.
  await pill.click();
  await expect(entries.filter({ hasText: later })).toBeInViewport();
  await expect(pill).toHaveCount(0);
  await expect(arrivals).toHaveCount(0);

  // The person's own Entry, recorded while scrolled up, is in view once recorded.
  await scrollTo(page, entries.first());
  await expect(entries.filter({ hasText: later })).not.toBeInViewport();
  const mine = `Recorded by hand ${tag}`;
  await composer.fill(mine);
  await journal.getByRole("button", { name: "Record" }).click();
  await expect(entries.filter({ hasText: mine })).toBeInViewport();

  // Scrolled to the very top, nothing is cut, and there is no edge.
  await scrollToTop(page, entries.first());
  await expect(cut).not.toHaveCSS("border-top-color", RULE);
});

test("Jump to latest counts only the Entries that arrived below and are still there", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Counted ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  // A minute apart, the last some minutes ago, so an Entry can be made between two of them.
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  for (let at = 1; at <= 10; at++) {
    await callContextTool(page, context.id, "record_entry", {
      words: tall(`Entry ${at} ${tag}`, 3),
      made_at: minutesAgo(20 - at),
    });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(10);

  // Scrolled up, two Entries arrive from elsewhere, and the pill counts them.
  await scrollTo(page, entries.first());
  const arrive = async (words: string) =>
    (await callContextTool(page, context.id, "record_entry", { words })).record as { id: string };
  const first = await arrive(`Arrived first ${tag}`);
  const second = await arrive(`Arrived second ${tag}`);
  const pill = journal.getByRole("button", { name: /^\d+ new · Jump to latest$/ });
  await expect(pill).toHaveAccessibleName("2 new · Jump to latest");

  // One made earlier, placed among the older Entries by its time, is not what Jump to latest
  // shows, and is not counted.
  await callContextTool(page, context.id, "record_entry", {
    words: `Made between ${tag}`,
    made_at: minutesAgo(14.5),
  });
  await expect(entries.filter({ hasText: `Made between ${tag}` })).toHaveCount(1);
  await expect(pill).toHaveAccessibleName("2 new · Jump to latest");

  // One of them deleted elsewhere, the pill counts only the one still there.
  await callContextTool(page, context.id, "delete_entry", { id: first.id });
  await expect(entries.filter({ hasText: `Arrived first ${tag}` })).toHaveCount(0);
  await expect(pill).toHaveAccessibleName("1 new · Jump to latest");

  // The other deleted too, nothing that arrived is left, and the pill goes.
  await callContextTool(page, context.id, "delete_entry", { id: second.id });
  await expect(entries.filter({ hasText: `Arrived second ${tag}` })).toHaveCount(0);
  await expect(pill).toHaveCount(0);
});

test("an open menu keeps the side of its button it opened on as an Entry arrives", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Sided ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  for (let at = 1; at <= 10; at++) {
    await callContextTool(page, context.id, "record_entry", { words: `Entry ${at} ${tag}` });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(10);
  const newest = entries.filter({ hasText: `Entry 10 ${tag}` });
  await expect(newest).toBeInViewport();

  // The newest Entry's menu, opened at the foot of the column, on the side of its button it has
  // room on.
  await entryAction(newest, "Delete", testInfo);
  const menu = newest.getByRole("menu");
  await expect(menu).toBeVisible();
  const button = newest.getByRole("button", { name: /^(Actions for this Entry|More: )/ });
  const sideOf = async () => {
    const [menuBox, buttonBox] = [await menu.boundingBox(), await button.boundingBox()];
    if (!menuBox || !buttonBox) throw new Error("The menu or its button is not drawn.");
    if (menuBox.y + menuBox.height <= buttonBox.y) return "over";
    if (menuBox.y >= buttonBox.y + buttonBox.height) return "under";
    return "across";
  };
  // On a phone the foot of the column has no room under the button for all six actions, and the
  // menu opens over it; a desktop's two have room under it.
  const side = await sideOf();
  expect(side).toBe(onPhone(testInfo) ? "over" : "under");
  const gapOf = async () => {
    const [menuBox, buttonBox] = [await menu.boundingBox(), await button.boundingBox()];
    if (!menuBox || !buttonBox) throw new Error("The menu or its button is not drawn.");
    return Math.round(
      side === "over"
        ? buttonBox.y - (menuBox.y + menuBox.height)
        : menuBox.y - (buttonBox.y + buttonBox.height),
    );
  };

  // An Entry arrives at the newest, and the column follows it, moving the button up far enough
  // that the menu would fit under it now: it goes with its button, on the side it opened on, and
  // what was under the finger is still there.
  const before = await topOf(button);
  await callContextTool(page, context.id, "record_entry", { words: tall(`Arrived ${tag}`, 1) });
  await expect(entries).toHaveCount(11);
  await expect.poll(() => topOf(button)).toBeLessThan(before - 60);
  await expect.poll(gapOf).toBe(4);

  // On a phone, a tall one arrives, leaving the side the menu opened on no room for it, and it takes
  // the other. A desktop's two actions have room under their button wherever it goes.
  if (!onPhone(testInfo)) return;
  const higher = await topOf(button);
  await callContextTool(page, context.id, "record_entry", { words: tall(`Taller ${tag}`, 6) });
  await expect(entries).toHaveCount(12);
  await expect.poll(() => topOf(button)).toBeLessThan(higher - 200);
  await expect.poll(sideOf).toBe("under");
  await expect(menu.getByRole("menuitem").last()).toBeInViewport({ ratio: 1 });
});

test("the newest Entry stays just above the composer as its words grow, and so does Jump to latest", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Growing ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  for (let at = 1; at <= 8; at++) {
    await callContextTool(page, context.id, "record_entry", {
      words: tall(`Entry ${at} ${tag}`, 3),
    });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(8);
  const frame = journal.getByTestId("composer");
  const words = (count: number) =>
    Array.from({ length: count }, (_, at) => `Growing line ${at + 1}`).join("\n");

  // At its newest, the newest Entry stays in view above the composer as the composer grows.
  await composer.click();
  const before = await topOf(frame);
  await composer.fill(words(40));
  await expect.poll(() => topOf(frame)).toBeLessThan(before - 100);
  await expect(entries.last()).toBeInViewport();
  expect(await bottomOf(entries.last())).toBeLessThanOrEqual(await topOf(frame));

  // Scrolled a little way up from the newest, the composer growing leaves the column where it was.
  await composer.fill(words(3));
  const lower = await topOf(frame);
  const body = journal.locator(".peer-body");
  await body.evaluate((scroller) => {
    scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - 60;
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const scrolledTo = await body.evaluate((scroller) => scroller.scrollTop);
  await composer.fill(words(6));
  await expect.poll(() => topOf(frame)).toBeLessThan(lower - 50);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await body.evaluate((scroller) => scroller.scrollTop)).toBe(scrolledTo);
  await composer.fill(words(40));

  // Scrolled away, the pill back to the newest stands above the composer grown.
  await scrollTo(page, entries.first());
  const later = `The Agent's ${tag}`;
  await callContextTool(page, context.id, "send_message", { words: `Record: ${later}` });
  const pill = journal.getByRole("button", { name: "1 new · Jump to latest", exact: true });
  await expect(pill).toBeVisible();
  expect(await bottomOf(pill)).toBeLessThanOrEqual(await topOf(frame));

  // Recorded by its button, which then has nothing to send, the composer shrinks back as its words
  // go, and what it recorded is in view above it. Where the pointer hovers it keeps the focus, at
  // its two lines; on a touch screen it folds back to its one line (section 8.2).
  await journal.getByRole("button", { name: "Record" }).click();
  await expect(composer).toHaveValue("");
  if (onPhone(testInfo)) {
    await expect(frame).toHaveAttribute("data-folded");
    await expect.poll(() => topOf(frame)).toBeGreaterThan(before);
  } else {
    await expect(composer).toBeFocused();
    await expect(frame).not.toHaveAttribute("data-folded");
    await expect.poll(() => topOf(frame)).toBe(before);
  }
  await expect(entries.filter({ hasText: "Growing line 1" })).toBeInViewport();
});

/** Where a word of an Entry's words is drawn, its middle, to press it as the person does. */
async function middleOfWord(entry: Locator, word: string): Promise<{ x: number; y: number }> {
  return entry.evaluate((element, word) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const at = text.textContent?.indexOf(word) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + word.length);
      const drawn = range.getBoundingClientRect();
      return { x: drawn.x + drawn.width / 2, y: drawn.y + drawn.height / 2 };
    }
    throw new Error(`The Entry has no ${word} in its words`);
  }, word);
}

test("a double-click on a word of an Entry above the open composer selects that word, the column still between its clicks, and the composer folds once no second click could come", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A double-click is a mouse's.");
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Double-click ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  for (let at = 1; at <= 6; at++) {
    await callContextTool(page, context.id, "record_entry", {
      words: tall(`Entry ${at} ${tag}`, 3),
    });
  }
  await callContextTool(page, context.id, "record_entry", {
    words: "Notes from the Northwind call, with the figures to send on Friday.",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(7);
  const frame = journal.getByTestId("composer");
  const pressed = entries.last();

  // The composer open at the newest, as it is after Record where the pointer hovers.
  await composer.click();
  await expect(frame).not.toHaveAttribute("data-folded");
  await expect(pressed).toBeInViewport();

  // Two presses 150ms apart, as a quick double-click is: the first takes the focus from the
  // composer, and the Entry stays where it is until the second lands, on the same word.
  const word = await middleOfWord(pressed, "Northwind");
  const before = await topOf(pressed);
  await page.mouse.move(word.x, word.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(150);
  expect(await topOf(pressed)).toBe(before);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  expect(await topOf(pressed)).toBe(before);
  expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe("Northwind");

  // Once no second click could still come, the composer folds, and the selection stays.
  await expect(frame).toHaveAttribute("data-folded");
  expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe("Northwind");

  // A single click elsewhere folds it too, once it is open again.
  await composer.click();
  await expect(frame).not.toHaveAttribute("data-folded");
  await journal.getByRole("heading", { name: "Journal" }).click();
  await expect(frame).toHaveAttribute("data-folded");
});

test("with a mouse, a few Entries with an earlier page to read stand at the column's bottom, Show earlier Entries just above them", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, { name: `Few ${tag}`, time_zone: "UTC", accent: "teal" });
  for (let at = 1; at <= 2; at++) {
    await callContextTool(page, context.id, "record_entry", { words: `Few ${at} ${tag}` });
  }
  // The newest page read gives a cursor to read on from, as one of 50 Entries would; it is never
  // pressed here.
  await page.route(new RegExp(`/api/contexts/${context.id}/tools/list_entries$`), async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: Record<string, unknown> };
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { ...value, next_cursor: "before" } },
    });
  });
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expect(journal.getByTestId("entry")).toHaveCount(2);
  const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
  await expect(earlier).toBeVisible();

  // The Entries stand at the column's bottom, the newest just above the composer, and the button
  // just above them, parted by the column's gap, `space-3` (12px): the room is above the button.
  const column = await boxOf(journal.locator(".peer-body"));
  const days = await boxOf(journal.locator(".entry-days"));
  const button = await boxOf(earlier);
  expect(days.y - (button.y + button.height), "from the button to the Entries").toBeLessThanOrEqual(
    12 + 1,
  );
  const roomAbove = button.y - column.y;
  const roomBelow = column.y + column.height - (days.y + days.height);
  expect(roomAbove, "the room above the button").toBeGreaterThan(roomBelow);
});

test("Show earlier adds older Entries above and keeps the Entry in view where it was", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Earlier ${tag}`,
    time_zone: "UTC",
    accent: "moss",
  });
  // The oldest few are tall, so that added above with no care they would push what is shown down
  // and out of view. A page is 50 Entries, so these five are on the page before the first shown.
  for (let at = 1; at <= 5; at++) {
    await callContextTool(page, context.id, "record_entry", { words: tall(`Old ${at} ${tag}`, 8) });
  }
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, context.id, "record_entry", { words: `Newer ${at} ${tag}` });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);
  await expect(entries.last()).toBeInViewport();

  const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
  await scrollTo(page, earlier);
  const oldestShown = entries.filter({ hasText: `Newer 1 ${tag}` });
  await expect(oldestShown).toBeInViewport();
  await earlier.click();
  await expect(entries).toHaveCount(55);
  await expect(oldestShown).toBeInViewport();
  await expect(entries.filter({ hasText: `Old 1 ${tag}` })).not.toBeInViewport();
});

test("the Conversation opens at its newest Message, keeps its place scrolled up, and brings the person's own into view", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Talk ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  for (let at = 1; at <= 4; at++) {
    await callContextTool(page, context.id, "send_message", {
      words: `Say: ${tall(`Answer ${at} ${tag}`, 6)}`,
    });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(8);
  await expect(messages.last()).toContainText(`Answer 4 ${tag}`);

  // It opens at its newest, the oldest out of view above, cut under the header at an edge.
  await expect(messages.last()).toBeInViewport();
  await expect(messages.first()).not.toBeInViewport();
  await expect(conversation.locator(".peer-body")).toHaveCSS("border-top-color", RULE);

  // Scrolled up, what arrives leaves the column where it was, and the pill says so.
  await scrollTo(page, messages.first());
  const before = await topOf(messages.first());
  await callContextTool(page, context.id, "send_message", { words: `Say: From elsewhere ${tag}` });
  const pill = conversation.getByRole("button", { name: /^\d+ new · Jump to latest$/ });
  await expect(pill).toBeVisible();
  // Set in the button's type of the scale, as every pill is, never a size of its own.
  const type = await pill.evaluate((button) => {
    const style = getComputedStyle(button);
    return `${style.fontWeight} ${style.fontSize}/${style.lineHeight}`;
  });
  expect(type).toBe("700 15px/22px");
  await expect(messages).toHaveCount(10);
  expect(await topOf(messages.first())).toBe(before);
  await expect(messages.last()).not.toBeInViewport();

  // The person's own Message, sent while scrolled up, is in view once sent, and the pill goes.
  const mine = `Sent by hand ${tag}`;
  const field = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  await field.fill(mine);
  const send = conversation.getByRole("button", { name: "Send", exact: true });
  await send.click();
  await expect(messages.filter({ hasText: mine })).toBeInViewport();
  await expect(pill).toHaveCount(0);

  // As its words grow, the newest Message stays just above the composer. Sent by its button, the
  // composer keeps the focus where the pointer hovers, at its two lines, and folds back to its one
  // line once the focus goes; on a touch screen it folds back at once (section 8.2).
  const frame = field.locator("xpath=ancestor::form");
  await field.click();
  const opened = await topOf(frame);
  const grown = Array.from({ length: 40 }, (_, at) => `Growing line ${at + 1}`).join("\n");
  await field.fill(grown);
  await expect.poll(() => topOf(frame)).toBeLessThan(opened - 100);
  await expect(messages.last()).toBeInViewport();
  expect(await bottomOf(messages.last())).toBeLessThanOrEqual(await topOf(frame));
  await send.click();
  await expect(field).toHaveValue("");
  if (!onPhone(testInfo)) {
    await expect(field).toBeFocused();
    await expect(frame).not.toHaveAttribute("data-folded");
    await field.blur();
  }
  await expect(frame).toHaveAttribute("data-folded");
  await expect(messages.filter({ hasText: "Growing line 1" })).toBeInViewport();
});

test("words that grow the composer in the frame after it opens leave the Conversation at its newest", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Quick ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  for (let at = 1; at <= 4; at++) {
    await callContextTool(page, context.id, "send_message", {
      words: `Say: ${tall(`Answer ${at} ${tag}`, 6)}`,
    });
  }
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(8);
  await expect(messages.last()).toBeInViewport();

  // The composer opens, and the column follows it to its end; the scroll that makes is heard a
  // frame later, by which time words pasted in have grown the composer. The column is not scrolled
  // away by that, so it still follows the composer to its end.
  const field = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const grown = Array.from({ length: 40 }, (_, at) => `Growing line ${at + 1}`).join("\n");
  await field.evaluate(async (element: HTMLTextAreaElement, words) => {
    element.focus();
    await new Promise(requestAnimationFrame);
    await new Promise((done) => setTimeout(done, 0));
    element.value = words;
    element.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }, grown);
  const body = conversation.locator(".peer-body");
  await expect
    .poll(() => body.evaluate((it) => it.scrollHeight - it.scrollTop - it.clientHeight))
    .toBeLessThanOrEqual(1);
  await expect(messages.last()).toBeInViewport();
});

/** The Conversation of a Context of its own, opened at its newest with this many answered Messages. */
async function talkedIn(page: Page, name: string, tag: string, answered: number) {
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  for (let at = 1; at <= answered; at++) {
    await callContextTool(page, context.id, "send_message", {
      words: `Say: ${tall(`Answer ${at} ${tag}`, 6)}`,
    });
  }
  await lastShown(page, context.id);
  return context;
}

/** The Conversation shown, its Messages, its column, its composer and its Send. */
async function openConversation(page: Page, testInfo: TestInfo, name: string) {
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const list = conversation.getByRole("list", { name: "Messages" });
  return {
    conversation,
    list,
    messages: list.getByTestId("message"),
    body: conversation.locator(".peer-body"),
    field: conversation.getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true }),
    send: conversation.getByRole("button", { name: "Send", exact: true }),
  };
}

test("a Conversation of one exchange stands beside its composer, as one that fills its column does", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Short ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  await lastShown(page, context.id);
  // The live channel as it goes: the journey writes the answer itself, and the Agent's whole
  // Message is held until it lets it through, so "Agent working" and the answer being written
  // each stand long enough to be measured.
  let toScreen: ((message: string) => void) | undefined;
  const held: string[] = [];
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    const server = socket.connectToServer();
    toScreen = (message) => socket.send(message);
    server.onMessage((message) => {
      const heard = JSON.parse(String(message));
      if (heard.kind === "answer") return;
      if (heard.kind === "message" && heard.message.from === "agent") held.push(String(message));
      else socket.send(message);
    });
  });
  await page.goto("/");
  const { conversation, list, messages, body, field, send } = await openConversation(
    page,
    testInfo,
    name,
  );
  await expect(
    conversation.getByText(`Nothing said to the Agent in ${name} yet.`, { exact: true }),
  ).toBeVisible();
  const composer = field.locator("xpath=ancestor::form");
  /** How far above the composer's top this ends. */
  const aboveComposer = async (shown: Locator) => (await topOf(composer)) - (await bottomOf(shown));

  const words = `Answer ${tag}`;
  await field.fill(`Say: ${words}`);
  await send.click();
  await expect.poll(() => held.length).toBe(1);
  const working = list
    .getByRole("listitem")
    .filter({ has: page.getByText("Agent working", { exact: true }) });
  await expect(working).toBeVisible();
  const workingAbove = await aboveComposer(working);

  toScreen?.(JSON.stringify({ kind: "answer", words, from: 0 }));
  const writing = list.locator("li[aria-busy=true]");
  await expect(writing).toContainText(words);
  await expect(working).toHaveCount(0);
  const writingAbove = await aboveComposer(writing);

  for (const message of held.splice(0)) toScreen?.(message);
  await expect(writing).toHaveCount(0);
  await expect(messages).toHaveCount(2);
  await expect(messages.last()).toContainText(words);
  const answerAbove = await aboveComposer(messages.last());
  // The room the two Messages leave in the column is above them, not between them and the composer.
  const column = await boxOf(body);
  const roomAbove = (await topOf(messages.first())) - column.y;
  const roomBelow = column.y + column.height - (await bottomOf(messages.last()));
  expect(roomAbove, "the room above the Messages").toBeGreaterThan(roomBelow);

  // The same Conversation, once it fills its column, opened again at its newest.
  for (let at = 1; at <= 4; at++) {
    await callContextTool(page, context.id, "send_message", {
      words: `Say: ${tall(`Filling ${at} ${tag}`, 6)}`,
    });
  }
  await page.reload();
  const full = await openConversation(page, testInfo, name);
  await expect(full.messages).toHaveCount(10);
  await expect(full.messages.first()).not.toBeInViewport();
  await expect
    .poll(() => full.body.evaluate((it) => it.scrollHeight - it.scrollTop - it.clientHeight))
    .toBeLessThanOrEqual(1);
  const fullAbove = await aboveComposer(full.messages.last());

  // The one exchange's newest stood as far above the composer as a full column's does, and so did
  // "Agent working" and the answer being written before it.
  expect(
    Math.abs(answerAbove - fullAbove),
    "the answer, against a full column",
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(workingAbove - fullAbove),
    "Agent working, against a full column",
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(writingAbove - fullAbove),
    "the answer being written, against a full column",
  ).toBeLessThanOrEqual(1);
});

test("opening and closing a Run's fold keeps the Conversation where it is", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Folded ${tag}`;
  await talkedIn(page, name, tag, 3);
  // The newest answer's Run made 40 calls, given through the server's answer: a fold far taller
  // than the column once open.
  const calls: RunCall[] = Array.from({ length: 40 }, (_, at) => ({
    tool: at % 2 === 0 ? "search" : "list_tasks",
    result: "ok",
    effects: [],
  }));
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const items = value.items.map((message, at) =>
      at === 0 && message.from === "agent"
        ? { ...message, run: { ...message.run, calls } }
        : message,
    );
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, items } } });
  });
  await page.goto("/");
  const { messages } = await openConversation(page, testInfo, name);
  await expect(messages).toHaveCount(6);
  const fold = messages.last().getByRole("group");
  const summary = fold.getByText("2 tools used", { exact: true });
  await expect(summary).toBeInViewport();

  // Opened at the newest, the fold grows below its summary, which stays where it was, and its
  // tools are read from their top.
  const before = await topOf(summary);
  await summary.click();
  const tools = fold.getByRole("list", { name: "Tools used", exact: true });
  await expect(tools).toBeVisible();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await topOf(summary)).toBe(before);
  await expect(tools.getByRole("listitem").first()).toBeInViewport();

  // Closed again from the keyboard, it stays where it was too.
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(tools).toBeHidden();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await topOf(summary)).toBe(before);
});

test("an answer taller than the column arrives with its top in view, and the Conversation still opens at its end", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Long ${tag}`;
  await talkedIn(page, name, tag, 2);
  await page.goto("/");
  const { list, messages, body, field, send } = await openConversation(page, testInfo, name);
  await expect(messages).toHaveCount(4);

  // Sent at the newest, its answer is far taller than the column: it shows from its first line.
  await field.fill(`Say: ${tall(`Long answer ${tag}`, 120)}`);
  await send.click();
  const answer = list.locator(".from-agent").filter({ hasText: `Line 120 of Long answer ${tag}` });
  await expect(answer.getByTestId("words")).toHaveCount(1);
  const first = answer.getByText(`Long answer ${tag}`, { exact: true });
  const last = answer.getByText(`Line 120 of Long answer ${tag}`, { exact: true });
  await expect(first).toBeInViewport();
  await expect(last).not.toBeInViewport();
  const columnTop = await topOf(body);
  await expect.poll(() => topOf(answer)).toBeGreaterThanOrEqual(columnTop);
  expect(await topOf(answer)).toBeLessThan(columnTop + 40);

  // Opened again, the Conversation is at its end, the answer's last line beside the composer.
  await page.reload();
  const shown = await openConversation(page, testInfo, name);
  await expect(shown.messages).toHaveCount(6);
  await expect(
    shown.list.getByText(`Line 120 of Long answer ${tag}`, { exact: true }),
  ).toBeInViewport();
});

test("a long answer being written stays at its top as it grows, and once whole is not counted as new", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Written ${tag}`;
  await talkedIn(page, name, tag, 2);
  // The live channel as it goes: the journey writes the answer itself, a piece at a time, and the
  // Agent's whole Message is held until it lets it through.
  let toScreen: ((message: string) => void) | undefined;
  const held: string[] = [];
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    const server = socket.connectToServer();
    toScreen = (message) => socket.send(message);
    server.onMessage((message) => {
      const heard = JSON.parse(String(message));
      if (heard.kind === "answer") return;
      if (heard.kind === "message" && heard.message.from === "agent") held.push(String(message));
      else socket.send(message);
    });
  });
  await page.goto("/");
  const { conversation, list, messages, body, field, send } = await openConversation(
    page,
    testInfo,
    name,
  );
  await expect(messages).toHaveCount(4);
  const words = `Long answer ${tag}`;
  await field.fill(`Say: ${tall(words, 120)}`);
  await send.click();
  await expect.poll(() => held.length).toBe(1);

  // Written a piece at a time, it is followed in until its top is beside the column's top, and
  // stays there as it grows: a line at a time through where it grows past the column, so one
  // piece leaves the end only a line below what is shown, then by more.
  const writing = list.locator(".writing");
  const first = list.getByText(words, { exact: true }).last();
  const lineByLine = Array.from({ length: 57 }, (_, at) => at + 4);
  for (const lines of [...lineByLine, 90, 120]) {
    toScreen?.(JSON.stringify({ kind: "answer", words: tall(words, lines), from: 0 }));
    await expect(writing.getByText(`Line ${lines} of ${words}`, { exact: true })).toHaveCount(1);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(first).toBeInViewport();
  }
  const columnTop = await topOf(body);
  expect(await topOf(writing)).toBeLessThan(columnTop + 40);

  // Whole, it takes the place of what was written, where it was, and is not counted as new.
  for (const message of held.splice(0)) toScreen?.(message);
  await expect(writing).toHaveCount(0);
  const answer = list.locator(".from-agent").filter({ hasText: `Line 120 of ${words}` });
  await expect(answer.getByTestId("words")).toHaveCount(1);
  await expect(answer.getByText(words, { exact: true })).toBeInViewport();
  await expect(answer.getByText(`Line 120 of ${words}`, { exact: true })).not.toBeInViewport();
  await expect(conversation.getByRole("button", { name: /Jump to latest$/ })).toHaveCount(0);
});

test("Jump to latest counts an answer placed above the newest Message, says so, and puts the focus in the composer", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Counted ${tag}`;
  await talkedIn(page, name, tag, 4);
  const agent = await holdAgentMessages(page);
  await page.goto("/");
  const { conversation, list, messages, field, send } = await openConversation(
    page,
    testInfo,
    name,
  );
  await expect(messages).toHaveCount(8);

  // Two Messages sent, both waiting for their answers.
  for (const [at, words] of [`First ${tag}`, `Second ${tag}`].entries()) {
    await field.fill(`Say: ${words}`);
    await send.click();
    await expect(messages).toHaveCount(9 + at);
    await expect(field).toHaveValue("");
  }
  await expect.poll(agent.held).toBe(2);

  // Scrolled away, the first's answer arrives, under the Message it answers and above the newest:
  // it is counted, and said, all the same.
  await scrollTo(page, messages.first());
  agent.release(1);
  const answer = list.getByTestId("words").filter({ hasText: `First ${tag}` });
  await expect(answer).toHaveCount(1);
  await expect(answer).not.toBeInViewport();
  const pill = conversation.getByRole("button", { name: "1 new · Jump to latest", exact: true });
  await expect(pill).toBeVisible();
  const arrivals = conversation.getByText(/^\d+ new Messages?\.$/);
  await expect(arrivals).toHaveText("1 new Message.");

  // Pressed from the keyboard, it brings the newest into view and puts the focus in the composer.
  await pill.focus();
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await expect(messages.filter({ hasText: `Say: Second ${tag}` })).toBeInViewport();
  await expect(pill).toHaveCount(0);
  await expect(arrivals).toHaveCount(0);
});
