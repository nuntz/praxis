import type { Page, Route } from "@playwright/test";
import { answered } from "./coming-back.ts";
import {
  ADD,
  madeUnheard,
  pageOpen,
  SAVE,
  type Screen,
  type Sent,
  STALE,
  sentOut,
  TITLE,
  TYPED,
  UNREACHED,
  unreached,
  WORDS,
} from "./entry-page-kept.ts";
import {
  callContextTool,
  drawn,
  expect,
  holdCall,
  holdLiveChanges,
  holdNext,
  sentTo,
  test,
} from "./fixtures.ts";

// A Save, or a new Task, of an Entry's page that was made and whose answer was lost counts as made
// once its Entry is found to hold it, with a switch of Context and without, and sent again before
// that it is made once (section 8.4).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/** Whether the page ever said its Entry was changed elsewhere, from here on. */
async function watchStale(page: Page) {
  await page.evaluate((stale) => {
    const seen = window as unknown as { saidStale: boolean };
    seen.saidStale = false;
    new MutationObserver(() => {
      if (document.body.textContent?.includes(stale)) seen.saidStale = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, STALE);
  return () => page.evaluate(() => (window as unknown as { saidStale: boolean }).saidStale);
}

/** The Tasks its Entry has now, by title. */
async function tasksOf(page: Page, { id, entry }: Screen) {
  const { tasks } = await callContextTool(page, id, "get_entry", { id: entry.id });
  return tasks.map((task: { title: string }) => task.title);
}

test("a Save made, its answer lost, closes the page once its Entry is found to hold the words, and never says it was changed elsewhere", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const saidStale = await watchStale(page);
  // A marked line makes a Task, once.
  await screen.field.fill(`${TYPED}\n[] ${TITLE}`);
  const call = await holdCall(page, /\/tools\/edit_entry$/, madeUnheard);
  await screen.save.click();
  await call.asked();
  call.letGo();
  await expect(screen.opened).toHaveCount(0);
  await expect(screen.row.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
  await expect(screen.row).toContainText(TYPED);
  expect(await saidStale()).toBe(false);
  expect(await tasksOf(page, screen)).toEqual([TITLE]);
});

test("a Save made, its answer lost, asks about a Task typed once its Entry is found to hold the words", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await ADD.type(screen);
  const call = await sentOut(page, screen, SAVE, madeUnheard);
  call.letGo();
  await expect(screen.asked).toHaveAccessibleName("Your new Task is not added");
  await expect(screen.alerts).toHaveCount(0);
  await screen.keep.click();
  await expect(screen.title).toBeFocused();
});

test("a Save made, its answer lost, is sent again under its key and made once, where the live channel has not brought it", async ({
  page,
}, testInfo) => {
  const live = await holdLiveChanges(page);
  const screen = await pageOpen(page, testInfo);
  const sent = sentTo(page, "edit_entry");
  const saidStale = await watchStale(page);
  await screen.field.fill(`${TYPED}\n[] ${TITLE}`);
  live.hold();
  const call = await holdCall(page, /\/tools\/edit_entry$/, madeUnheard);
  await screen.save.click();
  await call.asked();
  call.letGo();
  await expect(screen.alerts).toHaveText([UNREACHED]);
  await screen.save.click();
  await expect(screen.opened).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[0]?.key).toEqual(expect.any(String));
  expect(await saidStale()).toBe(false);
  expect(await tasksOf(page, screen)).toEqual([TITLE]);
  live.release();
  await expect(screen.row.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
});

test("words changed after a Save whose answer was lost are still to save once it is found made, and are saved against the new Version", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const saidStale = await watchStale(page);
  const call = await sentOut(page, screen, SAVE, madeUnheard);
  await screen.field.fill(`${TYPED} and the door`);
  call.letGo();
  await expect(
    screen.opened.getByText("Saved. What you typed since is not saved yet.", { exact: true }),
  ).toBeVisible();
  await expect(screen.alerts).toHaveCount(0);
  await screen.save.click();
  await expect(screen.opened).toHaveCount(0);
  expect(await screen.kept()).toBe(`${TYPED} and the door`);
  expect(await saidStale()).toBe(false);
});

test("a Save refused, sent again unchanged, takes a new key, and so does one refused after no answer", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const sent = sentTo(page, "edit_entry");
  // Never reached, then sent again: the same key, which Praxis has not seen.
  const call = await sentOut(page, screen, SAVE, unreached);
  call.letGo();
  await expect(screen.alerts).toHaveText([UNREACHED]);
  const again = await holdCall(page, /\/tools\/edit_entry$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "No." } } }),
  );
  await screen.save.click();
  await again.asked();
  again.letGo();
  // What refused it may be the first's refusal, remembered: sent once more, it is made.
  await expect(screen.opened).toHaveCount(0);
  const keys = sent.map((each) => each.key);
  expect(keys).toHaveLength(3);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
  expect(await screen.kept()).toBe(TYPED);
});

