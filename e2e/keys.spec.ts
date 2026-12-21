import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  accepted,
  callContextTool,
  contextMenu,
  contextOfOwn,
  contextWith,
  drawnOn,
  enterSearch,
  expect,
  lastShown,
  makeContext,
  onPhone,
  openJournal,
  openSettings,
  opensPage,
  sidePanelShown,
  switcherOf,
  test,
} from "./fixtures.ts";

// The main screen's ways past what stands before the composers: skip links as its first Tab stops,
// and outside a field, `r`, `m` and `a` (section 8.11).

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/**
 * The two composers' fields, which come with the Context's time zone, found behind a tab too, as
 * the Conversation's is behind the side panel's Attention tab until `m` shows it.
 */
function composers(page: Page) {
  const hidden = { includeHidden: true };
  return {
    entry: column(page, "Journal").getByRole("textbox", {
      name: /^Record an Entry in /,
      ...hidden,
    }),
    message: page
      .locator("#conversation")
      .getByRole("textbox", { name: /^Message the Agent in /, ...hidden }),
  };
}

/**
 * Where `a` and the skip link to Attention land: from 720px to 1799px the side panel's Attention
 * tab, named with its count; wider, and on a phone, Attention's heading.
 */
function attentionLanding(page: Page): Locator {
  return sidePanelShown(page)
    ? page
        .getByRole("navigation", { name: "Side panel" })
        .getByRole("button", { name: /^Attention/ })
    : column(page, "Attention").getByRole("heading", { name: "Attention" });
}

/**
 * The skip link to the Conversation's composer, second in Tab order. It comes only with that
 * composer, on that composer's own reads, so the Journal's composer shown says nothing of it:
 * Tabs counted past it wait for it, or they land a link further on.
 */
const toConversation = (page: Page) =>
  page.getByRole("link", { name: "Skip to the Conversation's composer" });

/**
 * A letter pressed with Caps Lock on, on what has the focus. Caps Lock cannot be turned on in the
 * browser the journeys drive: a key pressed with it on is sent as the browser sends it, an
 * upper-case letter with no Shift. Shift held with Caps Lock on sends the lower-case letter.
 */
function capsLockOn(page: Page, key: string, shiftKey = false) {
  return page.evaluate(
    ({ key, shiftKey }) => {
      const init = { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true };
      const event = new KeyboardEvent("keydown", { ...init, shiftKey, modifierCapsLock: true });
      (document.activeElement ?? document.body).dispatchEvent(event);
    },
    { key, shiftKey },
  );
}

/** How many times the screen has called each of these tools since, counted by its requests. */
function callsTo<Tool extends string>(page: Page, tools: Tool[]): Record<Tool, number> {
  const counts = Object.fromEntries(tools.map((tool) => [tool, 0])) as Record<Tool, number>;
  page.on("request", (request) => {
    const tool = request.url().match(/\/tools\/([a-z_]+)$/)?.[1] as Tool | undefined;
    if (tool !== undefined && tool in counts) counts[tool]++;
  });
  return counts;
}

/** Two frames drawn, so what a key did meanwhile has been drawn too. */
const twoFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );

test("on a desktop the first Tab reaches the skip link to the Journal's composer, which gives it the caret", async ({
  page,
}, testInfo) => {
  test.skip(
    onPhone(testInfo),
    "A phone's skip links switch tabs first, in a journey of their own.",
  );
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();

  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the Journal's composer" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(entry).toBeFocused();

  // The next two links follow it, and the last focuses the side panel's Attention tab.
  await page.reload();
  await expect(entry).toBeVisible();
  await expect(toConversation(page)).toBeAttached();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(toConversation(page)).toBeFocused();
  await page.keyboard.press("Tab");
  const toAttention = page.getByRole("link", { name: "Skip to Attention" });
  await expect(toAttention).toBeFocused();
  // Tab goes on from the last link into the top bar, which the link covered while focused.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("banner").getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(toAttention).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(attentionLanding(page)).toBeFocused();

  // The journey ends on a skip link shown, at the top left, for the accessibility check: in the top
  // bar, within the screen's edge, 20px at the desktop's 1280px.
  await page.reload();
  await expect(entry).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  const box = await skip.boundingBox();
  if (!box) throw new Error("the skip link is shown");
  expect(box.x).toBeLessThanOrEqual(20);
  expect(box.y).toBeLessThanOrEqual(20);
});

test("on a desktop r and m give their composer the caret from the page, and in a field each is typed, not taken", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's keys switch tabs first, in a journey of their own.");
  await page.goto("/");
  const { entry, message } = composers(page);
  await expect(entry).toBeVisible();
  // Behind the side panel's Attention tab, until `m` shows the Agent's.
  await expect(message).toBeAttached();
  await expect(entry).toHaveAttribute("aria-keyshortcuts", "r");
  await expect(message).toHaveAttribute("aria-keyshortcuts", "m");

  // At rest each composer shows its key at the end of its label; focused, none.
  const entryKey = column(page, "Journal").getByTestId("composer").locator(".composer-key");
  await expect(entryKey).toHaveText("r");
  await expect(entryKey).toBeVisible();

  // With nothing focused, `r` gives the Journal's composer the caret and types nothing there.
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");
  await expect(entryKey).toBeHidden();

  // In the composer it is typed, and so is `m`.
  await page.keyboard.type("rm");
  await expect(entry).toHaveValue("rm");
  await expect(entry).toBeFocused();
  await entry.fill("");

  // From the page, `m` gives the Conversation's composer the caret.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("m");
  await expect(message).toBeFocused();
  await expect(message).toHaveValue("");

  // With a modifier held, it is not taken.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("Alt+r");
  await expect(entry).not.toBeFocused();
  // The same key without it is: the page was there to answer.
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();

  // In the search field each is typed too.
  const field = page.getByRole("searchbox", { name: "Search this Context" });
  await field.click();
  await page.keyboard.type("arm");
  await expect(field).toHaveValue("arm");
  await expect(field).toBeFocused();
  await field.fill("");

  // `a` focuses the side panel's Attention tab, which declares it.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("a");
  const landing = attentionLanding(page);
  await expect(landing).toBeFocused();
  await expect(landing).toHaveAttribute("aria-keyshortcuts", "a");
});

test("from 720px to 1799px, the third skip link and a show the Attention tab and focus it, which names a and the Agent tab m in their tooltips", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Side panel" });
  const tab = tabs.getByRole("button", { name: /^Attention/ });
  const agent = tabs.getByRole("button", { name: /^Agent/ });
  await expect(tab).toHaveAttribute("title", "Attention (a)");
  await expect(tab).toHaveAttribute("aria-keyshortcuts", "a");
  await expect(agent).toHaveAttribute("title", "Agent (m)");

  await agent.click();
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("a");
  await expect(tab).toHaveAttribute("aria-current", "true");
  await expect(tab).toBeFocused();

  // `/` and `r` act at once: the Journal beside the side panel is always shown.
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Search this Context" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();

  // The third skip link reads Skip to Attention, as at every width, and leads where `a` does.
  await page.reload();
  await expect(entry).toBeVisible();
  await expect(toConversation(page)).toBeAttached();
  for (let presses = 0; presses < 3; presses++) await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to Attention" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(tab).toBeFocused();
});

