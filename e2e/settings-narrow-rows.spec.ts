import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  accepted,
  atTextSize,
  boxOf,
  CONTEXTS_SECTIONS,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  DEPLOYMENTS_SECTIONS,
  expect,
  makeContext,
  offlineCopySwitch,
  onPhone,
  openSettings,
  overlapping,
  showSection,
  test,
} from "./fixtures.ts";

// A row of Settings on a phone (section 8.6; DESIGN.md, Settings): a control that does not fit
// beside its words goes under them and starts where they start, the time zone field across the
// whole row, and a switch stays beside its words, down to the narrowest screen.

// Routes stand in for the server's answers here, and a request from a page the service worker controls
// goes past them once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

/** A long zone's name, as some browsers list it: the journeys' knows it as America/Buenos_Aires. */
const LONG_ZONE = "America/Argentina/Buenos_Aires";

/** A phone's own width, and the narrowest the screen reflows to (SPEC 8.11, WCAG 2.2 AA). */
const PHONE = { width: 390, height: 844 };
const NARROWEST = { width: 320, height: 640 };

/** The room a row's words and its control have: the group's box less its 18px each side. */
async function roomIn(group: Locator) {
  const box = await boxOf(group);
  return { start: box.x + 18, end: box.x + box.width - 18 };
}

test("on a phone, the time zone field and Rebuild from the Journal go under their words and start where they start, a long zone's name whole in a field across the row", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "a control goes under its words on a phone's width");
  await page.setViewportSize(PHONE);
  await contextOfOwn(page, testInfo, "Narrow rows");
  // The journeys' server keeps the zone by its shorter name: the read is answered with the long one.
  await page.route(/\/tools\/get_settings$/, async (route) => {
    const response = await route.fetch();
    const answer = await response.json();
    answer.value.time_zone = LONG_ZONE;
    await route.fulfill({ response, json: answer });
  });
  await page.goto("/");

  const general = await openSettings(page, "General");
  const zones = general.getByRole("group", { name: "Time zone", exact: true });
  const named = await boxOf(zones.getByText("This Context", { exact: true }));
  const zone = zones.getByRole("combobox", { name: "This Context", exact: true });
  await expect(zone).toHaveValue(LONG_ZONE);
  const field = await boxOf(zone);
  expect(field.y, "the field, under its words").toBeGreaterThanOrEqual(named.y + named.height);
  expect(field.x, "the field's start").toBeCloseTo(named.x, 0);
  const room = await roomIn(zones);
  expect(field.x, "the field, from the row's start").toBeCloseTo(room.start, 0);
  expect(field.x + field.width, "the field, to the row's end").toBeCloseTo(room.end, 0);
  expect(
    await zone.evaluate((input) => input.scrollWidth - input.clientWidth),
    "what the field cuts of the zone's name",
  ).toBe(0);

  const search = await showSection(page, "Conversation and search");
  const index = await boxOf(search.getByText("The index", { exact: true }));
  const rebuild = await boxOf(
    search.getByRole("button", { name: "Rebuild from the Journal", exact: true }),
  );
  expect(rebuild.y, "Rebuild, under its words").toBeGreaterThan(index.y + index.height);
  expect(rebuild.x, "Rebuild's start").toBeCloseTo(index.x, 0);
});

test("on the narrowest phone, each switch of Brief and Review is beside its words, on one line with them", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "the narrowest screen is a phone's");
  await page.setViewportSize(NARROWEST);
  await contextOfOwn(page, testInfo, "Narrow switches");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");

  for (const [title, does] of [
    ["Daily Brief", "What is due and what came up, each morning"],
    ["Weekly Review", "What went quiet, and what to look at next week"],
    ["Tell my Devices when the Brief or the Review is ready", /^Each Device whose Notifications/],
  ] as const) {
    const toggle = await boxOf(settings.getByRole("switch", { name: title }));
    const name = await boxOf(settings.getByText(title, { exact: true }));
    const note = await boxOf(settings.getByText(does));
    for (const words of [name, note]) {
      expect(toggle.x, `${title}: the switch, right of its words`).toBeGreaterThanOrEqual(
        words.x + words.width,
      );
    }
    const middle = toggle.y + toggle.height / 2;
    expect(middle, `${title}: the switch, on its words' line`).toBeGreaterThan(name.y);
    expect(middle, `${title}: the switch, on its words' line`).toBeLessThan(note.y + note.height);
  }
});

