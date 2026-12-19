import type { Locator, Page } from "@playwright/test";
import {
  callContextTool,
  callDeploymentTool,
  closeSettings,
  expect,
  lastShown,
  madeOnScreen,
  makeContext,
  onPhone,
  openJournal,
  openSettings,
  sharedContext,
  showSection,
  switchTo,
  test,
} from "./fixtures.ts";
import { fakeKeyboard } from "./keyboard-fake.ts";

// The person defines several Contexts and switches between them in the top bar. Each is its own,
// and nothing is shown from two at once (sections 3.1 and 8.1, ADR 0003).

/** Rust and Moss, solid, in light: the accents the two Contexts here are made in. */
const RUST = "rgb(168, 72, 12)";
const MOSS = "rgb(76, 106, 20)";
/** What sits inside a panel, in light: a menu's item hovered, focused or current. */
const INSET = "rgb(244, 245, 248)";

const switcher = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: /^Context: / });

test("the person switches Context in the top bar, and sees and records only in the one switched to", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const work = await makeContext(page, { name: `Work ${tag}`, time_zone: "UTC", accent: "rust" });
  const home = await makeContext(page, { name: `Home ${tag}`, time_zone: "UTC", accent: "moss" });
  await callContextTool(page, work.id, "record_entry", { words: `Quarterly plan ${tag}` });
  await lastShown(page, work.id);

  await page.goto("/");
  await expect(switcher(page)).toHaveAccessibleName(`Context: ${work.name}`);
  await expect(switcher(page)).toHaveCSS("background-color", RUST);
  let { journal, composer } = await openJournal(page, testInfo);
  await expect(journal.getByText(`Quarterly plan ${tag}`)).toBeVisible();

  await switchTo(page, home.name);

  await expect(switcher(page)).toHaveCSS("background-color", MOSS);
  ({ journal, composer } = await openJournal(page, testInfo));
  await expect(composer).toHaveAccessibleName(`Record an Entry in ${home.name}`);
  await expect(journal.getByTestId("composer")).toHaveCSS("border-top-color", MOSS);
  await expect(journal.getByText(`Quarterly plan ${tag}`)).toHaveCount(0);
  await composer.fill(`Fix the bike ${tag}`);
  await journal.getByRole("button", { name: "Record" }).click();
  await expect(journal.getByText(`Fix the bike ${tag}`)).toBeVisible();

  // The browser keeps the Context it last showed.
  await page.reload();
  await expect(switcher(page)).toHaveAccessibleName(`Context: ${home.name}`);

  // Where the Entry went is where it was recorded, and only there.
  await switchTo(page, work.name);
  ({ journal } = await openJournal(page, testInfo));
  await expect(journal.getByText(`Quarterly plan ${tag}`)).toBeVisible();
  await expect(journal.getByText(`Fix the bike ${tag}`)).toHaveCount(0);
  const homeEntries = await callContextTool(page, home.id, "list_entries", {});
  expect(homeEntries.items.map((entry: { words: string }) => entry.words)).toEqual([
    `Fix the bike ${tag}`,
  ]);
});

test("the switcher is in the top bar at the width in between too", async ({ page }, testInfo) => {
  test.skip(onPhone(testInfo), "The in-between width is set on the desktop's Device.");
  await page.setViewportSize({ width: 960, height: 800 });
  await page.goto("/");

  await expect(switcher(page)).toBeVisible();
});

