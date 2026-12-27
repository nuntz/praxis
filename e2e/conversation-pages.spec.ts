import type { Page, Request, TestInfo, WebSocketRoute } from "@playwright/test";
import type { Message, MessagesPage } from "@praxis/domain";
import {
  agentTab,
  belowKeptClear,
  boxOf,
  callContextTool,
  conversationOfOwn,
  drawn,
  expect,
  outlineCut,
  showTab,
  test,
} from "./fixtures.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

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
      key: null,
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

/** Exchanges `from` to `to`, both counted, of Messages `said()` gave for every one from the first. */
function exchanges(all: Message[], from: number, to: number): Message[] {
  return all.slice(2 * (from - 1), 2 * to);
}

/** A page as written here: its Messages, oldest first, and the cursor it gives. */
type Written = { messages: Message[]; next_cursor: string | null };

/**
 * Stand in for `list_messages`: each call is answered with the page `pageFor` gives for its cursor,
 * newest first as the tool gives it, once that page is given. A cursor it has no page for fails the
 * call, as a fault of the journey's. Returns the cursors asked, in order.
 */
async function pages(page: Page, pageFor: (cursor: string | undefined) => Promise<Written | null>) {
  const asked: (string | undefined)[] = [];
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const { cursor, ...rest } = route.request().postDataJSON() as { cursor?: string };
    asked.push(cursor);
    // Read with no cursor, as the Worker knows none of the journey's: the page's Agent and voice
    // are the Worker's, an earlier page's too.
    const answer = await route.fetch({ postData: rest });
    const { value } = (await answer.json()) as { value: MessagesPage };
    const written = await pageFor(cursor);
    if (written === null) return route.abort("failed");
    const { messages, next_cursor } = written;
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { ...value, items: messages.toReversed(), next_cursor } },
    });
  });
  return asked;
}

/** A page's answer held until released. */
function held() {
  let release!: () => void;
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { until, release };
}

/** Whether a call is the screen's read of the newest page, which names no cursor. */
function readsNewest(request: Request): boolean {
  return (
    /\/tools\/list_messages$/.test(request.url()) && request.postDataJSON().cursor === undefined
  );
}

/** A Context of the journey's own, the screen opened on it, with its live channel at hand. */
async function conversationWithChannel(page: Page, testInfo: TestInfo, named: string) {
  const own = await conversationOfOwn(page, testInfo, named);
  let channel: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    socket.connectToServer();
    channel = socket;
  });
  return {
    tag: own.tag,
    id: own.id,
    open: async () => {
      const { conversation, messages } = await own.open();
      const earlier = conversation.getByRole("button", {
        name: "Show earlier Messages",
        exact: true,
      });
      return { conversation, messages, earlier };
    },
    /**
     * Drop the live channel: it rejoins, and the newest page is read afresh, as it is after what
     * was said meanwhile. Returns once that read is sent, which the route may hold.
     */
    drop: async () => {
      const readAfresh = page.waitForRequest(readsNewest);
      await channel?.close();
      await readAfresh;
    },
  };
}

/** The words of each Message, as the list should show them, in order. */
function wordsOf(messages: Message[]): RegExp[] {
  return messages.map((message) => new RegExp(message.words));
}