test("on a phone, the skip link to the Conversation's composer shows the Agent tab and gives it the caret", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone shows one column at a time.");
  await page.goto("/");
  // The screen opens on Attention, the Conversation's tab hidden.
  await expect(column(page, "Attention")).toBeVisible();
  const { message } = composers(page);
  await expect(
    page.getByRole("textbox", { name: /^Message the Agent in /, includeHidden: true }),
  ).toBeAttached();
  await expect(message).toBeHidden();
  // Never a key cap on a phone, where there is no hover.
  const key = page.locator("#conversation .composer-key");
  await expect(key).toBeAttached();
  await expect(key).toBeHidden();

  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const skip = toConversation(page);
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(column(page, "Conversation")).toBeVisible();
  await expect(message).toBeFocused();

  // With a keyboard, `r` shows the Journal's tab and gives its composer the caret.
  await column(page, "Conversation").getByRole("heading", { name: "Conversation" }).click();
  await page.keyboard.press("r");
  const { entry } = composers(page);
  await expect(column(page, "Journal")).toBeVisible();
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");
});

test("on a desktop a works over a Task's page, r works from a Task's round control, and r held types nothing", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's keys switch tabs first, in a journey of their own.");
  const { id } = await contextOfOwn(page, testInfo, "Keys over a page");
  const title = "Post the parcel";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const attention = column(page, "Attention");

  // From a Task's round control, a checkbox and not a field, `r` gives the composer the caret.
  await attention.getByRole("checkbox", { name: title, exact: true }).focus();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");

  // Held, `r` gives the caret once and its repeats type nothing there.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.down("r");
  await page.keyboard.down("r");
  await page.keyboard.down("r");
  await page.keyboard.up("r");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");

  // With a Task's page open over Attention, `a` gives the focus to the side panel's tab, which
  // the page leaves in view, and Down from it to the page, not to the rows it covers.
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const back = attention
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Back to Attention" });
  await expect(back).toBeVisible();
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("a");
  await expect(attentionLanding(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(back).toBeFocused();
});

test("on a desktop r held is let go on the keyup of its key, Shift or not, and as the window loses the focus", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's keys switch tabs first, in a journey of their own.");
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const heading = column(page, "Journal").getByRole("heading", { name: "Journal" });

  // Shift pressed before `r` is let go makes its keyup an `R`: the same key, let go all the same,
  // so later a held `r` in the composer types every repeat.
  await heading.click();
  await page.keyboard.down("r");
  await expect(entry).toBeFocused();
  await page.keyboard.down("Shift");
  await page.keyboard.up("KeyR");
  await page.keyboard.up("Shift");
  await page.keyboard.down("r");
  await page.keyboard.down("r");
  await page.keyboard.down("r");
  await page.keyboard.up("r");
  await expect(entry).toHaveValue("rrr");
  await entry.fill("");

  // Held as the window loses the focus, its keyup goes elsewhere: back in the composer, its
  // repeats are typed.
  await heading.click();
  await page.keyboard.down("r");
  await expect(entry).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.keyboard.down("r");
  await page.keyboard.down("r");
  await page.keyboard.up("r");
  await expect(entry).toHaveValue("rr");
});

test("on a desktop r, m and a work with Caps Lock on, and not with Shift held, Caps Lock on or off", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's keys switch tabs first, in a journey of their own.");
  await page.goto("/");
  const { entry, message } = composers(page);
  await expect(entry).toBeVisible();
  const heading = column(page, "Journal").getByRole("heading", { name: "Journal" });
  const withCapsLock = (key: string, shiftKey = false) => capsLockOn(page, key, shiftKey);

  await heading.click();
  await page.keyboard.press("Shift+R");
  await expect(entry).not.toBeFocused();
  await withCapsLock("r", true);
  await expect(entry).not.toBeFocused();
  await withCapsLock("R");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");

  await heading.click();
  await withCapsLock("M");
  await expect(message).toBeFocused();

  await heading.click();
  await withCapsLock("A");
  await expect(attentionLanding(page)).toBeFocused();
});

test("on a desktop r, a and / go to an Entry's open menu and to the Context list, not to the screen", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's keys switch tabs first, in a journey of their own.");
  const { id } = await contextOfOwn(page, testInfo, "Keys in a menu");
  await callContextTool(page, id, "record_entry", { words: "Letters in a menu" });
  await page.goto("/");
  const { entry: composer } = composers(page);
  await expect(composer).toBeVisible();
  const entry = column(page, "Journal")
    .getByTestId("entry")
    .filter({ hasText: "Letters in a menu" });
  const field = page.getByRole("searchbox", { name: "Search this Context" });

  // In an Entry's More menu, the focus stays on its choice.
  await entry.hover();
  await entry.getByRole("button", { name: /^More: / }).click();
  const choice = entry.getByRole("menu").getByRole("menuitem").first();
  await expect(choice).toBeFocused();
  for (const key of ["r", "a", "/"]) {
    await page.keyboard.press(key);
    await expect(choice).toBeFocused();
  }
  await expect(composer).not.toBeFocused();
  await expect(field).not.toBeFocused();
  await page.keyboard.press("Escape");

  // In the Context list too, where a letter may move to a Context it starts, but stays in it.
  await switcherOf(page).click();
  const contexts = contextMenu(page).getByRole("menuitemradio");
  await expect(contexts.and(page.locator(":focus"))).toHaveCount(1);
  for (const key of ["r", "m", "a", "/"]) {
    await page.keyboard.press(key);
    await expect(contexts.and(page.locator(":focus"))).toHaveCount(1);
  }
  await expect(composer).not.toBeFocused();
  await expect(composers(page).message).not.toBeFocused();
  await expect(field).not.toBeFocused();
  await expect(attentionLanding(page)).not.toBeFocused();
});

// Escape leaves an idle composer's field for its box, where the keys work again (section 8.2).

/** A composer's box, its form, which Escape from its field gives the focus. */
const boxOf = (field: Locator) => field.locator("xpath=ancestor::form");

