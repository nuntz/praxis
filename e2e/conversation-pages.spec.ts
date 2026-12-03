import type { Page, TestInfo, WebSocketRoute } from "@playwright/test";
import type { Message, MessagesPage } from "@praxis/domain";
import { callContextTool, expect, lastShown, makeContext, showTab, test } from "./fixtures.ts";

// The Conversation's pages (section 8.1): the newest, read afresh, and each earlier one, read on
// from where the Conversation left off, while the other's read is out (CODING_STANDARDS.md, Reads
// and changes). The pages are the route's, written here, so a journey sets what each holds and the
// cursor it gives: a newest page that reaches further back, as one does once a Brief replaced one
// unread, takes a clock's minutes in a journey. The Agent and the voice key are the Worker's. Each
// journey has a Context of its own, so the live channel it drops is its own.

/**
 * Messages said, oldest first: for each of `exchanges`, the person's and the Agent's answer, the
 * exchanges a minute apart.
 */
function said(tag: string, exchanges: number[]): Message[] {
  const start = Date.now() - 24 * 60 * 60 * 1000;
  return exchanges.flatMap((at): Message[] => [
    {
      id: `asked-${at}-${tag}`,
      from: "person",
      words: `Question ${at} ${tag}`,
      at: new Date(start + at * 60 * 1000).toISOString(),
      spoken: false,
      notice: null,
    },
    {
      id: `answered-${at}-${tag}`,
      from: "agent",
      words: `Answer ${at} ${tag}`,
      run: { id: `run-${at}-${tag}`, calls: [], ended: "answered", cost: 0 },
      answers: `asked-${at}-${tag}`,
      clock: null,
    },
  ]);
}

/** A page as written here: its Messages, oldest first, and the cursor it gives. */
type Written = { messages: Message[]; next_cursor: string | null };

/**
 * Stand in for `list_messages`: each call is answered with the page `pageFor` gives for its cursor,
 * newest first as the tool gives it, once that page is given. Returns the cursors asked, in order.
 */
async function pages(page: Page, pageFor: (cursor: string | undefined) => Promise<Written>) {
  const asked: (string | undefined)[] = [];
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const { cursor } = route.request().postDataJSON() as { cursor?: string };
    asked.push(cursor);
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const { messages, next_cursor } = await pageFor(cursor);
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { ...value, items: messages.toReversed(), next_cursor } },
    });
  });
  return asked;
}

