import type { Page, Route, TestInfo, WebSocketRoute } from "@playwright/test";
import {
  callContextTool,
  capStandIn,
  conversationOfOwn,
  drawn,
  entryAction,
  expect,
  heard,
  holdAgentMessages,
  holdCall,
  onPhone,
  openJournal,
  showTab,
  test,
  timesSaid,
} from "./fixtures.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

// What the Conversation shows it also says (section 8.11), once, through one region at the
// screen's level that is there all along, outside the Conversation's column: "Agent working" as a
// Message is sent, an answer once whole, with a pause after each block and cell, and as its
// opening when long, a failed Run, a problem its foot shows, shown offline once its line shows, a
// Run's transcript not saved, the network gone and the cap reached, the same words again each time
// they come. Each journey has a Context of its own, so what it hears is its own. A Call's start and
// ends are in e2e/call.spec.ts, a Run's fold in e2e/run-fold.spec.ts.

/**
 * Refuse the next call to a tool, with `words` as its refusal, as a refusal not at the cap: once
 * let go, so the journey can move the screen while it is out.
 */
function refuseNext(page: Page, tool: string, words: string) {
  return holdCall(page, new RegExp(`/tools/${tool}$`), (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: words } } }),
  );
}

/**
 * Drop the live channel, once it rejoins and the newest page is read afresh: whether the words
 * `region` held as it dropped were said again meanwhile.
 */
async function saidAgainOnRejoining(page: Page, region: ReturnType<typeof heard>) {
  const words = await region.textContent();
  await region.evaluate((element, said) => {
    const counted = window as unknown as { saidAgain: number };
    counted.saidAgain = 0;
    new MutationObserver(() => {
      if (element.textContent === said) counted.saidAgain++;
    }).observe(element, { childList: true, characterData: true, subtree: true });
  }, words);
  return async (channel: WebSocketRoute | undefined) => {
    const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
    await channel?.close();
    await readAfresh;
    await drawn(page);
    return page.evaluate(() => (window as unknown as { saidAgain: number }).saidAgain);
  };
}

test("a Message sent is said to be at work on, and its answer is said once whole, with a pause after each block, cell and row", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Paused");
  const agent = await holdAgentMessages(page);
  const { send } = await open();
  await send(
    `Say: The **boathouse** is booked ${tag}\n\n- milk\n- eggs!\n\n| Day | Room |\n|---|---|\n| Mon | Boathouse |`,
  );

  await expect.poll(agent.held).toBe(1);
  await expect(heard(page, "Agent working")).toBeVisible();
  await expect(heard(page, /^The Agent answered: /)).toHaveCount(0);
  agent.release();
  await expect(heard(page, /^The Agent answered: /)).toHaveText(
    `The Agent answered: The boathouse is booked ${tag}. milk. eggs! Day, Room. Mon, Boathouse.`,
  );
});

test("a long answer is said as its first paragraph, cut at 40 words, and told there is more", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Long");
  const { send } = await open();
  // Fifty words, then a paragraph more.
  const opening = ["Plan", tag, ...Array.from({ length: 48 }, (_, at) => `step${at + 1}`)];
  await send(`Say: ${opening.join(" ")}.\n\nAnd a paragraph more ${tag}.`);

  await expect(heard(page, /^The Agent answered: /)).toHaveText(
    `The Agent answered: ${opening.slice(0, 40).join(" ")} … and more in the Conversation.`,
  );
});

test("an answer is said while the Conversation is behind another tab, or under Attention in between", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Elsewhere");
  const agent = await holdAgentMessages(page);
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 900, height: 800 });
  const { conversation, send } = await open();
  await send(`Say: Out of sight ${tag}.`);
  await expect.poll(agent.held).toBe(1);

  if (onPhone(testInfo)) {
    await showTab(page, testInfo, "Journal");
    await expect(conversation).toBeHidden();
  } else {
    await page.getByRole("button", { name: /^Attention/ }).click();
    await expect(page.locator("#conversation")).toHaveAttribute("inert", "");
  }
  agent.release();
  await expect(heard(page, `The Agent answered: Out of sight ${tag}.`)).toBeVisible();
});

test("an answer that comes while the person is in an Entry's page is said once they leave it", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Paged");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: `Paint the shed ${tag}`,
  });
  const agent = await holdAgentMessages(page);
  const { send } = await open();
  await send(`Say: Under the page ${tag}.`);
  await expect.poll(agent.held).toBe(1);
  await expect(heard(page, "Agent working")).toBeVisible();

  const { journal } = await openJournal(page, testInfo);
  await (await entryAction(journal.locator(`[id="entry-${record.id}"]`), "Edit", testInfo)).click();
  const opened = page.getByRole("dialog", { name: /^The Entry of / });
  await expect(
    opened.getByRole("textbox", { name: "The Entry's words", exact: true }),
  ).toBeFocused();
  agent.release();
  // The answer is shown, behind its tab on a phone, and not said while the page is all the person
  // can reach.
  await expect(
    page.locator("#conversation .from-agent").filter({ hasText: `Under the page ${tag}.` }),
  ).toHaveCount(1);
  await drawn(page);
  await expect(heard(page, "Agent working")).toBeVisible();
  await expect(heard(page, /^The Agent answered: /)).toHaveCount(0);

  // Left, the page says what came meanwhile.
  await page.keyboard.press("Escape");
  await expect(opened).toHaveCount(0);
  await expect(heard(page, `The Agent answered: Under the page ${tag}.`)).toBeVisible();
});

