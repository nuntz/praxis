import type { MessagesPage } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { takeHarnessFaults } from "./harness-faults.ts";
import { scriptModel } from "./model-fake.ts";
import { screenshotScript } from "./screenshot-model.ts";
import { hand, newContext, value } from "./seam.ts";

// The screenshot Worker's model (test/screenshot-worker.ts) answers the seed's Conversation
// (scripts/screenshot/seed.json) with its own words, so the README's screenshots show none of a
// journey's script.

const exchanges = [
  { person: "What is due this week?", agent: "The dentist, on Thursday." },
  {
    person: "Remind me to buy tiles for the kitchen",
    call: { tool: "record_entry", input: { words: "Buy tiles for the kitchen" } },
    agent: "Recorded.",
  },
];

describe("the screenshot model", () => {
  test("answers the person's words with the seed's answer", async () => {
    scriptModel(screenshotScript(exchanges));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: "What is due this week?" });
    await context.runsEnded();

    const [answer] = (value(await context.callAny(hand, "list_messages", {})) as MessagesPage)
      .items;
    expect(answer).toMatchObject({
      from: "agent",
      words: "The dentist, on Thursday.",
      run: { ended: "answered", calls: [] },
    });
  });

  test("makes the seed's call first, then answers", async () => {
    scriptModel(screenshotScript(exchanges));
    const context = newContext();

    await context.callAny(hand, "send_message", {
      words: "Remind me to buy tiles for the kitchen",
    });
    await context.runsEnded();

    const [entry] = value(await context.call(hand, "list_entries", {})).items;
    expect(entry).toMatchObject({ words: "Buy tiles for the kitchen", through_conversation: true });
    const [answer] = (value(await context.callAny(hand, "list_messages", {})) as MessagesPage)
      .items;
    expect(answer).toMatchObject({
      from: "agent",
      words: "Recorded.",
      run: { ended: "answered", calls: [{ tool: "record_entry", result: "ok" }] },
    });
  });

  test("words the seed does not hold are the harness's fault", async () => {
    scriptModel(screenshotScript(exchanges));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: "Something else" });
    await context.runsEnded();

    // Taken, so the harness's own check after this test passes.
    expect(takeHarnessFaults()).toEqual([expect.stringContaining('"Something else"')]);
  });
});
