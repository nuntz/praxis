import type { Locator, Page } from "@playwright/test";
import type { Effect, Message, MessagesPage, RunCall } from "@praxis/domain";
import {
  boxOf,
  callContextTool,
  capStandIn,
  contextOfOwn,
  drawn,
  expect,
  grownRoundItsLine,
  onPhone,
  openJournal,
  outlineCut,
  showTab,
  targetsApart,
  test,
} from "./fixtures.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

// What the Conversation's second review found too small for a finger or cut on a phone: a
// Run's fold's links and the cap's link are 44px targets on a touch screen (DESIGN.md, the 44px
// Rule), Jump to latest is 40px with a mouse, a table's body cells wrap so a phone shows it whole,
// and where a table or a code block is still cut, the edge is drawn in `edge`, 3:1 or more.

/** A phone held sideways: wider than 720px, so in between, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

/** The narrowest width the screen reflows to (SPEC 8.11, WCAG 2.2 AA). */
const NARROWEST = { width: 320, height: 640 };

/** `edge`, in each theme, as the browser gives a colour (design/tokens.ts). */
const EDGE = { light: "rgb(127, 134, 149)", dark: "rgb(108, 115, 130)" };

/** The Conversation, in view: on a phone, by its tab. */
async function conversationOf(page: Page, testInfo: Parameters<typeof onPhone>[0]) {
  await showTab(page, testInfo, "Agent");
  return page.getByRole("region", { name: "Conversation" });
}

/** Each target at least `high` (44px unless said), none reaching into the next one's, top to bottom. */
async function stackedApart(targets: Locator, named: string, high = 44) {
  const boxes = [];
  for (const target of await targets.all()) boxes.push(await boxOf(target));
  expect(boxes.length, named).toBeGreaterThanOrEqual(2);
  for (const [at, box] of boxes.entries()) {
    expect(box.height, `${named} ${at + 1}`).toBeGreaterThanOrEqual(high);
    const before = boxes[at - 1];
    if (before)
      expect(box.y, `${named} ${at + 1}`).toBeGreaterThanOrEqual(before.y + before.height - 0.5);
  }
}

test("on a touch screen, each change's link in a Run's fold is a 44px target, apart from the next, at any width", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { id } = await contextOfOwn(page, testInfo, "Fold targets");
  await callContextTool(page, id, "send_message", { words: "Record: Errands" });
  // The scripted model's call makes one record, so the screen is told it made a second as well:
  // a real Entry, so its link leads somewhere.
  const { record: second } = await callContextTool(page, id, "record_entry", { words: "Parcels" });
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const items = value.items.map((message) => {
      if (message.from !== "agent") return message;
      const calls = message.run.calls.map((call) => ({
        ...call,
        effects: [
          ...call.effects,
          { kind: "entry", id: second.id, what: "made", summary: "Parcels", by: "call" },
        ],
      }));
      return { ...message, run: { ...message.run, calls } };
    });
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, items } } });
  });
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const answer = conversation.getByRole("list", { name: "Messages" }).getByTestId("message").last();
  await answer.locator("summary").click();
  const links = answer.locator("details").getByRole("link");
  await expect(links).toHaveCount(2);
  await stackedApart(links, "a change's link on a phone");

  await page.setViewportSize(SIDEWAYS);
  await expect(links.first()).toBeVisible();
  await stackedApart(links, "a change's link on a phone held sideways");
});