/** How far what is drawn in `box` runs past its width, hidden or not. */
const runsPast = (box: Locator) =>
  box.evaluate((element) => element.scrollWidth - element.clientWidth);

test("on the narrowest phone, at its own text size and at twice it, no section of Settings scrolls sideways, for a row or for a long zone's name in a note, and no row's words run under its control", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "the narrowest screen is a phone's");
  await page.setViewportSize(NARROWEST);
  const { id, name } = await contextOfOwn(page, testInfo, "Narrow sections", LONG_ZONE);
  // Each section that lists something has a row to show.
  const standing = await callContextTool(page, id, "record_entry", { words: "Kept in mind" });
  await callContextTool(page, id, "mark_standing", { id: standing.record.id });
  const trashed = await callContextTool(page, id, "record_entry", { words: "Thrown away" });
  await callContextTool(page, id, "delete_entry", { id: trashed.record.id });
  await callDeploymentTool(page, "create_connection", {
    name: `Agent ${name}`,
    context_id: id,
    reading_only: false,
  });

  for (const section of [...CONTEXTS_SECTIONS, ...DEPLOYMENTS_SECTIONS]) {
    await page.goto("/settings");
    const shown = await showSection(page, section);
    const boxes = shown.locator(".settings-box");
    await expect(boxes.or(shown.locator(".settings-none")).first()).toBeVisible();
    // What scrolls is the section's column.
    const column = page.locator(".settings-shown");
    for (const size of ["its own text size", "twice its text size"]) {
      if (size !== "its own text size") await atTextSize(shown, 32);
      const at = `${section}, at ${size}`;
      expect(await runsPast(column), `${at}: sideways`).toBe(0);
      for (const box of await boxes.all()) expect(await runsPast(box), `${at}: a box`).toBe(0);
      for (const words of await shown.locator(".settings-row-words").all()) {
        expect(await runsPast(words), `${at}: a row's words`).toBe(0);
      }
    }
  }
});

test("on a phone, a Connection's name has its row's width, short or long, its Reading only, switch and More on one line under its words", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "a Connection's switch goes under its words on a phone's width");
  const context = await contextOfOwn(page, testInfo, "Narrow Connections");
  const tag = crypto.randomUUID().slice(0, 8);
  const long = `An agent with a long name that reads the whole Journal every morning ${tag}`;
  const names = [`Agent ${tag}`, long];
  for (const name of names) {
    await callDeploymentTool(page, "create_connection", {
      name,
      context_id: context.id,
      reading_only: false,
    });
  }
  await page.goto("/");
  const connections = await openSettings(page, "Connections");
  for (const viewport of [PHONE, NARROWEST]) {
    await page.setViewportSize(viewport);
    const room = await roomIn(connections.getByRole("list", { name: "Connections", exact: true }));
    for (const name of names) {
      const at = `${name} at ${viewport.width}px`;
      const row = connections
        .getByTestId("connection-row")
        .filter({ has: page.getByText(name, { exact: true }) });
      const named = await boxOf(row.getByText(name, { exact: true }));
      expect(named.x, `${at}: the name's start`).toBeCloseTo(room.start, 0);
      if (name === long) {
        expect(named.x + named.width, `${at}: the name's end`).toBeCloseTo(room.end, 0);
      }
      const note = await boxOf(row.getByText(`in ${context.name}`, { exact: true }));
      const words = await boxOf(row.getByText("Reading only", { exact: true }));
      expect(words.y, `${at}: under its words`).toBeGreaterThanOrEqual(note.y + note.height);
      expect(words.x, `${at}: from where they start`).toBeCloseTo(room.start, 0);
      const line = words.y + words.height / 2;
      for (const control of [
        row.getByRole("switch", { name: "Reading only", exact: true }),
        row.getByRole("button", { name: `More for ${name}`, exact: true }),
      ]) {
        const box = await boxOf(control);
        expect(box.y + box.height / 2, `${at}: on one line`).toBeCloseTo(line, 0);
        expect(box.x, `${at}: after Reading only`).toBeGreaterThan(words.x + words.width);
        expect(box.x + box.width, `${at}: in the row`).toBeLessThanOrEqual(room.end);
      }
    }
  }
});