test("with an earlier page to read and too few Messages to fill the column, Show earlier Messages stands just above them", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationWithChannel(page, testInfo, "Few");
  const all = said(tag, [1, 2]);
  await pages(page, async (cursor) => {
    if (cursor === undefined) return { messages: exchanges(all, 2, 2), next_cursor: "before-2" };
    if (cursor === "before-2") return { messages: exchanges(all, 1, 1), next_cursor: null };
    return null;
  });
  const { conversation, messages, earlier } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 2, 2)));
  await expect(earlier).toBeVisible();

  // The Messages stand at the column's bottom, and the button just above them, parted by the
  // column's gap, `space-3` (12px): the room is above the button, not at its top.
  const column = await boxOf(conversation.locator(".peer-body"));
  const list = await boxOf(conversation.getByRole("list", { name: "Messages" }));
  const button = await boxOf(earlier);
  expect(
    list.y - (button.y + button.height),
    "from the button to the Messages",
  ).toBeLessThanOrEqual(12 + 1);
  const roomAbove = button.y - column.y;
  const roomBelow = column.y + column.height - (list.y + list.height);
  expect(roomAbove, "the room above the button").toBeGreaterThan(roomBelow);

  // Pressed, the earlier page's Messages come in above, and still stand at the bottom.
  await earlier.click();
  await expect(messages).toHaveText(wordsOf(all));
  await expect(earlier).toHaveCount(0);
  const shown = await boxOf(conversation.getByRole("list", { name: "Messages" }));
  const after = await boxOf(conversation.locator(".peer-body"));
  expect(shown.y - after.y, "the room above the Messages").toBeGreaterThan(
    after.y + after.height - (shown.y + shown.height),
  );
});

test("an earlier page whose cursor the newest page's read moved meanwhile is read on from the new one", async ({
  page,
}, testInfo) => {
  const { tag, open, drop } = await conversationWithChannel(page, testInfo, "Moved cursor");
  const all = said(tag, [1, 2, 3, 4, 5, 6]);
  // The earlier page asked from the first cursor is held, and its answer, read from there, would
  // overlap the newest page once that page reaches one exchange further back.
  const earlierPage = held();
  let reachesBack = false;
  const asked = await pages(page, async (cursor) => {
    if (cursor === undefined) {
      return reachesBack
        ? { messages: exchanges(all, 3, 6), next_cursor: "before-3" }
        : { messages: exchanges(all, 4, 6), next_cursor: "before-4" };
    }
    if (cursor === "before-4") {
      await earlierPage.until;
      return { messages: exchanges(all, 1, 3), next_cursor: null };
    }
    if (cursor === "before-3") return { messages: exchanges(all, 1, 2), next_cursor: null };
    return null;
  });
  const { messages, earlier } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 4, 6)));

  await earlier.click();
  await expect.poll(() => asked).toContain("before-4");
  // While it is out, the newest page is read again and reaches further back, with no Message
  // shown above it: the Conversation now reads on from its cursor.
  reachesBack = true;
  await drop();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 3, 6)));

  // The held answer, from the cursor left behind, is not shown; the page is read again from the
  // new one, and every Message shows once, in order, with no second press.
  earlierPage.release();
  await expect(messages).toHaveText(wordsOf(all));
  await expect(earlier).toHaveCount(0);
  expect(asked.filter((cursor) => cursor !== undefined)).toEqual(["before-4", "before-3"]);
});

test("an earlier page still out when the Conversation is cleared shows nothing, and nothing more is read", async ({
  page,
}, testInfo) => {
  const { tag, id, open } = await conversationWithChannel(page, testInfo, "Cleared under");
  const all = said(tag, [1, 2, 3, 4]);
  const earlierPage = held();
  let cleared = false;
  const asked = await pages(page, async (cursor) => {
    if (cursor === undefined) {
      return cleared
        ? { messages: [], next_cursor: null }
        : { messages: exchanges(all, 3, 4), next_cursor: "before-3" };
    }
    if (cursor === "before-3") {
      await earlierPage.until;
      return { messages: exchanges(all, 1, 2), next_cursor: null };
    }
    return null;
  });
  const { conversation, messages, earlier } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 3, 4)));
  await earlier.click();
  await expect.poll(() => asked).toContain("before-3");

  // Cleared while that page is out, the Conversation is read afresh and holds nothing.
  cleared = true;
  const readAfresh = page.waitForResponse((response) => readsNewest(response.request()));
  await callContextTool(page, id, "clear_conversation", { up_to: new Date().toISOString() });
  await readAfresh;
  await expect(messages).toHaveCount(0);

  // The earlier page's answer comes in, from a cursor the Conversation no longer reads on from.
  const answered = page.waitForResponse(
    (response) =>
      /\/tools\/list_messages$/.test(response.url()) &&
      response.request().postDataJSON().cursor === "before-3",
  );
  earlierPage.release();
  await answered;
  await drawn(page);
  await expect(
    conversation.getByText(/^Nothing said to the Agent in Cleared under .* yet\.$/),
  ).toBeVisible();
  await expect(messages).toHaveCount(0);
  expect(asked.filter((cursor) => cursor !== undefined)).toEqual(["before-3"]);
});