test("with a mouse, each change's link in a Run's fold is a 40px target grown round its line, apart from the next", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  const { id } = await contextOfOwn(page, testInfo, "Fold link targets");
  // Three records made for real, so each link leads somewhere, and given through the server's
  // answer as one Run's: two Entries under one tool, a Task under the next.
  const first = await callContextTool(page, id, "record_entry", { words: "Errands" });
  const second = await callContextTool(page, id, "record_entry", { words: "Parcels" });
  const task = await callContextTool(page, id, "add_task", {
    entry_id: second.record.id,
    title: "Post the parcels",
  });
  const calls: RunCall[] = [
    { tool: "record_entry", result: "ok", effects: first.effects as Effect[] },
    { tool: "record_entry", result: "ok", effects: second.effects as Effect[] },
    { tool: "add_task", result: "ok", effects: task.effects as Effect[] },
  ];
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    const items = [
      {
        id: "agent-message",
        from: "agent",
        words: "Done.",
        run: { id: "run", calls, ended: "answered", cost: 0.01 },
        answers: "person-message",
        clock: null,
      },
      {
        id: "person-message",
        from: "person",
        words: "Sort the errands.",
        at: new Date().toISOString(),
        spoken: false,
        notice: null,
      },
    ];
    await route.fulfill({ response: answer, json: { ok: true, value: { ...value, items } } });
  });
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const answer = conversation.getByRole("list", { name: "Messages" }).getByTestId("message").last();
  await answer.locator("summary").click();
  const tools = answer.getByRole("list", { name: "Tools used", exact: true });
  const links = tools.getByRole("link");
  await expect(links).toHaveCount(3);
  await stackedApart(links, "a change's link with a mouse", 40);
  // Neighbouring targets meet, so the gap between two lines grows only as far as they need.
  const boxes = await Promise.all((await links.all()).map(boxOf));
  for (const [at, box] of boxes.entries()) {
    const before = boxes[at - 1];
    if (before)
      expect(box.y, `a change's link ${at + 1} meets the one over it`).toBeCloseTo(
        before.y + before.height,
        0,
      );
  }
  // A press anywhere in a link's target, at its edges too, lands on that link.
  for (const [at, link] of (await links.all()).entries()) {
    const landed = await link.evaluate((shown) => {
      const box = shown.getBoundingClientRect();
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      return [
        { x: middle.x, y: box.top + 1 },
        { x: middle.x, y: box.bottom - 1 },
        { x: box.left + 1, y: middle.y },
        { x: box.right - 1, y: middle.y },
      ].every(({ x, y }) => {
        const drawn = document.elementFromPoint(x, y);
        return drawn !== null && shown.contains(drawn);
      });
    });
    expect(landed, `a press in change's link ${at + 1}'s target`).toBe(true);
  }
  // The fold's lines are where they were round the links: a tool's first change follows its line
  // with no room between, as a list's plain lines do, and the next tool's line follows the last
  // change over it, its own change 4px down, so the targets on either side of it only meet; and
  // the cost stands space-1 under the last change. Only the lines of one tool's changes move
  // apart, so their targets only meet.
  const cost = await boxOf(answer.getByText(/^Cost /));
  const lines = await tools.evaluate((list) => {
    const line = Number.parseFloat(getComputedStyle(list).lineHeight);
    /** The line a piece of text is drawn on, from its words' centre, as the font sets them in it. */
    const lineOf = (text: Node) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const words = range.getBoundingClientRect();
      const centre = (words.top + words.bottom) / 2;
      return { top: centre - line / 2, bottom: centre + line / 2 };
    };
    return [...list.querySelectorAll(":scope > li > span, a")].map(lineOf);
  });
  // Top to bottom: "Recorded an Entry · 2 times", its two Entries, "Added a Task", its Task.
  expect(lines.length, "the fold's lines").toBe(5);
  const gaps = lines.slice(1).map((each, at) => each.top - (lines[at]?.bottom ?? Number.NaN));
  for (const [at, expected] of [0, 22, 0, 4].entries()) {
    expect(
      Math.abs((gaps[at] ?? Number.NaN) - expected),
      `the fold's line ${at + 2} under the one over it`,
    ).toBeLessThanOrEqual(1);
  }
  const last = lines.at(-1)?.bottom ?? Number.NaN;
  expect(Math.abs(cost.y - last - 4), "the Run's cost under the last change").toBeLessThanOrEqual(
    1,
  );
});

test("with a mouse, each of an Entry's six Follow-ups is a 40px target grown round its line, apart from the next", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  // The worst-case Entry's six Follow-ups (`scripts/worst-case.ts`), each on an 18px line.
  const { id } = await contextOfOwn(page, testInfo, "Follow-up targets");
  const { record: followed } = await callContextTool(page, id, "record_entry", {
    words: "The kick-off, and what came of it",
  });
  for (const at of [1, 2, 3, 4, 5, 6]) {
    await callContextTool(page, id, "record_entry", {
      words: `Follow-up ${at} of 6 to the kick-off`,
      follow_up_to: followed.id,
    });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${followed.id}"]`);
  const links = entry.getByRole("list", { name: "Follow-ups" }).getByRole("link");
  await expect(links).toHaveCount(6);
  await entry.scrollIntoViewIfNeeded();
  await stackedApart(links, "a Follow-up with a mouse", 40);
  // The first one's words sit space-1 under the heading, where they were: its target grows round
  // them. The screen is left so, for the accessibility check to read the six in both themes.
  const under = await links.first().evaluate((shown) => {
    const heading = shown.closest(".follow-ups")?.querySelector("h4");
    if (!heading || !shown.firstChild) throw new Error("The Follow-ups have their heading");
    const range = document.createRange();
    range.selectNodeContents(shown.firstChild);
    const line = Number.parseFloat(getComputedStyle(shown).lineHeight);
    const words = range.getBoundingClientRect();
    return (words.top + words.bottom) / 2 - line / 2 - heading.getBoundingClientRect().bottom;
  });
  // Within a pixel, as the words' box sits in their line by the font's ascent, not at its centre.
  expect(Math.abs(under - 4), "the first Follow-up's line under the heading").toBeLessThanOrEqual(
    1,
  );
});