test("an answer and a failed Run are each said once, and not again when the newest Messages are read afresh", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Once");
  // The live channel as it goes, so the journey can drop it.
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  const { conversation, send } = await open();

  await send(`Say: Booked ${tag}.`);
  const answer = heard(page, `The Agent answered: Booked ${tag}.`);
  await expect(answer).toBeVisible();
  expect(await (await saidAgainOnRejoining(page, answer))(channel)).toBe(0);

  await send(`Unreachable once: is the van booked ${tag}`);
  const failed = heard(
    page,
    "The model could not be reached, so the Agent did not answer. Your Message is kept.",
  );
  await expect(failed).toBeVisible();
  // Shown under the Message too, where it is no status of its own.
  await expect(
    conversation.getByRole("list", { name: "Messages" }).getByText(/could not be reached/),
  ).toBeVisible();
  await expect(conversation.getByRole("status")).toHaveCount(0);
  expect(await (await saidAgainOnRejoining(page, failed))(channel)).toBe(0);
});

test("a Message refused while the Conversation is behind another tab, or under Attention in between, is said once, and not again as its problem line shows", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Refused");
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 900, height: 800 });
  const { conversation, send } = await open();
  const words = `Made up for the journey: not sent ${tag}.`;
  const refusal = await refuseNext(page, "send_message", words);
  const said = await timesSaid(page, words);
  await send(`Say: Out of sight ${tag}.`);
  await refusal.asked();

  const attention = page.getByRole("button", { name: /^Attention/ });
  if (onPhone(testInfo)) {
    await showTab(page, testInfo, "Journal");
    await expect(conversation).toBeHidden();
  } else {
    await attention.click();
    await expect(page.locator("#conversation")).toHaveAttribute("inert", "");
  }
  refusal.letGo();
  await expect(heard(page, words)).toBeVisible();
  expect(await said()).toBe(1);

  // Shown again, the Conversation draws the problem, which is no live region of its own: it is
  // not said again.
  if (onPhone(testInfo)) await showTab(page, testInfo, "Agent");
  else await attention.click();
  const problem = conversation.getByText(words, { exact: true });
  await expect(problem).toBeVisible();
  await expect(conversation.getByRole("alert")).toHaveCount(0);
  await expect(conversation.locator("[aria-live]").filter({ hasText: words })).toHaveCount(0);
  await drawn(page);
  expect(await said()).toBe(1);
});

test("a Try again refused is said once", async ({ page }, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Retried");
  const { conversation, send } = await open();
  await send(`Unreachable once: is the hall free ${tag}`);
  const tryAgain = conversation.getByRole("button", { name: "Try again", exact: true });
  await expect(tryAgain).toBeVisible();

  const words = `Made up for the journey: not tried again ${tag}.`;
  const refusal = await refuseNext(page, "retry_run", words);
  const said = await timesSaid(page, words);
  refusal.letGo();
  await tryAgain.click();
  await expect(conversation.getByText(words, { exact: true })).toBeVisible();
  await expect(heard(page, words)).toBeVisible();
  await drawn(page);
  expect(await said()).toBe(1);
});

test("the newest Messages' read refused is said once, and not again as it is refused afresh", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Unread");
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  const { conversation } = await open();
  await expect(
    conversation.getByText(`Nothing said to the Agent in Unread ${tag} yet.`, { exact: true }),
  ).toBeVisible();

  // Every read of the newest page refused from here on, each time the live channel rejoins.
  const words = `Made up for the journey: not read ${tag}.`;
  await page.route(/\/tools\/list_messages$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: words } } }),
  );
  const said = await timesSaid(page, words);
  for (const _ of [1, 2]) {
    const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
    await channel?.close();
    await readAfresh;
    await expect(conversation.getByText(words, { exact: true })).toBeVisible();
    await expect(conversation.getByRole("alert")).toHaveCount(0);
    await drawn(page);
    expect(await said()).toBe(1);
  }
  await expect(heard(page, words)).toBeVisible();
});

test("the network gone is said once: by the Notice that takes the focus the composer held, else through the screen's region", async ({
  page,
}, testInfo) => {
  const { open } = await conversationOfOwn(page, testInfo, "Unplugged");
  const { conversation, composer } = await open();
  const noNetwork =
    "No network: the Conversation needs one. The Agent can be reached again once this Device is back online.";
  const notice = conversation.getByText(noNetwork, { exact: true });

  // The focus handed to the Notice reads it: the region says nothing more.
  await composer.focus();
  await page.context().setOffline(true);
  await expect(notice).toBeFocused();
  await expect(heard(page, noNetwork)).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(composer).toBeFocused();

  // With the focus elsewhere, the region says it.
  await composer.blur();
  await page.context().setOffline(true);
  await expect(notice).toBeVisible();
  await expect(heard(page, noNetwork)).toBeVisible();
  await page.context().setOffline(false);
  await expect(composer).toBeVisible();
});

