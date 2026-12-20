import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextWith,
  enterSearch,
  entryAction,
  expect,
  holdCall,
  holdNext,
  lastShown,
  makeContext,
  onPhone,
  openJournal,
  openSettings,
  opensPage,
  settled,
  showSection,
  showTab,
  slowAnimations,
  test,
} from "./fixtures.ts";
import { holdTheCall } from "./one-call.ts";
import {
  controlled,
  markBeforeReload,
  openControlled,
  releaseButton,
  reloaded,
  stageRelease,
  switcher,
} from "./release-staging.ts";
import { fakeVoice } from "./voice-fake.ts";

// A newer Release of the screen is noticed by the screen open, and one tap reloads into it
// (section 8.8). Each journey stages a Release for its own browser alone, for real
// (release-staging.ts). When the screen asks for one, on opening, in view and every 15 minutes, is
// the PWA's own test's (apps/pwa/test/release-watch.test.ts): here the journey asks, as the browser
// does on its own.

/** The cookie the journey Worker answers the screen slowly by, its value the wait in ms. */
const SLOW_SCREEN = "praxis-journey-slow-screen";

/** The stand-in for Access's cookie of a lapsed sign-in (e2e/sign-in.spec.ts). */
const LAPSED = "praxis-stand-in-signed-out";

/** What the box says with no network and no Offline Copy. */
const NO_NETWORK_NO_COPY =
  "With no network and no Offline Copy, the Journal and Attention go until the network is back.";

/** The gear that opens Settings, in the main screen's top bar. */
function gear(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });
}

/** The status the top bar says a Release is ready by, there from the start. */
function releaseStatus(page: Page) {
  return page.getByRole("banner").getByRole("status");
}

/** The names of what the service worker keeps of a Release's screen. */
function keptScreens(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await caches.keys()).filter((name) => name.startsWith("praxis-screen-")),
  );
}

test("a Release arrives: the button shows in the top bar, before Settings, or on a line of its own on a phone, and its status says so once", async ({
  page,
}, testInfo) => {
  await openControlled(page, testInfo);
  // The first claim showed nothing, and the status is there, empty, from the start.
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

test("below 1200px a Release ready takes a line of its own under the bar, the switcher keeping its width and the Attention button its place, on the main screen and in Settings", async ({
  page,
}, testInfo) => {
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 720, height: 800 });
  const name = `Everything about the house on the hill ${crypto.randomUUID().slice(0, 8)}`;
  const made = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  await lastShown(page, made.id);
  await page.goto("/");
  await controlled(page);
  const banner = page.getByRole("banner");
  const attention = banner.getByRole("button", { name: /^Attention/ });
  const onMain = await boxOf(switcher(page));
  const before = {
    switcher: onMain,
    gear: await boxOf(gear(page)),
    attention: onPhone(testInfo) ? null : await boxOf(attention),
  };

  await stageRelease(page, "below-1200");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  // Nothing on the first line moves as its line appears: the switcher keeps its name's width.
  expect({
    switcher: await boxOf(switcher(page)),
    gear: await boxOf(gear(page)),
    attention: onPhone(testInfo) ? null : await boxOf(attention),
  }).toEqual(before);
  const shown = await boxOf(button);
  expect(shown.y).toBeGreaterThanOrEqual(onMain.y + onMain.height);
  // At its own width, from the bar's start, where the mark starts.
  const mark = await boxOf(banner.getByRole("heading", { name: "Praxis", exact: true }));
  expect(shown.x).toBeCloseTo(mark.x, 0);

  // In Settings too, the switcher where the main screen has it, as wide as Settings' bar lets it
  // be with no line under it: it has no Attention button there. On a phone a name this long is cut
  // sooner, by as much as Done is wider than the gear whose place it takes.
  await openSettings(page, "Devices");
  await expect(button).toBeVisible();
  const inSettings = await boxOf(switcher(page));
  expect([inSettings.x, inSettings.y]).toEqual([onMain.x, onMain.y]);
  const done = await boxOf(banner.getByRole("button", { name: "Done", exact: true }));
  const wider = onPhone(testInfo) ? done.width - before.gear.width : 0;
  expect(inSettings.width).toBeGreaterThanOrEqual(onMain.width - wider - 0.5);
  expect((await boxOf(button)).y).toBeGreaterThanOrEqual(onMain.y + onMain.height);
  if (onPhone(testInfo)) {
    // And back on the main screen, where its line would put the switcher under the mark.
    await closeSettings(page);
    await expect(button).toBeVisible();
    expect(await boxOf(switcher(page))).toEqual(onMain);
  }
});