test("the Context list closes when the focus leaves it, on a press outside it and as Attention opens, the focus left where it went", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The in-between width is set on the desktop's Device.");
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/");
  const banner = page.getByRole("banner");
  const list = banner.getByRole("menu", { name: "Contexts" });
  const attention = banner.getByRole("button", { name: /^Attention/ });

  // Tab out of the list, past its last Context, to the Attention button beside it.
  await switcher(page).click();
  await expect(list).toBeVisible();
  await list.getByRole("menuitemradio").last().focus();
  await page.keyboard.press("Tab");
  await expect(list).toBeHidden();
  await expect(attention).toBeFocused();

  // Opened by a press that left the focus on the page, as Safari leaves it, then the focus moved
  // on to the Attention button: it never was in the switcher, and arriving outside it puts the
  // list away all the same.
  await switcher(page).click();
  await expect(list).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await attention.focus();
  await expect(list).toBeHidden();

  // A press outside it, on the Journal's heading.
  await switcher(page).click();
  await expect(list).toBeVisible();
  await page
    .getByRole("region", { name: "Journal", exact: true })
    .getByRole("heading", { name: "Journal" })
    .click();
  await expect(list).toBeHidden();

  // Attention opened by its key, its heading given the focus, which the list would cover: from the
  // switcher's button, back on it from the list, since the list itself keeps the key.
  await switcher(page).click();
  await expect(list).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(switcher(page)).toBeFocused();
  await expect(list).toBeVisible();
  await page.keyboard.press("a");
  const heading = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("heading", { name: "Attention" });
  await expect(heading).toBeFocused();
  await expect(list).toBeHidden();
  await expect(switcher(page)).toHaveAttribute("aria-expanded", "false");
});

test("the switcher names its list as what it controls only while the list is in the page", async ({
  page,
}) => {
  await page.goto("/");
  const list = page.getByRole("banner").getByRole("menu", { name: "Contexts" });
  await expect(switcher(page)).not.toHaveAttribute("aria-controls");

  await switcher(page).click();
  await expect(list).toBeVisible();
  await expect(switcher(page)).toHaveAttribute("aria-controls", "context-list");
  await expect(list).toHaveAttribute("id", "context-list");

  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(switcher(page)).not.toHaveAttribute("aria-controls");
});

/** A Context's row in Settings, found by its name as its title shows it. */
const contextRow = (contexts: Locator, name: string) =>
  contexts
    .getByTestId("context-row")
    .filter({ has: contexts.page().getByText(name, { exact: true }) });

/** Choose an act behind a row's More, as the person does. */
async function behindMore(row: Locator, name: string, act: string) {
  await row.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await row
    .page()
    .getByRole("menu", { name: `More for ${name}`, exact: true })
    .getByRole("menuitem", { name: act, exact: true })
    .click();
}

