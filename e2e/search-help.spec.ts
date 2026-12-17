import type { Route, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  holdAnswers,
  holdCall,
  onPhone,
  openJournal,
  opensPage,
  pickTime,
  test,
} from "./fixtures.ts";

// Search says what to do, and gets out of the way when asked (section 8.4): the clear button clears
// the words alone, Escape or opening a hit ends the search, `/` reaches the field, the empty field
// says what search covers, Nothing found offers to lift each chip in the way, and offline the field
// and chips say why they cannot be used.

const DAY = 24 * 60 * 60 * 1000;

/** The words this run records, its own since other runs share the screen. */
function tagOf(testInfo: TestInfo): string {
  return `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
}

/**
 * The Journal opened on a Context of the journey's own, and its search's controls, the search
 * entered unless the journey enters it itself.
 */
async function openSearch(
  page: import("@playwright/test").Page,
  testInfo: TestInfo,
  { entered = true } = {},
) {
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const field = entered
    ? await enterSearch(page)
    : journal.getByRole("searchbox", {
        name: "Search this Context",
        exact: true,
        includeHidden: true,
      });
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  const found = journal.getByRole("region", { name: "Found" });
  const excerpts = found.getByTestId("search-excerpt");
  return { journal, composer, field, chips, found, excerpts };
}

test("the clear button clears the words and keeps the chips, Escape ends the search, chips and all, and opening a hit suspends it", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Ending");
  await callContextTool(page, context.id, "record_entry", { words: `Just now ${tag}` });
  await callContextTool(page, context.id, "record_entry", {
    words: `Long ago ${tag}`,
    made_at: new Date(Date.now() - 20 * DAY).toISOString(),
  });
  const { journal, composer, field, chips, found, excerpts } = await openSearch(page, testInfo);
  const clear = journal.getByRole("button", { name: "Clear the words" });
  // On a phone the search is a screen of its own, with a back arrow, until it ends.
  const back = journal.getByRole("button", { name: "Back to the Journal" });
  const screenOwn = (count: number) => expect(back).toHaveCount(onPhone(testInfo) ? count : 0);
  // With no words, there is nothing to clear.
  await expect(clear).toHaveCount(0);

  await pickTime(page, "Last 7 days");
  await field.fill(tag);
  await expect(excerpts).toHaveText([`Just now ${tag}`]);

  // The clear button clears the words alone: the chip stays, and the time chip alone lists
  // everything from its days.
  await clear.click();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(clear).toHaveCount(0);
  const setChip = chips.getByRole("button", { name: "Time: Last 7 days, remove" });
  await expect(setChip).toBeVisible();
  await expect(found.getByRole("status")).toHaveText(
    "Everything from the last 7 days, newest first",
  );
  await expect(excerpts).toHaveText([`Just now ${tag}`]);
  await screenOwn(1);
  // Other words, the same narrowing.
  await field.fill(`now ${tag}`);
  await expect(excerpts).toHaveText([`Just now ${tag}`]);

  // Escape ends the search, the words and the chips both, and the chips fold away with it.
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await expect(setChip).toHaveCount(0);
  await expect(chips).toBeHidden();
  await expect(found).toHaveCount(0);
  await expect(journal.getByRole("list", { name: "Today", exact: true })).toBeVisible();
  await screenOwn(0);

  // Pressed on a chip set, with no words, it ends the search too, and the focus the chip held goes
  // to the field, or on a phone to the button that opens the search.
  await pickTime(page, "Last 7 days");
  await expect(setChip).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(chips).toBeHidden();
  await expect(
    onPhone(testInfo)
      ? journal.getByRole("button", { name: "Open the search", exact: true })
      : field,
  ).toBeFocused();

  // A click on words that take no focus, as the count, leaves the focus on the page, outside the
  // search: while it asks, Escape there ends it all the same, the focus where Escape from a chip
  // leaves it.
  await pickTime(page, "Last 7 days");
  await field.fill(tag);
  await expect(excerpts).toHaveText([`Just now ${tag}`]);
  await found.getByRole("status").click();
  await expect(field).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(found).toHaveCount(0);
  await expect(chips).toBeHidden();
  await expect(
    onPhone(testInfo)
      ? journal.getByRole("button", { name: "Open the search", exact: true })
      : field,
  ).toBeFocused();

  // A field outside the search keeps its Escape, as the composer does beside it on a desktop: it
  // spends it leaving its words for its box, where a second Escape does nothing (section 8.2).
  if (!onPhone(testInfo)) {
    await pickTime(page, "Last 7 days");
    await expect(excerpts).toHaveText([`Just now ${tag}`]);
    await composer.focus();
    await page.keyboard.press("Escape");
    const box = composer.locator("xpath=ancestor::form");
    await expect(box).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(box).toBeFocused();
    await expect(excerpts).toHaveText([`Just now ${tag}`]);
    await field.press("Escape");
    await expect(found).toHaveCount(0);
  }

  // Opening a hit suspends the search, its chips folded away with it, and Back brings it back,
  // the chip still set, until Escape ends it.
  await pickTime(page, "Last 7 days");
  await field.fill(tag);
  await screenOwn(1);
  await found.getByRole("link", { name: new RegExp(`Just now ${tag}`) }).click();
  await screenOwn(0);
  await expect(chips).toBeHidden();
  await expect(journal.getByTestId("entry").filter({ hasText: `Just now ${tag}` })).toBeFocused();
  await page.goBack();
  await expect(field).toHaveValue(tag);
  await expect(setChip).toBeVisible();
  await screenOwn(1);
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  await expect(setChip).toHaveCount(0);
  await screenOwn(0);
});

test("the focused empty field says what search covers, and on a desktop / puts the cursor in it but stays a / in the composer", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Slash");
  const { journal, composer, field } = await openSearch(page, testInfo, { entered: false });
  const covers = `Searches the Entries, Tasks, Projects and Persons of ${context.name}, by their words and by what they mean.`;
  const line = journal.getByText(covers);
  await expect(line).toBeHidden();

  await enterSearch(page);
  await expect(line).toBeVisible();
  await expect(field).toHaveAccessibleDescription(covers);
  // Once it holds words, it says it no more.
  await field.fill("a");
  await expect(line).toBeHidden();
  await field.fill("");
  await expect(line).toBeVisible();
  await field.blur();
  await expect(line).toBeHidden();

  if (onPhone(testInfo)) return;
  // `/` from anywhere but a field puts the cursor in the search field, and types nothing there.
  // Its keycap shows only while the field does not have the focus.
  await journal.getByRole("heading", { name: "Journal" }).click();
  const keycap = field.locator("..").locator(".search-key");
  await expect(keycap).toBeVisible();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(line).toBeVisible();
  await expect(keycap).toBeHidden();

  // In the composer, it stays a `/`.
  await composer.fill("either");
  await page.keyboard.press("/");
  await page.keyboard.type("or");
  await expect(composer).toHaveValue("either/or");
  await expect(composer).toBeFocused();

  // In the search field, it stays a `/` too.
  await field.fill("either");
  await page.keyboard.press("/");
  await expect(field).toHaveValue("either/");
});

test("Nothing found names the words and offers to lift each chip set, which reads the list again", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Nothing");
  await callContextTool(page, context.id, "record_entry", {
    words: `Long ago ${tag}`,
    made_at: new Date(Date.now() - 20 * DAY).toISOString(),
  });
  const { journal, field, chips, found, excerpts } = await openSearch(page, testInfo);
  const status = found.getByRole("status");

  // The time chip alone, nothing made in its days: lifting it shows the Journal's Entries again, and
  // on a phone keeps the search's screen, as the field takes the cursor.
  await pickTime(page, "Today");
  await expect(status).toContainText("Nothing found");
  await expect(status).toContainText("Nothing before today is searched.");
  await expect(found.getByRole("button")).toHaveText(["Search any time"]);
  // The offer follows the status, outside it, so its word is not read into the status's sentence,
  // and it is a quiet button, a touch target on a phone.
  await expect(status.getByRole("button")).toHaveCount(0);
  const anyTime = found.getByRole("button", { name: "Search any time" });
  await expect(anyTime).toHaveCSS("text-decoration-line", "underline");
  await expect(anyTime).toHaveCSS("font-weight", "600");
  if (onPhone(testInfo)) {
    expect((await anyTime.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  // Drawn after what it lifts.
  const [keptBox, offerBox] = [
    await status.getByText("Nothing before today is searched.").boundingBox(),
    await anyTime.boundingBox(),
  ];
  if (!keptBox || !offerBox) throw new Error("Both are shown");
  expect(offerBox.y).toBeGreaterThan(keptBox.y);
  expect(offerBox.x).toBe(keptBox.x);
  await found.getByRole("button", { name: "Search any time" }).click();
  await expect(chips.getByRole("button", { name: "Any time" })).toBeVisible();
  await expect(found).toHaveCount(0);
  // The Journal's one day, that of the Entry long ago.
  await expect(journal.locator(".entry-list")).toBeVisible({
    visible: !onPhone(testInfo),
  });
  await expect(field).toBeFocused();

  await field.fill(tag);
  await expect(excerpts).toHaveText([`Long ago ${tag}`]);
  await expect(status).toHaveText("Found 1");

  // With no chip set, there is nothing to lift: Nothing found only names the words.
  await field.fill(`nowhere${tag}`);
  await expect(status).toHaveText(`Nothing found for “nowhere${tag}”`);
  await expect(found.getByRole("button")).toHaveCount(0);

  await field.fill(tag);
  await pickTime(page, "Last 7 days");
  await expect(status).toContainText(`Nothing found for “${tag}”`);
  await expect(status).toContainText("Nothing older than 7 days is searched.");
  const offer = found.getByRole("button", { name: "Search any time" });
  await offer.click();
  await expect(chips.getByRole("button", { name: "Any time" })).toBeVisible();
  await expect(excerpts).toHaveText([`Long ago ${tag}`]);
  await expect(field).toBeFocused();

  await pickTime(page, "Today");
  await expect(found.getByRole("button", { name: "Search any time" })).toBeVisible();
  await expect(status).toContainText("Nothing before today is searched.");

  // Each chip set has its own offer, in the chips' order, and lifting one keeps the others.
  // Named apart from the words searched, or lifting its chip would find the Project itself.
  const shed = "Shed";
  await callContextTool(page, context.id, "create_project", { name: shed });
  const toShed = async () => {
    await chips.getByRole("button", { name: "Project", exact: true }).click();
    const picker = journal.getByRole("dialog", { name: "Project" });
    await picker.getByRole("combobox", { name: "Find a Project" }).fill(shed);
    await expect(picker.getByRole("option")).toHaveText([shed]);
    await page.keyboard.press("Enter");
    await expect(chips.getByRole("button", { name: `Project: ${shed}, remove` })).toBeVisible();
  };
  await toShed();
  const offers = found.getByRole("button");
  await expect(offers).toHaveText(["Search any time", "Search every Project"]);
  await expect(status).toContainText(`Only what is in ${shed} is searched.`);
  await found.getByRole("button", { name: "Search every Project" }).click();
  await expect(chips.getByRole("button", { name: "Project", exact: true })).toBeVisible();
  await expect(chips.getByRole("button", { name: "Time: Today, remove" })).toBeVisible();
  await expect(status).toContainText("Nothing before today is searched.");
  await expect(status).not.toContainText("Only what is in");
  await expect(offers).toHaveText(["Search any time"]);
  await expect(field).toBeFocused();

  // Left showing both offers, so the accessibility check sees them.
  await toShed();
  await expect(offers).toHaveText(["Search any time", "Search every Project"]);
});

test("search says Searching… while its first answer is out, and dims what it shows while a newer one is", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Searching");
  await callContextTool(page, context.id, "record_entry", { words: `Lantern wick ${tag}` });
  const { field, found, excerpts } = await openSearch(page, testInfo);
  const status = found.getByRole("status");

  const held = await holdAnswers(page, "search");
  await field.fill(tag);
  await held.sent({ words: tag });
  await expect(status).toHaveText("Searching…");
  await expect(status.getByText("Searching…")).toHaveCSS("color", await field.evaluate(mutedOf));
  await held.release();
  await expect(status).toHaveText("Found 1");
  await expect(excerpts).toHaveText([`Lantern wick ${tag}`]);

  // Newer words out, what is shown is for the words before: dimmed, and busy, until the answer.
  const shown = found.locator(".search-shown");
  await field.fill(`wick ${tag}`);
  await held.sent({ words: `wick ${tag}` });
  await expect(shown).toHaveAttribute("aria-busy", "true");
  const excerpt = shown.getByTestId("search-excerpt").first();
  const muted = await field.evaluate(mutedOf);
  await expect(excerpt).toHaveCSS("color", muted);
  await held.release();
  await expect(shown).toHaveAttribute("aria-busy", "false");
  await expect(excerpt).not.toHaveCSS("color", muted);
  await expect(status).toHaveText("Found 1");

  // Left with newer words out past the wait, so the accessibility check sees both states.
  await field.fill(`lantern ${tag}`);
  await held.sent({ words: `lantern ${tag}` });
  await expect(status).toHaveText("Searching…");
  await expect(shown).toHaveAttribute("aria-busy", "true");
});

/** The muted colour, as the field's placeholder takes it. */
function mutedOf(field: Element): string {
  return getComputedStyle(field, "::placeholder").color;
}

test("offline, the search field and its chips are shown but cannot be used, and say the search needs the network", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Offline");
  const { journal, field, chips } = await openSearch(page, testInfo);
  const needs = journal.getByText("Search needs the network.");
  await expect(field).toBeEnabled();
  await expect(needs).toHaveCount(0);

  await page.context().setOffline(true);
  await expect(field).toBeDisabled();
  await expect(chips.getByRole("button", { name: "Any time" })).toBeDisabled();
  await expect(needs).toBeVisible();
  await expect(field).toHaveAccessibleDescription("Search needs the network.");

  await page.context().setOffline(false);
  await expect(field).toBeEnabled();
  await expect(chips.getByRole("button", { name: "Any time" })).toBeEnabled();
  await expect(needs).toHaveCount(0);
  await field.fill("anything");
  await expect(journal.getByRole("region", { name: "Found" }).getByRole("status")).toBeVisible();

  // Left offline, so the accessibility check sees the field and chips disabled.
  await page.context().setOffline(true);
  await expect(needs).toBeVisible();
});

test("offline on a desktop, the field's clear button and the chips cannot be used, and Escape from the page the focus fell to ends the search", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's back arrow ends the search offline too.");
  const tag = tagOf(testInfo);
  await contextOfOwn(page, testInfo, "Offline way out");
  const { journal, field, chips, found } = await openSearch(page, testInfo);
  await pickTime(page, "Today");
  await field.fill(tag);
  await expect(found.getByRole("status")).toHaveText(/^Nothing found/);

  // The field turned off as the network goes, the focus it held falls to the page.
  await page.context().setOffline(true);
  await expect(field).toBeDisabled();
  await expect(journal.getByRole("button", { name: "Clear the words" })).toBeDisabled();
  await expect(chips.getByRole("button", { name: "Time: Today, remove" })).toBeDisabled();
  // The browser moves the focus off a field turned off only at its next frame, which load delays.
  await expect
    .poll(() => page.evaluate(() => document.activeElement === document.body), {
      message: "whether the focus fell to the page",
    })
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(found).toHaveCount(0);
  await expect(chips).toBeHidden();
  await expect(field).toHaveValue("");
  await expect(journal.getByText("Search needs the network.")).toBeVisible();
});

test("on a desktop, while the search asks something, the field shows an Esc key where its `/` key sits, and its name says Escape ends it", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone draws no key: its back arrow shows the way out.");
  const tag = tagOf(testInfo);
  await contextOfOwn(page, testInfo, "Esc key");
  const { journal, field } = await openSearch(page, testInfo);
  const slash = field.locator("..").locator(".search-key");
  const escKey = field.locator("..").locator(".search-escape-key");
  const heading = journal.getByRole("heading", { name: "Journal" });

  // Asking nothing, there is no way out of the search to show: focused, no key, though its name
  // says Escape, which leaves the field for the search's box (section 8.4); at rest, the `/` alone.
  await expect(escKey).toBeHidden();
  await expect(field).toHaveAttribute("aria-keyshortcuts", "/ Escape");
  await heading.click();
  await expect(slash).toBeVisible();
  await expect(escKey).toBeHidden();
  const slashBox = await slash.boundingBox();
  const drawn = (element: Element) => {
    const style = getComputedStyle(element);
    return [
      style.borderTopColor,
      style.borderTopWidth,
      style.borderTopLeftRadius,
      style.backgroundColor,
      style.color,
      style.font,
    ].join(" ");
  };
  const slashDrawn = await slash.evaluate(drawn);

  // Holding words, it shows Esc after the clear button, focused or not, and only the field's name
  // says it to a screen reader.
  await field.fill(tag);
  await expect(escKey).toBeVisible();
  await expect(escKey).toHaveText("Esc");
  await expect(escKey).toHaveAttribute("aria-hidden", "true");
  await expect(field).toHaveAttribute("aria-keyshortcuts", "/ Escape");
  const clearBox = await journal.getByRole("button", { name: "Clear the words" }).boundingBox();
  const escBox = await escKey.boundingBox();
  if (!slashBox || !clearBox || !escBox) throw new Error("Each is shown");
  expect(escBox.x).toBeGreaterThanOrEqual(clearBox.x + clearBox.width);
  // Drawn as the `/` key is, and where it sits.
  expect(Math.abs(escBox.x + escBox.width - (slashBox.x + slashBox.width))).toBeLessThan(1);
  expect(await escKey.evaluate(drawn)).toBe(slashDrawn);
  await heading.click();
  await expect(escKey).toBeVisible();

  // A chip alone, with no words, asks too: Esc where the `/` sits, at rest and focused, so the way
  // back to the Journal shows without lifting each chip.
  await field.fill("");
  await pickTime(page, "Today");
  await expect(field).not.toBeFocused();
  await expect(escKey).toBeVisible();
  await expect(slash).toBeHidden();
  const restingBox = await escKey.boundingBox();
  if (!restingBox) throw new Error("The Esc key is shown");
  expect(Math.abs(restingBox.x + restingBox.width - (slashBox.x + slashBox.width))).toBeLessThan(1);
  await field.focus();
  await expect(escKey).toBeVisible();
  await expect(slash).toBeHidden();
  await expect(field).toHaveAttribute("aria-keyshortcuts", "/ Escape");

  // Escape ends it, and with nothing asked the Esc key goes, the next Escape still named, to leave
  // the field.
  await page.keyboard.press("Escape");
  await expect(escKey).toBeHidden();
  await expect(field).toHaveAttribute("aria-keyshortcuts", "/ Escape");
});

test("with words, the count names each chip set as the count with no words does, in the chips' order", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Count");
  const shed = (await callContextTool(page, context.id, "create_project", { name: "Garden shed" }))
    .record;
  await callContextTool(page, context.id, "record_entry", {
    words: `New roof ${tag}`,
    links: [{ to: { kind: "project", id: shed.id } }],
  });
  const { journal, field, chips, found } = await openSearch(page, testInfo);
  const status = found.getByRole("status");
  await field.fill(tag);
  await expect(status).toHaveText("Found 1");

  // Set before the time chip or after it, the Project is named after the time, as the row has them.
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  await journal
    .getByRole("dialog", { name: "Project" })
    .getByRole("option", { name: "Garden shed" })
    .click();
  await expect(status).toHaveText("Found 1 in Garden shed");
  await pickTime(page, "Last 30 days");
  await expect(status).toHaveText("Found 1 from the last 30 days in Garden shed");

  // Lifted, a chip is no longer named.
  await chips.getByRole("button", { name: "Project: Garden shed, remove" }).click();
  await expect(status).toHaveText("Found 1 from the last 30 days");
});

test("Nothing found names a long query in two lines at most, cut, while the field and a screen reader keep it whole", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  await contextOfOwn(page, testInfo, "Long query");
  const { found, field } = await openSearch(page, testInfo);
  // A pasted query of 515 characters, in words nothing in a Context of its own holds.
  const words = `nowhere${tag} `.repeat(40).slice(0, 515).trim();
  await field.fill(words);
  const status = found.getByRole("status");
  // The status, which a screen reader hears, holds every word.
  await expect(status).toHaveText(`Nothing found for “${words}”`);
  await expect(field).toHaveValue(words);

  const title = status.locator(".search-nothing-title");
  const { height, line, cut } = await title.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    line: Number.parseFloat(getComputedStyle(element).lineHeight),
    cut: element.scrollHeight > element.clientHeight,
  }));
  expect(height).toBeGreaterThan(line);
  expect(height).toBeLessThanOrEqual(2 * line + 0.5);
  expect(cut).toBe(true);
});

test("a search the network drops leaves the list before it dimmed and uncounted, and asks again once the network is back", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Dropped");
  await callContextTool(page, context.id, "record_entry", { words: `Lantern wick ${tag}` });
  await callContextTool(page, context.id, "record_entry", { words: `Lantern oil ${tag}` });
  const { found, field, excerpts } = await openSearch(page, testInfo);
  const status = found.getByRole("status");
  const shown = found.locator(".search-shown");
  const problem = found.getByRole("alert");
  await field.fill(tag);
  await expect(status).toHaveText("Found 2");

  // Newer words typed, the network drops before their answer comes.
  const address = /\/tools\/search$/;
  const out: Route[] = [];
  await page.route(address, (route) => {
    out.push(route);
  });
  await field.fill(`wick ${tag}`);
  await expect.poll(() => out.length).toBeGreaterThan(0);
  await page.context().setOffline(true);
  for (const route of out.splice(0)) await route.abort("internetdisconnected");
  await page.unroute(address);

  // What is shown is for the words before, and says so: dimmed and busy, its count not claimed for
  // the words in the field.
  await expect(problem).toHaveText("Search needs the network.");
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(excerpts).toHaveCount(2);
  await expect(status).not.toContainText("Found");

  // Back, the search asks again by itself, and the red line goes with its answer.
  await page.context().setOffline(false);
  await expect(status).toHaveText("Found 1");
  await expect(excerpts).toHaveText([`Lantern wick ${tag}`]);
  await expect(shown).toHaveAttribute("aria-busy", "false");
  await expect(problem).toHaveCount(0);
  await expect(field).toHaveValue(`wick ${tag}`);
});

test("a newer search the network drops is left dimmed and uncounted under its red line, offering no more of the list before", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Dropped paged");
  // Fifty-one Tasks, one more than a page's fifty, so the list before offers more.
  await callContextTool(page, context.id, "record_entry", {
    words: `Chores ${tag}`,
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });
  const { found, field } = await openSearch(page, testInfo);
  const status = found.getByRole("status");
  const shown = found.locator(".search-shown");
  const more = found.getByRole("button", { name: "Show more found" });
  await field.fill(tag);
  await expect(status).toHaveText("Found more than 50");
  await expect(more).toBeVisible();

  // Newer words typed, the network drops before their answer comes.
  const address = /\/tools\/search$/;
  const out: Route[] = [];
  await page.route(address, (route) => {
    out.push(route);
  });
  await field.fill(`Chore 1 ${tag}`);
  await expect.poll(() => out.length).toBeGreaterThan(0);
  await page.context().setOffline(true);
  for (const route of out.splice(0)) await route.abort("internetdisconnected");
  await page.unroute(address);

  // Left so, so the accessibility check sees it: the list before dimmed and busy, no count claimed
  // for the words in the field, the red line saying why, and no page of the list before offered,
  // which would be asked with the newer words.
  await expect(found.getByRole("alert")).toHaveText("Search needs the network.");
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(found.getByTestId("search-hit")).toHaveCount(50);
  await expect(status).toHaveText("");
  await expect(more).toHaveCount(0);
});

test("in between, Escape in Attention puts Attention away and leaves the search as it was, and a Task's page there sending keeps its Escape", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The width in between is set on the desktop's Device.");
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Under Attention");
  const title = `Call the plumber ${tag}`;
  await callContextTool(page, context.id, "record_entry", {
    words: `Errands ${tag}`,
    tasks: [{ title }],
  });
  // In between, Attention is a layer over the Journal, opened from the top bar.
  await page.setViewportSize({ width: 1000, height: 800 });
  const { field, chips, found } = await openSearch(page, testInfo);
  await pickTime(page, "Today");
  await field.fill(`Errands ${tag}`);
  const chip = chips.getByRole("button", { name: "Time: Today, remove" });
  await expect(found.getByRole("status")).toHaveText(/^Found /);
  /** The search as it was left: its words, its chip and what it found. */
  const kept = async () => {
    await expect(field).toHaveValue(`Errands ${tag}`);
    await expect(chip).toBeVisible();
    await expect(found.getByRole("status")).toHaveText(/^Found /);
  };

  const button = page.getByRole("banner").getByRole("button", { name: /^Attention/ });
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
  await kept();

  // While a write from a Task's page there is out, the page stays and so does Attention, and the
  // search with them.
  await button.click();
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const taskPage = attention.getByRole("dialog", { name: title });
  const dropping = await holdCall(page, /\/tools\/drop_task$/);
  await taskPage.getByRole("button", { name: /^Drop/ }).click();
  await dropping.asked();
  await page.keyboard.press("Escape");
  await expect(taskPage).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  dropping.letGo();
  await expect(taskPage).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await kept();
});