test("on a touch screen, the Conversation's Raise the cap in settings is a 44px target grown round its line, so nothing moves", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  await contextOfOwn(page, testInfo, "Cap target");
  // The shared Deployment is never at the cap, so this screen is told it is.
  await capStandIn(page);
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const link = conversation.getByRole("link", { name: "Raise the cap in settings", exact: true });
  await expect(link).toBeVisible();

  for (const viewport of [null, SIDEWAYS]) {
    if (viewport) await page.setViewportSize(viewport);
    await expect(link).toBeVisible();
    expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
    // Its words sit space-2 under the Notice above, and the foot holds only their line: the target
    // grows round them and moves nothing.
    const placed = await link.evaluate((shown) => {
      const notice = shown.parentElement?.querySelector(".notice");
      const foot = shown.parentElement;
      if (!notice || !foot || !shown.firstChild) throw new Error("The cap's Notice and its link");
      const range = document.createRange();
      range.selectNodeContents(shown.firstChild);
      const words = range.getBoundingClientRect();
      const line = Number.parseFloat(getComputedStyle(shown).lineHeight);
      const above = notice.getBoundingClientRect();
      return {
        centre: (words.top + words.bottom) / 2 - above.bottom,
        expected: 8 + line / 2,
        foot: foot.getBoundingClientRect().height - above.height,
        footExpected: 8 + line,
      };
    });
    expect(placed.centre).toBeCloseTo(placed.expected, 0);
    expect(placed.foot).toBeCloseTo(placed.footExpected, 0);
  }
  // Held sideways, the empty column above the Notice scrolls with nothing in it to focus: it takes
  // the focus itself, so the keyboard scrolls it, and the screen is checked as the journey left it.
  await expect(conversation.getByRole("group", { name: "Messages", exact: true })).toHaveAttribute(
    "tabindex",
    "0",
  );
});

test("Jump to latest is 40px high with a mouse, and 44px on a touch screen", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Jump height");
  const tall = (first: string) =>
    [first, ...Array.from({ length: 6 }, (_, at) => `Line ${at + 1} of ${first}`)].join("\n\n");
  for (let at = 1; at <= 4; at++) {
    await callContextTool(page, id, "send_message", { words: `Say: ${tall(`Answer ${at}`)}` });
  }
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(8);
  await messages.first().scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await callContextTool(page, id, "send_message", { words: "Say: From elsewhere" });
  const pill = conversation.getByRole("button", { name: /^\d+ new · Jump to latest$/ });
  await expect(pill).toBeVisible();
  expect((await boxOf(pill)).height).toBe(onPhone(testInfo) ? 44 : 40);
});