test("from 1200px up the Release button stays in the bar's line, before Done in Settings", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The desktop is the desktop's Device.");
  await openControlled(page, testInfo);
  const bar = await boxOf(page.getByRole("banner"));
  await openSettings(page, "Devices");
  await stageRelease(page, "desktop-settings");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  const shown = await boxOf(button);
  const context = await boxOf(switcher(page));
  const done = await boxOf(page.getByRole("banner").getByRole("button", { name: "Done" }));
  expect(shown.y + shown.height / 2).toBeCloseTo(context.y + context.height / 2, 0);
  expect(shown.x).toBeGreaterThan(context.x + context.width);
  expect(shown.x + shown.width).toBeLessThanOrEqual(done.x);
  expect(await boxOf(page.getByRole("banner"))).toEqual(bar);
});

test("the Release button's box, open, stays under its button as the window crosses 1200px either way", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only a desktop's window crosses 1200px.");
  await page.setViewportSize({ width: 1024, height: 800 });
  await openControlled(page, testInfo);
  const { composer } = await openJournal(page, testInfo);
  await composer.fill("Half a thought about the gutters");
  await stageRelease(page, "crossing");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  await button.click();
  const box = lossBox(page);
  await expect(box).toBeVisible();
  await expectUnder(box, button);

  // Into the bar's line, at its end: the box goes with it.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(box).toBeVisible();
  await expectUnder(box, button);
  // Back on a line of its own: the box opens from the button's start again.
  await page.setViewportSize({ width: 1024, height: 800 });
  await expectUnder(box, button);
  expect((await boxOf(box)).x).toBeCloseTo((await boxOf(button)).x, 0);
});