test("on a desktop Escape leaves the Journal's composer for its box, its draft, links and Follow-up kept, and m and r then work", async ({
  page,
}, testInfo) => {
  test.skip(
    onPhone(testInfo),
    "A phone's Escape comes from a hardware keyboard, in a journey of its own.",
  );
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await contextOfOwn(page, testInfo, "Escape leaves");
  const person = `Ali-${tag}`;
  await callContextTool(page, id, "record_entry", { words: `Earlier ${tag}` });
  await callContextTool(page, id, "create_person", { name: person });
  await page.goto("/");
  const { entry, message } = composers(page);
  await expect(entry).toBeVisible();
  const journal = column(page, "Journal");
  const box = boxOf(entry);
  const persons = journal.getByRole("listbox", { name: "Persons" });

  // A draft with a Follow-up and a link in it.
  const earlier = journal.getByTestId("entry").filter({ hasText: `Earlier ${tag}` });
  await earlier.hover();
  await earlier
    .getByRole("toolbar", { name: "Entry actions" })
    .getByRole("button", { name: "Follow up", exact: true })
    .click();
  await expect(entry).toBeFocused();
  await entry.pressSequentially(`Lunch with @${person}`);
  await expect(persons.getByRole("option", { name: person, exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(entry).toHaveValue(`Lunch with @${person} `);

  // With a picker open, the first Escape shuts it alone, and the focus stays in the words.
  await page.keyboard.type("and @");
  await expect(persons.getByRole("option", { name: person, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(persons).toBeHidden();
  await expect(entry).toBeFocused();
  // The next leaves the words for the box, which keeps the draft and its Follow-up, open.
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(entry).toHaveValue(`Lunch with @${person} and @`);
  const following = journal.getByText(`Following up “Earlier ${tag}”`);
  await expect(following).toBeVisible();
  await expect(box).not.toHaveAttribute("data-folded");

  // Tab from the box goes back into the words, past Not a Follow-up before them.
  await page.keyboard.press("Tab");
  await expect(entry).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();

  // From the box the keys work: `m` gives the Conversation's composer the caret, typing nothing.
  await page.keyboard.press("m");
  await expect(message).toBeFocused();
  await expect(message).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(boxOf(message)).toBeFocused();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();

  // What it records holds the link and the Follow-up the draft kept.
  await page.keyboard.press("ControlOrMeta+Enter");
  const recorded = journal
    .getByTestId("entry")
    .filter({ hasText: `Follows up “Earlier ${tag}”` })
    .filter({ hasText: `Lunch with @${person}` });
  await expect(recorded.getByRole("listitem")).toHaveText([`@${person}`]);
});

test("on a desktop Escape leaves the Conversation's composer, r then gives the Journal's the caret, and m gives the Conversation's back its caret where it was", async ({
  page,
}, testInfo) => {
  test.skip(
    onPhone(testInfo),
    "A phone's Escape comes from a hardware keyboard, in a journey of its own.",
  );
  await page.goto("/");
  const { entry, message } = composers(page);
  await expect(message).toBeAttached();
  const words = "Ask about the parcel";

  await page.keyboard.press("m");
  await expect(message).toBeFocused();
  await page.keyboard.type(words);
  for (let presses = 0; presses < 4; presses++) await page.keyboard.press("ArrowLeft");
  const caret = words.length - 4;
  await expect(message).toHaveJSProperty("selectionStart", caret);

  await page.keyboard.press("Escape");
  await expect(boxOf(message)).toBeFocused();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.keyboard.press("m");
  await expect(message).toBeFocused();
  await expect(message).toHaveValue(words);
  await expect(message).toHaveJSProperty("selectionStart", caret);
  await expect(message).toHaveJSProperty("selectionEnd", caret);
  // Typed there, a letter goes where the caret was.
  await page.keyboard.type("x");
  await expect(message).toHaveValue(`${words.slice(0, caret)}x${words.slice(caret)}`);
});

test("after Escape from a composer, a reaches Attention and / the search, beside the side panel and from 1800px, and an empty composer folds once the focus leaves its box", async ({
  page,
}, testInfo) => {
  test.skip(
    onPhone(testInfo),
    "A phone's Escape comes from a hardware keyboard, in a journey of its own.",
  );
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const box = boxOf(entry);
  const heading = attentionLanding(page);
  const search = page.getByRole("searchbox", { name: "Search this Context" });

  // Open while its box has the focus, folded once the focus leaves it.
  await page.keyboard.press("r");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(box).not.toHaveAttribute("data-folded");
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  await expect(box).toHaveAttribute("data-folded", "");

  await page.keyboard.press("r");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(box).toHaveAttribute("data-folded", "");

  // Shift and Tab from the box goes to what comes before the composer, and it folds. From the
  // page, since in the search field `r` is typed.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("r");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(box).not.toBeFocused();
  await expect(entry).not.toBeFocused();
  await expect(box).toHaveAttribute("data-folded", "");

  // From 1800px, `a` focuses Attention's heading from the box, and `/` reaches the search.
  await page.setViewportSize({ width: 1800, height: 800 });
  const titled = column(page, "Attention").getByRole("heading", { name: "Attention" });
  await expect(titled).toBeVisible();
  // From the page: what comes before the composer can be a field, as the search's.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("a");
  await expect(titled).toBeFocused();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
});

test("on a desktop, with a Task's page open, Escape from a composer and a second Escape on its box leave the page open", async ({
  page,
}, testInfo) => {
  test.skip(
    onPhone(testInfo),
    "A phone's Escape comes from a hardware keyboard, in a journey of its own.",
  );
  const { id } = await contextOfOwn(page, testInfo, "Escape by a page");
  const title = "Ring the plumber";
  await callContextTool(page, id, "record_entry", { words: "Leak", tasks: [{ title }] });
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const attention = column(page, "Attention");
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const taskPage = attention.getByRole("dialog", { name: title });
  await expect(taskPage.getByRole("button", { name: "Back to Attention" })).toBeVisible();

  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  const box = boxOf(entry);
  const ring = () => box.evaluate((form) => getComputedStyle(form).outlineColor);
  // The words focused, the composer is ringed in its accent.
  const accent = await ring();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(taskPage).toBeVisible();
  // The journey ends on the box focused, ringed as a focused control is, not in the accent, for
  // the accessibility check.
  await expect(box).toHaveCSS("outline-style", "solid");
  expect(await ring()).not.toBe(accent);
});

test("on a phone with a keyboard, Escape leaves the Journal's composer for its box and r gives it back its caret", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "A phone's own journey: the desktop's are above.");
  await page.goto("/");
  await expect(column(page, "Attention")).toBeVisible();
  const { entry } = composers(page);
  // The composer comes with the Context's time zone, in the Journal's hidden tab.
  await expect(
    page.getByRole("textbox", { name: /^Record an Entry in /, includeHidden: true }),
  ).toBeAttached();

  await page.keyboard.press("r");
  await expect(column(page, "Journal")).toBeVisible();
  await expect(entry).toBeFocused();
  await page.keyboard.type("Milk");
  await page.keyboard.press("Escape");
  await expect(boxOf(entry)).toBeFocused();
  await expect(entry).toHaveValue("Milk");
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveJSProperty("selectionStart", 4);
  await page.keyboard.type(" and eggs");
  await expect(entry).toHaveValue("Milk and eggs");
});

/** The search's box, which Escape with nothing asked leaves its field for (section 8.4). */
const searchBox = (page: Page) => column(page, "Journal").getByRole("search");

test("on a desktop Escape ends a search with words, a second leaves its field for its box, ringed, the chips folded, and r then gives the Journal's composer the caret", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone Escape leaves the search for its button, as before.");
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const field = await enterSearch(page);
  const box = searchBox(page);
  const chips = column(page, "Journal").getByRole("group", { name: "Narrow the search" });
  await page.keyboard.type("parcel");
  await expect(field).toHaveAttribute("aria-keyshortcuts", "/ Escape");

  // The first Escape ends the search, the caret kept in the field.
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("aria-keyshortcuts", "/ Escape");
  // The second leaves the field for the box, the chips folding with it.
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(chips).toBeHidden();
  // Ringed round the field, all that is shown of it, with no ink border as the caret gives it.
  const pill = field.locator("..");
  await expect(pill).toHaveCSS("outline-style", "solid");
  await expect(pill).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");

  // From the box the keys work, typing nothing into the field.
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue("");
  await expect(field).toHaveValue("");
});

test("on a desktop Escape in the empty search field, or one holding spaces alone, reaches its box in one press, where m, a and / work, Tab goes back into the field, and a second Escape leaves a Task's page open", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone Escape leaves the search for its button, as before.");
  const { id } = await contextOfOwn(page, testInfo, "Escape from search");
  const title = "Book the van";
  await callContextTool(page, id, "record_entry", { words: "Moving", tasks: [{ title }] });
  await page.goto("/");
  const { message } = composers(page);
  await expect(message).toBeAttached();
  const field = column(page, "Journal").getByRole("searchbox", { name: "Search this Context" });
  const box = searchBox(page);
  const heading = attentionLanding(page);

  // Reached by `/`, the empty field asks nothing: one Escape leaves it, and `m` works from the box.
  // An input method's Escape, cancelling what it composed, stays in the field.
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await field.evaluate((input) =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await twoFrames(page);
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("m");
  await expect(message).toBeFocused();
  await expect(message).toHaveValue("");

  // Spaces alone ask nothing either: they go with the one Escape, and `a` works from the box.
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await page.keyboard.type("   ");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(field).toHaveValue("");
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();

  // `/` and Tab from the box each give the field back the caret; Shift and Tab goes to what comes
  // before the search.
  await page.keyboard.press("/");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  // The focus is on what comes before the search, not in it.
  await expect
    .poll(() =>
      box.evaluate(
        (search) =>
          document.activeElement !== null &&
          document.activeElement !== document.body &&
          !!(
            search.compareDocumentPosition(document.activeElement) &
            Node.DOCUMENT_POSITION_PRECEDING
          ),
      ),
    )
    .toBe(true);

  // With a Task's page open, a second Escape on the box does nothing: the page stays open.
  const attention = column(page, "Attention");
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const taskPage = attention.getByRole("dialog", { name: title });
  await expect(taskPage.getByRole("button", { name: "Back to Attention" })).toBeVisible();
  await page.keyboard.press("/");
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(taskPage).toBeVisible();
});

test("on a desktop Escape on a search chip with nothing asked reaches the search's box, and with its picker open shuts the picker alone", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone Escape leaves the search for its button, as before.");
  await page.goto("/");
  await expect(composers(page).entry).toBeVisible();
  const journal = column(page, "Journal");
  const box = searchBox(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  const anyTime = chips.getByRole("button", { name: "Any time" });

  // Tab from the empty field reaches the first chip, and Escape there goes straight to the box.
  await page.keyboard.press("/");
  await page.keyboard.press("Tab");
  await expect(anyTime).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await expect(chips).toBeHidden();

  // With its picker open, Escape shuts the picker alone, the focus back on the chip; the next
  // leaves for the box.
  await page.keyboard.press("/");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const picker = journal.getByRole("dialog", { name: "Time" });
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(anyTime).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();

  // Offline, the field cannot take the caret, so Tab from the box goes on past it.
  await page.context().setOffline(true);
  await expect(journal.getByRole("searchbox", { name: "Search this Context" })).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(box).not.toBeFocused();
  await expect(page.locator(":focus")).toHaveCount(1);
  await page.context().setOffline(false);
});

test("on a desktop, after a press on the search's chips row that takes no focus, Escape still ends the search it asks", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone Escape leaves the search for its button, as before.");
  await page.goto("/");
  await expect(composers(page).entry).toBeVisible();
  const journal = column(page, "Journal");
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await page.keyboard.type("parcel");
  await expect(journal.getByRole("region", { name: "Found" })).toBeVisible();

  // Past the last chip, the row takes no focus, nor does the search's box under it.
  const row = await chips.boundingBox();
  if (!row) throw new Error("The chips are shown");
  await page.mouse.click(row.x + row.width - 2, row.y + row.height / 2);
  await expect(field).not.toBeFocused();
  await expect(searchBox(page)).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  await expect(journal.getByRole("region", { name: "Found" })).toHaveCount(0);
});

test("on a phone with a keyboard, Escape in the empty search ends it, the focus on the button that opens it", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "A phone's own journey: the desktop's are above.");
  await page.goto("/");
  await openJournal(page, testInfo);
  await enterSearch(page);
  await page.keyboard.press("Escape");
  await expect(
    column(page, "Journal").getByRole("button", { name: "Open the search", exact: true }),
  ).toBeFocused();
});

