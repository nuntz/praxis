import type { Route } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  expect,
  holdCall,
  openSettings,
  showSection,
  test,
} from "./fixtures.ts";

// The changes of a section of Settings go one after another (section 8.6): each is weighed against
// what was asked last, not what was answered last, and what one was refused with is said until a
// change made after it was said, or a later choice in the same field, goes through.

// One of its routes stands in for the server's answer, and a request from a page the service worker
// controls goes past it once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

const ZONE_SET = /\/tools\/set_time_zone$/;

test("the zone a Context had, picked while Use this Device's zone is still out, is the one it ends in", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Asked");
  await page.goto("/");
  const general = await openSettings(page, "General");
  const device = testInfo.project.use.timezoneId as string;
  const field = general.getByRole("combobox", { name: "This Context", exact: true });
  await expect(field).toHaveValue("UTC");

  // Each held before it reaches the server, so the live channel brings nothing of it. The hold set
  // last takes the first call.
  const back = await holdCall(page, ZONE_SET);
  const away = await holdCall(page, ZONE_SET);
  await general.getByRole("button", { name: `Use ${device}`, exact: true }).click();
  await away.asked();
  await expect(field).toHaveValue(device);
  await field.fill("UTC");
  await general
    .getByRole("listbox", { name: "Time zones", exact: true })
    .getByRole("option", { name: /^UTC\b/ })
    .first()
    .click();
  await expect(field).toHaveValue("UTC");
  away.letGo();
  await back.asked();
  await drawn(page);
  await expect(field, "with the first answered").toHaveValue("UTC");
  back.letGo();
  await expect(general.getByRole("button", { name: `Use ${device}`, exact: true })).toBeVisible();
  await expect(field).toHaveValue("UTC");
  expect(await callContextTool(page, id, "get_settings", {})).toMatchObject({ time_zone: "UTC" });
});

test("of two zones picked one after the other, the second stays in the field as the first is answered, and the first can be picked back", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Asked twice");
  await page.goto("/");
  const general = await openSettings(page, "General");
  const field = general.getByRole("combobox", { name: "This Context", exact: true });
  const zones = general.getByRole("listbox", { name: "Time zones", exact: true });
  const pick = async (zone: string) => {
    await field.fill(zone);
    await expect(zones.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue(zone);
  };

  const third = await holdCall(page, ZONE_SET);
  const second = await holdCall(page, ZONE_SET);
  const first = await holdCall(page, ZONE_SET);
  await pick("Asia/Tokyo");
  await first.asked();
  await pick("Europe/Paris");
  first.letGo();
  await second.asked();
  await drawn(page);
  await expect(field, "with the first answered").toHaveValue("Europe/Paris");
  // The Context is in Tokyo now, which is picked again over Paris, still out.
  await pick("Asia/Tokyo");
  second.letGo();
  await third.asked();
  third.letGo();
  await expect
    .poll(() => callContextTool(page, id, "get_settings", {}))
    .toMatchObject({ time_zone: "Asia/Tokyo" });
  await expect(field).toHaveValue("Asia/Tokyo");
});

test("a change refused is said though one pressed after it, before its answer, goes through, until the next one does", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Refused first");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const brief = settings.getByRole("group", { name: "Brief, each day", exact: true });
  const dailyBrief = brief.getByRole("switch", { name: "Daily Brief", exact: true });
  const told = settings.getByRole("switch", { name: /^Tell my Devices/ });

  const refused = await holdCall(page, /\/tools\/set_brief_time$/, (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
  );
  await dailyBrief.press("Space");
  await refused.asked();
  const through = page.waitForResponse(/\/tools\/set_notifications$/);
  await told.press("Space");
  refused.letGo();
  expect((await (await through).json()).ok).toBe(true);
  await expect(told).toBeEnabled();
  await drawn(page);
  await expect(brief.getByRole("alert")).toHaveText("Not now.");
  await expect(dailyBrief).toBeChecked();

  // Said, it goes as the next change goes through.
  await told.press("Space");
  await expect(settings.getByRole("alert")).toHaveCount(0);
  await expect(told).toBeChecked();
});

