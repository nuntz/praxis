import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  expect,
  holdCall,
  openSettings,
  test,
} from "./fixtures.ts";

// A field of Brief and Review while its Brief or its Review is off (section 8.6): shown with what
// it holds, at half strength, and not to be changed. A change that is out dims none of them.

// A call held is held by a route, and a request from a page the service worker controls goes past it
// once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

/** Brief and Review, opened on a Context of this journey's own: a Brief at 08:15, a Review on Wednesday at 18:30. */
async function briefAndReview(page: Page, testInfo: TestInfo) {
  const { id } = await contextOfOwn(page, testInfo, "Off");
  await callContextTool(page, id, "set_brief_time", { time: "08:15" });
  await callContextTool(page, id, "set_review_time", { day: "wednesday", time: "18:30" });
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const brief = settings.getByRole("group", { name: "Brief, each day", exact: true });
  const review = settings.getByRole("group", { name: "Review, each week", exact: true });
  return {
    id,
    dailyBrief: brief.getByRole("switch", { name: "Daily Brief", exact: true }),
    briefTime: brief.getByLabel("Time", { exact: true }),
    weeklyReview: review.getByRole("switch", { name: "Weekly Review", exact: true }),
    reviewDay: review.getByRole("combobox", { name: "Day", exact: true }),
    reviewTime: review.getByLabel("Time", { exact: true }),
  };
}

/** How strongly a field is drawn, and the colour of its words before that. */
function strengthOf(field: Locator) {
  return field.evaluate((shown) => {
    const { opacity, filter, color } = getComputedStyle(shown);
    return { opacity, filter, color };
  });
}

test("with the Brief and the Review off, the Brief's Time and the Review's Day and Time show what they hold at half strength, and cannot be changed", async ({
  page,
}, testInfo) => {
  const shown = await briefAndReview(page, testInfo);
  const fields = [
    { toggle: shown.dailyBrief, field: shown.briefTime, holds: "08:15" },
    { toggle: shown.weeklyReview, field: shown.reviewDay, holds: "wednesday" },
    { toggle: shown.weeklyReview, field: shown.reviewTime, holds: "18:30" },
  ];
  const { color } = await strengthOf(shown.briefTime);
  for (const { field, holds } of fields) {
    await expect(field).toBeEnabled();
    await expect(field).toHaveValue(holds);
    expect(await strengthOf(field)).toEqual({ opacity: "1", filter: "none", color });
  }

  await shown.dailyBrief.press("Space");
  await shown.weeklyReview.press("Space");

  for (const { toggle, field, holds } of fields) {
    await expect(field).toBeDisabled();
    await expect(toggle).not.toBeChecked();
    await expect(field).toHaveValue(holds);
    // Half of what it is drawn as while it is on: its words take no grey of the browser's besides.
    expect(await strengthOf(field)).toEqual({ opacity: "0.5", filter: "none", color });
  }
});

test("the Brief and the Review turned on again have the times and the day they had, which can be changed", async ({
  page,
}, testInfo) => {
  const { id, ...shown } = await briefAndReview(page, testInfo);
  const full = await strengthOf(shown.briefTime);

  for (const { toggle, fields, off, on } of [
    {
      toggle: shown.dailyBrief,
      fields: [shown.briefTime],
      off: { brief_time: null },
      on: { brief_time: "08:15" },
    },
    {
      toggle: shown.weeklyReview,
      fields: [shown.reviewDay, shown.reviewTime],
      off: { review_day: "wednesday", review_time: null },
      on: { review_day: "wednesday", review_time: "18:30" },
    },
  ]) {
    await toggle.press("Space");
    for (const field of fields) await expect(field).toBeDisabled();
    expect(await callContextTool(page, id, "get_settings", {})).toMatchObject(off);
    await toggle.press("Space");
    for (const field of fields) {
      await expect(field).toBeEnabled();
      expect(await strengthOf(field)).toEqual(full);
    }
    expect(await callContextTool(page, id, "get_settings", {})).toMatchObject(on);
  }

  await shown.reviewDay.selectOption("friday");
  await expect
    .poll(() => callContextTool(page, id, "get_settings", {}))
    .toMatchObject({ review_day: "friday", review_time: "18:30" });
  await expect(shown.reviewDay).toHaveValue("friday");
  await expect(shown.reviewTime).toHaveValue("18:30");
});

test("a field of Brief and Review is at full strength and can be changed while a change is out, its own or its switch's", async ({
  page,
}, testInfo) => {
  const shown = await briefAndReview(page, testInfo);
  const full = await strengthOf(shown.briefTime);

  // Each change held before it reaches the server, so the live channel brings nothing of it.
  for (const { tool, send, fields } of [
    {
      tool: "set_review_time",
      send: () => shown.reviewDay.selectOption("friday"),
      fields: [shown.reviewDay, shown.reviewTime],
    },
    {
      tool: "set_review_time",
      send: () => shown.weeklyReview.press("Space"),
      fields: [shown.reviewDay, shown.reviewTime],
    },
    {
      tool: "set_brief_time",
      send: () => shown.dailyBrief.press("Space"),
      fields: [shown.briefTime],
    },
  ]) {
    const out = await holdCall(page, new RegExp(`/tools/${tool}$`));
    const answered = page.waitForResponse(new RegExp(`/tools/${tool}$`));
    await send();
    await out.asked();
    await drawn(page);
    for (const field of fields) {
      await expect(field).toBeEnabled();
      expect(await strengthOf(field)).toEqual(full);
    }
    out.letGo();
    await answered;
  }
  // Answered, each is off.
  for (const field of [shown.briefTime, shown.reviewDay, shown.reviewTime]) {
    await expect(field).toBeDisabled();
  }
  await expect(shown.reviewDay).toHaveValue("friday");
});