test("from 720px to 1799px, Escape ends a search, a second leaves its field for its box, and r gives the Journal's composer the caret", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a phone Escape leaves the search for its button, as before.");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const field = await enterSearch(page);
  await page.keyboard.type("parcel");
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(searchBox(page)).toBeFocused();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await expect(field).toHaveValue("");
});

/**
 * A Context of this journey's own whose Attention holds five Task rows, two in Due and three in
 * Loose, and the screen opened on it. It gives the column, where `a` lands in it, and its rows'
 * open buttons in their order.
 */
async function fiveRows(page: Page, testInfo: TestInfo) {
  const titles = [
    "Post the parcel",
    "Pay the plumber",
    "Oil the hinge",
    "Sort the mail",
    "Air the tent",
  ];
  const { id, tasks } = await contextWith(page, testInfo, titles);
  for (const task of tasks.slice(0, 2)) {
    await callContextTool(page, id, "set_task_dates", { id: task.id, due_date: "2020-01-06" });
  }
  await page.goto("/");
  const attention = column(page, "Attention");
  const opens = attention.getByRole("button", { name: /^Open “/ });
  await expect(opens).toHaveCount(5);
  await expect(attention.getByRole("region", { name: /^Due/ }).getByRole("listitem")).toHaveCount(
    2,
  );
  await expect(attention.getByRole("region", { name: "Loose" }).getByRole("listitem")).toHaveCount(
    3,
  );
  return { id, tasks, attention, opens, heading: attentionLanding(page) };
}

/** The title of the Task a row's open button opens, which its name begins with. */
async function titleOf(open: Locator): Promise<string> {
  const title = (await open.getAttribute("aria-label"))?.match(/^Open “(.+)”/)?.[1];
  if (!title) throw new Error("the row's open button names its Task");
  return title;
}

/** The round control of the row whose open button is `open`, named with its Task's title. */
async function roundControlOf(attention: Locator, open: Locator): Promise<Locator> {
  return attention.getByRole("checkbox", { name: await titleOf(open), exact: true });
}