test("in Settings below 1200px, a Call going takes a line of its own, the mark and the switcher where the main screen has them, and holds its place as a Release arrives, the box following its button up as the Call ends", async ({
  page,
}, testInfo) => {
  const letGo = await holdTheCall(testInfo);
  try {
    await fakeVoice(page);
    if (!onPhone(testInfo)) await page.setViewportSize({ width: 720, height: 800 });
    const { name } = await openControlled(page, testInfo);
    const banner = page.getByRole("banner");
    const mark = banner.getByRole("heading", { name: "Praxis", exact: true });
    await showTab(page, testInfo, "Agent");
    const conversation = page.getByRole("region", { name: "Conversation" });
    const callButton = conversation.getByRole("button", {
      name: `Start a Call with the Agent in ${name}`,
      exact: true,
    });
    await expect(callButton).toBeEnabled();
    const started = page.waitForResponse(/\/tools\/start_call$/);
    await callButton.click();
    expect((await (await started).json()).ok).toBe(true);
    const onMain = { mark: await boxOf(mark), switcher: await boxOf(switcher(page)) };
    // Words kept, so the box stays open once the Call has gone.
    const { composer } = await openJournal(page, testInfo);
    await composer.fill("A line about the gutters");

    await openSettings(page, "Devices");
    const onACall = banner.getByRole("button", { name: "On a Call", exact: true });
    await expect(onACall).toBeVisible();
    expect({ mark: await boxOf(mark), switcher: await boxOf(switcher(page)) }).toEqual(onMain);
    const call = await boxOf(onACall);
    expect(call.y).toBeGreaterThanOrEqual(onMain.switcher.y + onMain.switcher.height);

    await stageRelease(page, "call-in-settings");
    const button = releaseButton(page);
    await expect(button).toBeVisible();
    expect(await boxOf(onACall)).toEqual(call);
    expect({ mark: await boxOf(mark), switcher: await boxOf(switcher(page)) }).toEqual(onMain);
    expect((await boxOf(button)).y).toBeGreaterThanOrEqual(call.y + call.height);

    // The box open, the Call ending takes its line away: the box follows its button up a line.
    await button.click();
    const box = lossBox(page);
    await expect(box).toBeVisible();
    await expectUnder(box, button);
    await page.evaluate(() => window.__voiceFake.end("The Agent ended it"));
    await expect(onACall).toBeHidden();
    await expect(box).toBeVisible();
    await expectUnder(box, button);
  } finally {
    letGo();
  }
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

test("with no network and no Offline Copy, and nothing else at stake, the tap asks, saying the Journal and Attention go until the network is back; Lose them and reload opens the new Release's kept screen", async ({
  page,
}, testInfo) => {
  await openControlled(page, testInfo);
  await stageRelease(page, "offline");
  await expect(releaseButton(page)).toBeVisible();
  await expect.poll(() => keptScreens(page)).toEqual([expect.stringMatching(/-offline$/)]);

  await page.context().setOffline(true);
  await releaseButton(page).click();
  const box = lossBox(page);
  await expect(box).toBeVisible();
  await expect(box.getByRole("listitem")).toHaveCount(0);
  await expect(box.getByText(NO_NETWORK_NO_COPY, { exact: true })).toBeVisible();
  await expect(box.getByRole("button", { name: "Not yet", exact: true })).toBeFocused();
  await markBeforeReload(page);
  await box.getByRole("button", { name: "Lose them and reload", exact: true }).click();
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

/** The box opens just under its button, and stays there as the button moves, with no resize. */
async function expectUnder(box: Locator, button: Locator) {
  await expect(async () => {
    const at = await boxOf(button);
    const drawn = await boxOf(box);
    expect(drawn.y).toBeGreaterThanOrEqual(at.y + at.height);
    expect(drawn.y).toBeLessThanOrEqual(at.y + at.height + 16);
    expect(drawn.x).toBeLessThanOrEqual(at.x + at.width);
    expect(drawn.x + drawn.width).toBeGreaterThanOrEqual(at.x);
  }).toPass({ timeout: 2000 });
}

test("words in the composers: the tap asks first, naming each; Not yet, Escape and a press outside keep them, and the letter keys do nothing in it; Lose them and reload reloads", async ({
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
  if (onPhone(testInfo)) {
    // On the phone's 16px gutter, either side, as its button is.
    const screen = page.viewportSize();
    if (!screen) throw new Error("The phone has a size");
    expect(under.x).toBeGreaterThanOrEqual(16);
    expect(under.x + under.width).toBeLessThanOrEqual(screen.width - 16);
  }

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

  // The screen's letter keys do nothing in it, as in an open menu (section 8.11): none closes it
  // or takes the focus out of it.
  await button.click();
  await expect(notYet).toBeFocused();
  // Each key counted as it reaches the page, so what stays as it was is after a key pressed.
  await page.evaluate(() => {
    const pressed: string[] = [];
    Object.assign(window, { lettersPressed: pressed });
    document.addEventListener("keydown", (event) => pressed.push(event.key));
  });
  for (const key of ["r", "m", "a"]) {
    await page.keyboard.press(key);
    // A frame for what the key would do once handled.
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(box, `after ${key}`).toBeVisible();
    await expect(notYet, `after ${key}`).toBeFocused();
  }
  expect(
    await page.evaluate(() => (window as unknown as { lettersPressed: string[] }).lettersPressed),
  ).toEqual(["r", "m", "a"]);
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
  await expect(box.getByText(NO_NETWORK_NO_COPY, { exact: true })).toBeVisible();
  // Left open, so the journey's accessibility check reads the box, in light and in dark.
});

test("a Task typed on an Entry's page and not added is named; added, the tap reloads at once", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const { record } = await callContextTool(page, id, "record_entry", { words: "Sort the shed" });
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  await (await entryAction(entry, "Add a Task", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  const field = opened.getByRole("textbox", { name: "New Task for this Entry", exact: true });
  await field.fill("Oil the hinges");
  await stageRelease(page, "entry-task");
  const button = releaseButton(page);
  await button.click();
  const box = lossBox(page);
  await expect(box.getByRole("listitem")).toHaveText(["Your new Task for an Entry, not added"]);
  await box.getByRole("button", { name: "Not yet", exact: true }).click();

  const added = page.waitForResponse(/\/tools\/add_task$/);
  await opened.getByRole("button", { name: "Add", exact: true }).click();
  expect((await (await added).json()).ok).toBe(true);
  await expect(field).toHaveValue("");
  await markBeforeReload(page);
  await slowAnimations(page);
  await button.click();
  await reloaded(page);
  // The new screen opens the Entry's page again once its read is in, so the journey ends on it,
  // faded in: half drawn, its words fail the accessibility check, as they did on CI's runner.
  await expect(opened).toBeVisible();
  await settled(opened);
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

test("the cap it has, typed another way and sent, is nothing typed and not saved: the tap reloads at once", async ({
  page,
}, testInfo) => {
  await openControlled(page, testInfo);
  const spend = await openSettings(page, "Spend");
  const field = spend.getByLabel("Monthly cap, US dollars", { exact: true });
  await expect(field).not.toHaveValue("");
  await field.fill(`$${await field.inputValue()}`);
  await field.press("Enter");
  await stageRelease(page, "same-cap");
  await markBeforeReload(page);
  await releaseButton(page).click();
  await reloaded(page);
  await expect(lossBox(page)).toHaveCount(0);
});

/** A Connection of its own in this Context, made as the setup wizard would, and its row. */
async function connectionIn(page: Page, contextId: string) {
  const name = `Agent ${crypto.randomUUID().slice(0, 8)}`;
  const { record } = await callDeploymentTool(page, "create_connection", {
    name,
    context_id: contextId,
    reading_only: false,
  });
  return { id: record.id as string, name };
}

test("a name and a cap refused in Settings are named in the Release button's box, as what is typed and not saved", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const { name } = await connectionIn(page, id);
  const refused = (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } });
  await page.route(/\/tools\/(rename_connection|set_spend_cap)$/, refused);
  await stageRelease(page, "refused");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  const namedInTheBox = async (shown: Locator) => {
    await expect(shown.getByRole("alert")).toHaveText("Not now.");
    await button.click();
    await expect(lossBox(page).getByRole("listitem")).toHaveText([
      "What you typed in Settings, not saved",
    ]);
  };

  const connections = await openSettings(page, "Connections");
  await connections.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  const field = connections.getByRole("textbox", { name: `Name of ${name}`, exact: true });
  await field.fill("Never kept");
  await field.press("Enter");
  await namedInTheBox(connections);
  await lossBox(page).getByRole("button", { name: "Not yet", exact: true }).click();
  await field.press("Escape");

  const spend = await showSection(page, "Spend");
  const cap = spend.getByLabel("Monthly cap, US dollars", { exact: true });
  await expect(cap).not.toHaveValue("");
  await cap.fill("123.45");
  await cap.press("Enter");
  await namedInTheBox(spend);
});

/** Mark a Connection to end, from behind its row's More in Connections, as the person does. */
async function markToEnd(page: Page, name: string) {
  const connections = await openSettings(page, "Connections");
  const row = connections.getByTestId("connection-row").filter({
    has: page.getByText(name, { exact: true }),
  });
  await row.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await page
    .getByRole("menu", { name: `More for ${name}`, exact: true })
    .getByRole("menuitem", { name: "End", exact: true })
    .click();
  await expect(
    row.getByText("Ends when you leave Connections. Its address stops working.", { exact: true }),
  ).toBeVisible();
  return row;
}

/** Whether a Connection, by its id, is still listed: one ended is not. */
async function listed(page: Page, id: string): Promise<boolean> {
  const { items } = await callDeploymentTool(page, "list_connections", {});
  return items.some((connection: { id: string }) => connection.id === id);
}

test("a Connection marked to end in Settings: the tap sends it, as leaving Connections does, and after the reload it is ended", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const connection = await connectionIn(page, id);
  await markToEnd(page, connection.name);
  await stageRelease(page, "marks");
  const button = releaseButton(page);
  await expect(button).toBeVisible();

  await markBeforeReload(page);
  // Marked to end is nothing a reload loses: the tap reloads at once, once the mark is sent.
  const ending = page.waitForResponse(/\/end_connection$/);
  await button.click();
  // Its answer came before the reload, whose new page has no body of it left to read.
  expect((await ending).ok()).toBe(true);
  await reloaded(page);
  expect(await listed(page, connection.id)).toBe(false);
  await expect(
    page.getByRole("region", { name: "Connections", exact: true }).getByText(connection.name),
  ).toHaveCount(0);
});

test("a mark the tap could not send is said as leaving says it, and the screen stays", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const connection = await connectionIn(page, id);
  await markToEnd(page, connection.name);
  await stageRelease(page, "unreached");
  const button = releaseButton(page);
  await expect(button).toBeVisible();

  // The network fails the send, though the Device says it has one.
  await page.route(/\/end_connection$/, (route) => route.abort("internetdisconnected"), {
    times: 1,
  });
  await markBeforeReload(page);
  await button.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Praxis could not be reached: nothing was ended.",
  );
  await expect(button).toHaveText("New Release · Reload");
  expect(await page.evaluate(() => (window as { beforeReload?: boolean }).beforeReload)).toBe(true);
  expect(await listed(page, connection.id)).toBe(true);

  // Sent once, the mark is spent, as leaving spends it: the next tap reloads.
  await button.click();
  await reloaded(page);
  expect(await listed(page, connection.id)).toBe(true);
});

test("a fault on the way, as an answer no tool gave, is said, and the button is as it was for another tap", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const connection = await connectionIn(page, id);
  await markToEnd(page, connection.name);
  await stageRelease(page, "fault");
  const button = releaseButton(page);
  await expect(button).toBeVisible();

  // Something on the way answers in a tool's place, as a page of its own.
  await page.route(
    /\/end_connection$/,
    (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>Not Praxis</p>" }),
    { times: 1 },
  );
  await markBeforeReload(page);
  await button.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Something went wrong on the way to the reload, so the screen stayed.",
  );
  await expect(button).toHaveText("New Release · Reload");
  await expect(button).not.toHaveAttribute("aria-busy", "true");
  expect(await page.evaluate(() => (window as { beforeReload?: boolean }).beforeReload)).toBe(true);

  await button.click();
  await reloaded(page);
});

test("a mark sent as the sign-in has lapsed: the reload goes on to Access's login page, and back once signed in", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const connection = await connectionIn(page, id);
  await markToEnd(page, connection.name);
  await stageRelease(page, "marks-lapsed");
  const button = releaseButton(page);
  await expect(button).toBeVisible();

  // For the whole Deployment, its tools too, not only the section's address.
  await page
    .context()
    .addCookies([{ name: LAPSED, value: "yes", url: new URL("/", page.url()).href }]);
  await button.click();
  await page.getByRole("link", { name: "Sign in as the person" }).click();
  await expect(switcher(page)).toBeVisible();
  await expect(releaseButton(page)).toHaveCount(0);
  // The mark never reached Praxis, and is spent, as leaving spends it.
  expect(await listed(page, connection.id)).toBe(true);
});