/** A row of one of the three lists of records, and what it holds beside its name's field. */
type Listed = { list: string; name: string; row: Locator; beside: Locator[] };

/** A Context, a Connection or this Device, with a long name, shown in its list. */
async function listedIn(
  page: Page,
  testInfo: TestInfo,
  section: "Contexts" | "Connections" | "Devices",
): Promise<Listed> {
  const context = await contextOfOwn(page, testInfo, "Narrow names");
  const name = `Named at some length for the house on the hill ${crypto.randomUUID().slice(0, 8)}`;
  const button = (row: Locator, named: string) =>
    row.getByRole("button", { name: named, exact: true });
  const rowIn = (shown: Locator, testId: string) =>
    shown
      .getByTestId(testId)
      .filter({ has: page.getByRole("button", { name: `More for ${name}`, exact: true }) });
  if (section === "Contexts") {
    await callDeploymentTool(page, "rename_context", { id: context.id, name });
    await page.goto("/");
    const row = rowIn(await openSettings(page, section), "context-row");
    return { list: "Contexts", name, row, beside: [row.getByText("Teal · Current")] };
  }
  if (section === "Connections") {
    await callDeploymentTool(page, "create_connection", {
      name,
      context_id: context.id,
      reading_only: false,
    });
    await page.goto("/");
    const row = rowIn(await openSettings(page, section), "connection-row");
    return {
      list: "Connections",
      name,
      row,
      beside: [
        row.getByText(`in ${context.name}`, { exact: true }),
        row.getByText("Reading only", { exact: true }),
        row.getByRole("switch", { name: "Reading only", exact: true }),
        button(row, `Copy the address of ${name}`),
      ],
    };
  }
  await page.goto("/");
  const devices = await openSettings(page, section);
  // Listed once something is switched on here.
  await accepted(page, "set_device_offline_copy", () => offlineCopySwitch(devices).click());
  const here = await page.evaluate(() => localStorage.getItem("praxis.device"));
  await callDeploymentTool(page, "rename_device", { id: here, name });
  await page.goto("/");
  const row = rowIn(await openSettings(page, section), "device-row");
  return {
    list: "Every Device",
    name,
    row,
    beside: [row.getByText(/^This Device · /), button(row, `Remove ${name}`)],
  };
}

for (const section of ["Contexts", "Connections", "Devices"] as const) {
  test(`on a phone, a name being changed in ${section} has a field across its row, Rename and Cancel under it, nothing overlapping or scrolling sideways`, async ({
    page,
  }, testInfo) => {
    test.skip(!onPhone(testInfo), "the field takes the row's width on a phone's");
    await page.setViewportSize(PHONE);
    const listed = await listedIn(page, testInfo, section);
    const { name, row } = listed;
    const shown = page.getByRole("region", { name: section, exact: true });
    const more = row.getByRole("button", { name: `More for ${name}`, exact: true });
    const field = row.getByRole("textbox", { name: `Name of ${name}`, exact: true });
    const rename = async () => {
      await more.click();
      await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
      await expect(field).toBeFocused();
    };
    const acts = ["Rename", "Cancel"].map((act) =>
      row.getByRole("button", { name: act, exact: true }),
    );
    const list = shown.getByRole("list", { name: listed.list, exact: true });
    // What scrolls is the section's column.
    const column = page.locator(".settings-shown");

    const measured = async (at: string) => {
      const room = await roomIn(list);
      const typed = await boxOf(field);
      expect(typed.x, `${at}: the field's start`).toBeCloseTo(room.start, 0);
      expect(typed.x + typed.width, `${at}: the field's end`).toBeCloseTo(room.end, 0);
      for (const act of acts) {
        expect((await boxOf(act)).y, `${at}: under the field`).toBeGreaterThanOrEqual(
          typed.y + typed.height,
        );
      }
      const held = [field, ...acts, more, ...listed.beside];
      expect(await overlapping(held), `${at}: what overlaps`).toEqual([]);
      expect(await runsPast(column), `${at}: sideways`).toBe(0);
      expect(await runsPast(list), `${at}: the list, sideways`).toBe(0);
    };

    await rename();
    await measured("390px");
    await page.setViewportSize(NARROWEST);
    await measured("320px");
    await page.keyboard.press("Escape");
    await atTextSize(shown, 32);
    expect(await runsPast(column), "twice the text size, at rest").toBe(0);
    expect(await runsPast(list), "twice the text size, the list at rest").toBe(0);
    await rename();
    await atTextSize(shown, 32);
    await measured("320px, at twice the text size");
  });
}

