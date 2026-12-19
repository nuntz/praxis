import type { Locator, Page } from "@playwright/test";
import {
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  drawn,
  expect,
  holdCall,
  holdNext,
  makeContext,
  offlineCopySwitch,
  openSettings,
  outlineCut,
  scrollsAsAPage,
  sentTo,
  showSection,
  switchTo,
  test,
} from "./fixtures.ts";

// The focus in Settings while a change is out (sections 8.4 and 8.11): no control is disabled
// because its change is on its way, which would drop the keyboard's focus to the page. It is said
// to be unavailable, keeps the focus, and a press on it sends nothing more.

// Routes stand in for the server's answers here, and a request from a page the service worker controls
// goes past them once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

/** A control whose change is out: said to be unavailable, with the focus still on it once drawn so. */
async function outWithTheFocus(page: Page, control: Locator) {
  await expect(control).toBeDisabled();
  // A browser drops the focus of a control as it draws it disabled, not before.
  await drawn(page);
  await expect(control).toBeFocused();
}

/**
 * Press a control from the keyboard with its answer held, then again while it is out: it keeps the
 * focus throughout, said to be unavailable until the answer is in. Pressed once more after, it
 * sends again, so whatever the press between sent would have gone before: `sent` then holds two.
 */
async function pressedWhileOut(
  page: Page,
  control: Locator,
  tool: string,
  key: "Space" | "Enter",
): Promise<Record<string, unknown>[]> {
  const sent = sentTo(page, tool);
  const answer = await holdNext(page, new RegExp(`/tools/${tool}$`));
  await control.focus();
  await page.keyboard.press(key);
  await answer.asked();
  await outWithTheFocus(page, control);
  await page.keyboard.press(key);
  await answer.release();
  await expect(control).toBeEnabled();
  await expect(control).toBeFocused();

  const again = page.waitForResponse(new RegExp(`/tools/${tool}$`));
  await page.keyboard.press(key);
  expect((await (await again).json()).ok).toBe(true);
  await expect(control).toBeEnabled();
  await expect(control).toBeFocused();
  return sent;
}

test("a switch of Brief and Review turned with Space keeps the focus while its change is out and once it is answered, and a press meanwhile sends nothing more", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");

  for (const [name, tool, sent] of [
    ["Daily Brief", "set_brief_time", [{ time: null }, { time: "07:00" }]],
    ["Weekly Review", "set_review_time", [{ time: null }, { time: "17:00" }]],
    [
      /^Tell my Devices when the Brief or the Review is ready/,
      "set_notifications",
      [{ on: false }, { on: true }],
    ],
  ] as const) {
    const toggle = settings.getByRole("switch", { name });
    expect(await pressedWhileOut(page, toggle, tool, "Space")).toEqual(sent);
    await expect(toggle).toBeChecked();
  }
});

test("only the switch whose change is out is said to be unavailable, and Tab goes on from it", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const brief = settings.getByRole("group", { name: "Brief, each day", exact: true });
  const dailyBrief = brief.getByRole("switch", { name: "Daily Brief" });

  // Held before it reaches the server, so the live channel brings nothing of it.
  const out = await holdCall(page, /\/tools\/set_brief_time$/);
  await dailyBrief.focus();
  await page.keyboard.press("Space");
  await out.asked();
  await page.keyboard.press("Tab");
  await expect(brief.getByLabel("Time", { exact: true })).toBeFocused();
  await expect(dailyBrief).toBeDisabled();
  await expect(dailyBrief).not.toBeChecked();
  await expect(settings.getByRole("switch", { name: "Weekly Review" })).toBeEnabled();
});

test("a Time or a Day that goes off under the focus, as its switch's turning off is answered, hands it to that switch, and Tab goes on", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");

  for (const [group, name, label, tool] of [
    ["Brief, each day", "Daily Brief", "Time", "set_brief_time"],
    ["Review, each week", "Weekly Review", "Day", "set_review_time"],
    ["Review, each week", "Weekly Review", "Time", "set_review_time"],
  ] as const) {
    const box = settings.getByRole("group", { name: group, exact: true });
    const toggle = box.getByRole("switch", { name });
    const field = box.getByLabel(label, { exact: true });
    const answer = await holdCall(page, new RegExp(`/tools/${tool}$`));
    await toggle.focus();
    await page.keyboard.press("Space");
    await answer.asked();
    await field.focus();
    answer.letGo();
    await expect(field).toBeDisabled();
    await drawn(page);
    await expect(toggle, `${group}: ${label}`).toBeFocused();
    // From the switch, the keyboard turns it back.
    await page.keyboard.press("Space");
    await expect(field).toBeEnabled();
    await expect(toggle).toBeFocused();
  }
});

