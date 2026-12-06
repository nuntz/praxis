import type { Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  openSettings,
  test,
} from "./fixtures.ts";

// A newer Release of the screen is noticed by the screen open, and one tap reloads into it
// (section 8.8). The journey Worker serves a service worker of another Release to a browser
// carrying its cookie (apps/worker/test/journey-worker.ts), so each journey stages a Release for
// its own browser alone, for real: the browser installs it, and it claims the screen open. When the
// screen asks for one, on opening, in view and every 15 minutes, is the PWA's own test's
// (apps/pwa/test/release-watch.test.ts): here the journey asks, as the browser does on its own.

/** The cookie the journey Worker stages a newer Release by, its value naming the Release. */
const STAGED_RELEASE = "praxis-journey-release";
/** The cookie the journey Worker answers the screen slowly by, its value the wait in ms. */
const SLOW_SCREEN = "praxis-journey-slow-screen";

/** The button, named by its visible words. */
function releaseButton(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: "New Release Reload", exact: true });
}

/** The gear that opens Settings, in the main screen's top bar. */
function gear(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });
}

/** The Context switcher, in the top bar. */
function switcher(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: /^Context: / });
}

/** The status the top bar says a Release is ready by, there from the start. */
function releaseStatus(page: Page) {
  return page.getByRole("banner").getByRole("status");
}

/**
 * Open the screen on a Context of this journey's own, and wait until a service worker controls
 * it: the first install's claim, which is never a Release.
 */
async function openControlled(page: Page, testInfo: TestInfo) {
  await contextOfOwn(page, testInfo, "Release");
  await page.goto("/");
  await expect(switcher(page)).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/**
 * Stage a newer Release, named `release`, and have the browser look for it, as it does on its own
 * and the screen asks it to; it is ready once its service worker has kept its screen and claimed
 * this one.
 */
async function stageRelease(page: Page, release: string) {
  await page
    .context()
    .addCookies([{ name: STAGED_RELEASE, value: release, url: new URL("/", page.url()).href }]);
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) throw new Error("No service worker is registered");
    await registration.update();
  });
}

/** The names of what the service worker keeps of a Release's screen. */
function keptScreens(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await caches.keys()).filter((name) => name.startsWith("praxis-screen-")),
  );
}

/** Mark the page as it is, so a journey knows once it has been reloaded. */
async function markBeforeReload(page: Page) {
  await page.evaluate(() => {
    (window as { beforeReload?: boolean }).beforeReload = true;
  });
}

async function reloaded(page: Page) {
  await page.waitForFunction(() => !(window as { beforeReload?: boolean }).beforeReload);
  await expect(switcher(page)).toBeVisible();
}

test("a Release arrives: the button shows in the top bar, before Settings, or on a line of its own on a phone, and its status says so once", async ({
  page,
}, testInfo) => {
  await openControlled(page, testInfo);
  // The first install's claim showed nothing, and the status is there, empty, from the start.
  await expect(releaseButton(page)).toHaveCount(0);
  await expect(releaseStatus(page)).toHaveText("");
  const before = await boxOf(switcher(page));

  await stageRelease(page, "arrives");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveAccessibleDescription("A new Release of Praxis is ready");
  await expect(button).toHaveText("New Release · Reload");
  await expect(releaseStatus(page)).toHaveText("A new Release of Praxis is ready");

  const shown = await boxOf(button);
  const context = await boxOf(switcher(page));
  // Its line appearing moves nothing under a finger aimed at the switcher.
  expect(context).toEqual(before);
  if (onPhone(testInfo)) {
    // On a line of its own under the bar, at its own width and with its full words.
    expect(shown.y).toBeGreaterThanOrEqual(context.y + context.height);
    expect(shown.height).toBe(44);
    const bar = await boxOf(page.getByRole("banner"));
    expect(shown.x + shown.width).toBeLessThan(bar.x + bar.width * 0.75);
  } else {
    // In the bar's line, just before Settings.
    const settings = await boxOf(gear(page));
    expect(shown.x + shown.width).toBeLessThanOrEqual(settings.x);
    expect(shown.y + shown.height / 2).toBeCloseTo(settings.y + settings.height / 2, 0);
    expect(shown.height).toBe(40);
    const next = await button.evaluate((element) => element.nextElementSibling?.ariaLabel);
    expect(next).toBe("Settings");
  }
  // Drawn as the Call button is: a surface pill with a rule edge, its words in ink at 700.
  const drawn = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { weight: style.fontWeight, edge: style.borderTopWidth };
  });
  expect(drawn).toEqual({ weight: "700", edge: "1px" });

  // A second Release while it shows changes nothing.
  await stageRelease(page, "arrives-again");
  await expect(page.getByRole("banner").getByRole("button", { name: /^New Release/ })).toHaveCount(
    1,
  );
  await expect(button).toHaveText("New Release · Reload");
  await expect(releaseStatus(page)).toHaveText("A new Release of Praxis is ready");
});

