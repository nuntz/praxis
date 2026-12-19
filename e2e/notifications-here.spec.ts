import type { Page } from "@playwright/test";
import { contextOfOwn, drawn, expect, holdCall, openSettings, test } from "./fixtures.ts";

// Notifications switched on and off on this Device beside its other changes (section 8.10). The
// browser's push service, its permission and the Deployment's key are stood in for, since a journey
// can be given none of them.

// Its routes stand in for the server's answers, and the push service's stand-in for the service
// worker's registration.
test.use({ serviceWorkers: "block" });

/** What the stand-in for the browser's push service holds and was asked, on the page. */
type PushStandIn = {
  /** How often the person was asked for the permission. */
  asked: number;
  /** The endpoint of the subscription this browser has, or null. */
  endpoint: string | null;
};

/**
 * Stand in for the push service, the person giving the permission when asked, and for a Deployment
 * with a key: without one the journeys' Worker switches no Notifications on.
 */
async function pushStandIn(page: Page) {
  await page.addInitScript(() => {
    const push: PushStandIn = { asked: 0, endpoint: null };
    Object.assign(window, { push });
    Notification.requestPermission = async () => {
      push.asked += 1;
      return "granted";
    };
    let made = 0;
    let key: ArrayBuffer | null = null;
    const subscription = () => {
      const { endpoint } = push;
      if (endpoint === null) return null;
      return {
        options: { applicationServerKey: key },
        toJSON: () => ({ endpoint, keys: { p256dh: "QQ", auth: "QQ" } }),
        unsubscribe: async () => {
          // Long enough for the person to turn the switch again before the browser has given it up.
          await new Promise((done) => setTimeout(done, 1_000));
          push.endpoint = null;
          return true;
        },
      };
    };
    const registration = {
      active: null,
      update: async () => {},
      pushManager: {
        getSubscription: async () => subscription(),
        subscribe: async (options: { applicationServerKey: Uint8Array<ArrayBuffer> }) => {
          key = options.applicationServerKey.slice().buffer;
          made += 1;
          push.endpoint = `https://push.example/${made}`;
          return subscription();
        },
      },
    };
    Object.defineProperties(navigator.serviceWorker, {
      ready: { value: Promise.resolve(registration) },
      getRegistration: { value: async () => registration },
    });
  });
  await page.route(/\/tools\/list_devices$/, async (route) => {
    const response = await route.fetch();
    const { value } = await response.json();
    await route.fulfill({ response, json: { ok: true, value: { ...value, push_key: "QUJD" } } });
  });
  await page.route(/\/tools\/set_device_notifications$/, async (route) => {
    const { id, on } = route.request().postDataJSON();
    const record = {
      id,
      name: "Chrome on Linux",
      notifications: on,
      offline_copy: false,
      seen: new Date().toISOString(),
    };
    await route.fulfill({ json: { ok: true, value: { record, effects: [] } } });
  });
  await page.route(/\/tools\/remove_device$/, (route) =>
    route.fulfill({ json: { ok: true, value: { record: null, effects: [] } } }),
  );
  return () =>
    page.evaluate(() => {
      const { asked, endpoint } = (window as unknown as { push: PushStandIn }).push;
      return { asked, endpoint };
    });
}

test("Notifications switched on while another change of this Device is out ask for the permission at the press, and are on once it is their turn", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Asked at once");
  const push = await pushStandIn(page);
  await page.goto("/");
  const devices = await openSettings(page, "Devices");
  const copy = devices.getByRole("switch", { name: "Offline Copy on this Device", exact: true });
  const notifications = devices.getByRole("switch", { name: "Notifications on this Device" });

  const out = await holdCall(page, /\/tools\/set_device_offline_copy$/);
  await copy.press("Space");
  await out.asked();
  await notifications.press("Space");
  await drawn(page);
  expect(await push(), "with the Offline Copy's change out").toMatchObject({
    asked: 1,
    endpoint: null,
  });
  const on = page.waitForResponse(/\/tools\/set_device_notifications$/);
  out.letGo();
  expect((await (await on).json()).ok).toBe(true);
  await expect(notifications).toBeEnabled();
  await expect(notifications).toBeChecked();
  expect(await push()).toMatchObject({ asked: 1, endpoint: "https://push.example/1" });
});

test("Notifications switched on as soon as this Device is removed are on with a subscription the browser still has", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Removed and on");
  const push = await pushStandIn(page);
  await page.goto("/");
  const devices = await openSettings(page, "Devices");
  const notifications = devices.getByRole("switch", { name: "Notifications on this Device" });
  await notifications.press("Space");
  const row = devices.getByTestId("device-row").filter({ hasText: "This Device" });
  await expect(row).toBeVisible();

  // Turned on again as soon as it reads off.
  await row.getByRole("button", { name: /^Remove / }).click();
  await expect(notifications).not.toBeChecked();
  const on = page.waitForRequest(/\/tools\/set_device_notifications$/);
  await notifications.press("Space");
  const { subscription } = (await on).postDataJSON();
  await expect(notifications).toBeEnabled();
  await expect(notifications).toBeChecked();
  // Past the time the one before takes to be given up, which the browser no longer has.
  await page.waitForTimeout(1_200);
  const second = "https://push.example/2";
  expect((await push()).endpoint, "the subscription the browser has").toBe(second);
  expect(subscription.endpoint, "the subscription sent").toBe(second);
});