test("a Time picked while its Brief's or its Review's switching off is out leaves it off", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");

  for (const [group, name, tool, off] of [
    ["Brief, each day", "Daily Brief", "set_brief_time", { brief_time: null }],
    ["Review, each week", "Weekly Review", "set_review_time", { review_time: null }],
  ] as const) {
    const box = settings.getByRole("group", { name: group, exact: true });
    const toggle = box.getByRole("switch", { name });
    const time = box.getByLabel("Time", { exact: true });
    const sent = sentTo(page, tool);
    const answer = await holdNext(page, new RegExp(`/tools/${tool}$`));
    await toggle.press("Space");
    await answer.asked();
    await time.fill("08:15");
    // Left for its switch, the time is sent, behind the switch's own change.
    await toggle.focus();
    await answer.release();

    await expect(time).toBeDisabled();
    await expect.poll(() => sent.length).toBe(2);
    await expect(toggle).not.toBeChecked();
    expect(await callContextTool(page, id, "get_settings", {})).toMatchObject(off);
    // It is the time it comes at once it is on again.
    await expect(time).toHaveValue("08:15");
  }
});

test("two arrows on the Review's Day, the first one's change still out, leave it two days on, with the focus", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Focused");
  await callContextTool(page, id, "set_review_time", { day: "monday", time: "17:00" });
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const day = settings.getByRole("combobox", { name: "Day", exact: true });
  await expect(day).toHaveValue("monday");

  // Both held before they reach the server: the live channel would bring the first one's change
  // before the second arrow. The hold set last takes the first call.
  const second = await holdCall(page, /\/tools\/set_review_time$/);
  const first = await holdCall(page, /\/tools\/set_review_time$/);
  await day.focus();
  await page.keyboard.press("ArrowDown");
  await first.asked();
  await page.keyboard.press("ArrowDown");
  await expect(day).toHaveValue("wednesday");
  // The first is answered with the second still out: the Day stays where the person put it.
  first.letGo();
  await second.asked();
  await drawn(page);
  await expect(day).toHaveValue("wednesday");
  await expect(day).toBeFocused();
  second.letGo();

  await expect
    .poll(() => callContextTool(page, id, "get_settings", {}))
    .toMatchObject({ review_day: "wednesday", review_time: "17:00" });
  await expect(day).toHaveValue("wednesday");
  await expect(day).toBeFocused();
});

