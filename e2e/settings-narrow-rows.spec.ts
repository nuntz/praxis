import type { Locator } from "@playwright/test";
import {
  atTextSize,
  boxOf,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  expect,
  onPhone,
  openSettings,
  showSection,
  test,
} from "./fixtures.ts";

// A row of Settings on a phone (section 8.6; DESIGN.md, Settings): a control that does not fit
// beside its words goes under them and starts where they start, the time zone field across the
// whole row, and a switch stays beside its words, down to the narrowest screen.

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

/** The sections of Settings, the Context's and then the Deployment's. */
const SECTIONS = [
  "General",
  "Brief and Review",
  "Standing Entries",
  "Changes",
  "Trash",
  "Conversation and search",
  "Contexts",
  "Connections",
  "Devices",
  "Spend",
  "Backups and Export",
];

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

test("on the narrowest phone, at its own text size and at twice it, no section of Settings scrolls sideways for a row, and no row's words run under its control", async ({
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

  for (const section of SECTIONS) {
    await page.goto("/settings");
    const shown = await showSection(page, section);
    const boxes = shown.locator(".settings-box");
    await expect(boxes.or(shown.locator(".settings-none")).first()).toBeVisible();
    // What scrolls is the section's column. Changes' "Made by", as wide as its longest name, is
    // #571's, so its list alone is measured.
    const column =
      section === "Changes"
        ? shown.getByRole("list", { name: "Changes and reads" })
        : page.locator(".settings-shown");
    for (const size of ["its own text size", "twice its text size"]) {
      if (size !== "its own text size") await atTextSize(shown, 32);
      const at = `${section}, at ${size}`;
      expect(await runsPast(column), `${at}: sideways`).toBe(0);
      for (const box of await boxes.all()) expect(await runsPast(box), `${at}: a box`).toBe(0);
      for (const words of await shown.locator(".settings-row-words").all()) {
        expect(await runsPast(words), `${at}: a row's words`).toBe(0);
      }
    }
    // A long zone's name is General's to fit. In Brief and Review's note, which is no row, it has
    // no break at twice the text size.
    if (section === "General")
      await callContextTool(page, id, "set_time_zone", { time_zone: "UTC" });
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
