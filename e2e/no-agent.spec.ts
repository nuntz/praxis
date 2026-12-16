import type { Page, TestInfo, WebSocketRoute } from "@playwright/test";
import type { MessagesPage } from "@praxis/domain";
import { expect, heard, lastShown, makeContext, showTab, test } from "./fixtures.ts";

// With no Agent, the Conversation says so in its foot in place of its composer, and nothing else
// (sections 5.8, 8.1 and 8.5): no key for its model, a model Praxis ships no price for, or a
// Conversation that cannot be opened under this release. The Worker answers no Message then,
// whatever the Conversation keeps, so the screen never says it is empty. The journeys' Worker has
// an Agent for every Context, so each is staged by answering `list_messages` for it; the seam tests
// reach `no_key` and `unavailable` for real. Each journey has a Context of its own.

type NoAgent = Exclude<MessagesPage["agent"], "available">;

const NOTICES: Record<NoAgent, string> = {
  no_key:
    "There is no Agent here: this Deployment's configuration gives no key for its model. The Journal works as ever.",
  model_has_no_price:
    "There is no Agent here: this Deployment's configuration names a model Praxis ships no price for. The Journal works as ever.",
  unavailable:
    "This Conversation cannot be opened under this release of Praxis, so the Agent answers nothing here. Nothing in the Journal is touched, and it works as ever. Clearing the Conversation in this Context's settings starts it afresh.",
};

/**
 * A Context of the journey's own, `list_messages` answering for it as the Worker does with no
 * Agent once `noAgent` is set, and its live channel at hand to drop: then its Conversation in view.
 */
async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `${named} ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  await lastShown(page, context.id);
  const staged: { noAgent: NoAgent | null } = { noAgent: null };
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const read =
      staged.noAgent === null
        ? value
        : { ...value, items: [], next_cursor: null, agent: staged.noAgent };
    await route.fulfill({ response: answer, json: { ok: true, value: read } });
  });
  const live: { channel?: WebSocketRoute } = {};
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    live.channel = socket;
  });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  return {
    name,
    staged,
    live,
    conversation,
    composer: conversation.getByRole("textbox", {
      name: `Message the Agent in ${name}`,
      exact: true,
    }),
    callButton: conversation.getByRole("button", {
      name: `Start a Call with the Agent in ${name}`,
      exact: true,
    }),
    emptyLine: conversation.getByText(`Nothing said to the Agent in ${name} yet.`, {
      exact: true,
    }),
  };
}

for (const [noAgent, words] of Object.entries(NOTICES) as [NoAgent, string][]) {
  test(`read with no Agent (${noAgent}), the Conversation says only its own Notice, from no region of its own`, async ({
    page,
  }, testInfo) => {
    const { staged, conversation, composer, callButton, emptyLine } = await conversationOfOwn(
      page,
      testInfo,
      "Agentless",
    );
    await expect(composer).toBeVisible();
    await expect(callButton).toBeVisible();
    await expect(emptyLine).toBeVisible();

    staged.noAgent = noAgent;
    await page.reload();
    await showTab(page, testInfo, "Agent");
    const notice = conversation.getByText(words, { exact: true });
    await expect(notice).toBeVisible();
    await expect(composer).toHaveCount(0);
    await expect(callButton).toHaveCount(0);
    // It kept Messages, perhaps, that are only not shown: it is never said to be empty.
    await expect(emptyLine).toHaveCount(0);
    // Read when the person reaches it, or as the focus comes to it: never from a region of its own.
    await expect(conversation.getByRole("status")).toHaveCount(0);
    await expect(heard(page, words)).toHaveCount(0);
  });

  test(`with no Agent (${noAgent}) once the newest page is read again, its Notice takes the focus the composer held, and is said no more than that`, async ({
    page,
  }, testInfo) => {
    const { staged, live, conversation, composer } = await conversationOfOwn(
      page,
      testInfo,
      "Agent gone",
    );
    await composer.focus();
    await expect(composer).toBeFocused();

    staged.noAgent = noAgent;
    const readAfresh = page.waitForResponse(/\/tools\/list_messages$/);
    await live.channel?.close();
    await readAfresh;
    const notice = conversation.getByText(words, { exact: true });
    await expect(notice).toBeFocused();
    await expect(composer).toHaveCount(0);
    await expect(conversation.getByRole("status")).toHaveCount(0);
    await expect(heard(page, words)).toHaveCount(0);
  });
}