test("a Review's Time and Day picked as the Context is switched are kept in the Context left, and the other shows its own", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Left");
  await callContextTool(page, id, "set_review_time", { day: "monday", time: "17:00" });
  const other = await makeContext(page, {
    name: `Other ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "rust",
  });
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const review = settings.getByRole("group", { name: "Review, each week", exact: true });
  const day = review.getByRole("combobox", { name: "Day", exact: true });
  const time = review.getByLabel("Time", { exact: true });
  await expect(day).toHaveValue("monday");

  const out = await holdCall(page, /\/tools\/set_review_time$/);
  await time.fill("18:30");
  await time.press("Shift+Tab");
  await out.asked();
  await page.keyboard.press("ArrowDown");
  await switchTo(page, other.name);
  await expect(day).toHaveValue("sunday");
  out.letGo();

  // The Day is sent once the section has gone, with the Time sent before it.
  await expect
    .poll(() => callContextTool(page, id, "get_settings", {}))
    .toMatchObject({ review_day: "tuesday", review_time: "18:30" });
  await drawn(page);
  await expect(time).toHaveValue("17:00");
  await expect(day).toHaveValue("sunday");
});

test("a Day that is refused is put back to the day the Context holds, with the focus", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const review = settings.getByRole("group", { name: "Review, each week", exact: true });
  const day = review.getByRole("combobox", { name: "Day", exact: true });
  await expect(day).toHaveValue("sunday");

  const out = await holdCall(page, /\/tools\/set_review_time$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
  );
  await day.focus();
  await page.keyboard.press("ArrowUp");
  await out.asked();
  await expect(day).toHaveValue("saturday");
  out.letGo();
  await expect(review.getByRole("alert")).toHaveText("Not now.");
  await expect(day).toHaveValue("sunday");
  await expect(day).toBeFocused();
});

test("Rebuild from the Journal keeps the focus while it is out and once it is answered, and a press meanwhile sends nothing more", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const settings = await openSettings(page, "Conversation and search");
  const rebuild = settings.getByRole("button", { name: "Rebuild from the Journal", exact: true });

  const sent = await pressedWhileOut(page, rebuild, "rebuild_search_index", "Enter");
  expect(sent).toHaveLength(2);
  await expect(settings.getByText(/^Rebuilding from 0 Entries\./)).toBeVisible();
});

test("Unmark keeps the focus while it is out and once it is refused, and a press meanwhile sends nothing more", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Focused");
  const { record } = await callContextTool(page, id, "record_entry", { words: "Kept in mind" });
  await callContextTool(page, id, "mark_standing", { id: record.id });
  await page.goto("/");
  const standing = await openSettings(page, "Standing Entries");
  const unmark = standing
    .getByTestId("standing-entry")
    .getByRole("button", { name: "Unmark", exact: true });

  const sent = sentTo(page, "unmark_standing");
  const out = await holdCall(page, /\/tools\/unmark_standing$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
  );
  await unmark.focus();
  await page.keyboard.press("Enter");
  await out.asked();
  await outWithTheFocus(page, unmark);
  await page.keyboard.press("Enter");
  out.letGo();
  await expect(standing.getByRole("alert")).toHaveText("Not now.");
  await expect(unmark).toBeEnabled();
  await expect(unmark).toBeFocused();

  // Pressed again from there it goes through, the second sent and not a third.
  await page.keyboard.press("Enter");
  await expect(standing.getByText("No Entry is standing.", { exact: true })).toBeVisible();
  expect(sent).toHaveLength(2);
});

test("Use this Device's zone keeps the focus while it is out, then puts it on the Context's time zone field as it goes", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const general = await openSettings(page, "General");
  const device = testInfo.project.use.timezoneId as string;
  const use = general.getByRole("button", { name: `Use ${device}`, exact: true });

  const sent = sentTo(page, "set_time_zone");
  // Held before it reaches the server: the live channel would bring the change before its answer.
  const out = await holdCall(page, /\/tools\/set_time_zone$/);
  await use.focus();
  await page.keyboard.press("Enter");
  await out.asked();
  await outWithTheFocus(page, use);
  await page.keyboard.press("Enter");
  out.letGo();

  const field = general.getByRole("combobox", { name: "This Context", exact: true });
  await expect(field).toHaveValue(device);
  await expect(use).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect
    .poll(() => callContextTool(page, id, "get_settings", {}))
    .toMatchObject({ time_zone: device });
  expect(sent).toHaveLength(1);
});

test("a Connection's Reading only turned with Space keeps the focus while its change is out and once it is answered", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Focused");
  const name = `Agent ${crypto.randomUUID().slice(0, 8)}`;
  const { record } = await callDeploymentTool(page, "create_connection", {
    name,
    context_id: context.id,
    reading_only: false,
  });
  await page.goto("/");
  const connections = await openSettings(page, "Connections");
  const readingOnly = connections
    .getByTestId("connection-row")
    .filter({ has: page.getByText(name, { exact: true }) })
    .getByRole("switch", { name: "Reading only", exact: true });

  expect(await pressedWhileOut(page, readingOnly, "set_connection_reading_only", "Space")).toEqual([
    { id: record.id, reading_only: true },
    { id: record.id, reading_only: false },
  ]);
  await expect(readingOnly).not.toBeChecked();
});

test("this Device's Offline Copy turned with Space, on and off, keeps the focus while its change is out and once it is answered", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Focused");
  await page.goto("/");
  const devices = await openSettings(page, "Devices");
  const copy = offlineCopySwitch(devices);

  const sent = sentTo(page, "set_device_offline_copy");
  for (const on of [true, false]) {
    const answer = await holdNext(page, /\/tools\/set_device_offline_copy$/);
    await copy.focus();
    await page.keyboard.press("Space");
    await answer.asked();
    await outWithTheFocus(page, copy);
    await expect(copy).toBeChecked({ checked: on });
    await page.keyboard.press("Space");
    await answer.release();
    await expect(copy).toBeEnabled();
    await expect(copy).toBeFocused();
    await expect(copy).toBeChecked({ checked: on });
  }
  expect(sent.map(({ on }) => on)).toEqual([true, false]);
});

test("the time zone field scrolled out of view is scrolled in with its ring whole as Use this Device's zone gives it the focus", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Ringed");
  await page.goto("/");
  const general = await openSettings(page, "General");
  const device = testInfo.project.use.timezoneId as string;
  const use = general.getByRole("button", { name: `Use ${device}`, exact: true });
  const field = general.getByRole("combobox", { name: "This Context", exact: true });
  await expect(use).toBeVisible();
  // Room under it to scroll, as a section longer than its room has.
  await general.evaluate((section) => {
    section.style.paddingBottom = "1200px";
  });
  await use.focus();
  await use.evaluate((button) => button.scrollIntoView({ block: "start" }));
  await expect(field).not.toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await drawn(page);
  expect(await outlineCut(field)).toBe(0);
});

test("at 400% zoom, where the page scrolls in place of Settings, what is handed the focus is scrolled in, ring and all", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Zoomed");
  await Promise.all(
    Array.from({ length: 6 }, async (_, n) => {
      const { record } = await callContextTool(page, id, "record_entry", { words: `Old ${n}.` });
      await callContextTool(page, id, "delete_entry", { id: record.id });
    }),
  );
  // A 1280px window at 400% zoom.
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto("/");
  const trash = await openSettings(page, "Trash");
  await expect(trash.getByTestId("trash-item")).toHaveCount(6);
  await expect.poll(() => scrollsAsAPage(page)).toBe(true);

  const empty = trash.getByRole("button", { name: "Empty the Trash", exact: true });
  const keep = trash.getByRole("button", { name: "Keep them", exact: true });
  // Pressed with the page scrolled away from it, to either end.
  for (const end of ["top", "foot"] as const) {
    for (const [pressed, given] of [
      [empty, keep],
      [keep, empty],
    ] as const) {
      await pressed.focus();
      await page.evaluate((to) => {
        window.scrollTo(0, to === "top" ? 0 : document.documentElement.scrollHeight);
      }, end);
      await page.keyboard.press("Enter");
      await expect(given).toBeFocused();
      await drawn(page);
      expect(await outlineCut(given), `from the page's ${end}`).toBe(0);
    }
  }
});

