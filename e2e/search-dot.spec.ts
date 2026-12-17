import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  atTextSize,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// A Task found's line parts its time, its Author and its marks with a dot, and wraps after a dot,
// never before one (DESIGN.md, Task row), at twice the text size too.

test("at 320px and twice the text size, no line of a Task found's line starts with its dot", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "320px is a phone's width.");
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const context = await contextOfOwn(page, testInfo, "Dots");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const scribe = (
    await callDeploymentTool(page, "create_connection", {
      name: `Scribe ${tag}`,
      context_id: context.id,
      reading_only: false,
    })
  ).record;
  await page.goto("/");
  const client = new Client(
    { name: "a browser journey", version: "1" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(scribe.address, page.url())));
  const made = async (name: string, args: Record<string, unknown>) =>
    (
      (await client.callTool({ name, arguments: args })).structuredContent as {
        value: { record: { id: string } };
      }
    ).value.record;
  const noted = await made("record_entry", { words: `Errands ${tag}` });
  const task = await made("add_task", { entry_id: noted.id, title: `Mow the lawn ${tag}` });
  const person = (await call("create_person", { name: `Ada ${tag}` })).record;
  await call("set_task_dates", { id: task.id, due_date: "2026-01-05" });
  await call("delegate_task", { id: task.id, person_id: person.id });

  await page.setViewportSize({ width: 320, height: 800 });
  const { journal } = await openJournal(page, testInfo);
  const search = await enterSearch(page);
  await search.fill(`lawn ${tag}`);
  const found = journal.getByRole("region", { name: "Found" });
  const line = found.getByRole("listitem").locator(".search-hit-meta");
  await expect(line).toContainText("Delegated to Ada");
  const size = await line.evaluate((meta) => Number.parseFloat(getComputedStyle(meta).fontSize));
  await atTextSize(line, size * 2);

  // The line as it is drawn: each of its lines of words, top to bottom, where its first word
  // starts and how far it lies under the line above. A line that starts with a dot has its first
  // word set in from the line's start by the dot, or holds the dot alone and so no words at all,
  // which leaves a line's height between the words above it and those below.
  const drawn = await line.evaluate((meta) => {
    const walker = document.createTreeWalker(meta, NodeFilter.SHOW_TEXT);
    const rects: DOMRect[] = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const words = document.createRange();
      words.selectNodeContents(text);
      rects.push(...[...words.getClientRects()].filter((rect) => rect.width > 0));
    }
    // Words on one line, a mark's bold among them, share its middle, whatever their own tops.
    const lines: { start: number; top: number; bottom: number }[] = [];
    for (const rect of rects) {
      const middle = (rect.top + rect.bottom) / 2;
      const seen = lines.find((each) => each.top <= middle && middle <= each.bottom);
      if (!seen) lines.push({ start: rect.left, top: rect.top, bottom: rect.bottom });
      else {
        seen.start = Math.min(seen.start, rect.left);
        seen.top = Math.min(seen.top, rect.top);
        seen.bottom = Math.max(seen.bottom, rect.bottom);
      }
    }
    const box = meta.getBoundingClientRect();
    const ordered = lines.sort((a, b) => a.top - b.top);
    return {
      lineHeight: Number.parseFloat(getComputedStyle(meta).lineHeight),
      lines: ordered.map((each, index) => ({
        setIn: each.start - box.left,
        under: each.top - (ordered[index - 1]?.bottom ?? box.top),
      })),
      below: box.bottom - (ordered.at(-1)?.bottom ?? box.top),
    };
  });
  // It wraps, the case this holds.
  expect(drawn.lines.length).toBeGreaterThan(2);
  for (const [index, each] of drawn.lines.entries()) {
    expect(each.setIn, `line ${index + 1} of the line starts with a word`).toBeLessThanOrEqual(1);
    expect(each.under, `no line of a dot alone above line ${index + 1}`).toBeLessThan(
      drawn.lineHeight / 2,
    );
  }
  expect(drawn.below, "no line of a dot alone at the line's end").toBeLessThan(
    drawn.lineHeight / 2,
  );
});
