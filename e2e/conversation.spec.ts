import { readFile } from "node:fs/promises";
import type { MessagesPage } from "@praxis/domain";
import {
  callContextTool,
  closeSettings,
  expect,
  holdAgentMessages,
  lastShown,
  leaveByDone,
  makeContext,
  onPhone,
  openJournal,
  openSettings,
  showTab,
  test,
} from "./fixtures.ts";

test("asking the Agent for a change, the Journal shows it as it is made", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Agent ${tag}`,
    time_zone: "UTC",
    accent: "plum",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  // On a desktop the Journal is open beside the Conversation, and patches as the Agent works.
  const { journal } = onPhone(testInfo) ? { journal: null } : await openJournal(page, testInfo);
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });

  const words = `Pick up the dry cleaning ${tag}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in Agent ${tag}`, exact: true })
    .fill(`Record: ${words}`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(2);
  const call = messages.last().getByText("1 tool used", { exact: true });
  await expect(call).toBeVisible();
  if (journal) await expect(journal.getByTestId("entry").filter({ hasText: words })).toBeVisible();

  // The change folds under the Agent's Message, and leads to its record.
  await call.click();
  await messages.last().getByRole("link", { name: words, exact: true }).click();
  const shown = page
    .getByRole("region", { name: "Journal" })
    .getByTestId("entry")
    .filter({ hasText: words });
  await expect(shown).toBeVisible();
  await expect(shown).toBeFocused();
});

test("a Message from the Agent is rendered as Markdown, and the person's own is shown as typed", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Markdown ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  // An image's host, which counts what the browser asks it for.
  const images: string[] = [];
  await page.route("https://images.example/**", (route) => {
    images.push(route.request().url());
    return route.abort();
  });

  const asked = `Say: **The boathouse** is cheaper ${tag}\n- under the ceiling\n- see https://forms.example.com/offsite\n\n![Floor plan ${tag}](https://images.example/floor-plan.png)`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in Markdown ${tag}`, exact: true })
    .fill(asked);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const answer = messages.last().getByTestId("words");
  await expect(answer.locator("strong")).toHaveText("The boathouse");
  await expect(answer.getByRole("listitem")).toHaveText([
    "under the ceiling",
    "see https://forms.example.com/offsite",
  ]);
  await expect(
    answer.getByRole("link", { name: "https://forms.example.com/offsite", exact: true }),
  ).toHaveAttribute("rel", "noreferrer");
  // An image in a Message never loads: it is its description, with nothing to tap.
  await expect(answer.getByText(`Floor plan ${tag}`, { exact: true })).toBeVisible();
  await expect(answer.getByRole("img")).toHaveCount(0);
  await expect(answer.getByRole("button")).toHaveCount(0);
  expect(images).toEqual([]);
  await expect(conversation.getByText(asked, { exact: true })).toBeVisible();
});

test("a Run that failed keeps the Message with a Notice under it, and Try again answers it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Unreached ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });

  const words = `Unreachable once: are you there ${tag}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in Unreached ${tag}`, exact: true })
    .fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const sent = messages.filter({ hasText: words });
  await expect(sent.getByText(/The model could not be reached/)).toBeVisible();
  await expect(messages).toHaveCount(1);
  // The failed Run can be saved for debugging from its Notice, as any Run from its calls.
  await expect(sent.getByRole("button", { name: "Save this Run's transcript" })).toBeVisible();

  const retried = page.waitForResponse(/\/retry_run$/);
  await sent.getByRole("button", { name: "Try again", exact: true }).click();
  expect(await (await retried).json()).toMatchObject({ ok: true });

  await expect(messages.last().getByText("Back again.", { exact: true })).toBeVisible();
  await expect(messages).toHaveCount(2);
  await expect(sent.getByText(/The model could not be reached/)).toHaveCount(0);
});

test("a Run whose request the provider refused says so under the Message, not that the model was unreachable, and Try again answers it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Refused ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });

  const words = `Refused once: are you there ${tag}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in Refused ${tag}`, exact: true })
    .fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const sent = messages.filter({ hasText: words });
  await expect(sent.getByText(/^The model's provider refused/)).toHaveText(
    "The model's provider refused Praxis's request, so the Agent did not answer. Your Message is kept.",
  );
  await expect(sent.getByText(/could not be reached|tried again/)).toHaveCount(0);

  const retried = page.waitForResponse(/\/retry_run$/);
  await sent.getByRole("button", { name: "Try again", exact: true }).click();
  expect(await (await retried).json()).toMatchObject({ ok: true });

  await expect(messages.last().getByText("Back again.", { exact: true })).toBeVisible();
  await expect(sent.getByText(/refused Praxis's request/)).toHaveCount(0);
});

test("a Run the model declined says so under the Message, and that rewording it may get an answer", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Declined ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });

  const words = `Declined once: are you there ${tag}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in Declined ${tag}`, exact: true })
    .fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const sent = messages.filter({ hasText: words });
  await expect(sent.getByText(/^The model declined/)).toHaveText(
    "The model declined to answer, so the Agent did not answer. Your Message is kept, and rewording it may get an answer.",
  );
  await expect(sent.getByText(/could not be reached|refused/)).toHaveCount(0);
});