/** A Context of the journey's own, the screen opened on it, with its live channel at hand. */
async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `${named} ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "teal" });
  await lastShown(page, context.id);
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  return {
    tag,
    id: context.id,
    open: async () => {
      await page.goto("/");
      await showTab(page, testInfo, "Agent");
      const conversation = page.getByRole("region", { name: "Conversation" });
      const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
      return { conversation, messages };
    },
    /**
     * Drop the live channel: it rejoins, and the newest page is read afresh, as it is after what
     * was said meanwhile. Returns once that read is sent, which the route may hold.
     */
    drop: async () => {
      const readAfresh = page.waitForRequest(
        (request) =>
          /\/tools\/list_messages$/.test(request.url()) &&
          request.postDataJSON().cursor === undefined,
      );
      await channel?.close();
      await readAfresh;
    },
  };
}

/** The words of each Message, as the list should show them, in order. */
function wordsOf(messages: Message[]): RegExp[] {
  return messages.map((message) => new RegExp(message.words));
}

test("an earlier page whose cursor the newest page's read moved meanwhile is read on from the new one", async ({
  page,
}, testInfo) => {
  const { tag, open, drop } = await conversationOfOwn(page, testInfo, "Moved cursor");
  const all = said(tag, [1, 2, 3, 4, 5, 6]);
  // The earlier page asked from the first cursor is held, and its answer, read from there, would
  // overlap the newest page once that page reaches one exchange further back.
  let releaseEarlier!: () => void;
  const earlierHeld = new Promise<void>((resolve) => {
    releaseEarlier = resolve;
  });
  let reachesBack = false;
  const asked = await pages(page, async (cursor) => {
    if (cursor === undefined) {
      return reachesBack
        ? { messages: all.slice(4), next_cursor: "before-3" }
        : { messages: all.slice(6), next_cursor: "before-4" };
    }
    if (cursor === "before-4") {
      await earlierHeld;
      return { messages: all.slice(0, 6), next_cursor: null };
    }
    if (cursor === "before-3") return { messages: all.slice(0, 4), next_cursor: null };
    throw new Error(`No page is written from ${cursor}`);
  });
  const { conversation, messages } = await open();
  await expect(messages).toHaveText(wordsOf(all.slice(6)));

  const earlier = conversation.getByRole("button", { name: "Show earlier Messages", exact: true });
  await earlier.click();
  await expect.poll(() => asked).toContain("before-4");
  // While it is out, the newest page is read again and reaches further back, with no Message
  // shown above it: the Conversation now reads on from its cursor.
  reachesBack = true;
  await drop();
  await expect(messages).toHaveText(wordsOf(all.slice(4)));

  // The held answer, from the cursor left behind, is not shown; the page is read again from the
  // new one, and every Message shows once, in order, with no second press.
  releaseEarlier();
  await expect(messages).toHaveText(wordsOf(all));
  await expect(earlier).toHaveCount(0);
  expect(asked.filter((cursor) => cursor !== undefined)).toEqual(["before-4", "before-3"]);
});

test("an earlier page still out when the Conversation is cleared shows nothing, and nothing more is read", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationOfOwn(page, testInfo, "Cleared under");
  const all = said(tag, [1, 2, 3, 4]);
  let releaseEarlier!: () => void;
  const earlierHeld = new Promise<void>((resolve) => {
    releaseEarlier = resolve;
  });
  let cleared = false;
  const asked = await pages(page, async (cursor) => {
    if (cursor === undefined) {
      return cleared
        ? { messages: [], next_cursor: null }
        : { messages: all.slice(4), next_cursor: "before-3" };
    }
    if (cursor === "before-3") {
      await earlierHeld;
      return { messages: all.slice(0, 4), next_cursor: null };
    }
    throw new Error(`No page is written from ${cursor}`);
  });
  const { conversation, messages } = await open();
  await expect(messages).toHaveText(wordsOf(all.slice(4)));
  await conversation.getByRole("button", { name: "Show earlier Messages", exact: true }).click();
  await expect.poll(() => asked).toContain("before-3");

  // Cleared while that page is out, the Conversation is read afresh and holds nothing.
  cleared = true;
  const readAfresh = page.waitForResponse(
    (response) =>
      /\/tools\/list_messages$/.test(response.url()) &&
      response.request().postDataJSON().cursor === undefined,
  );
  await callContextTool(page, id, "clear_conversation", { up_to: new Date().toISOString() });
  await readAfresh;
  await expect(messages).toHaveCount(0);

  // The earlier page's answer comes in, from a cursor the Conversation no longer reads on from.
  const answered = page.waitForResponse(
    (response) =>
      /\/tools\/list_messages$/.test(response.url()) &&
      response.request().postDataJSON().cursor === "before-3",
  );
  releaseEarlier();
  await answered;
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await expect(
    conversation.getByText(/^Nothing said to the Agent in Cleared under .* yet\.$/),
  ).toBeVisible();
  await expect(messages).toHaveCount(0);
  expect(asked.filter((cursor) => cursor !== undefined)).toEqual(["before-3"]);
});

test("a newest page that holds none of the Messages shown replaces them, and the earlier pages bring them back in order", async ({
  page,
}, testInfo) => {
  const { tag, open, drop } = await conversationOfOwn(page, testInfo, "Away long");
  const all = said(tag, [1, 2, 3, 4, 5, 6, 7, 8]);
  // Opened, the Conversation holds two exchanges. While the live channel is down, six more are
  // said elsewhere, so the newest page read as it rejoins holds none of the two.
  let away = false;
  let releaseNewest!: () => void;
  const newestHeld = new Promise<void>((resolve) => {
    releaseNewest = resolve;
  });
  const asked = await pages(page, async (cursor) => {
    if (cursor === undefined) {
      if (!away) return { messages: all.slice(0, 4), next_cursor: null };
      await newestHeld;
      return { messages: all.slice(10), next_cursor: "before-6" };
    }
    if (cursor === "before-6") return { messages: all.slice(4, 10), next_cursor: "before-3" };
    if (cursor === "before-3") return { messages: all.slice(0, 4), next_cursor: null };
    throw new Error(`No page is written from ${cursor}`);
  });
  const { conversation, messages } = await open();
  await expect(messages).toHaveText(wordsOf(all.slice(0, 4)));
  const earlier = conversation.getByRole("button", { name: "Show earlier Messages", exact: true });
  await expect(earlier).toHaveCount(0);

  away = true;
  await drop();
  // While that read is out, the person sends a Message, which the page does not hold. Its answer
  // comes on the live channel, which brings nothing more until the read is in.
  const late = `Say: Late answer ${tag}`;
  await conversation.getByRole("textbox", { name: /^Message the Agent in Away long / }).fill(late);
  const sent = page.waitForResponse(/\/tools\/send_message$/);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await sent;
  await expect(messages.last()).toHaveText(new RegExp(late));

  // The newest page shows alone, the Message sent after it once, and its answer under it.
  releaseNewest();
  const sentSince = [new RegExp(late), new RegExp(`^Agent.*Late answer ${tag}`)];
  await expect(messages).toHaveText([...wordsOf(all.slice(10)), ...sentSince]);

  // Each earlier page goes above, until the first exchange is shown and there is nothing earlier.
  await earlier.click();
  await expect(messages).toHaveText([...wordsOf(all.slice(4)), ...sentSince]);
  await earlier.click();
  await expect(messages).toHaveText([...wordsOf(all), ...sentSince]);
  await expect(earlier).toHaveCount(0);
  expect(asked.filter((cursor) => cursor !== undefined)).toEqual(["before-6", "before-3"]);
});