test("the Deployment's settings list the Contexts with their accents, and make, recolour, retire and bring one back", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const work = await makeContext(page, { name: `Work ${tag}`, time_zone: "UTC", accent: "rust" });
  await lastShown(page, work.id);
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = (name: string) => contextRow(contexts, name);
  const side = `Side ${tag}`;

  // Each Context with its accent in its note, the current one said to be.
  await expect(row(work.name).getByText("Rust · Current", { exact: true })).toBeVisible();

  // The form is opened on demand, its first field focused, and its button the section's one solid
  // button only while it is open.
  const form = contexts.getByRole("form", { name: "New Context" });
  await expect(form).toHaveCount(0);
  await expect(contexts.getByRole("button", { name: "Make the Context" })).toHaveCount(0);
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  await expect(form.getByLabel("Name", { exact: true })).toBeFocused();
  // Cancelled, it closes, the focus back on what opened it.
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(contexts.getByRole("button", { name: "New Context…", exact: true })).toBeFocused();

  // A new Context, made here, in this Device's time zone, becomes the current one.
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  await form.getByLabel("Name", { exact: true }).fill(side);
  await form.getByRole("combobox", { name: "Accent", exact: true }).selectOption("plum");
  await form.getByRole("button", { name: "Make the Context" }).click();
  await expect(switcher(page)).toHaveAccessibleName(`Context: ${side}`);
  await madeOnScreen(page, side);
  await expect(row(side).getByText("Plum · Current", { exact: true })).toBeVisible();
  await expect(row(work.name).getByText("Rust", { exact: true })).toBeVisible();
  await expect(form).toHaveCount(0);
  // Made, the focus goes back on what opened the form, as Cancel puts it.
  await expect(contexts.getByRole("button", { name: "New Context…", exact: true })).toBeFocused();

  // Another accent, from round swatches opened in place, the one it has said in words and
  // pressed; shown at once in the switcher.
  await behindMore(row(side), side, "Accent");
  const accents = row(side).getByRole("group", { name: `Accent of ${side}`, exact: true });
  await expect(accents.getByRole("button", { name: "Plum", exact: true })).toBeFocused();
  await expect(accents.getByRole("button", { name: "Plum", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(accents).toHaveAccessibleDescription("Plum now");
  await accents.getByRole("button", { name: "Moss", exact: true }).click();
  await expect(switcher(page)).toHaveCSS("background-color", MOSS);
  await expect(accents).toHaveCount(0);
  await expect(row(side).getByText("Moss · Current", { exact: true })).toBeVisible();
  await expect(row(side).getByRole("button", { name: `More for ${side}` })).toBeFocused();

  // Retire only marks it, saying what else ends with it, beside a Keep it that takes the focus
  // and gives it back to More.
  for (const n of [1, 2]) {
    await callDeploymentTool(page, "create_connection", {
      name: `Agent ${n} ${tag}`,
      context_id: work.id,
      reading_only: false,
    });
  }
  const keep = (name: string) => row(name).getByRole("button", { name: "Keep it", exact: true });
  await behindMore(row(work.name), work.name, "Retire");
  await expect(
    row(work.name).getByText("Retires when you leave Contexts. Its 2 Connections end.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(keep(work.name)).toBeFocused();
  await keep(work.name).click();
  await expect(row(work.name).getByRole("button", { name: `More for ${work.name}` })).toBeFocused();

  // Retired as Contexts is left, it leaves the switcher and the screen moves to a Context that is
  // not; brought back, it returns as it was.
  await behindMore(row(side), side, "Retire");
  await expect(
    row(side).getByText("Retires when you leave Contexts. Nothing else ends.", { exact: true }),
  ).toBeVisible();
  await expect(keep(side)).toBeFocused();
  await expect(switcher(page)).toHaveAccessibleName(`Context: ${side}`);
  const retiring = page.waitForResponse(/\/retire_context$/);
  await showSection(page, "Devices");
  expect((await (await retiring).json()).ok).toBe(true);
  await showSection(page, "Contexts");
  await expect(row(side).getByText("Moss · Retired", { exact: true })).toBeVisible();
  await expect(row(work.name).getByText(/^Rust/)).toBeVisible();
  await expect(switcher(page)).not.toHaveAccessibleName(`Context: ${side}`);
  await switcher(page).click();
  const listed = page.getByRole("banner").getByRole("menu", { name: "Contexts" });
  await expect(listed.getByRole("menuitemradio", { name: side })).toHaveCount(0);
  await expect(listed.getByRole("menuitemradio", { name: work.name })).toBeVisible();
  await page.keyboard.press("Escape");

  await behindMore(row(side), side, "Bring back");
  await expect(row(side).getByText(/^Moss( · Current)?$/)).toBeVisible();
  await switchTo(page, side);
  await expect(switcher(page)).toHaveCSS("background-color", MOSS);
});

test("Escape on a marked Context's Keep it takes the mark off and stays in Contexts, and Escape again leaves, with nothing retired", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { name } = await makeContext(page, {
    name: `Minded ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/retire_context")) sent.push(request.url());
  });
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = contextRow(contexts, name);

  await behindMore(row, name, "Retire");
  const keep = row.getByRole("button", { name: "Keep it", exact: true });
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row.getByRole("button", { name: `More for ${name}`, exact: true })).toBeFocused();
  await expect(keep).toHaveCount(0);

  await closeSettings(page);
  expect(sent).toEqual([]);
  await switcher(page).click();
  const listed = page.getByRole("banner").getByRole("menu", { name: "Contexts" });
  await expect(listed.getByRole("menuitemradio", { name })).toBeVisible();
});

test("a Context is renamed in its row, its title turned into its field with the focus in it", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const named = await makeContext(page, { name: `Named ${tag}`, time_zone: "UTC", accent: "teal" });
  const renamed = `Renamed ${tag}`;
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const more = (name: string) =>
    contexts.getByRole("button", { name: `More for ${name}`, exact: true });

  await behindMore(contextRow(contexts, named.name), named.name, "Rename");
  const field = contexts.getByRole("textbox", { name: `Name of ${named.name}`, exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(named.name);
  await expect(contexts.getByText(named.name, { exact: true })).toHaveCount(0);

  // Escape leaves the field, and Settings stays.
  await field.fill("Never kept");
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(contextRow(contexts, named.name)).toBeVisible();
  await expect(more(named.name)).toBeFocused();

  await behindMore(contextRow(contexts, named.name), named.name, "Rename");
  await field.fill(renamed);
  const answered = page.waitForResponse("**/api/deployment/tools/rename_context");
  await field.press("Enter");
  expect((await (await answered).json()).ok).toBe(true);
  await expect(contextRow(contexts, renamed)).toBeVisible();
  await expect(more(renamed)).toBeFocused();
  const { items } = await callDeploymentTool(page, "list_contexts", {});
  expect(items.find((context: { id: string }) => context.id === named.id)).toMatchObject({
    name: renamed,
  });
});

test("a retired Context is deleted for good from the settings once its name is typed, with an Export offered first", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const old = await makeContext(page, { name: `Old ${tag}`, time_zone: "UTC", accent: "slate" });
  await callContextTool(page, old.id, "record_entry", { words: `Old plan ${tag}` });
  await callDeploymentTool(page, "retire_context", { id: old.id });
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = contextRow(contexts, old.name);

  await behindMore(row, old.name, "Delete…");
  const form = row.getByRole("form", { name: `Delete ${old.name}` });
  await expect(form.getByRole("button", { name: "Make an Export" })).toBeVisible();
  await expect(form.getByText("Praxis cannot reach a file you downloaded")).toBeVisible();
  await expect(form.getByText("Its files in Backups go as those Backups age out")).toBeVisible();
  const remove = form.getByRole("button", { name: `Delete ${old.name} for good` });
  const typed = form.getByRole("textbox", { name: `Type ${old.name} to delete it` });
  await expect(remove).toBeDisabled();
  await typed.fill(`old ${tag}`);
  await expect(remove).toBeDisabled();
  await typed.fill(old.name);

  const answered = page.waitForResponse("**/api/deployment/tools/delete_context");
  await remove.click();
  expect((await answered).ok()).toBe(true);

  await expect(row).toHaveCount(0);
  const listed = await callDeploymentTool(page, "list_contexts", {});
  expect(listed.items.map((context: { id: string }) => context.id)).not.toContain(old.id);
});

/**
 * Open the screen with these Contexts listed after the Deployment's own, made up for the list alone
 * so no other journey's switcher is crowded by them, the shared Context shown.
 */
async function listedWith(page: Page, names: string[]) {
  const shared = await sharedContext(page);
  await lastShown(page, shared.id);
  await page.route(/\/tools\/list_contexts$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const [at, name] of names.entries()) {
      json.value.items.push({ ...shared, id: `made-up-${at}`, name, accent: "moss" });
    }
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  await switcher(page).click();
  const list = page.getByRole("banner").getByRole("menu", { name: "Contexts" });
  // Measured once the last of them is drawn, which the list's width and height wait on.
  const last = names.at(-1);
  if (last === undefined) throw new Error("The list is opened with Contexts made up for it");
  await expect(list.getByRole("menuitemradio").last()).toHaveAccessibleName(last);
  return { shared, list };
}

test.describe(() => {
  // Its routes stand in for the server's answers, and a request from a page the service worker
  // controls goes past them once it has claimed the page, as it may by then under load.
  test.use({ serviceWorkers: "block" });

  test("with many Contexts, or a phone held sideways, the open list scrolls within the screen and the page never scrolls", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(
      onPhone(testInfo) ? { width: 844, height: 390 } : { width: 1280, height: 800 },
    );
    const { list } = await listedWith(
      page,
      Array.from({ length: 22 }, (_, at) => `Made up ${at + 1}`),
    );
    const shown = await list.evaluate((box) => ({
      bottom: box.getBoundingClientRect().bottom,
      scrolls: box.scrollHeight > box.clientHeight,
      screen: window.innerHeight,
      page: document.documentElement.scrollHeight,
    }));
    // A gutter short of the screen's bottom, a pixel given for rounding.
    expect(shown.bottom).toBeLessThanOrEqual(shown.screen - 16 + 1);
    expect(shown.scrolls).toBe(true);
    expect(shown.page).toBeLessThanOrEqual(shown.screen);
    // The last Context is reached by the keyboard, scrolled to inside the list.
    await page.keyboard.press("End");
    const last = list.getByRole("menuitemradio", { name: "Made up 22", exact: true });
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport();
    await expect(page.getByRole("banner")).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollTop)).toBe(0);
  });

  test("on a phone, with its keyboard up, the open list ends above the keyboard, a gutter short of it, its last Context reached by the keyboard", async ({
    page,
  }, testInfo) => {
    test.skip(!onPhone(testInfo), "Only a phone's keyboard lies over the page.");
    const keyboard = await fakeKeyboard(page);
    const { list } = await listedWith(
      page,
      Array.from({ length: 22 }, (_, at) => `Made up ${at + 1}`),
    );
    const keyboardTop = await keyboard.raiseToShare(0.55);
    // A gutter short of the keyboard's top, a pixel given for rounding.
    await expect
      .poll(() => list.evaluate((box) => box.getBoundingClientRect().bottom), {
        message: "where the open list ends",
      })
      .toBeLessThanOrEqual(keyboardTop - 16 + 1);
    await page.keyboard.press("End");
    const last = list.getByRole("menuitemradio", { name: "Made up 22", exact: true });
    await expect(last).toBeFocused();
    await expect
      .poll(() => last.evaluate((item) => item.getBoundingClientRect().bottom), {
        message: "where the last Context ends, scrolled to inside the list",
      })
      .toBeLessThanOrEqual(keyboardTop);
  });

  test("the Context list is as wide as its names, its items rows that show the hovered, the focused and the current one", async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "A pointer that hovers is the desktop's.");
    const long = "Everything about the house on the hill and the barns behind it";
    const after = "Made up after it";
    const { shared, list } = await listedWith(page, [long, after]);
    const longItem = list.getByRole("menuitemradio", { name: long, exact: true });
    const current = list.getByRole("menuitemradio", { name: shared.name, exact: true });

    // Wider than the switcher beside a short name, so the long one takes two lines, not six.
    const listBox = await list.boundingBox();
    const buttonBox = await switcher(page).boundingBox();
    if (!listBox || !buttonBox) throw new Error("The open list and its button have boxes");
    expect(listBox.width).toBeGreaterThan(buttonBox.width);
    expect(await linesOf(longItem)).toBeLessThanOrEqual(2);

    // A row at radius-sm in row-title; its swatch by its first line.
    await expect(longItem).toHaveCSS("border-top-left-radius", "10px");
    await expect(longItem).toHaveCSS("font-size", "15px");
    await expect(longItem).toHaveCSS("font-weight", "500");
    const swatch = await longItem.evaluate((item) => {
      const dot = item.querySelector(".swatch")?.getBoundingClientRect();
      const words = document.createRange();
      const name = item.querySelector(".context-choice-name") ?? item;
      if (!dot) throw new Error("A Context in the list has its swatch");
      words.selectNodeContents(name);
      const first = [...words.getClientRects()][0];
      if (!first) throw new Error("A Context's name in the list takes a line");
      return { dot: dot.top + dot.height / 2, line: first.top + first.height / 2 };
    });
    expect(swatch.dot).toBeCloseTo(swatch.line, 0);

    // The current one on inset at 600 with its check, drawn alone.
    await expect(current).toHaveCSS("background-color", INSET);
    await expect(current).toHaveCSS("font-weight", "600");
    await expect(current.locator("svg")).toHaveCount(1);
    await expect(longItem.locator("svg")).toHaveCount(0);

    // Hovered, and reached by the arrow keys, a row sits on inset too.
    await expect(longItem).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await longItem.hover();
    await expect(longItem).toHaveCSS("background-color", INSET);
    await page.mouse.move(0, 0);
    await expect(longItem).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(current).toBeFocused();
    const afterItem = list.getByRole("menuitemradio", { name: after, exact: true });
    await page.keyboard.press("End");
    await expect(afterItem).toBeFocused();
    await expect(afterItem).toHaveCSS("background-color", INSET);
    // An arrow key moves the inset with the focus.
    await page.keyboard.press("ArrowUp");
    await expect(longItem).toBeFocused();
    await expect(longItem).toHaveCSS("background-color", INSET);
    await expect(afterItem).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });
});

/** How many lines a Context's name takes in the list. */
function linesOf(item: Locator) {
  return item.evaluate((button) => {
    // Its name, or the whole item where the name is not set apart in it.
    const name = button.querySelector(".context-choice-name") ?? button;
    const words = document.createRange();
    words.selectNodeContents(name);
    return new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
}