test("Keep it, Keep them and what they give the focus back to each stand whole, ring and all, in a list longer than its room", async ({
  page,
}, testInfo) => {
  const { id, name } = await contextOfOwn(page, testInfo, "Whole");
  await Promise.all(
    Array.from({ length: 12 }, async (_, n) => {
      const { record } = await callContextTool(page, id, "record_entry", { words: `Old ${n}.` });
      await callContextTool(page, id, "delete_entry", { id: record.id });
      await callDeploymentTool(page, "create_connection", {
        name: `Agent ${n} of ${name}`,
        context_id: id,
        reading_only: false,
      });
    }),
  );
  await page.goto("/");
  const whole = async (control: Locator, what: string) => {
    await expect(control).toBeFocused();
    await drawn(page);
    expect(await outlineCut(control), what).toBe(0);
  };
  /** Mark from the keyboard and take it back with Escape, the one pressed at its room's `edge`. */
  const markedAndKept = async (
    pressed: Locator,
    edge: "start" | "end",
    mark: () => Promise<void>,
    keep: Locator,
    what: string,
  ) => {
    await pressed.focus();
    await pressed.evaluate((button, block) => button.scrollIntoView({ block }), edge);
    await mark();
    await whole(keep, `${what}, its way back, from the ${edge}`);
    await page.keyboard.press("Escape");
    await whole(pressed, `${what}, from the ${edge}`);
  };
  const enter = () => page.keyboard.press("Enter");

  const trash = await openSettings(page, "Trash");
  const items = trash.getByTestId("trash-item");
  await expect(items).toHaveCount(12);
  const item = items.nth(6);
  const end = async () => {
    await page.keyboard.press("Enter");
    await page
      .getByRole("menu", { name: /^More for / })
      .getByRole("menuitem", { name: "End", exact: true })
      .press("Enter");
  };
  for (const edge of ["start", "end"] as const) {
    await markedAndKept(
      item.getByRole("button", { name: "Remove for good", exact: true }),
      edge,
      enter,
      item.getByRole("button", { name: "Keep it", exact: true }),
      "Remove for good",
    );
    await markedAndKept(
      trash.getByRole("button", { name: "Empty the Trash", exact: true }),
      edge,
      enter,
      trash.getByRole("button", { name: "Keep them", exact: true }),
      "Empty the Trash",
    );
  }
  const connections = await showSection(page, "Connections");
  const row = connections.getByTestId("connection-row").filter({ hasText: `Agent 6 of ${name}` });
  for (const edge of ["start", "end"] as const) {
    await markedAndKept(
      row.getByRole("button", { name: /^More for / }),
      edge,
      end,
      row.getByRole("button", { name: "Keep it", exact: true }),
      "More",
    );
  }
});
