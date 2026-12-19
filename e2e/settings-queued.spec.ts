import type { Route } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  expect,
  holdCall,
  openSettings,
  test,
} from "./fixtures.ts";

// The changes of a section of Settings go one after another (section 8.6): each is weighed against
// what was asked last, not what was answered last, and what one was refused with is said until a
// change made after it was said goes through.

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