test("the cap reached as a Run ends is said through the screen's region", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Capped");
  // The shared Deployment is never at the cap, so the screen is told the Run reached it.
  const cap = await capStandIn(page, false);
  const agent = await holdAgentMessages(page);
  const { conversation, send } = await open();
  await send(`Say: The last one this month ${tag}.`);
  await expect.poll(agent.held).toBe(1);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  cap.reached = true;
  agent.release();
  await expect(conversation.getByTestId("spend-notice")).toBeVisible();
  await expect(heard(page, /^This month's spend has reached its cap of /)).toBeVisible();
});

test("a problem that comes while the network is gone is said once its line shows again, and not again as it is refused afresh", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Unplugged read");
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  const { conversation } = await open();
  await expect(
    conversation.getByText(`Nothing said to the Agent in Unplugged read ${tag} yet.`, {
      exact: true,
    }),
  ).toBeVisible();

  // Every read of the newest page refused from here on, the first held till the network is gone.
  const words = `Made up for the journey: not read while unplugged ${tag}.`;
  const refused = (route: Route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: words } } });
  await page.route(/\/tools\/list_messages$/, refused);
  const read = await holdCall(page, /\/tools\/list_messages$/, refused);
  const said = await timesSaid(page, words);
  await channel?.close();
  await read.asked();

  // The network gone, the foot's Notice stands in for the problem's line, and says what it would.
  await page.context().setOffline(true);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  const answered = page.waitForResponse(/\/tools\/list_messages$/);
  read.letGo();
  await answered;
  await drawn(page);
  expect(await said()).toBe(0);

  // Back, its line shows the problem, which is said then, once, though the read as the live
  // channel rejoins is refused in the same words.
  await page.context().setOffline(false);
  await expect(conversation.getByText(words, { exact: true })).toBeVisible();
  await expect(heard(page, words)).toBeVisible();
  await drawn(page);
  expect(await said()).toBe(1);
  const readAgain = page.waitForResponse(/\/tools\/list_messages$/);
  await channel?.close();
  await readAgain;
  await drawn(page);
  expect(await said()).toBe(1);
});

/**
 * A failed Run's Save this Run's transcript, in a Conversation of the journey's own, its save
 * refused from now on in words of the journey's.
 */
async function transcriptRefused(page: Page, testInfo: TestInfo) {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Unsaved");
  const { conversation, send } = await open();
  await send(`Unreachable once: is the hall free ${tag}`);
  const save = conversation.getByRole("button", {
    name: "Save this Run's transcript",
    exact: true,
  });
  await expect(save).toBeVisible();
  const words = `Made up for the journey: not saved ${tag}.`;
  await page.route(/\/tools\/save_run_transcript$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: words } } }),
  );
  return { conversation, save, words };
}

test("Save this Run's transcript refused is said through the screen's region, once, its line no alert of its own", async ({
  page,
}, testInfo) => {
  const { conversation, save, words } = await transcriptRefused(page, testInfo);
  const said = await timesSaid(page, words);
  await save.click();
  await expect(conversation.getByText(words, { exact: true })).toBeVisible();
  await expect(conversation.getByRole("alert")).toHaveCount(0);
  await expect(conversation.locator("[aria-live]").filter({ hasText: words })).toHaveCount(0);
  await expect(heard(page, words)).toBeVisible();
  await drawn(page);
  expect(await said()).toBe(1);
});

test("the same words said again are heard again: Save this Run's transcript refused twice alike is said twice", async ({
  page,
}, testInfo) => {
  const { conversation, save, words } = await transcriptRefused(page, testInfo);
  const said = await timesSaid(page, words);
  await save.click();
  await expect(heard(page, words)).toBeVisible();
  await expect.poll(said).toBe(1);

  await save.click();
  await expect.poll(said).toBe(2);
  await expect(conversation.getByText(words, { exact: true })).toHaveCount(1);
});

test("Save this Run's transcript refused while the network is gone is said once its line shows again", async ({
  page,
}, testInfo) => {
  const { conversation, save, words } = await transcriptRefused(page, testInfo);
  // The save held until the network is gone, then refused as every save here is.
  const saving = await holdCall(page, /\/tools\/save_run_transcript$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: words } } }),
  );
  const said = await timesSaid(page, words);
  await save.click();
  await saving.asked();

  // The network gone, nothing of the Conversation shows but its Notice, which says what it would.
  await page.context().setOffline(true);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  const answered = page.waitForResponse(/\/tools\/save_run_transcript$/);
  saving.letGo();
  await answered;
  await drawn(page);
  expect(await said()).toBe(0);

  // Back, its line shows the refusal, which is said then, once.
  await page.context().setOffline(false);
  await expect(conversation.getByText(words, { exact: true })).toBeVisible();
  await expect(heard(page, words)).toBeVisible();
  await drawn(page);
  expect(await said()).toBe(1);
});
