import type { Page, TestInfo, WebSocketRoute } from "@playwright/test";
import type { Spend } from "@praxis/domain";
import {
  expect,
  heard,
  holdAgentMessages,
  lastShown,
  makeContext,
  showTab,
  test,
} from "./fixtures.ts";

// In the Conversation, what removes itself, or is read again, hands the keyboard's focus on, so the
// next Tab goes on from where the person was and a screen reader keeps its place (sections 8.4 and
// 8.5). Each act is made from the keyboard, as the person who needs it makes it. Each journey has a
// Context of its own, so the Messages it reads are its own. A Call's start is in e2e/call.spec.ts.

/** A Context of the journey's own, its Conversation in view: on a phone, by its tab. */
async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `${named} ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "teal" });
  await lastShown(page, context.id);
  return {
    tag,
    open: async () => {
      await page.goto("/");
      await showTab(page, testInfo, "Agent");
      const conversation = page.getByRole("region", { name: "Conversation" });
      const composer = conversation.getByRole("textbox", {
        name: `Message the Agent in ${name}`,
        exact: true,
      });
      return { conversation, composer };
    },
  };
}

/** Two frames, so what a read changed is drawn. */
function drawn(page: Page) {
  return page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

test("reading the newest Messages again keeps a Run's fold open and its focus where it was", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Rejoined");
  // The live channel as it goes, so the journey can drop it.
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  const { conversation, composer } = await open();
  await composer.fill(`Record: Ring the plumber ${tag}`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const fold = messages.last().locator("details");
  const summary = fold.locator("summary");
  await expect(summary).toHaveText("1 tool used");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(fold).toHaveAttribute("open", "");

  // The live channel drops and rejoins, and the newest page is read afresh.
  const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
  await channel?.close();
  await readAfresh;
  await drawn(page);
  await expect(fold).toHaveAttribute("open", "");
  await expect(summary).toBeFocused();
});

test("a Notice taking the composer's place takes the focus it held, and the composer takes it back", async ({
  page,
}, testInfo) => {
  const { open } = await conversationOfOwn(page, testInfo, "Unplugged");
  const { conversation, composer } = await open();
  await composer.focus();

  await page.context().setOffline(true);
  const notice = conversation.getByText(/^No network: the Conversation needs one\./);
  await expect(notice).toBeFocused();

  await page.context().setOffline(false);
  await expect(composer).toBeFocused();
});

test("the cap reached as a Run ends takes the focus the composer held, said by it alone, and the composer takes it back as the cap is raised, unless it moved on", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Capped");
  // The shared Deployment is never at the cap, so the screen is told the Run reached it, and then
  // that the cap was raised elsewhere, read as the screen comes back into view.
  let capped = false;
  await page.route(/\/get_spend$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: Spend };
    const shown = capped ? { ...value, spent: value.cap, notice: "cap_reached" } : value;
    await route.fulfill({ response: answer, json: { ok: true, value: shown } });
  });
  const readAgain = async (atCap: boolean) => {
    capped = atCap;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  };
  const agent = await holdAgentMessages(page);
  const { conversation, composer } = await open();
  await composer.fill(`Say: The last one this month ${tag}.`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(agent.held).toBe(1);
  // The person goes on typing while the Agent works.
  const words = `And the van ${tag}`;
  await composer.fill(words);
  await expect(composer).toBeFocused();

  capped = true;
  agent.release();
  const capReached = /^This month's spend has reached its cap/;
  await expect(conversation.getByTestId("spend-notice")).toHaveText(capReached);
  await expect(page.locator(":focus")).toContainText(capReached);
  // The focus handed to the Notice reads it: the region says nothing more.
  await drawn(page);
  await expect(heard(page, capReached)).toHaveCount(0);

  await readAgain(false);
  await expect(composer).toHaveValue(words);
  await expect(composer).toBeFocused();

  // With the focus moved on while the cap holds, the composer's return leaves it there.
  await readAgain(true);
  await expect(page.locator(":focus")).toContainText(capReached);
  const elsewhere = page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });
  await elsewhere.focus();
  await readAgain(false);
  await expect(composer).toHaveValue(words);
  await expect(elsewhere).toBeFocused();
});

test("Try again, which takes its own Notice away, puts the focus in the composer", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationOfOwn(page, testInfo, "Again");
  const { conversation, composer } = await open();
  const words = `Unreachable once: is the van booked ${tag}`;
  await composer.fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const tryAgain = messages
    .filter({ hasText: words })
    .getByRole("button", { name: "Try again", exact: true });
  await expect(tryAgain).toBeVisible();

  await tryAgain.focus();
  const retried = page.waitForResponse(/\/retry_run$/);
  await page.keyboard.press("Enter");
  expect(await (await retried).json()).toMatchObject({ ok: true });
  await expect(messages.last().getByText("Back again.", { exact: true })).toBeVisible();
  await expect(tryAgain).toHaveCount(0);
  await expect(composer).toBeFocused();
});