test("a newest page that reaches further back than the Messages shown brings no dot to the Agent tab, and one that brings an answer after them does", async ({
  page,
}, testInfo) => {
  const { tag, open, drop } = await conversationWithChannel(page, testInfo, "Reaching back");
  const all = said(tag, [1, 2, 3]);
  let holds: [from: number, to: number] = [2, 2];
  await pages(page, async () => ({ messages: exchanges(all, ...holds), next_cursor: null }));
  const { messages } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 2, 2)));
  await showTab(page, testInfo, "Attention");

  // Behind the tab the column is hidden, so its words are found on the page.
  holds = [1, 2];
  await drop();
  await expect(page.getByText(`Answer 1 ${tag}`, { exact: true })).toBeAttached();
  await drawn(page);
  await expect(agentTab(page)).toHaveAccessibleName("Agent");

  holds = [1, 3];
  await drop();
  await expect(agentTab(page)).toHaveAccessibleName("Agent, unread");
});

test("a newest page that holds none of the Messages shown replaces them, at its newest, and the earlier pages bring them back in order", async ({
  page,
}, testInfo) => {
  const { tag, open, drop } = await conversationWithChannel(page, testInfo, "Away long");
  const all = said(
    tag,
    Array.from({ length: 40 }, (_, at) => at + 1),
  );
  // Opened, the Conversation shows ten exchanges, more than its column holds. While the live
  // channel is down, ten more are said elsewhere, so the newest page read as it rejoins holds none
  // of those shown.
  let away = false;
  const newestPage = held();
  const asked = await pages(page, async (cursor) => {
    if (cursor === undefined) {
      if (!away) return { messages: exchanges(all, 21, 30), next_cursor: "before-21" };
      await newestPage.until;
      return { messages: exchanges(all, 31, 40), next_cursor: "before-31" };
    }
    if (cursor === "before-31") {
      return { messages: exchanges(all, 21, 30), next_cursor: "before-21" };
    }
    if (cursor === "before-21") {
      return { messages: exchanges(all, 11, 20), next_cursor: "before-11" };
    }
    if (cursor === "before-11") return { messages: exchanges(all, 1, 10), next_cursor: null };
    return null;
  });
  const { conversation, messages, earlier } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 21, 30)));

  away = true;
  await drop();
  // While that read is out, the person sends a Message, which the page does not hold; its answer
  // comes on the live channel, which brings nothing more until the read is in. Then they read an
  // earlier page, and scroll up to its start, away from the newest.
  const late = `Say: Late answer ${tag}`;
  await conversation.getByRole("textbox", { name: /^Message the Agent in Away long / }).fill(late);
  const sent = page.waitForResponse(/\/tools\/send_message$/);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await sent;
  await earlier.click();
  await expect(messages).toHaveText([...wordsOf(exchanges(all, 11, 30)), new RegExp(late)]);
  await messages.first().scrollIntoViewIfNeeded();
  await expect(messages.last()).not.toBeInViewport();

  // The newest page shows alone, the Message sent after it once, and its answer under it, with
  // nothing from before below them, and the column at its newest, counting nothing new.
  newestPage.release();
  const sentSince = [new RegExp(late), new RegExp(`^Agent.*Late answer ${tag}`)];
  await expect(messages).toHaveText([...wordsOf(exchanges(all, 31, 40)), ...sentSince]);
  await expect(messages.last()).toBeInViewport();
  await expect(conversation.getByRole("button", { name: /Jump to latest$/ })).toHaveCount(0);

  // Each earlier page goes above, until the first exchange is shown and there is nothing earlier.
  await earlier.click();
  await expect(messages).toHaveText([...wordsOf(exchanges(all, 21, 40)), ...sentSince]);
  await earlier.click();
  await expect(messages).toHaveText([...wordsOf(exchanges(all, 11, 40)), ...sentSince]);
  await earlier.click();
  await expect(messages).toHaveText([...wordsOf(all), ...sentSince]);
  await expect(earlier).toHaveCount(0);
  expect(asked.filter((cursor) => cursor !== undefined)).toEqual([
    "before-21",
    "before-31",
    "before-21",
    "before-11",
  ]);
});

