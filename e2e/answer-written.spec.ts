import { expect, lastShown, makeContext, showTab, test } from "./fixtures.ts";

// An answer being written comes down the live channel a piece at a time, each only what was added
// to it, and the screen adds it to what it has: the blocks it has drawn stay as drawn, and only its
// last is drawn again as words arrive (section 8.5). The journeys' scripted model writes a whole
// answer at once, so the journey says the pieces itself, as the Worker does while a model writes.

/** A table of numbers wider than the Conversation's column, at desktop and phone width. */
function wideTable(): string {
  const columns = Array.from({ length: 16 }, (_, at) => `Q${at + 1}`);
  const row = (first: number) =>
    `| ${columns.map((_, at) => (first + at * 1_111_111).toLocaleString("en-US")).join(" | ")} |`;
  return [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    row(1_234_567),
    row(7_654_321),
  ].join("\n");
}

test("an answer being written grows a piece at a time, and a table scrolled sideways in it stays where it was", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const name = `Streaming ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "teal" });
  await lastShown(page, context.id);
  // The Agent's Message is held on the live channel, and the journey says its answer as written.
  const held: string[] = [];
  let toScreen: ((message: string) => void) | undefined;
  await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
    const server = socket.connectToServer();
    toScreen = (message) => socket.send(message);
    server.onMessage((message) => {
      const heard = JSON.parse(String(message));
      if (heard.kind !== "message" || heard.message.from !== "agent") return socket.send(message);
      held.push(String(message));
    });
  });
  let soFar = "";
  /** Say a piece of the answer, as the Worker does: what was added, where the answer so far ends. */
  const add = (words: string) => {
    toScreen?.(JSON.stringify({ kind: "answer", words, from: soFar.length }));
    soFar += words;
  };

  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(`Say: Figures ${tag}`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => held.length).toBe(1);

  const writing = conversation.locator("li[aria-busy=true]");
  add(`The figures for ${tag}:\n\n`);
  await expect(writing).toContainText(`The figures for ${tag}:`);
  add(`${wideTable()}\n\n`);
  const table = writing.getByRole("region", { name: "Table" });
  await expect(table.getByRole("cell", { name: "7,654,321", exact: true })).toBeVisible();

  // Scrolled sideways, as the person does, and marked, so the same table is known again.
  await table.evaluate((box) => {
    box.scrollLeft = 200;
    (box as unknown as { kept: boolean }).kept = true;
  });
  expect(await table.evaluate((box) => box.scrollLeft)).toBe(200);

  // More words after it: the table is kept as drawn, where it was scrolled, and only the words
  // being written are drawn again as they grow.
  add("They rose");
  await expect(writing.getByText("They rose", { exact: true })).toBeVisible();
  add(" every quarter.");
  await expect(writing.getByText("They rose every quarter.", { exact: true })).toBeVisible();
  expect(await table.evaluate((box) => (box as unknown as { kept?: boolean }).kept)).toBe(true);
  expect(await table.evaluate((box) => box.scrollLeft)).toBe(200);

  // A channel opening part-way is given the whole answer so far, as the Worker gives it: it is
  // shown once, as it was.
  toScreen?.(JSON.stringify({ kind: "answer", words: soFar, from: 0 }));
  await expect(writing.getByText(`The figures for ${tag}:`, { exact: true })).toHaveCount(1);
  await expect(writing.getByRole("region", { name: "Table" })).toHaveCount(1);
  expect(await table.evaluate((box) => box.scrollLeft)).toBe(200);

  // Written, the Message takes its place whole.
  for (const message of held.splice(0)) toScreen?.(message);
  await expect(writing).toHaveCount(0);
  await expect(
    conversation
      .getByTestId("message")
      .filter({ hasText: `Figures ${tag}` })
      .last(),
  ).toBeVisible();
});