test("an Unsent write on its way is not waited for: the tap reloads, and the new screen sends it", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const { journal, composer } = await openJournal(page, testInfo);
  await expect(composer).toHaveAccessibleName(/^Record an Entry in Release /);
  await stageRelease(page, "unsent");
  const button = releaseButton(page);
  await expect(button).toBeVisible();

  await page.context().setOffline(true);
  await composer.fill("Noted on the train");
  await journal.getByRole("button", { name: "Record" }).click();
  await expect(journal.getByTestId("unsent-entry")).toHaveCount(1);
  // Back online, its send is held on its way, never answered.
  let asked!: () => void;
  const sending = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(/\/tools\/record_entry$/, () => asked(), { times: 1 });
  await page.context().setOffline(false);
  await sending;

  await markBeforeReload(page);
  await button.click();
  await reloaded(page);
  await expect
    .poll(async () => (await callContextTool(page, id, "list_entries", {})).items.length)
    .toBe(1);
});

test("with no network, marks in Settings are named in the box, one line; Lose them and reload sends nothing", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const connection = await connectionIn(page, id);
  await markToEnd(page, connection.name);
  await stageRelease(page, "marks-offline");
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  await expect.poll(() => keptScreens(page)).toEqual([expect.stringMatching(/-marks-offline$/)]);

  await page.context().setOffline(true);
  await button.click();
  const box = lossBox(page);
  await expect(box.getByRole("listitem")).toHaveText([
    "What you marked in Settings, not sent with no network: a Connection to end",
  ]);
  await markBeforeReload(page);
  await box.getByRole("button", { name: "Lose them and reload", exact: true }).click();
  await reloaded(page);
  await page.context().setOffline(false);
  expect(await listed(page, connection.id)).toBe(true);
});