test("on the narrowest phone, at its own text size and at twice it, the form that deletes a Context stays inside its row", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "the narrowest screen is a phone's");
  await page.setViewportSize(NARROWEST);
  const name = `Old garden ${crypto.randomUUID().slice(0, 8)}`;
  const old = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await callDeploymentTool(page, "retire_context", { id: old.id });
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const list = contexts.getByRole("list", { name: "Contexts", exact: true });
  await contexts.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete…", exact: true }).click();
  const form = contexts.getByRole("form", { name: `Delete ${name}`, exact: true });
  for (const at of ["its own text size", "twice it"]) {
    if (at === "twice it") await atTextSize(contexts, 32);
    await expect(form).toBeVisible();
    const room = await roomIn(list);
    for (const part of [
      form.getByRole("textbox"),
      form.getByRole("button", { name: `Delete ${name} for good`, exact: true }),
      form.getByRole("button", { name: "Keep it", exact: true }),
    ]) {
      const box = await boxOf(part);
      expect(box.x, `${at}: from the row's start`).toBeGreaterThanOrEqual(room.start - 0.5);
      expect(box.x + box.width, `${at}: to its end`).toBeLessThanOrEqual(room.end + 0.5);
    }
    expect(await runsPast(list), `${at}: the list, sideways`).toBe(0);
  }
});

test("from 720px up, a control that fits beside its words is at its row's end", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "a screen this wide is a desktop's");
  await contextOfOwn(page, testInfo, "Wide rows");
  for (const width of [800, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const general = await openSettings(page, "General");
    const zones = general.getByRole("group", { name: "Time zone", exact: true });
    const fits = async (group: Locator, title: string, control: Locator) => {
      const name = await boxOf(group.getByText(title, { exact: true }));
      const box = await boxOf(control);
      const at = `${title} at ${width}px`;
      expect(box.x + box.width, `${at}: its end`).toBeCloseTo((await roomIn(group)).end, 0);
      expect(box.x, `${at}: right of its words`).toBeGreaterThan(name.x + name.width);
      expect(box.y, `${at}: on their line`).toBeLessThan(name.y + name.height);
      return box;
    };
    const zone = zones.getByRole("combobox", { name: "This Context", exact: true });
    const field = await fits(zones, "This Context", zone);
    // Only once under its words does the field grow: here it keeps a text field's own width.
    expect(field.width, `the zone field at ${width}px`).toBeLessThan(220);

    const brief = (await showSection(page, "Brief and Review")).getByRole("group", {
      name: "Brief, each day",
      exact: true,
    });
    await fits(brief, "Daily Brief", brief.getByRole("switch", { name: "Daily Brief" }));
    await fits(brief, "Time", brief.getByLabel("Time", { exact: true }));

    const index = (await showSection(page, "Conversation and search")).getByRole("group", {
      name: "Search by meaning",
      exact: true,
    });
    const rebuild = index.getByRole("button", { name: "Rebuild from the Journal", exact: true });
    const placed = await boxOf(rebuild);
    expect(placed.x + placed.width, `Rebuild at ${width}px: its end`).toBeCloseTo(
      (await roomIn(index)).end,
      0,
    );
  }
});