test("each Show earlier Messages, by Enter and by a click, puts the focus on the newest Message it brought, scrolled only as far as its ring needs, the last as it goes too", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationWithChannel(page, testInfo, "Earlier focus");
  const all = said(
    tag,
    Array.from({ length: 30 }, (_, at) => at + 1),
  );
  // The newest of each earlier page is taller than the button it takes the place of, so it comes cut
  // by the column's top.
  for (const message of [all[2 * 20 - 1], all[2 * 10 - 1]]) {
    if (message) message.words += " and more of the same answer".repeat(8);
  }
  // Three pages of ten exchanges each, more than the column holds.
  await pages(page, async (cursor) => {
    if (cursor === undefined) return { messages: exchanges(all, 21, 30), next_cursor: "before-21" };
    if (cursor === "before-21") {
      return { messages: exchanges(all, 11, 20), next_cursor: "before-11" };
    }
    if (cursor === "before-11") return { messages: exchanges(all, 1, 10), next_cursor: null };
    return null;
  });
  const { messages, earlier } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 21, 30)));
  const shown = (words: string) => messages.filter({ hasText: `${words} ${tag}` });

  /**
   * Press Show earlier Messages by Enter or by a click, and wait for the Messages it brings, the
   * newest of them, `focused`, given the focus: how far it then stands below the edge the column
   * keeps clear for its ring, and how far the Message given, which was in view, moved down.
   */
  async function showEarlier(
    by: "Enter" | "click",
    keeps: string,
    brings: Message[],
    focused: string,
  ) {
    await earlier.scrollIntoViewIfNeeded();
    if (by === "Enter") await earlier.focus();
    await drawn(page);
    const before = (await boxOf(shown(keeps))).y;
    if (by === "Enter") await page.keyboard.press("Enter");
    else await earlier.click();
    await expect(messages).toHaveText(wordsOf(brings));
    await expect(shown(focused)).toBeFocused();
    await drawn(page);
    return {
      below: await belowKeptClear(shown(focused)),
      moved: (await boxOf(shown(keeps))).y - before,
    };
  }

  // By Enter, the focus goes to the newest of the page it brought, which came cut by the column's
  // top, taller than the button it took the place of. It is scrolled down only as far as its ring
  // needs: it stands at the edge the column keeps clear for the ring, the Message that was in view
  // moved down with it, and its ring, as the press left it, is drawn whole: neither the list's
  // edges nor the column's cut it.
  const byEnter = await showEarlier("Enter", "Question 21", exchanges(all, 11, 30), "Answer 20");
  expect(byEnter.below, "Answer 20, from the edge kept clear for its ring").toBe(0);
  expect(byEnter.moved, "Question 21, moved down with it").toBeGreaterThan(1);
  expect(await outlineCut(shown("Answer 20"))).toBe(0);

  // By a click, the last page, the same: the button goes, and the focus is not left on the page.
  const byClick = await showEarlier("click", "Question 11", all, "Answer 10");
  expect(byClick.below, "Answer 10, from the edge kept clear for its ring").toBe(0);
  expect(byClick.moved, "Question 11, moved down with it").toBeGreaterThan(1);
  await expect(earlier).toHaveCount(0);

  // Tab goes on from it, into its fold, and back goes to the fold before: no Message is a Tab
  // stop of its own.
  await page.keyboard.press("Tab");
  await expect(shown("Answer 10").getByText("No tools used", { exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(shown("Answer 9").getByText("No tools used", { exact: true })).toBeFocused();
});

test("a press of Show earlier Messages that gave it no focus, as a tap in Safari does not, moves no focus and scrolls nothing", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationWithChannel(page, testInfo, "Earlier unfocused");
  const all = said(
    tag,
    Array.from({ length: 20 }, (_, at) => at + 1),
  );
  await pages(page, async (cursor) => {
    if (cursor === undefined) return { messages: exchanges(all, 11, 20), next_cursor: "before-11" };
    if (cursor === "before-11") return { messages: exchanges(all, 1, 10), next_cursor: null };
    return null;
  });
  const { messages, earlier } = await open();
  await expect(messages).toHaveCount(20);
  const shown = (words: string) => messages.filter({ hasText: `${words} ${tag}` });

  await earlier.scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await drawn(page);
  const before = (await boxOf(shown("Question 11"))).y;
  // A click dispatched to it alone gives it no focus, as a tap in Safari gives none.
  await earlier.dispatchEvent("click");
  await expect(messages).toHaveCount(40);
  await drawn(page);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
    "the focus, still on nothing",
  ).toBe(true);
  expect(
    Math.abs((await boxOf(shown("Question 11"))).y - before),
    "Question 11, where it was",
  ).toBeLessThanOrEqual(1);
});