test("a Task's title, saved as its field loses the focus to the button, is let finish before the reload", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Water the fern"]);
  const [fern] = tasks;
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Water the fern") }).click();
  const opened = attention.getByRole("dialog", { name: "Water the fern" });
  await opened.getByRole("textbox", { name: "Title" }).fill("Water the ferns");
  await stageRelease(page, "on-its-way");
  const button = releaseButton(page);
  await expect(button).toBeVisible();

  // The title is sent as the tap takes the focus, and held on its way.
  const renaming = await holdCall(page, /\/tools\/rename_task$/);
  await markBeforeReload(page);
  await slowAnimations(page);
  await button.click();
  await renaming.asked();
  // The button says it reloads, and the screen waits for the title's answer.
  await expect(page.getByRole("banner").getByRole("button", { name: /^Reloading/ })).toBeVisible();
  expect(await page.evaluate(() => (window as { beforeReload?: boolean }).beforeReload)).toBe(true);
  renaming.letGo();
  await reloaded(page);
  const { title } = await callContextTool(page, id, "get_task", { id: fern?.id });
  expect(title).toBe("Water the ferns");
  // The new screen opens the Task's page again once its read is in, so the journey ends on it,
  // faded in: half drawn, its words fail the accessibility check, as an Entry's page's did.
  const reopened = attention.getByRole("dialog", { name: "Water the ferns", exact: true });
  await expect(reopened).toBeVisible();
  await settled(reopened);
});