test("with a mouse, a failed Run's Try again is a 40px target grown round its line, apart from Save this Run's transcript under it", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  const { name } = await contextOfOwn(page, testInfo, "Quiet retry");
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const words = `Unreachable once: are you there ${name}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const sent = conversation.getByTestId("message").filter({ hasText: words });
  const retry = sent.getByRole("button", { name: "Try again", exact: true });
  const save = sent.getByRole("button", { name: "Save this Run's transcript" });
  await expect(retry).toBeVisible();
  await grownRoundItsLine(retry, "Try again");
  await grownRoundItsLine(save, "Save this Run's transcript");
  // The two on neighbouring lines: the gap between them grows, so the targets only meet.
  await targetsApart(retry, save, "Try again over Save this Run's transcript");
});

test("with a mouse, a Run's fold is a 40px target grown round its line", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  const { id } = await contextOfOwn(page, testInfo, "Quiet fold");
  await callContextTool(page, id, "send_message", { words: "Record: Errands" });
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const answer = conversation.getByRole("list", { name: "Messages" }).getByTestId("message").last();
  const fold = answer.locator("summary");
  await expect(fold).toBeVisible();
  await grownRoundItsLine(fold, "A Run's fold");
});

/**
 * A column's Show earlier, focused, its column scrolled to the top, as a 40px target with a mouse
 * grown round its line (DESIGN.md, the 44px Rule): its words where they are with its target drawn
 * at its old 24px, as are those of what is under it, and in the middle of its target, which falls
 * short of what is under it, so it covers none of it. Its ring, drawn round its words' line, is
 * whole: the column's top, which its target reaches past, cuts none of it.
 */
async function earlierAtTop(page: Page, column: Locator, earlier: Locator, named: string) {
  await earlier.focus();
  await column.evaluate((body) => {
    body.scrollTop = 0;
  });
  await drawn(page);
  expect((await boxOf(earlier)).height, `${named}'s target`).toBe(40);
  const [grown, before] = await earlier.evaluate((button) => {
    const placed = () => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const words = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const under = button.nextElementSibling?.getBoundingClientRect();
      if (!under) throw new Error("Something is under Show earlier");
      return {
        words: Math.round(words.top),
        under: Math.round(under.top),
        above: Math.round(words.top - box.top),
        below: Math.round(box.bottom - words.bottom),
        clear: Math.round(under.top - box.bottom),
      };
    };
    const asGrown = placed();
    try {
      button.style.setProperty("--quiet-grown", "0px", "important");
      button.style.setProperty("min-height", "24px", "important");
      return [asGrown, placed()];
    } finally {
      button.style.removeProperty("--quiet-grown");
      button.style.removeProperty("min-height");
    }
  });
  expect(grown.words, `${named}'s words, where they were`).toBe(before.words);
  expect(grown.under, `what is under ${named}, where it was`).toBe(before.under);
  expect(grown.above, `${named}'s words, in the middle of its target`).toBe(grown.below);
  expect(grown.clear, `${named}'s target, short of what is under it`).toBeGreaterThanOrEqual(0);
  expect(await outlineCut(earlier), `${named}'s ring, at the column's top`).toBe(0);
}

for (const [shown, exchanges] of [
  ["a full Conversation's top", 30],
  ["a short Conversation, just above its first Message", 1],
] as const) {
  test(`with a mouse, Show earlier Messages is a 40px target grown round its line at ${shown}, nothing moved and nothing under it covered, its ring whole`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
    await contextOfOwn(page, testInfo, "Earlier target");
    // The newest page is the journey's, with an earlier page to read, never read here.
    const start = Date.now() - 24 * 60 * 60 * 1000;
    const said = Array.from({ length: exchanges }, (_, at) => at + 1).flatMap((at): Message[] => [
      {
        id: `asked-${at}`,
        from: "person",
        words: `Question ${at}`,
        at: new Date(start + at * 60 * 1000).toISOString(),
        spoken: false,
        notice: null,
      },
      {
        id: `answered-${at}`,
        from: "agent",
        words: `Answer ${at}`,
        run: { id: `run-${at}`, calls: [], ended: "answered", cost: 0 },
        answers: `asked-${at}`,
        clock: null,
      },
    ]);
    await page.route(/\/tools\/list_messages$/, async (route) => {
      const answer = await route.fetch();
      const { value } = (await answer.json()) as { value: MessagesPage };
      const items = said.toReversed();
      await route.fulfill({
        response: answer,
        json: { ok: true, value: { ...value, items, next_cursor: "before" } },
      });
    });
    await page.goto("/");
    const conversation = await conversationOf(page, testInfo);
    const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
    await expect(messages).toHaveCount(2 * exchanges);
    await earlierAtTop(
      page,
      conversation.locator(".peer-body"),
      conversation.getByRole("button", { name: "Show earlier Messages" }),
      "Show earlier Messages",
    );
  });
}

test("with a mouse, Show earlier Entries is a 40px target grown round its line at a full Journal's top, nothing moved and nothing under it covered, its ring whole", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  const { id } = await contextOfOwn(page, testInfo, "Earlier Entries target");
  // A page is 50 Entries, so the first is on the page before.
  for (let at = 1; at <= 51; at++) {
    await callContextTool(page, id, "record_entry", { words: `Entry ${at}` });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await expect(journal.getByTestId("entry")).toHaveCount(50);
  await earlierAtTop(
    page,
    journal.locator(".peer-body"),
    journal.getByRole("button", { name: "Show earlier Entries", exact: true }),
    "Show earlier Entries",
  );
});