test("a Message taller than the column, brought by Show earlier Messages, takes the focus with no scroll: nothing in view moves", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationWithChannel(page, testInfo, "Earlier tall");
  // The newest of the earlier page an answer of eighty paragraphs, taller than any column.
  const all = said(
    tag,
    Array.from({ length: 20 }, (_, at) => at + 1),
  ).map((message) =>
    message.id === `answered-10-${tag}`
      ? {
          ...message,
          words: [message.words, ...Array.from({ length: 80 }, (_, at) => `Line ${at + 1}`)].join(
            "\n\n",
          ),
        }
      : message,
  );
  await pages(page, async (cursor) => {
    if (cursor === undefined) return { messages: exchanges(all, 11, 20), next_cursor: "before-11" };
    if (cursor === "before-11") return { messages: exchanges(all, 1, 10), next_cursor: null };
    return null;
  });
  const { conversation, messages, earlier } = await open();
  await expect(messages).toHaveCount(20);
  const shown = (words: string) => messages.filter({ hasText: `${words} ${tag}` });

  await earlier.scrollIntoViewIfNeeded();
  await earlier.focus();
  await drawn(page);
  const before = (await boxOf(shown("Question 11"))).y;
  await page.keyboard.press("Enter");
  await expect(messages).toHaveCount(40);
  await expect(shown("Answer 10")).toBeFocused();
  await drawn(page);
  expect(
    (await boxOf(shown("Answer 10"))).height,
    "Answer 10, against the column it is in",
  ).toBeGreaterThan((await boxOf(conversation.locator(".peer-body"))).height);
  expect(
    Math.abs((await boxOf(shown("Question 11"))).y - before),
    "Question 11, where it was",
  ).toBeLessThanOrEqual(1);
});

test("with no network, Show earlier Messages is not shown, as nothing of the Conversation is", async ({
  page,
}, testInfo) => {
  const { tag, open } = await conversationWithChannel(page, testInfo, "Earlier offline");
  const all = said(tag, [1, 2]);
  await pages(page, async (cursor) => {
    if (cursor === undefined) return { messages: exchanges(all, 2, 2), next_cursor: "before-2" };
    if (cursor === "before-2") return { messages: exchanges(all, 1, 1), next_cursor: null };
    return null;
  });
  const { conversation, messages, earlier } = await open();
  await expect(messages).toHaveText(wordsOf(exchanges(all, 2, 2)));
  await expect(earlier).toBeVisible();

  await page.context().setOffline(true);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  await expect(earlier).toHaveCount(0);
});
