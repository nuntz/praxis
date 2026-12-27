import type { Page } from "@playwright/test";
import { capInTheWay } from "@praxis/domain";
import { answered, drawnAfresh } from "./coming-back.ts";
import { madeUnheard, REASON, refuse, UNREACHED, unreached } from "./entry-page-kept.ts";
import {
  behindMore,
  callContextTool,
  capStandIn,
  closeSettings,
  contextRow,
  drawn,
  expect,
  openSettings,
  retireFromRow,
  sentTo,
  showTab,
  switcherOf,
  switchTo,
  test,
  timesSaid,
} from "./fixtures.ts";
import {
  anotherTab,
  endedAway,
  MAYBE,
  REFUSED,
  SINCE,
  saidNowhere,
  sentHeld,
  toAgent,
  WORDS,
} from "./message-kept.ts";

// What is typed to the Agent is its Context's (section 8.2): it stays through a switch of Context,
// however it comes about, and a Message on its way does to it what it does with no switch. What is
// said of one not sent is in e2e/message-not-sent.spec.ts.

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

test("words typed to the Agent and not sent are in the composer after a switch of Context and back, each Context its own, and the focus is not", async ({
  page,
}, testInfo) => {
  const { composer, other, leave, back, elsewhere } = await toAgent(page, testInfo, "Draft");
  await composer.fill("Ask about the paint");
  await leave();
  await expect(other).toHaveValue("");
  await other.fill(SINCE);

  await back();
  await expect(composer).toHaveValue("Ask about the paint");
  await expect(composer).not.toBeFocused();
  await switchTo(page, elsewhere);
  await expect(other).toHaveValue(SINCE);
  await expect(other).not.toBeFocused();
});

test("words typed to the Agent stay through a Notification's tap for another Context, and through their Context retired and brought back", async ({
  page,
}, testInfo) => {
  const { composer, other, name, tapElsewhere, back } = await toAgent(page, testInfo, "Tapped");
  await composer.fill(SINCE);
  await tapElsewhere();
  await expect(other).toHaveValue("");
  await back();
  await expect(composer).toHaveValue(SINCE);
  await expect(composer).not.toBeFocused();

  await openSettings(page, "Contexts");
  await retireFromRow(page, name);
  await expect(switcherOf(page)).not.toHaveAccessibleName(`Context: ${name}`);
  await openSettings(page, "Contexts");
  await behindMore(contextRow(page, name), name, "Bring back");
  await expect(contextRow(page, name).getByText(/Retired/)).toHaveCount(0);
  await closeSettings(page);
  await back();
  await expect(composer).toHaveValue(SINCE);
  await expect(composer).not.toBeFocused();
});

test("words typed to the Agent, the network lost before a switch of Context and back after it, are in the composer", async ({
  page,
}, testInfo) => {
  const { conversation, composer, leave, name } = await toAgent(page, testInfo, "Unplugged");
  await composer.fill(SINCE);
  await page.context().setOffline(true);
  const offline = conversation.getByText(/^No network: the Conversation needs one\./);
  await expect(offline).toBeVisible();
  await leave();
  await switchTo(page, name);
  await expect(offline).toBeVisible();
  await page.context().setOffline(false);
  await expect(composer).toHaveValue(SINCE);
});

test("a new time zone leaves the words typed to the Agent, the focus and the caret where they were", async ({
  page,
}, testInfo) => {
  const { composer, id } = await toAgent(page, testInfo, "Zoned");
  await showTab(page, testInfo, "Agent");
  await composer.fill(SINCE);
  await composer.evaluate((field) => (field as HTMLTextAreaElement).setSelectionRange(4, 4));
  const attention = page.locator("#attention .attention-said");
  await expect(attention).toBeAttached();
  await drawnAfresh(page, id, "Asia/Tokyo", attention);
  await expect(composer).toHaveValue(SINCE);
  await expect(composer).toBeFocused();
  expect(await composer.evaluate((field) => (field as HTMLTextAreaElement).selectionStart)).toBe(4);
});

for (const { named: how, ends } of [
  { named: "made", ends: undefined },
  { named: "made, its answer lost,", ends: madeUnheard },
]) {
  test(`a Message ${how} while another Context is shown is in its Conversation once, only what was typed since is in the composer, and nothing is said of it`, async ({
    page,
  }, testInfo) => {
    const screen = await toAgent(page, testInfo, "Made away");
    const { composer, messages, made, leave, back } = screen;
    const call = await sentHeld(page, screen, ends);
    await composer.press("ControlOrMeta+End");
    await composer.press("Shift+Enter");
    await composer.pressSequentially(SINCE);
    await anotherTab(page, testInfo, screen);
    await leave();
    await answered(page, "send_message", call);
    await saidNowhere(page, screen);
    // Its Run ended, so on coming back the Agent is at work on nothing.
    await expect
      .poll(async () => (await runsOf(page, screen.id)).map(({ ended }) => ended))
      .toEqual(["answered"]);

    const spoken = await timesSaid(page, /./);
    await back();
    await saidNowhere(page, screen);
    // The switcher says which Context is shown by its own name, and no region says anything.
    expect(await spoken()).toBe(0);
    await showTab(page, testInfo, "Agent");
    await expect(composer).toHaveValue(SINCE);
    await expect(messages.filter({ hasText: WORDS })).toHaveCount(1);
    await saidNowhere(page, screen);
    expect(await made()).toEqual([WORDS]);
  });
}