test("a newer Version with exactly the words on the page leaves nothing to save and is no conflict", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const saidStale = await watchStale(page);
  await screen.field.fill(TYPED);
  await expect(screen.save).toBeEnabled();
  await screen.elsewhere("edit_entry", {
    words: TYPED,
    version: screen.entry.version,
    tasks: [],
  });
  await expect(screen.save).toBeDisabled();
  await expect(screen.alerts).toHaveCount(0);
  expect(await saidStale()).toBe(false);
  await screen.leavePage.click();
  await expect(screen.opened).toHaveCount(0);
});

/** Sent, made by Praxis and its answer lost, while another Context is shown. */
async function lostWhileAway(page: Page, screen: Screen, sent: Sent) {
  const call = await sentOut(page, screen, sent, madeUnheard);
  await screen.leave();
  await answered(page, sent.tool, call);
}

for (const sent of [SAVE, ADD]) {
  test(`${sent.named} made while another Context is shown, its answer lost, has closed the page on coming back, with nothing said`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    await lostWhileAway(page, screen, sent);
    await screen.back();
    await sent.made(screen, page);
    await expect(screen.opened).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("a Save made while another Context is shown, its answer lost, asks nothing on coming back about a Task typed", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await ADD.type(screen);
  await lostWhileAway(page, screen, SAVE);
  await screen.backAndRead();
  await SAVE.made(screen, page);
  await ADD.still(screen);
  await expect(screen.save).toBeDisabled();
  await expect(screen.asked).toHaveCount(0);
  await expect(screen.alerts).toHaveCount(0);
});

test("a Save made, its answer lost, its Entry changed again since to other words, leaves the page stale", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await lostWhileAway(page, screen, SAVE);
  await screen.elsewhere("edit_entry", {
    words: "Paint the hall blue",
    version: screen.entry.version + 1,
    tasks: [],
  });
  await screen.back();
  await expect(screen.alerts.filter({ hasText: STALE })).toHaveCount(1);
  await expect(screen.field).toHaveValue(TYPED);
  await expect(screen.save).toBeDisabled();
});

test("a new Task made, its answer lost, leaves its field empty once its Entry is found to hold it, and one changed since stays", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, ADD, madeUnheard);
  call.letGo();
  await expect(screen.opened.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
  await expect(screen.title).toHaveValue("");
  await expect(screen.alerts).toHaveCount(0);
  await expect(screen.opened).toHaveCount(1);

  const next = await holdCall(page, /\/tools\/add_task$/, madeUnheard);
  await screen.title.fill("Open the paint");
  await screen.add.click();
  await next.asked();
  await screen.title.fill("Open the paint tin");
  next.letGo();
  await expect(
    screen.opened.getByRole("checkbox", { name: "Open the paint", exact: true }),
  ).toHaveCount(1);
  await expect(screen.title).toHaveValue("Open the paint tin");
  await expect(screen.alerts).toHaveCount(0);
});

