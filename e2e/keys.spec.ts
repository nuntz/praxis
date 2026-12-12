import type { Locator, Page } from "@playwright/test";
import { callContextTool, contextOfOwn, expect, onPhone, opensPage, test } from "./fixtures.ts";

// The main screen's ways past what stands before the composers: skip links as its first Tab stops,
// and outside a field, `r`, `m` and `a` (section 8.11).

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/** The two composers' fields, which come with the Context's time zone. */
function composers(page: Page) {
  return {
    entry: column(page, "Journal").getByRole("textbox", { name: /^Record an Entry in / }),
    message: column(page, "Conversation").getByRole("textbox", { name: /^Message the Agent in / }),
  };
}

/**
 * The skip link to the Conversation's composer, second in Tab order. It comes only with that
 * composer, on that composer's own reads, so the Journal's composer shown says nothing of it:
 * Tabs counted past it wait for it, or they land a link further on.
 */
const toConversation = (page: Page) =>
  page.getByRole("link", { name: "Skip to the Conversation's composer" });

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

  // The next two links follow it, and the last focuses Attention's heading.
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
  await expect(column(page, "Attention").getByRole("heading", { name: "Attention" })).toBeFocused();

  // The journey ends on a skip link shown, at the top left, for the accessibility check.
  await page.reload();
  await expect(entry).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  const box = await skip.boundingBox();
  if (!box) throw new Error("the skip link is shown");
  expect(box.x).toBeLessThan(20);
  expect(box.y).toBeLessThan(20);
});

test("on a desktop r and m give their composer the caret from the page, and in a field each is typed, not taken", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's keys switch tabs first, in a journey of their own.");
  await page.goto("/");
  const { entry, message } = composers(page);
  await expect(entry).toBeVisible();
  await expect(message).toBeVisible();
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

  // `a` focuses Attention's heading, which declares it.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("a");
  const heading = column(page, "Attention").getByRole("heading", { name: "Attention" });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAttribute("aria-keyshortcuts", "a");
});

test("in between, the third skip link and a open Attention, whose button names a in its tooltip", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The in-between width is set on the desktop's Device.");
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/");
  const { entry } = composers(page);
  await expect(entry).toBeVisible();
  const open = page.getByRole("banner").getByRole("button", { name: /^Attention/ });
  await expect(open).toHaveAttribute("title", "Attention (a)");
  await expect(open).toHaveAttribute("aria-keyshortcuts", "a");
  const heading = column(page, "Attention").getByRole("heading", { name: "Attention" });

  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("a");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(heading).toBeFocused();

  // Open, `/` is not taken, since the search field is under the layer.
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Search this Context" })).not.toBeFocused();
  await expect(heading).toBeFocused();

  // `r` closes the layer and gives the Journal's composer the caret.
  await page.keyboard.press("r");
  await expect(column(page, "Attention")).toBeHidden();
  await expect(entry).toBeFocused();

  // The third skip link reads Open Attention, and opens it.
  await page.reload();
  await expect(entry).toBeVisible();
  await expect(toConversation(page)).toBeAttached();
  for (let presses = 0; presses < 3; presses++) await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Open Attention" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(heading).toBeFocused();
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

  // With a Task's page open over Attention, `a` gives the focus to the page, not to the heading
  // it covers.
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const back = attention
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Back to Attention" });
  await expect(back).toBeVisible();
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("a");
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
  // Caps Lock cannot be turned on in the browser the journeys drive: a key pressed with it on is
  // sent as the browser sends it, an upper-case letter with no Shift.
  // Shift held with Caps Lock on sends the lower-case letter.
  const withCapsLock = (key: string, shiftKey = false) =>
    page.evaluate(
      ({ key, shiftKey }) => {
        const init = { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true };
        const event = new KeyboardEvent("keydown", { ...init, shiftKey, modifierCapsLock: true });
        (document.activeElement ?? document.body).dispatchEvent(event);
      },
      { key, shiftKey },
    );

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
  await expect(column(page, "Attention").getByRole("heading", { name: "Attention" })).toBeFocused();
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

  // In the Context list too.
  await page
    .getByRole("banner")
    .getByRole("button", { name: /^Context: / })
    .click();
  const context = page
    .getByRole("banner")
    .getByRole("list", { name: "Contexts" })
    .getByRole("button")
    .first();
  await context.focus();
  for (const key of ["r", "a", "/"]) {
    await page.keyboard.press(key);
    await expect(context).toBeFocused();
  }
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
  await expect(message).toBeVisible();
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

test("after Escape from a composer, a reaches Attention and / the search, on a desktop and in between, and an empty composer folds once the focus leaves its box", async ({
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
  const heading = column(page, "Attention").getByRole("heading", { name: "Attention" });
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

  // In between, `a` opens Attention from the box, and `/` reaches the search once it is shut.
  await page.setViewportSize({ width: 1024, height: 800 });
  const open = page.getByRole("banner").getByRole("button", { name: /^Attention/ });
  await expect(open).toBeVisible();
  // From the page: what comes before the composer can be a field, as the search's.
  await column(page, "Journal").getByRole("heading", { name: "Journal" }).click();
  await page.keyboard.press("r");
  await expect(entry).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toBeFocused();
  await page.keyboard.press("a");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(heading).toBeFocused();
  await page.keyboard.press("r");
  await expect(column(page, "Attention")).toBeHidden();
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
