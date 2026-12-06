import type { Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  enterSearch,
  entryAction,
  expect,
  onPhone,
  openJournal,
  openSettings,
  showTab,
  test,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import { fakeVoice } from "./voice-fake.ts";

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
 * it: the first install's claim, which is never a Release. The Context made.
 */
async function openControlled(page: Page, testInfo: TestInfo) {
  const made = await contextOfOwn(page, testInfo, "Release");
  await page.goto("/");
  await expect(switcher(page)).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  return made;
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

/** The box the button opens before a reload would lose something, named by its first line. */
function lossBox(page: Page) {
  return page.getByRole("alertdialog", {
    name: "A reload would lose what only this screen holds:",
  });
}

test("words in the composers: the tap asks first, naming each; Not yet, Escape and a press outside keep them; Lose them and reload reloads", async ({
  page,
}, testInfo) => {
  const { name } = await openControlled(page, testInfo);
  const { composer } = await openJournal(page, testInfo);
  await composer.fill("Half a thought about the boiler");
  await showTab(page, testInfo, "Agent");
  const toAgent = page.getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true });
  await toAgent.fill("And a question for later");
  await stageRelease(page, "words");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "false");

  await button.click();
  const box = lossBox(page);
  await expect(box).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  // Each thing on a line of its own, in its holder's words.
  const lines = box.getByRole("listitem");
  await expect(lines).toHaveCount(2);
  await expect(lines.filter({ hasText: "Your words in the Journal's composer" })).toHaveCount(1);
  await expect(lines.filter({ hasText: "Your words to the Agent" })).toHaveCount(1);
  const notYet = box.getByRole("button", { name: "Not yet", exact: true });
  await expect(notYet).toBeFocused();
  await expect(
    box.getByRole("button", { name: "Lose them and reload", exact: true }),
  ).toBeVisible();
  // Under the button, drawn as a menu is: a surface box with a rule border.
  const at = await boxOf(button);
  const under = await boxOf(box);
  expect(under.y).toBeGreaterThanOrEqual(at.y + at.height);
  expect(await box.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe("1px");

  // Not yet keeps them, the focus back on the button.
  await notYet.click();
  await expect(box).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(toAgent).toHaveValue("And a question for later");

  // Escape closes it too, and is spent there.
  await button.click();
  await expect(notYet).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(button).toBeFocused();

  // So does a press outside it, under it.
  await button.click();
  const drawnAt = await boxOf(box);
  await page.mouse.click(drawnAt.x + drawnAt.width / 2, drawnAt.y + drawnAt.height + 40);
  await expect(box).toHaveCount(0);
  await expect(button).toHaveAttribute("aria-expanded", "false");

  // Lose them and reload reloads into the new Release, the words gone with the old screen.
  await button.click();
  await markBeforeReload(page);
  await box.getByRole("button", { name: "Lose them and reload", exact: true }).click();
  await reloaded(page);
  await expect(releaseButton(page)).toHaveCount(0);
  const after = await openJournal(page, testInfo);
  await expect(after.composer).toHaveValue("");
});

test("a Call going: the box says a reload ends it, and goes as the Call ends; End and reload ends it and reloads", async ({
  page,
}, testInfo) => {
  const letGo = await holdTheCall(testInfo);
  try {
    const voice = await fakeVoice(page);
    const { name } = await openControlled(page, testInfo);
    const conversation = page.getByRole("region", { name: "Conversation" });
    const callButton = conversation.getByRole("button", {
      name: `Start a Call with the Agent in ${name}`,
      exact: true,
    });
    const startCall = async () => {
      await showTab(page, testInfo, "Agent");
      await expect(callButton).toBeEnabled();
      const started = page.waitForResponse(/\/tools\/start_call$/);
      await callButton.click();
      expect((await (await started).json()).ok).toBe(true);
      await expect(
        conversation.getByRole("region", { name: `Call in ${name}`, exact: true }),
      ).toBeVisible();
    };
    await startCall();
    await stageRelease(page, "call");
    const button = releaseButton(page);
    await expect(button).toBeVisible();

    await button.click();
    const box = lossBox(page);
    await expect(box.getByRole("listitem")).toHaveText([
      "Reloading ends the Call. Reload once the Call is over, or end it now.",
    ]);
    await expect(box.getByRole("button", { name: "End and reload", exact: true })).toBeVisible();
    await expect(box.getByRole("button", { name: "Lose them and reload" })).toHaveCount(0);

    // The Call ending meanwhile takes its line, and with nothing left at stake the box closes.
    const ended = page.waitForResponse(/\/tools\/end_call$/);
    await voice.end("content");
    await ended;
    await expect(box).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute("aria-expanded", "false");

    // Words in the Journal's composer and a Call again: End and reload ends the Call, and reloads.
    const { composer } = await openJournal(page, testInfo);
    await composer.fill("Notes from the Call");
    await startCall();
    await button.click();
    await expect(box.getByRole("listitem")).toHaveCount(2);
    await markBeforeReload(page);
    // The Call is reported ended before the screen goes, whose reload leaves no answer to read.
    const hungUp = page.waitForResponse(/\/tools\/end_call$/);
    await box.getByRole("button", { name: "End and reload", exact: true }).click();
    const reported = await hungUp;
    expect(reported.request().postDataJSON()).toMatchObject({ ended: "hung_up" });
    expect(reported.ok()).toBe(true);
    await reloaded(page);
    await showTab(page, testInfo, "Agent");
    await expect(callButton).toBeEnabled();
  } finally {
    letGo();
  }
});

test("unsaved words on an Entry's page, with no network and no Offline Copy: the box names them and says the Journal and Attention go until the network is back", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const { record } = await callContextTool(page, id, "record_entry", { words: "Plant the bulbs" });
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  await (await entryAction(entry, "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  await opened
    .getByRole("textbox", { name: "The Entry's words", exact: true })
    .fill("Plant the bulbs, and the garlic");
  await stageRelease(page, "entry-page");
  await expect(releaseButton(page)).toBeVisible();
  await page.context().setOffline(true);

  await releaseButton(page).click();
  const box = lossBox(page);
  await expect(box.getByRole("listitem")).toHaveText([
    "Your changes to an Entry's words, not saved",
  ]);
  await expect(
    box.getByText(
      "With no network and no Offline Copy, the Journal and Attention go until the network is back.",
      { exact: true },
    ),
  ).toBeVisible();
  // Left open, so the journey's accessibility check reads the box, in light and in dark.
});

test("a field in Settings typed into and not saved is named; typed back as it was, the tap reloads at once", async ({
  page,
}, testInfo) => {
  await openControlled(page, testInfo);
  const spend = await openSettings(page, "Spend");
  const field = spend.getByLabel("Monthly cap, US dollars", { exact: true });
  await expect(field).not.toHaveValue("");
  const was = await field.inputValue();
  await field.fill("123");
  await stageRelease(page, "settings");
  const button = releaseButton(page);
  await button.click();
  await expect(lossBox(page).getByRole("listitem")).toHaveText([
    "What you typed in Settings, not saved",
  ]);
  await lossBox(page).getByRole("button", { name: "Not yet", exact: true }).click();

  await field.fill(was);
  await markBeforeReload(page);
  await button.click();
  await reloaded(page);
  await expect(lossBox(page)).toHaveCount(0);
});