/** A four-column table, its first column words that wrap, then a number, an amount and a date. */
const FOUR_COLUMNS = [
  "| Venue | Seats | Cost | Date |",
  "|---|--:|--:|---|",
  "| The boathouse on the lake | 40 | $1,500 | 3 Dec |",
  "| The old print works by the canal | 120 | $4,250 | 12 Jan |",
].join("\n");

/** The words of a table's cells drawn over two lines, split where they stand. */
function wordsSplit(table: Locator) {
  return table.evaluate((shown) =>
    [...shown.querySelectorAll("td")].flatMap((cell) => {
      const text = cell.firstChild;
      if (!text || text.nodeType !== Node.TEXT_NODE) return [];
      return [...(text.textContent ?? "").matchAll(/\S+/g)].flatMap((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        return tops.size > 1 ? [word[0]] : [];
      });
    }),
  );
}

/** How many lines each cell of each row is drawn on, header first. */
function linesOf(table: Locator) {
  return table.evaluate((shown) =>
    [...shown.querySelectorAll("tr")].map((row) =>
      [...row.children].map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        return tops.size;
      }),
    ),
  );
}

/** A four-column table shown whole at 320px: nothing cut, its body's words wrapped, its figures not. */
async function wholeAt320(words: Locator) {
  const scroll = words.locator(".table-scroll");
  await expect(scroll).toBeVisible();
  await expect(scroll).not.toHaveAttribute("data-cut");
  const sizes = await scroll.evaluate((box) => [box.scrollWidth, box.clientWidth]);
  expect(sizes[0]).toBeLessThanOrEqual(sizes[1] as number);
  const table = words.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveCount(4);
  for (const header of await table.getByRole("columnheader").all()) {
    await expect(header).toBeInViewport({ ratio: 1 });
  }
  const lines = await linesOf(table);
  // The header and every figure on one line; the venues' words wrap to fit, between words only.
  expect(lines[0]).toEqual([1, 1, 1, 1]);
  for (const row of lines.slice(1)) {
    expect(row.slice(1)).toEqual([1, 1, 1]);
    expect(row[0]).toBeGreaterThan(1);
  }
  expect(await wordsSplit(table)).toEqual([]);
}

test("at 320px a four-column table is shown whole in the Conversation and the Journal, its body's words wrapped and its header, numbers and dates not", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The phone's Device shows one column at a time behind its tabs.");
  const { id } = await contextOfOwn(page, testInfo, "Tables");
  await callContextTool(page, id, "send_message", { words: `Say: Venues\n\n${FOUR_COLUMNS}` });
  await callContextTool(page, id, "record_entry", { words: `Venues\n\n${FOUR_COLUMNS}` });
  await page.setViewportSize(NARROWEST);
  await page.goto("/");

  const conversation = await conversationOf(page, testInfo);
  await wholeAt320(
    conversation
      .getByRole("list", { name: "Messages" })
      .getByTestId("message")
      .last()
      .getByTestId("words"),
  );

  const { journal } = await openJournal(page, testInfo);
  await wholeAt320(journal.getByTestId("entry").filter({ hasText: "Venues" }).getByTestId("words"));
});

test("a code block or a table cut at its edge draws that edge in edge, in light and in dark", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The phone's Device shows one column at a time behind its tabs.");
  const { id } = await contextOfOwn(page, testInfo, "Cut edges");
  const code = `const deposit = { venue: "The boathouse on the lake", amount: 1500, due: "2026-12-03" };`;
  const wide = [
    "| Venue | Travel from the office | Deposit due | Catering included | Accessible entrance |",
    "|---|---|---|---|---|",
    "| The boathouse | Fifty minutes | 3 Dec 2026 | Lunch | Yes |",
  ].join("\n");
  await callContextTool(page, id, "send_message", {
    words: `Say: Notes\n\n\`\`\`\n${code}\n\`\`\`\n\n${wide}`,
  });
  await page.setViewportSize(NARROWEST);
  await page.goto("/");
  const conversation = await conversationOf(page, testInfo);
  const words = conversation
    .getByRole("list", { name: "Messages" })
    .getByTestId("message")
    .last()
    .getByTestId("words");
  const cut = [words.getByRole("region", { name: "Code" }), words.locator(".table-scroll")];
  for (const box of cut) {
    await expect(box).toHaveAttribute("data-cut", "end");
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(box).toHaveCSS("border-right-color", EDGE[theme]);
      await expect(box).toHaveCSS("border-left-color", "rgba(0, 0, 0, 0)");
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
});