test("Add pressed again after a new Task's answer was lost makes one Task", async ({
  page,
}, testInfo) => {
  const live = await holdLiveChanges(page);
  const screen = await pageOpen(page, testInfo);
  live.hold();
  const call = await sentOut(page, screen, ADD, madeUnheard);
  call.letGo();
  await expect(screen.alerts).toHaveText([UNREACHED]);
  await screen.add.click();
  await expect(screen.title).toHaveValue("");
  await expect(screen.alerts).toHaveCount(0);
  await expect(screen.opened.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
  expect(await tasksOf(page, screen)).toEqual([TITLE]);
  live.release();
  await expect(screen.opened.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
  expect(await screen.kept()).toBe(WORDS);
});

test("a Save found made as the person comes back closes the page and takes no focus that was nowhere", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await lostWhileAway(page, screen, SAVE);
  const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
  await screen.back();
  await read.asked();
  await SAVE.still(screen);
  // As a tap in Safari leaves it, which gives no button the focus.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await read.release();
  await expect(screen.opened).toHaveCount(0);
  await drawn(page);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test("a Save refused for an earlier one of the page's own whose answer was lost is against the Entry as that made it, and never says it was changed elsewhere", async ({
  page,
}, testInfo) => {
  const live = await holdLiveChanges(page);
  const screen = await pageOpen(page, testInfo);
  const saidStale = await watchStale(page);
  live.hold();
  const first = await sentOut(page, screen, SAVE, madeUnheard);
  first.letGo();
  await expect(screen.alerts).toHaveText([UNREACHED]);
  await screen.field.fill(`${TYPED} and the door`);
  const second = await holdCall(page, /\/tools\/edit_entry$/);
  await screen.save.click();
  await second.asked();
  await screen.leave();
  await answered(page, "edit_entry", second);
  await screen.backAndRead();
  await expect(screen.field).toHaveValue(`${TYPED} and the door`);
  await expect(screen.save).toBeEnabled();
  await screen.save.click();
  await expect(screen.opened).toHaveCount(0);
  expect(await screen.kept()).toBe(`${TYPED} and the door`);
  expect(await saidStale()).toBe(false);
});

/** The sign-in lapsed: Praxis takes nothing in. */
const signedOut = (route: Route) => route.fulfill({ status: 401, body: "Sign in." });

for (const sent of [SAVE, ADD]) {
  test(`${sent.named} made, its answer lost, tried again with the sign-in lapsed and once more signed in, is made once`, async ({
    page,
  }, testInfo) => {
    const live = await holdLiveChanges(page);
    const screen = await pageOpen(page, testInfo);
    const keys = sentTo(page, sent.tool);
    live.hold();
    const call = await sentOut(page, screen, sent, madeUnheard);
    call.letGo();
    await expect(screen.alerts).toHaveText([UNREACHED]);

    // Nothing goes through, so the first may still have been made, and its key is kept.
    const address = new RegExp(`/tools/${sent.tool}$`);
    await page.route(address, signedOut);
    await sent.send(screen).click();
    await expect(screen.alerts).toHaveText(["Your sign-in has lapsed."]);
    await sent.still(screen);
    await page.unroute(address);

    await sent.send(screen).click();
    if (sent === SAVE) await expect(screen.opened).toHaveCount(0);
    else await expect(screen.title).toHaveValue("");
    expect(new Set(keys.map((each) => each.key)).size).toBe(1);
    if (sent === ADD) expect(await tasksOf(page, screen)).toEqual([TITLE]);
    else expect(await screen.kept()).toBe(TYPED);
    live.release();
    await sent.made(screen, page);
  });

  test(`${sent.named} never reached, tried again with the sign-in lapsed while another Context is shown, is said by name on coming back as one that may have been made`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    const first = await sentOut(page, screen, sent, unreached);
    first.letGo();
    await expect(screen.alerts).toHaveText([UNREACHED]);
    const address = new RegExp(`/tools/${sent.tool}$`);
    await page.route(address, signedOut);
    const again = await holdCall(page, address, signedOut);
    await sent.send(screen).click();
    await again.asked();
    await screen.leave();
    await answered(page, sent.tool, again);
    await screen.backAndRead();
    await expect(screen.alerts).toHaveText([`${sent.maybe} Your sign-in has lapsed.`]);
    await sent.still(screen);
  });
}