test("the person saves a Run's transcript, then clears the Conversation from the settings", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Cleared ${tag}`,
    time_zone: "UTC",
    accent: "moss",
  });
  await lastShown(page, context.id);
  await page.goto("/");
  const toConversation = async () => {
    await showTab(page, testInfo, "Agent");
  };
  await toConversation();
  const conversation = page.getByRole("region", { name: "Conversation" });
  const words = `Water the ferns ${tag}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in Cleared ${tag}`, exact: true })
    .fill(`Record: ${words}`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(2);

  // One Run, saved as a file by the person's tap: what the Agent was given, said and called.
  await messages.last().getByText("1 tool used", { exact: true }).click();
  const downloading = page.waitForEvent("download");
  await messages.last().getByRole("button", { name: "Save this Run's transcript" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/^praxis-run-.+\.json$/);
  const saved = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(saved).toMatchObject({ kind: "run_transcript", context: { id: context.id } });
  expect(JSON.stringify(saved.messages)).toContain(words);

  const { items } = await callContextTool(page, context.id, "list_messages", {});
  const sent = items.find((message: { from: string }) => message.from === "person");
  // Clear only marks it, beside a Keep it that takes the focus and gives it back to Clear; it is
  // cleared as the section is left.
  const settings = await openSettings(page, "Conversation and search");
  await expect(settings).toContainText(`Cleared ${tag}`);
  const clear = settings.getByRole("button", { name: "Clear the Conversation", exact: true });
  const keep = settings.getByRole("button", { name: "Keep it", exact: true });
  await clear.click();
  await expect(
    settings.getByText("Cleared when you leave Conversation and search.", { exact: true }),
  ).toBeVisible();
  await expect(keep).toBeFocused();
  await keep.click();
  await expect(clear).toBeFocused();
  await clear.click();
  const clearing = page.waitForRequest(/\/tools\/clear_conversation$/);
  const cleared = page.waitForResponse(/\/tools\/clear_conversation$/);

  // Every screen open on the Conversation hears it was cleared: it holds no Message.
  await leaveByDone(page);
  // Up to the newest Message the screen had read, the person's, as it was sent.
  expect((await clearing).postDataJSON()).toMatchObject({ up_to: sent.at });
  expect((await (await cleared).json()).ok).toBe(true);
  await toConversation();
  await expect(messages).toHaveCount(0);
  await expect(
    conversation.getByText(`Nothing said to the Agent in Cleared ${tag} yet.`, { exact: true }),
  ).toBeVisible();
});

test("Escape on a marked Clear's Keep it takes the mark off and stays in the section, and Escape again leaves, with nothing cleared", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Minded ${tag}`,
    time_zone: "UTC",
    accent: "moss",
  });
  await callContextTool(page, context.id, "send_message", { words: `Say: Stay ${tag}` });
  await lastShown(page, context.id);
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/tools/clear_conversation")) sent.push(request.url());
  });
  await page.goto("/");
  const settings = await openSettings(page, "Conversation and search");
  const clear = settings.getByRole("button", { name: "Clear the Conversation", exact: true });
  const keep = settings.getByRole("button", { name: "Keep it", exact: true });
  await clear.click();
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(clear).toBeFocused();
  await expect(keep).toHaveCount(0);

  await closeSettings(page);
  expect(sent).toEqual([]);
  const { items } = await callContextTool(page, context.id, "list_messages", {});
  expect(items.some((message: { from: string }) => message.from === "person")).toBe(true);
});