test("two changes refused one after the other are each said under their own group, until a change made after both is answered", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Both refused");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const group = (name: string) => settings.getByRole("group", { name, exact: true });
  const brief = group("Brief, each day");
  const review = group("Review, each week");
  const notifications = group("Notifications");
  const refusedWith = (message: string) => (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message } } });

  const first = await holdCall(page, /\/tools\/set_brief_time$/, refusedWith("No Brief now."));
  const second = await holdCall(page, /\/tools\/set_notifications$/, refusedWith("Not told now."));
  const dailyBrief = brief.getByRole("switch", { name: "Daily Brief", exact: true });
  await dailyBrief.press("Space");
  await first.asked();
  await notifications.getByRole("switch", { name: /^Tell my Devices/ }).press("Space");
  first.letGo();
  await second.asked();
  second.letGo();
  await expect(notifications.getByRole("alert")).toHaveText("Not told now.");
  await expect(brief.getByRole("alert")).toHaveText("No Brief now.");
  await expect(dailyBrief).toBeChecked();

  // A Time, then two Days, of which only the last reaches Praxis: the Time's is still said.
  const unreached = (route: Route) => route.abort();
  const reviewSet = /\/tools\/set_review_time$/;
  const day = review.getByRole("combobox", { name: "Day", exact: true });
  const time = review.getByLabel("Time", { exact: true });
  const before = await time.inputValue();
  // The hold set last takes the first call.
  const dayLost = await holdCall(page, reviewSet, unreached);
  const timeLost = await holdCall(page, reviewSet, unreached);
  await time.fill("09:30");
  await time.blur();
  await timeLost.asked();
  await day.selectOption("tuesday");
  await day.selectOption("wednesday");
  timeLost.letGo();
  await dayLost.asked();
  const through = page.waitForResponse(reviewSet);
  dayLost.letGo();
  expect((await (await through).json()).ok).toBe(true);
  await drawn(page);
  await expect(day).toHaveValue("wednesday");
  await expect(time).toHaveValue(before);
  await expect(review.getByRole("alert")).toBeVisible();
  // What was said before them has gone.
  await expect(settings.getByRole("alert")).toHaveCount(1);
});

test("a zone, a Day or a Time refused is said no more once one picked after it in the same field, before its answer, goes through", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Chosen over");
  await page.goto("/");
  const unreached = (route: Route) => route.abort();

  const general = await openSettings(page, "General");
  const zone = general.getByRole("combobox", { name: "This Context", exact: true });
  const zones = general.getByRole("listbox", { name: "Time zones", exact: true });
  const lost = await holdCall(page, ZONE_SET, unreached);
  for (const name of ["Asia/Tokyo", "Europe/Paris"]) {
    await zone.fill(name);
    await expect(zones.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(zone).toHaveValue(name);
  }
  await lost.asked();
  const paris = page.waitForResponse(ZONE_SET);
  lost.letGo();
  expect((await (await paris).json()).ok).toBe(true);
  await drawn(page);
  await expect(zone).toHaveValue("Europe/Paris");
  await expect(general.getByRole("alert")).toHaveCount(0);

  const settings = await showSection(page, "Brief and Review");
  const review = settings.getByRole("group", { name: "Review, each week", exact: true });
  const day = review.getByRole("combobox", { name: "Day", exact: true });
  const time = review.getByLabel("Time", { exact: true });
  const reviewSet = /\/tools\/set_review_time$/;
  const choices = [
    () => day.selectOption("monday"),
    () => day.selectOption("tuesday"),
    async () => {
      await time.fill("09:30");
      await time.blur();
    },
    async () => {
      await time.fill("10:30");
      await time.blur();
    },
  ];
  for (const [first, second] of [choices.slice(0, 2), choices.slice(2)] as [
    () => Promise<unknown>,
    () => Promise<unknown>,
  ][]) {
    const refused = await holdCall(page, reviewSet, unreached);
    await first();
    await refused.asked();
    await second();
    const through = page.waitForResponse(reviewSet);
    refused.letGo();
    expect((await (await through).json()).ok).toBe(true);
    await drawn(page);
    await expect(settings.getByRole("alert")).toHaveCount(0);
  }
  expect(await callContextTool(page, id, "get_settings", {})).toMatchObject({
    time_zone: "Europe/Paris",
    review_day: "tuesday",
    review_time: "10:30",
  });

  // Of two fields, the first one's is still said: nothing was picked in its place.
  const refused = await holdCall(page, reviewSet, unreached);
  await day.selectOption("friday");
  await refused.asked();
  await time.fill("11:30");
  await time.blur();
  const through = page.waitForResponse(reviewSet);
  refused.letGo();
  expect((await (await through).json()).ok).toBe(true);
  await drawn(page);
  await expect(review.getByRole("alert")).toBeVisible();
  await expect(day).toHaveValue("tuesday");
});