test("Settings' own top bar shows the button: in its bar on a desktop, on a line of its own below about 900px", async ({
  page,
}, testInfo) => {
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 860, height: 800 });
  await openControlled(page, testInfo);
  await openSettings(page, "Devices");
  const before = await boxOf(switcher(page));

  await stageRelease(page, "in-settings");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  const shown = await boxOf(button);
  const context = await boxOf(switcher(page));
  expect(context).toEqual(before);
  expect(shown.y).toBeGreaterThanOrEqual(context.y + context.height);

  if (onPhone(testInfo)) return;
  // Wider, it sits in Settings' bar beside the switcher.
  await page.setViewportSize({ width: 1280, height: 800 });
  const wide = await boxOf(button);
  const wideContext = await boxOf(switcher(page));
  expect(wide.y + wide.height / 2).toBeCloseTo(wideContext.y + wideContext.height / 2, 0);
  expect(wide.x).toBeGreaterThan(wideContext.x + wideContext.width);
});

test("a tap reloads into the new Release at once, saying so while it waits on the network, and the button is gone", async ({
  page,
}, testInfo) => {
  await openControlled(page, testInfo);
  await stageRelease(page, "tapped");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  // The earlier Release's screen is let go once the new one's service worker has taken over.
  await expect.poll(() => keptScreens(page)).toEqual([expect.stringMatching(/-tapped$/)]);
  await openJournal(page, testInfo);

  // A slow network holds the screen's answer: the button says it reloads, then that it waits.
  await page
    .context()
    .addCookies([{ name: SLOW_SCREEN, value: "7000", url: new URL("/", page.url()).href }]);
  await markBeforeReload(page);
  // A locator waits out a navigation under way, so the page notes what the button says meanwhile,
  // for this tab, which keeps it across the reload.
  await page.evaluate(() => {
    const said: string[] = [];
    new MutationObserver(() => {
      const button = [...document.querySelectorAll("header button")].find((each) =>
        each.textContent?.startsWith("Reloading"),
      );
      if (!button) return;
      const now = `${button.textContent} busy=${button.getAttribute("aria-busy")} opacity=${getComputedStyle(button).opacity}`;
      if (said.at(-1) === now) return;
      said.push(now);
      sessionStorage.setItem("praxis.e2e.reloading", JSON.stringify(said));
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await button.click();

  await reloaded(page);
  const said = await page.evaluate(() => sessionStorage.getItem("praxis.e2e.reloading"));
  // Dimmed only by the press itself as it lands, then at full strength and busy.
  expect(JSON.parse(said ?? "[]")).toEqual([
    expect.stringMatching(/^Reloading… busy=true opacity=/),
    "Reloading, waiting on the network… busy=true opacity=1",
  ]);
  // The new screen is the new Release's, and asked for a newer one on opening: there is none.
  expect(await keptScreens(page)).toEqual([expect.stringMatching(/-tapped$/)]);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())?.update();
  });
  await expect(releaseButton(page)).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("button", { name: /^Reloading/ })).toHaveCount(0);
});

test("with no network a tap opens the new Release's kept screen", async ({ page }, testInfo) => {
  await openControlled(page, testInfo);
  await stageRelease(page, "offline");
  await expect(releaseButton(page)).toBeVisible();

  await page.context().setOffline(true);
  await markBeforeReload(page);
  await releaseButton(page).click();
  await reloaded(page);
  await expect(
    page.getByText(/^No network: recording an Entry and finishing a Task/),
  ).toBeVisible();
  // Only the new Release's screen is kept, and it is the one that opened.
  await expect.poll(() => keptScreens(page)).toEqual([expect.stringMatching(/-offline$/)]);
  const { composer } = await openJournal(page, testInfo);
  await expect(composer).toBeVisible();
  await expect(releaseButton(page)).toHaveCount(0);
});

test("on a phone the status is said only while the top bar is shown, not while the search hides it", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's search hides the top bar");
  await openControlled(page, testInfo);
  const { journal } = await openJournal(page, testInfo);
  await enterSearch(page);
  await expect(page.getByRole("banner")).toBeHidden();

  await stageRelease(page, "searching");
  // Ready, as its service worker took over, but the bar and the button in it are hidden.
  await expect.poll(() => keptScreens(page)).toEqual([expect.stringMatching(/-searching$/)]);
  const status = page
    .getByRole("banner", { includeHidden: true })
    .getByRole("status", { includeHidden: true });
  await expect(status).toHaveText("");

  await journal.getByRole("button", { name: "Back to the Journal" }).click();
  await expect(releaseButton(page)).toBeVisible();
  await expect(releaseStatus(page)).toHaveText("A new Release of Praxis is ready");
});