/** Every Run in the Context. */
async function runsOf(page: Page, id: string) {
  const { items } = await callContextTool(page, id, "list_runs", {});
  return items as { ended: string | null }[];
}

for (const { named: how, ends, says } of [
  { named: "refused", ends: refuse, says: REFUSED },
  { named: "never reaching Praxis", ends: unreached, says: `${MAYBE} ${UNREACHED}` },
]) {
  test(`a Message ${how} while another Context is shown leaves its words, and what was typed since, under why, and sent again goes to its own Context`, async ({
    page,
  }, testInfo) => {
    const screen = await toAgent(page, testInfo, "Not sent");
    const { composer, other, line, sendButton, messages, made, leave, back } = screen;
    const call = await sentHeld(page, screen, ends);
    await composer.press("ControlOrMeta+End");
    await composer.pressSequentially(" and the brush");
    await leave();
    await answered(page, "send_message", call);
    // Nothing of it in the other Context, whose composer is its own.
    await saidNowhere(page, screen);
    await expect(other).toHaveValue("");

    await back();
    await expect(line).toHaveText(says);
    await expect(composer).toHaveValue(`${WORDS} and the brush`);
    await expect(composer).not.toBeFocused();
    await sendButton.click();
    await expect(line).toHaveCount(0);
    await expect(composer).toHaveValue("");
    await expect(messages.first()).toContainText(`${WORDS} and the brush`);
    expect(await made()).toEqual([`${WORDS} and the brush`]);
  });
}

test("a Message still on its way as the person is back leaves Send off, and accepted then takes its words out", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Still out");
  const { composer, sendButton, messages, line, leave, back } = screen;
  const call = await sentHeld(page, screen);
  await leave();
  await back();
  await expect(composer).toHaveValue(WORDS);
  await expect(sendButton).toBeDisabled();
  await answered(page, "send_message", call);
  await expect(composer).toHaveValue("");
  await expect(messages.filter({ hasText: WORDS })).toHaveCount(1);
  await expect(line).toHaveCount(0);
});

test("a Message still on its way as the person is back, refused then, says why by its reason alone, once", async ({
  page,
}, testInfo) => {
  const screen = await toAgent(page, testInfo, "Refused back");
  const { composer, sendButton, line, leave, back } = screen;
  const call = await sentHeld(page, screen, refuse);
  await leave();
  await back();
  await expect(sendButton).toBeDisabled();
  const spoken = await timesSaid(page, REASON);
  await answered(page, "send_message", call);
  await expect(line).toHaveText(REASON);
  await expect(composer).toHaveValue(WORDS);
  await expect(sendButton).toBeEnabled();
  expect(await spoken()).toBe(1);
});

test("a Message refused at the cap while another Context is shown is said by the cap's Notice alone, and the cap raised, its words are in the composer", async ({
  page,
}, testInfo) => {
  const cap = await capStandIn(page, false);
  const screen = await toAgent(page, testInfo, "Capped");
  const { conversation, composer, line, back } = screen;
  await endedAway(page, screen, async (route) => {
    cap.reached = true;
    const error = { code: "refused", message: REASON, in_the_way: [capInTheWay(20)] };
    await route.fulfill({ json: { ok: false, error } });
  });
  // The spend is read for it, so the cap's Notice shows at once, in every Context's Conversation.
  const notice = conversation.getByTestId("spend-notice");
  await expect(notice).toBeVisible();
  await anotherTab(page, testInfo, screen);
  await back();
  await saidNowhere(page, screen);
  await showTab(page, testInfo, "Agent");
  await expect(notice).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect(composer).toHaveCount(0);

  cap.reached = false;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(composer).toHaveValue(WORDS);
  await saidNowhere(page, screen);
});

test("a draft kept in one Context sends nothing by itself", async ({ page }, testInfo) => {
  const { composer, leave, back } = await toAgent(page, testInfo, "Unsent");
  const sent = sentTo(page, "send_message");
  await composer.fill(SINCE);
  await leave();
  await back();
  await drawn(page);
  await expect(composer).toHaveValue(SINCE);
  expect(sent).toEqual([]);
});