test("a Clear sent as the section is left, once a Message came while the section was open, clears nothing and says so", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Kept ${tag}`,
    time_zone: "UTC",
    accent: "moss",
  });
  await callContextTool(page, context.id, "send_message", { words: `Say: Read ${tag}` });
  await lastShown(page, context.id);
  await page.goto("/");
  const settings = await openSettings(page, "Conversation and search");
  const clear = settings.getByRole("button", { name: "Clear the Conversation", exact: true });
  await expect(clear).toBeEnabled();

  // A Message from another Device while the section is open, answered and heard over the live
  // channel before Clear is tapped: Settings stands in the Conversation's place, so it was not
  // shown, and Clear is up to what the section read as it opened.
  await callContextTool(page, context.id, "send_message", { words: `Say: Since ${tag}` });
  await expect
    .poll(async () => {
      const { items } = await callContextTool(page, context.id, "list_runs", {});
      return items.filter((run: { ended: string | null }) => run.ended !== null).length;
    })
    .toBe(2);
  await clear.click();
  const cleared = page.waitForResponse(/\/tools\/clear_conversation$/);
  await leaveByDone(page);

  expect(await (await cleared).json()).toMatchObject({ ok: false, error: { code: "refused" } });
  await expect(page.getByRole("alert")).toHaveText(
    "A Message came after the newest one you had seen, so nothing was cleared: look at it, then clear again.",
  );
  const { items } = await callContextTool(page, context.id, "list_messages", {});
  expect(items).toHaveLength(4);
});

test("a Conversation that cannot be opened can still be cleared, which mends it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Mended ${tag}`,
    time_zone: "UTC",
    accent: "plum",
  });
  await lastShown(page, context.id);
  // The journeys' Worker opens every Conversation, so the screen is told this one cannot be:
  // `upgrade.test.ts` clears one that cannot, for real.
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: MessagesPage };
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { ...value, items: [], next_cursor: null, agent: "unavailable" } },
    });
  });
  await page.goto("/");
  const settings = await openSettings(page, "Conversation and search");
  const clear = settings.getByRole("button", { name: "Clear the Conversation", exact: true });
  await expect(clear).toBeEnabled();
  await clear.click();
  const clearing = page.waitForRequest(/\/tools\/clear_conversation$/);
  const cleared = page.waitForResponse(/\/tools\/clear_conversation$/);
  await leaveByDone(page);

  // It shows no Message, so the screen read none: up to before any, with no clock of its own.
  expect((await clearing).postDataJSON()).toMatchObject({ up_to: "1970-01-01T00:00:00.000Z" });
  expect((await (await cleared).json()).ok).toBe(true);
});

test("between a Message sent and its answer, the Agent is said to be at work where the answer will appear", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Working ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await lastShown(page, context.id);
  const agent = await holdAgentMessages(page);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(`Say: Booked ${tag}.`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  const list = conversation.getByRole("list", { name: "Messages" });
  await expect(list.getByTestId("message")).toHaveCount(1);
  await expect.poll(agent.held).toBe(1);
  await expect(list.getByText("Agent working", { exact: true })).toBeVisible();
  // Drawn with no bullets, the list says it is one, or Safari and VoiceOver stop calling it so.
  // Chromium keeps the role either way, so the journey holds the attribute that keeps it there.
  await expect(list).toHaveAttribute("role", "list");
});

test("through a Run, the Agent at work says how many times it has used a tool so far, then gives way to its answer, whose fold counts the tools", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Tools so far ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await lastShown(page, context.id);
  const agent = await holdAgentMessages(page);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(`Look twice: Nothing due ${tag}.`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  // Under the Message, where its answer will appear, once both calls have ended.
  const list = conversation.getByRole("list", { name: "Messages" });
  await expect.poll(agent.held).toBe(1);
  const message = list.getByTestId("message");
  await expect(message).toHaveCount(1);
  const working = list.getByText("Agent working · 2 tool uses so far", { exact: true });
  await expect(working).toBeVisible();
  expect(
    await message.evaluate(
      (sent) => sent.nextElementSibling?.querySelector(".agent-working-words")?.textContent,
    ),
  ).toBe("Agent working · 2 tool uses so far");

  agent.release();
  await expect(list.getByText(`Nothing due ${tag}.`, { exact: true })).toBeVisible();
  await expect(list.getByText(/^Agent working/)).toHaveCount(0);
  // Its two calls were of one tool: the fold counts the tool, so the two never seem to disagree.
  await expect(list.getByText("1 tool used", { exact: true })).toBeVisible();
});