test("Attention's rows are one Tab stop, moved along by the arrows across their sections", async ({
  page,
}, testInfo) => {
  const { attention, opens, heading } = await fiveRows(page, testInfo);

  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  // Down from the heading enters the rows at their stop, the first row as Attention opens.
  await page.keyboard.press("ArrowDown");
  await expect(opens.first()).toBeFocused();
  // From the first row, Down four times reaches the last, past Due into Loose (five Downs from the
  // heading: the ticket's "a, then Down four times" left out the one that enters the rows), and
  // nothing wraps.
  for (let row = 1; row < 5; row++) {
    await page.keyboard.press("ArrowDown");
    await expect(opens.nth(row)).toBeFocused();
  }
  await page.keyboard.press("ArrowDown");
  await expect(opens.last()).toBeFocused();

  // Tab leaves Attention, and Shift+Tab comes back to the row last focused.
  await page.keyboard.press("Tab");
  await expect(attention.locator(":focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(opens.last()).toBeFocused();

  // Home and End go to the first and the last row, and Up from the first stays there.
  await page.keyboard.press("Home");
  await expect(opens.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(opens.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(opens.last()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(opens.nth(3)).toBeFocused();

  // Left reaches a Task row's round control, and Right goes back to its open button.
  await page.keyboard.press("ArrowLeft");
  await expect(await roundControlOf(attention, opens.nth(3))).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(opens.nth(3)).toBeFocused();
  // From a round control, Tab leaves Attention too, and comes back to its row's open button.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Tab");
  await expect(attention.locator(":focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(opens.nth(3)).toBeFocused();
  // Only one of the rows' controls is a Tab stop.
  await expect(attention.locator(".attention-row [tabindex='0']")).toHaveCount(1);
});

test("a Task's page opened from a row and closed gives the focus back to that row, which the rows' Tab stop is then", async ({
  page,
}, testInfo) => {
  const { attention, opens, heading } = await fiveRows(page, testInfo);
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  for (let row = 0; row < 3; row++) await page.keyboard.press("ArrowDown");
  const third = opens.nth(2);
  await expect(third).toBeFocused();
  const title = await titleOf(third);

  await page.keyboard.press("Enter");
  const taskPage = page.getByRole("dialog", { name: title });
  await expect(taskPage).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(taskPage).toBeHidden();
  await expect(third).toBeFocused();

  // Tab leaves the rows, and Tab back into them lands on that row.
  await page.keyboard.press("Tab");
  await expect(attention.locator(":focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(third).toBeFocused();
});

test("a row finished elsewhere while it is the rows' Tab stop hands the focus and the stop to the row now in its place", async ({
  page,
}, testInfo) => {
  const { id, tasks, attention, opens, heading } = await fiveRows(page, testInfo);
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const second = opens.nth(1);
  await expect(second).toBeFocused();
  const title = await titleOf(second);
  const finished = tasks.find((task) => task.title === title);
  if (!finished) throw new Error("the row's open button names its Task");
  const after = opens.nth(2);
  const next = await after.getAttribute("aria-label");
  if (!next) throw new Error("the row after it is named");

  await callContextTool(page, id, "finish_task", { id: finished.id });
  await expect(opens).toHaveCount(4);
  const inItsPlace = attention.getByRole("button", { name: next, exact: true });
  await expect(inItsPlace).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(attention.locator(":focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(inItsPlace).toBeFocused();
});

test("from 720px to 1799px, the rows' Tab stop is kept across a switch of the side panel's tab", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's width is set on the desktop's Device.");
  await page.setViewportSize({ width: 1024, height: 800 });
  const { opens, heading } = await fiveRows(page, testInfo);
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  for (let row = 0; row < 3; row++) await page.keyboard.press("ArrowDown");
  await expect(opens.nth(2)).toBeFocused();

  // The Agent shown, then Attention again by `a`: its tab has the focus, and Down enters at the
  // row left.
  const tabs = page.getByRole("navigation", { name: "Side panel" });
  await tabs.getByRole("button", { name: /^Agent/ }).click();
  await expect(opens.first()).toBeHidden();
  await page.keyboard.press("a");
  await expect(heading).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(opens.nth(2)).toBeFocused();
});

test("in the search, Down from the field reaches the first hit past the chips, the hits are one Tab stop the arrows move along, and Up from the first goes back to the field", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const { id } = await contextOfOwn(page, testInfo, "Arrows in search");
  await callContextTool(page, id, "record_entry", {
    words: `Sorted the shed ${tag}`,
    tasks: [{ title: `Fix the shed door ${tag}` }],
  });
  await page.goto("/");
  await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = column(page, "Journal").getByRole("region", { name: "Found" });
  await field.fill(tag);
  await expect(found.getByRole("heading")).toHaveText(["Tasks 1", "Entries 1"]);
  const chips = column(page, "Journal").getByRole("group", { name: "Narrow the search" });
  await expect(chips.getByRole("button", { name: "Any time" })).toBeVisible();
  const task = found.getByRole("region", { name: /^Tasks / });
  const taskLink = task.getByRole("link", { name: /^Task, / });
  const finish = task.getByRole("button", { name: /^Finish “/ });
  const entryLink = found.getByRole("region", { name: /^Entries / }).getByRole("link");

  // The caret in the middle of the words, Down goes to the first hit, past the chips.
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(taskLink).toBeFocused();
  // Left and Right move between a Task found's Finish and its link.
  await page.keyboard.press("ArrowLeft");
  await expect(finish).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(taskLink).toBeFocused();
  // Down goes on across the groups, and End and Home to the last and the first.
  await page.keyboard.press("ArrowDown");
  await expect(entryLink).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(entryLink).toBeFocused();
  await page.keyboard.press("Home");
  await expect(taskLink).toBeFocused();
  await page.keyboard.press("End");
  await expect(entryLink).toBeFocused();

  // The hits are one Tab stop: Shift+Tab from the last leaves them, and Tab comes back to it.
  await page.keyboard.press("Shift+Tab");
  await expect(
    found.getByRole("link").or(found.getByRole("button")).and(page.locator(":focus")),
  ).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(entryLink).toBeFocused();

  // Up from the first hit goes back to the field, the caret where it was.
  await page.keyboard.press("ArrowUp");
  await expect(taskLink).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(2);
  expect(await field.evaluate((input: HTMLInputElement) => input.selectionEnd)).toBe(2);
  await expect(field).toHaveValue(tag);

  // Tab from the field still reaches the chips, past its clear button, before the hits, the caret
  // moved to the end of the words first.
  await page.keyboard.press("End");
  await page.keyboard.press("Tab");
  await expect(
    column(page, "Journal").getByRole("button", { name: "Clear the words" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chips.locator(":focus")).toHaveCount(1);

  // Reached by Tab, Up from the first hit brings the caret back where the field last had it, at the
  // end, not where an earlier Down left it.
  const onFirst = () => taskLink.evaluate((link) => link === document.activeElement);
  for (let tabs = 0; tabs < 8 && !(await onFirst()); tabs++) await page.keyboard.press("Tab");
  await expect(taskLink).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(tag.length);
  expect(await field.evaluate((input: HTMLInputElement) => input.selectionEnd)).toBe(tag.length);
});

test("in the search, Down passes from the last hit above Close in meaning to its fold, and over its hits while it is folded", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Arrows to the fold");
  const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
  // The journeys' meaning index says a lantern, a lamp and a torch mean alike (journey-worker.ts).
  await call("record_entry", { words: "Bought a lantern for the shed" });
  await call("record_entry", { words: "The lamp flickers at night" });
  await call("record_entry", { words: "Packed a torch and spare batteries" });
  await page.goto("/");
  await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = column(page, "Journal").getByRole("region", { name: "Found" });
  // Found by meaning shortly after they are saved, not at once: each try asks afresh.
  await expect(async () => {
    await field.fill("");
    await field.fill("lantern");
    await expect(found.getByRole("heading")).toHaveText(["Entries 1", "Close in meaning 2"], {
      timeout: 1000,
    });
  }).toPass();
  const entry = found.getByRole("region", { name: /^Entries / }).getByRole("link");
  const close = found.getByRole("region", { name: /^Close in meaning / });
  const fold = close.getByRole("button", { name: "Show 2 Entries" });

  await page.keyboard.press("ArrowDown");
  await expect(entry).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(fold).toBeFocused();
  // Folded, its hits are passed over: there is nothing after it.
  await page.keyboard.press("ArrowDown");
  await expect(fold).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(entry).toBeFocused();

  // Unfolded, Down goes on from the fold to its first hit.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const unfolded = close.getByRole("button", { name: "Hide 2 Entries" });
  await expect(unfolded).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(close.getByRole("link").first()).toBeFocused();
});

// Up and Down on an Entry's actions step to the Entry before or after (section 8.4).

/**
 * A Context of this journey's own whose Journal shows 50 Entries over two days, under one more
 * page of two older Entries, so Show earlier Entries is there: "Yesterday 1" to "Yesterday 48",
 * then "Today 1" and "Today 2", each Entry's words ending in the journey's tag, which tells
 * "Yesterday 4" from "Yesterday 48". "Today 1" begins with a link. Recorded oldest first, at noon yesterday and two days back in the Context's zone, UTC.
 */
async function twoDaysOfEntries(page: Page, testInfo: TestInfo) {
  const { id } = await contextOfOwn(page, testInfo, "Entry steps");
  const tag = crypto.randomUUID().slice(0, 8);
  const MINUTE = 60 * 1000;
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const at = (hoursBack: number, minutes: number) =>
    new Date(midnight.getTime() - hoursBack * 60 * MINUTE + minutes * MINUTE).toISOString();
  for (let n = 1; n <= 2; n++) {
    await callContextTool(page, id, "record_entry", {
      words: `Older ${n} ${tag}`,
      made_at: at(36, n),
    });
  }
  for (let n = 1; n <= 48; n++) {
    await callContextTool(page, id, "record_entry", {
      words: `Yesterday ${n} ${tag}`,
      made_at: at(12, n),
    });
  }
  await callContextTool(page, id, "record_entry", {
    words: `[the plan](https://plan.example.com/) Today 1 ${tag}`,
  });
  await callContextTool(page, id, "record_entry", { words: `Today 2 ${tag}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entries = journal.getByTestId("entry");
  await expect(entries).toHaveCount(50);
  const shown = (words: string) => entries.filter({ hasText: `${words} ${tag}` });
  return { journal, entries, shown, tag };
}

test("on a desktop Up and Down on an Entry's toolbar step to the Entry before or after at the same button, across days, and do nothing at either end", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's one button has a journey of its own.");
  const { journal, entries, shown, tag } = await twoDaysOfEntries(page, testInfo);
  const toolbar = (words: string) =>
    shown(words).getByRole("toolbar", { name: "Entry actions", exact: true });
  const edit = (words: string) => toolbar(words).getByRole("button", { name: "Edit", exact: true });
  const followUp = (words: string) =>
    toolbar(words).getByRole("button", { name: "Follow up", exact: true });
  const more = (words: string) => toolbar(words).getByRole("button", { name: /^More: / });
  const earlier = journal.getByRole("button", { name: "Show earlier Entries", exact: true });
  await expect(journal.getByRole("heading", { level: 3 })).toHaveText(["Yesterday", "Today"]);

  // Up from the newest's Edit reaches the Entry before it at its Edit, and on across the day's
  // heading; Down on the newest does nothing.
  await edit("Today 2").focus();
  await page.keyboard.press("ArrowDown");
  await expect(edit("Today 2")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(edit("Today 1")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(edit("Yesterday 48")).toBeFocused();

  // From More, Up lands on the previous Entry's More, and Down comes back.
  await page.keyboard.press("End");
  await expect(more("Yesterday 48")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(more("Yesterday 47")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(more("Today 1")).toBeFocused();
  // From a button between, at the same place.
  await page.keyboard.press("ArrowLeft");
  await expect(followUp("Today 1")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(followUp("Today 2")).toBeFocused();

  // Tab from an Entry's toolbar still reaches the links in its words.
  await edit("Today 1").focus();
  await page.keyboard.press("Tab");
  await expect(shown("Today 1").getByRole("link", { name: "the plan" })).toBeFocused();

  // The Entry focused is scrolled into view, the column scrolled away from it first.
  await edit("Yesterday 3").focus();
  await journal.locator(".peer-body").evaluate((body) => {
    body.scrollTop = body.scrollHeight;
  });
  await expect(edit("Yesterday 2")).not.toBeInViewport();
  await page.keyboard.press("ArrowUp");
  await expect(edit("Yesterday 2")).toBeFocused();
  await expect(edit("Yesterday 2")).toBeInViewport();
  // Drawn there, not under the day's sticky caption.
  expect(await drawnOn(edit("Yesterday 2"))).toBe(true);

  // Up on the oldest Entry shown does nothing, and Show earlier Entries is not pressed.
  await page.keyboard.press("ArrowUp");
  await expect(edit("Yesterday 1")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(edit("Yesterday 1")).toBeFocused();
  await expect(earlier).toBeVisible();
  await expect(entries).toHaveCount(50);

  // With an Entry's More menu open, Down moves within the menu.
  await more("Yesterday 5").focus();
  await page.keyboard.press("Enter");
  const items = shown("Yesterday 5").getByRole("menu").getByRole("menuitem");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Escape");

  // An Unsent Entry's toolbar is Edit and More: from its More, Up lands on More, and Down from a
  // button it has none of lands on its More.
  await page.context().setOffline(true);
  await expect(page.getByText(/^No network: recording an Entry/)).toBeVisible();
  const { entry: composer } = composers(page);
  await composer.fill(`Unsent ${tag}`);
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  const unsent = journal.getByTestId("unsent-entry");
  const unsentMore = unsent
    .getByRole("toolbar", { name: "Entry actions", exact: true })
    .getByRole("button", { name: /^More: / });
  await unsentMore.focus();
  await page.keyboard.press("ArrowUp");
  await expect(more("Today 2")).toBeFocused();
  await followUp("Today 2").focus();
  await page.keyboard.press("ArrowDown");
  await expect(unsentMore).toBeFocused();
  // The network back, it is recorded, and the journey ends on the screen settled.
  await page.context().setOffline(false);
  await expect(unsent).toHaveCount(0);
  await expect(shown("Unsent")).toHaveCount(1);
});

test("on a phone with a keyboard, Up and Down on an Entry's one button step to the one button of the Entry before or after", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "A phone's own journey: the desktop's is above.");
  const { shown } = await twoDaysOfEntries(page, testInfo);
  const actions = (words: string) =>
    shown(words).getByRole("button", { name: "Actions for this Entry", exact: true });

  await actions("Today 1").focus();
  await page.keyboard.press("ArrowUp");
  await expect(actions("Yesterday 48")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(actions("Today 2")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(actions("Today 2")).toBeFocused();
});

// Keys on a focused row: `x` finishes a Task, Enter opens it, and `e`, `f` and Delete act on an
// Entry (sections 8.3, 8.4 and 8.11).

test("x on an Attention Task row's open button finishes it once, held, the focus going to Reopen as from its round control, and Shift, Ctrl and a Project's row take no x", async ({
  page,
}, testInfo) => {
  const titles = ["Wash the car", "Fix the gate", "Mow the lawn"];
  await contextWith(page, testInfo, titles, { name: "Garden plan", holds: [] });
  const calls = callsTo(page, ["finish_task", "finish_project"]);
  await page.goto("/");
  const attention = column(page, "Attention");
  const loose = attention.getByRole("region", { name: "Loose", exact: true });
  const rows = loose.getByRole("listitem");
  await expect(rows).toHaveText(titles.map((title) => new RegExp(`^${title}`)));
  const project = attention.getByRole("button", { name: opensPage("Garden plan") });
  const open = loose.getByRole("button", { name: opensPage("Fix the gate") });
  const round = loose.getByRole("checkbox", { name: "Fix the gate", exact: true });
  await expect(round).toHaveAttribute("aria-keyshortcuts", "x");

  // On a Project's row, and with Shift or `Ctrl` held on a Task's, `x` does nothing.
  await project.focus();
  await page.keyboard.press("x");
  await open.focus();
  await page.keyboard.press("Shift+X");
  await page.keyboard.press("Control+x");

  // Held on the open button, it finishes the Task once, and the focus goes to Reopen.
  await accepted(page, "finish_task", async () => {
    await page.keyboard.down("x");
    await page.keyboard.down("x");
    await page.keyboard.down("x");
  });
  const said = attention.getByRole("status").filter({ hasText: "Fix the gate" });
  await expect(said).toHaveText("Finished “Fix the gate”. Reopen");
  await expect(said.getByRole("button", { name: "Reopen" })).toBeFocused();
  await page.keyboard.down("x");
  await page.keyboard.up("x");
  await expect(rows).toHaveText([/^Wash the car/, /^Mow the lawn/]);

  // With Caps Lock on, it is the same `x`, from the round control.
  await accepted(page, "finish_task", async () => {
    await loose.getByRole("checkbox", { name: "Mow the lawn", exact: true }).focus();
    await capsLockOn(page, "X");
  });
  await expect(attention.getByRole("status")).toHaveText("Finished “Mow the lawn”. Reopen");
  await expect(rows).toHaveText([/^Wash the car/]);
  expect(calls).toEqual({ finish_task: 2, finish_project: 0 });
  await expect(project).toBeVisible();
});

test("Enter on an Attention Task row's round control opens its page, held once, and the page shut gives the focus back to the row", async ({
  page,
}, testInfo) => {
  const { attention, opens } = await fiveRows(page, testInfo);
  const third = opens.nth(2);
  const title = await titleOf(third);
  const round = await roundControlOf(attention, third);
  const calls = callsTo(page, ["finish_task"]);
  await round.focus();

  // Its repeats land on the page it opened, whose Back has the focus, and press nothing.
  await page.keyboard.down("Enter");
  const taskPage = page.getByRole("dialog", { name: title });
  const back = taskPage.getByRole("button", { name: "Back to Attention" });
  await expect(back).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await twoFrames(page);
  await expect(taskPage).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(taskPage).toBeHidden();
  await expect(third).toBeFocused();
  await expect(round).not.toBeChecked();
  expect(calls).toEqual({ finish_task: 0 });
});

test("in the search, x on a Task found finishes it and x again reopens it, held once, Enter on its Finish shows its place, and x typed in the field is typed", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const { id } = await contextOfOwn(page, testInfo, "Keys in search");
  const title = `Fix the shed door ${tag}`;
  await callContextTool(page, id, "record_entry", {
    words: `Sorted the shed ${tag}`,
    tasks: [{ title }],
  });
  const calls = callsTo(page, ["finish_task", "reopen_task"]);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  const hit = found.getByRole("region", { name: /^Tasks / });
  const link = hit.getByRole("link", { name: /^Task, / });
  const tick = hit.getByRole("button", { name: /^(Finish|Reopen) “/ });

  // Typed in the field, `x` is typed there.
  await field.fill(tag);
  await expect(link).toBeVisible();
  await page.keyboard.press("x");
  await expect(field).toHaveValue(`${tag}x`);
  await page.keyboard.press("Backspace");
  await expect(field).toHaveValue(tag);
  await expect(tick).toHaveAttribute("aria-keyshortcuts", "x");

  // On its link, `x` with Shift does nothing; alone it finishes the Task, and again reopens it.
  await page.keyboard.press("ArrowDown");
  await expect(link).toBeFocused();
  await page.keyboard.press("Shift+X");
  await accepted(page, "finish_task", () => page.keyboard.press("x"));
  await expect(tick).toHaveAccessibleName(`Reopen “${title}”`);
  await expect(link).toBeFocused();
  await accepted(page, "reopen_task", () => page.keyboard.press("x"));
  await expect(tick).toHaveAccessibleName(`Finish “${title}”`);

  // Held on Finish, it finishes the Task once: its repeats, the answer in, reopen nothing.
  await page.keyboard.press("ArrowLeft");
  await expect(tick).toBeFocused();
  await accepted(page, "finish_task", () => page.keyboard.down("x"));
  await expect(tick).toHaveAccessibleName(`Reopen “${title}”`);
  await page.keyboard.down("x");
  await page.keyboard.down("x");
  await page.keyboard.up("x");

  // Enter on it shows the Task's place in the Journal, as its link does, and reopens nothing.
  await page.keyboard.press("Enter");
  const task = journal
    .getByTestId("entry")
    .filter({ hasText: `Sorted the shed ${tag}` })
    .getByRole("list", { name: "Tasks" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("checkbox", { name: title }) });
  await expect(task).toBeFocused();
  expect(calls).toEqual({ finish_task: 2, reopen_task: 1 });
});

test("on a desktop e on an Entry's toolbar opens its page at its words and f makes it the Follow-up, each held once, and neither works with Ctrl or Shift or in its open menu", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's one button has a journey of its own.");
  const { id } = await contextOfOwn(page, testInfo, "Entry keys");
  const tag = crypto.randomUUID().slice(0, 8);
  await callContextTool(page, id, "record_entry", { words: `Keyed ${tag}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: `Keyed ${tag}` });
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  const edit = toolbar.getByRole("button", { name: "Edit", exact: true });
  const followUp = toolbar.getByRole("button", { name: "Follow up", exact: true });
  const more = toolbar.getByRole("button", { name: /^More: / });
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const followedUp = entry.getByText("Being followed up", { exact: true });
  const { entry: composer } = composers(page);
  await expect(edit).toHaveAttribute("aria-keyshortcuts", "e");
  await expect(followUp).toHaveAttribute("aria-keyshortcuts", "f");

  // With `Ctrl` or Shift held, and in its open More menu, `e` and `f` do nothing.
  await followUp.focus();
  await page.keyboard.press("Control+e");
  await page.keyboard.press("Shift+E");
  await page.keyboard.press("Shift+F");
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = toolbar.getByRole("menu");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await expect(menu.getByRole("menuitem", { name: "Delete", exact: true })).toHaveAttribute(
    "aria-keyshortcuts",
    "Delete Backspace",
  );
  await page.keyboard.press("e");
  await page.keyboard.press("f");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();

  // Held on More, `e` opens the Entry's page at its words, the caret at their end, and its
  // repeats type nothing there.
  await page.keyboard.down("e");
  await page.keyboard.down("e");
  await page.keyboard.down("e");
  await page.keyboard.up("e");
  const words = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
  await expect(words).toBeFocused();
  await expect(words).toHaveValue(`Keyed ${tag}`);
  await expect(words).toHaveJSProperty("selectionStart", `Keyed ${tag}`.length);
  // There, `e` is typed.
  await page.keyboard.press("e");
  await expect(words).toHaveValue(`Keyed ${tag}e`);
  await page.keyboard.press("Backspace");
  await expect(words).toHaveValue(`Keyed ${tag}`);
  await expect(followedUp).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(more).toBeFocused();

  // Held, `f` makes it the Follow-up, the composer given the caret, and its repeats type nothing.
  await page.keyboard.down("f");
  await page.keyboard.down("f");
  await page.keyboard.down("f");
  await page.keyboard.up("f");
  await expect(composer).toBeFocused();
  await expect(followedUp).toBeVisible();
  await expect(composer).toHaveValue("");
  // There, `f` is typed.
  await page.keyboard.press("f");
  await expect(composer).toHaveValue("f");
});

test("Delete or Backspace on an Entry's actions sends it to the Trash with the focus on Restore, and e opens its page, on a desktop's toolbar and a phone's one button", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Entry keys");
  const tag = crypto.randomUUID().slice(0, 8);
  await callContextTool(page, id, "record_entry", { words: `First ${tag}` });
  await callContextTool(page, id, "record_entry", { words: `Second ${tag}` });
  const calls = callsTo(page, ["delete_entry"]);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const shown = (words: string) => journal.getByTestId("entry").filter({ hasText: words });
  // A desktop's toolbar, at its Edit, or a phone's one button.
  const actions = (words: string) =>
    onPhone(testInfo)
      ? shown(words).getByRole("button", { name: "Actions for this Entry", exact: true })
      : shown(words)
          .getByRole("toolbar", { name: "Entry actions", exact: true })
          .getByRole("button", { name: "Edit", exact: true });
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const restore = journal.getByRole("button", { name: "Restore", exact: true });
  await expect(shown(`Second ${tag}`)).toHaveCount(1);

  // `e` opens its page, and Escape brings the focus back to where `e` was pressed.
  await actions(`Second ${tag}`).focus();
  await page.keyboard.press("e");
  await expect(opened.getByRole("textbox", { name: "The Entry's words" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(actions(`Second ${tag}`)).toBeFocused();

  // With Shift or `Ctrl` held, Delete and Backspace do nothing; alone, Delete sends it to the
  // Trash with nothing asked, and Restore, which has the focus, brings it back.
  await page.keyboard.press("Shift+Delete");
  await page.keyboard.press("Control+Backspace");
  await accepted(page, "delete_entry", () => page.keyboard.press("Delete"));
  await expect(shown(`Second ${tag}`)).toHaveCount(0);
  await expect(journal.getByText(`“Second ${tag}” is in the Trash.`)).toBeVisible();
  await expect(restore).toBeFocused();
  await accepted(page, "restore", () => restore.click());
  await expect(shown(`Second ${tag}`)).toHaveCount(1);

  // Held, Backspace sends the other to the Trash once.
  await actions(`First ${tag}`).focus();
  await accepted(page, "delete_entry", async () => {
    await page.keyboard.down("Backspace");
    await page.keyboard.down("Backspace");
    await page.keyboard.down("Backspace");
  });
  await page.keyboard.up("Backspace");
  await expect(shown(`First ${tag}`)).toHaveCount(0);
  await expect(restore).toBeFocused();
  expect(calls).toEqual({ delete_entry: 2 });
});

test("on a Project's page, x on a Task row's open button finishes it, and Enter on another's round control opens its page", async ({
  page,
}, testInfo) => {
  const titles = ["Dig the bed", "Sow the beans"];
  await contextWith(page, testInfo, titles, { name: "Garden plan" });
  await page.goto("/");
  const attention = column(page, "Attention");
  await attention.getByRole("button", { name: opensPage("Garden plan") }).click();
  const projectPage = page.getByRole("dialog", { name: "Garden plan" });
  const tasks = projectPage.getByRole("list", { name: "Tasks in Garden plan" });
  const dig = tasks.getByRole("button", { name: opensPage("Dig the bed") });
  await expect(dig).toBeVisible();

  await dig.focus();
  await accepted(page, "finish_task", () => page.keyboard.press("x"));
  await expect(tasks.getByRole("checkbox", { name: "Dig the bed", exact: true })).toBeChecked();
  // Its row stays on the page, finished, and keeps the focus, as a finish from its round control.
  await expect(dig).toBeFocused();

  await tasks.getByRole("checkbox", { name: "Sow the beans", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Sow the beans" })).toBeVisible();
});

// The Context switcher's list is a menu: the arrows, Home and End move along it, and a letter to
// the next Context whose name starts with it (section 8.1).

/**
 * Contexts of this journey's own, made one after another, so they are listed so, with the screen
 * opened on the one `shown` names.
 */
async function contextsOfOwn(page: Page, names: string[], shown: string) {
  const made: { id: string; name: string }[] = [];
  for (const name of names) {
    made.push(await makeContext(page, { name, time_zone: "UTC", accent: "teal" }));
  }
  const opened = made.find((context) => context.name === shown);
  if (!opened) throw new Error(`${shown} is one of the Contexts made`);
  await lastShown(page, opened.id);
  await page.goto("/");
  await expect(switcherOf(page)).toHaveAccessibleName(`Context: ${shown}`);
}

test("Enter on the Context switcher puts the focus on the current Context, checked, and Down then Enter switches to the next, the focus back on the button", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const names = ["First", "Second", "Third", "Fourth"].map((name) => `${name} ${tag}`);
  const [, second, third] = names as [string, string, string, string];
  await contextsOfOwn(page, names, second);
  const button = switcherOf(page);
  const menu = contextMenu(page);

  await button.focus();
  await page.keyboard.press("Enter");
  const current = menu.getByRole("menuitemradio", { name: second, exact: true });
  await expect(current).toBeFocused();
  await expect(current).toHaveAttribute("aria-checked", "true");
  await expect(menu.getByRole("menuitemradio", { checked: true })).toHaveCount(1);
  await expect(button).toHaveAttribute("aria-haspopup", "menu");

  // Down goes to each listed after it in turn, to this journey's own next: another journey's,
  // made meanwhile, may come between them, and is not switched to, as it may be deleted by then.
  const listed = await menu.getByRole("menuitemradio").allTextContents();
  const after = listed.slice(listed.indexOf(second) + 1, listed.indexOf(third) + 1);
  expect(after.at(-1), `${third} is listed after ${second}`).toBe(third);
  for (const next of after) {
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitemradio", { name: next, exact: true })).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(button).toHaveAccessibleName(`Context: ${third}`);
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("in the Context list Home and End reach the first and last Context, Down on the last the first and Up on the first the last, and Space, Down or a press on the button open it on the current one", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const names = ["Home", "Between", "End"].map((name) => `${name} ${tag}`);
  const shown = names[1] as string;
  await contextsOfOwn(page, names, shown);
  const button = switcherOf(page);
  const menu = contextMenu(page);
  const choices = menu.getByRole("menuitemradio");
  const current = menu.getByRole("menuitemradio", { name: shown, exact: true });

  await button.focus();
  await page.keyboard.press("Space");
  await expect(current).toBeFocused();
  await page.keyboard.press("End");
  await expect(choices.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(choices.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(choices.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(choices.first()).toBeFocused();

  // Down on the button opens it too, but not with Shift held, and so does a press.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowDown");
  await expect(current).toBeFocused();
  await page.keyboard.press("Escape");
  await button.click();
  await expect(current).toBeFocused();
});

test("a letter in the Context list moves to the next Context whose name starts with it, cycling through those that do", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const letters = `Letters ${tag}`;
  const work = `Work ${tag}`;
  const writing = `Writing ${tag}`;
  await contextsOfOwn(page, [letters, work, writing], letters);
  const menu = contextMenu(page);
  const choices = menu.getByRole("menuitemradio");
  const choice = (name: string) => menu.getByRole("menuitemradio", { name, exact: true });

  /**
   * The Context listed after `from` whose name starts with "w", past the last to the first, read
   * from the list as it is: other journeys' Contexts, made meanwhile, may come between this one's.
   */
  async function nextW(from: string) {
    const listed = await choices.allTextContents();
    const at = listed.indexOf(from);
    const next = [...listed.slice(at + 1), ...listed.slice(0, at + 1)].find((name) =>
      /^w/i.test(name),
    );
    if (at === -1 || next === undefined) throw new Error(`${from} is listed, and a "w" Context`);
    return next;
  }

  /** Press `key` until `to` has the focus, each press on the next Context it starts. */
  async function pressTo(key: string, from: string, to: string) {
    let at = from;
    do {
      const next = await nextW(at);
      await page.keyboard.press(key);
      await expect(choice(next)).toBeFocused();
      at = next;
    } while (at !== to);
  }

  await switcherOf(page).click();
  await expect(choice(letters)).toBeFocused();
  await pressTo("w", letters, work);
  // With Shift held, the letter is the same.
  await pressTo("Shift+W", work, writing);
  // Round every Context it starts, past the last of them to the first, back to where it was.
  await pressTo("w", writing, writing);
});

test("Escape from the Context list closes it, the focus back on its button, and Settings, open, stays open", async ({
  page,
}) => {
  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  const button = switcherOf(page);
  const menu = contextMenu(page);

  await button.click();
  await expect(menu.getByRole("menuitemradio", { checked: true })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(trash).toBeVisible();
});