/** A Task's page open with its title typed and not yet sent, and a Release staged: its button. */
async function titleTypedWithRelease(page: Page, testInfo: TestInfo, release: string) {
  await contextWith(page, testInfo, ["Water the fern"]);
  await page.goto("/");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Water the fern") }).click();
  const opened = attention.getByRole("dialog", { name: "Water the fern" });
  await opened.getByRole("textbox", { name: "Title" }).fill("Water the ferns");
  await stageRelease(page, release);
  const button = releaseButton(page);
  await expect(button).toBeVisible();
  return { opened, button };
}

test("a write on its way that fails keeps the screen to say so, the button there for another tap", async ({
  page,
}, testInfo) => {
  const { opened, button } = await titleTypedWithRelease(page, testInfo, "write-fails");
  // The title is sent as the tap takes the focus, held, then never reaches Praxis.
  let fail!: () => void;
  const failing = new Promise<void>((resolve) => {
    fail = resolve;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(
    /\/tools\/rename_task$/,
    async (route) => {
      asked();
      await failing;
      await route.abort();
    },
    { times: 1 },
  );
  await markBeforeReload(page);
  await button.click();
  await wasAsked;
  fail();

  await expect(button).toBeVisible();
  await expect(button).not.toHaveAttribute("aria-busy", "true");
  await expect(opened).toBeVisible();
  expect(await page.evaluate(() => (window as { beforeReload?: boolean }).beforeReload)).toBe(true);
});

test("words typed while the reload waits on a write are asked about before it goes", async ({
  page,
}, testInfo) => {
  const { button } = await titleTypedWithRelease(page, testInfo, "typed-meanwhile");
  const renaming = await holdCall(page, /\/tools\/rename_task$/);
  await markBeforeReload(page);
  await button.click();
  await renaming.asked();

  const { composer } = await openJournal(page, testInfo);
  await composer.fill("A thought meanwhile");
  renaming.letGo();

  await expect(lossBox(page).getByRole("listitem")).toHaveText([
    "Your words in the Journal's composer",
  ]);
  await expect(composer).toHaveValue("A thought meanwhile");
  expect(await page.evaluate(() => (window as { beforeReload?: boolean }).beforeReload)).toBe(true);
});

test("a change in Settings queued behind one on its way lands before the reload", async ({
  page,
}, testInfo) => {
  const { id } = await openControlled(page, testInfo);
  const settings = await openSettings(page, "Brief and Review");
  const review = settings.getByRole("group", { name: "Review, each week", exact: true });
  const time = review.getByLabel("Time", { exact: true });
  const day = review.getByRole("combobox", { name: "Day", exact: true });
  await stageRelease(page, "queued");
  await expect(releaseButton(page)).toBeVisible();

  // The time is sent as its field is left for the Day and held; the Day waits behind it, unsent.
  const answer = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/set_review_time$`));
  await time.fill("18:30");
  await time.press("Shift+Tab");
  await answer.asked();
  await day.selectOption("friday");
  await markBeforeReload(page);
  await releaseButton(page).click();
  await answer.release();

  await reloaded(page);
  expect(await callContextTool(page, id, "get_settings", {})).toMatchObject({
    review_day: "friday",
    review_time: "18:30",
  });
});