test("with several Messages waiting, each answer shows under the one it answers, and the Agent is at work until the last is answered", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Queued ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await lastShown(page, context.id);
  const agent = await holdAgentMessages(page);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const list = conversation.getByRole("list", { name: "Messages" });
  const working = list.getByText("Agent working", { exact: true });
  /** Who said each Message shown and what, and where the Agent is at work, in the order shown. */
  const shown = () =>
    list.locator(":scope > li").evaluateAll((items) =>
      items.flatMap((item) => {
        if (item.querySelector("h3")) return [];
        if (item.classList.contains("from-person")) {
          return [`You: ${item.querySelector(".message-words")?.textContent}`];
        }
        const words = item.querySelector("[data-testid=words]")?.textContent;
        return [words === undefined ? "Agent working" : `Agent: ${words}`];
      }),
    );
  const sent = [1, 2, 3, 4, 5].map((at) => `Answer ${at} ${tag}`);
  for (const [at, words] of sent.entries()) {
    await composer.fill(`Say: ${words}`);
    await conversation.getByRole("button", { name: "Send", exact: true }).click();
    await expect(list.getByTestId("message")).toHaveCount(at + 1);
    // The words sent leave the composer once their Message is accepted, so the next is typed then.
    await expect(composer).toHaveValue("");
  }
  // The Agent is at work under the first, where its answer will appear.
  await expect.poll(agent.held).toBe(5);
  const asked = sent.map((words) => `You: Say: ${words}`);
  await expect.poll(shown).toEqual([asked[0], "Agent working", ...asked.slice(1)]);
  await expect(working).toBeVisible();

  // The first answer goes under the first Message, and the Agent is at work on the other four,
  // under the next.
  agent.release(1);
  await expect
    .poll(shown)
    .toEqual([asked[0], `Agent: ${sent[0]}`, asked[1], "Agent working", ...asked.slice(2)]);
  await expect(working).toBeVisible();

  // Every one answered, each under its own, as a reload shows it, and the Agent is at work on none.
  agent.release();
  const interleaved = sent.flatMap((words, at) => [asked[at], `Agent: ${words}`]);
  await expect.poll(shown).toEqual(interleaved);
  await expect(working).toHaveCount(0);
  await page.reload();
  await showTab(page, testInfo, "Agent");
  await expect.poll(shown).toEqual(interleaved);
  await expect(working).toHaveCount(0);
});

test("a Run that fails part way through its answer takes what it had written with it, and the next Message is waited on as any", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Cut short ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await lastShown(page, context.id);
  // The live channel as it goes: the journey writes part of an answer itself, and holds the
  // failed Run's Notice and the Agent's Messages until it lets them through.
  let toScreen: ((message: string) => void) | undefined;
  const failed: string[] = [];
  const answers: string[] = [];
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    const server = socket.connectToServer();
    toScreen = (message) => socket.send(message);
    server.onMessage((message) => {
      const heard = JSON.parse(String(message));
      if (heard.kind === "answer") return;
      if (heard.kind === "message" && heard.message.from === "agent") answers.push(String(message));
      else if (heard.kind === "message" && heard.message.notice) failed.push(String(message));
      else socket.send(message);
    });
  });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const send = conversation.getByRole("button", { name: "Send", exact: true });
  const list = conversation.getByRole("list", { name: "Messages" });
  const messages = list.getByTestId("message");
  const halfWritten = list.getByText(`Half written ${tag}`, { exact: true });
  const working = list.getByText("Agent working", { exact: true });

  await composer.fill(`Unreachable once: first ${tag}`);
  await send.click();
  await expect.poll(() => failed.length).toBe(1);
  toScreen?.(JSON.stringify({ kind: "answer", words: `Half written ${tag}`, from: 0 }));
  await expect(halfWritten).toBeVisible();

  // The Run fails: its Notice comes on the Message, and what it had written goes with it.
  for (const message of failed.splice(0)) toScreen?.(message);
  await expect(messages.first().getByText(/The model could not be reached/)).toBeVisible();
  await expect(halfWritten).toHaveCount(0);

  // The next Message is waited on where its own answer will appear, under it.
  await composer.fill(`Say: second ${tag}`);
  await send.click();
  await expect(messages).toHaveCount(2);
  await expect(halfWritten).toHaveCount(0);
  await expect(working).toBeVisible();
  await expect.poll(() => answers.length).toBe(1);
  for (const message of answers.splice(0)) toScreen?.(message);
  await expect(messages.last().getByText(`second ${tag}`, { exact: true })).toBeVisible();
  await expect(working).toHaveCount(0);
});

test("Return in the Conversation's composer sends where there is hover, and on a touch screen starts a new line", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Lines ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "slate" });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  await expect(composer).toHaveAttribute("enterkeyhint", onPhone(testInfo) ? "enter" : "send");
  await composer.fill(`Say: First line ${tag}`);
  // Return that picks what an input method is composing is the input method's, and sends nothing.
  const takenToSend = await composer.evaluate((element) => {
    const picking = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(picking);
    return picking.defaultPrevented;
  });
  expect(takenToSend).toBe(false);
  await composer.press("Enter");
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  if (onPhone(testInfo)) {
    await composer.pressSequentially(`Second line ${tag}`);
    await expect(composer).toHaveValue(`Say: First line ${tag}\nSecond line ${tag}`);
    await expect(messages).toHaveCount(0);
    await conversation.getByRole("button", { name: "Send", exact: true }).click();
  }
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toContainText(`First line ${tag}`);
});

test("a Conversation shown when the network goes shows nothing of itself but that it needs one", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Cut off ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "blue" });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(`Say: Kept here ${tag}.`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const list = conversation.getByRole("list", { name: "Messages" });
  await expect(list.getByTestId("message")).toHaveCount(2);

  await page.context().setOffline(true);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  await expect(list).toBeHidden();
});
