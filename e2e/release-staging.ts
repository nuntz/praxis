import type { Page, TestInfo } from "@playwright/test";
import { contextOfOwn, expect } from "./fixtures.ts";

// A newer Release staged for one journey's browser alone (section 8.8). The journey Worker serves a
// service worker of another Release to a browser carrying its cookie
// (apps/worker/test/journey-worker.ts): the browser installs it, and it claims the screen open.

/** The cookie the journey Worker stages a newer Release by, its value naming the Release. */
const STAGED_RELEASE = "praxis-journey-release";

/** The button, named by its visible words. */
export function releaseButton(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: "New Release Reload", exact: true });
}

/** The Context switcher, in the top bar. */
export function switcher(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: /^Context: / });
}

/** Wait until a service worker controls the screen: its first claim, never a Release. */
export async function controlled(page: Page) {
  await expect(switcher(page)).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Open the screen on a Context of this journey's own, controlled by a service worker: the Context. */
export async function openControlled(page: Page, testInfo: TestInfo) {
  const made = await contextOfOwn(page, testInfo, "Release");
  await page.goto("/");
  await controlled(page);
  return made;
}

/**
 * Stage a newer Release, named `release`, and have the browser look for it, as it does on its own
 * and the screen asks it to; it is ready once its service worker has kept its screen and claimed
 * this one.
 */
export async function stageRelease(page: Page, release: string) {
  await page
    .context()
    .addCookies([{ name: STAGED_RELEASE, value: release, url: new URL("/", page.url()).href }]);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) throw new Error("No service worker is registered");
    await registration.update();
  });
}

/** Mark the page as it is, so a journey knows once it has been reloaded. */
export async function markBeforeReload(page: Page) {
  await page.evaluate(() => {
    (window as { beforeReload?: boolean }).beforeReload = true;
  });
}

/**
 * Wait until the page marked has been reloaded, and the new screen drawn on its Context: its
 * switcher in the page, shown or not. A search the reload brings back hides the top bar on a phone
 * (section 8.4), so waiting for the switcher to be seen passed only in the moment before the search
 * was back.
 */
export async function reloaded(page: Page) {
  await page.waitForFunction(() => !(window as { beforeReload?: boolean }).beforeReload);
  await expect(
    page
      .getByRole("banner", { includeHidden: true })
      .getByRole("button", { name: /^Context: /, includeHidden: true }),
  ).toBeAttached();
}

/** Stage a Release, and tap the button once it shows, the new screen drawn once it has reloaded. */
export async function reloadIntoRelease(page: Page, release: string) {
  await stageRelease(page, release);
  await expect(releaseButton(page)).toBeVisible();
  await markBeforeReload(page);
  await releaseButton(page).click();
  await reloaded(page);
}
