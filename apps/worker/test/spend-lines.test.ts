import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { CallRecord, CallStarted, RunRecord } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { COMPACTION_SYSTEM } from "../src/compaction.ts";
import { embeddingCost } from "../src/meaning.ts";
import { logs, marked, markersIn } from "./markers.ts";
import { meanAlike } from "./meaning-fake.ts";
import {
  answeringAtCost,
  calling,
  failing,
  KEY_REFUSED,
  scriptModel,
  textOf,
} from "./model-fake.ts";
import {
  contextIn,
  contextWithItsDeployment,
  hand,
  newContext,
  newDeployment,
  value,
} from "./seam.ts";

// The month's spend, split by what drove it, outside the screen (section 5.8, ADR 0010): a Run, a
// Call and an embedding each leave one line in the platform's logs as it ends or is counted, of
// codes and figures alone, which equal what its record holds; a Call a late end corrects leaves
// one more, of the difference.

type Line = Record<string, unknown>;

/** The lines logged since the test began that carry `key`, each as the JSON it is. */
function linesOf(key: "run" | "call" | "meaning"): Line[] {
  return logs().flatMap((line) => {
    if (!line.startsWith("{")) return [];
    const parsed = JSON.parse(line) as Line;
    return key in parsed ? [parsed] : [];
  });
}

/** The line a Run leaves, as its record says it should read. */
function runLine(record: RunRecord): Line {
  return {
    run: record.ended,
    started_by: record.started_by,
    model: record.model,
    input: record.tokens.input,
    output: record.tokens.output,
    cacheRead: record.tokens.cache_read,
    cacheWrite: record.tokens.cache_write,
    cost: record.cost,
    ...(record.failure === null ? {} : { failure: record.failure }),
  };
}

/** The line a Call leaves, as its record says it should read. */
function callLine(record: CallRecord): Line {
  return { call: "ended", how: record.ended, seconds: record.seconds, cost: record.cost };
}

type Called = Pick<ReturnType<typeof newContext>, "call" | "callAny">;

async function runs(context: Called): Promise<RunRecord[]> {
  return value(await context.call(hand, "list_runs", {})).items;
}

const OFFER = "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=device\r\n";

async function started(context: Called): Promise<CallStarted> {
  const result = await context.callAny(hand, "start_call", { offer: OFFER });
  return (value(result) as { call: CallStarted }).call;
}

async function ended(context: Called, input: object): Promise<CallRecord> {
  return (value(await context.callAny(hand, "end_call", input)) as { call: CallRecord }).call;
}

async function alive(context: Called, call: string): Promise<CallRecord> {
  const result = await context.callAny(hand, "note_call_alive", { call });
  return (value(result) as { call: CallRecord }).call;
}

describe("a Run's line", () => {
  test("one that answers leaves one, equal to its record", async () => {
    scriptModel(calling([() => ["get_settings", {}]], "Noted."));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: marked("Note it") });
    await context.runsEnded();

    const [record] = await runs(context);
    expect(record).toMatchObject({ ended: "answered" });
    expect(linesOf("run")).toEqual([runLine(record as RunRecord)]);
  });

  test("one cut short at the limit of model rounds leaves one, equal to its record", async () => {
    scriptModel(() =>
      fauxAssistantMessage(fauxToolCall("get_settings", {}), { stopReason: "toolUse" }),
    );
    const context = newContext();

    await context.callAny(hand, "send_message", { words: marked("Keep going") });
    await context.runsEnded();

    const [record] = await runs(context);
    expect(record).toMatchObject({ ended: "cut_short" });
    expect(linesOf("run")).toEqual([runLine(record as RunRecord)]);
  });

  test("one that fails leaves one, equal to its record, with why", async () => {
    scriptModel(failing(KEY_REFUSED));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: marked("Note it") });
    await context.runsEnded();

    const [record] = await runs(context);
    expect(record).toMatchObject({ ended: "failed", failure: "key_refused" });
    expect(linesOf("run")).toEqual([runLine(record as RunRecord)]);
  });

  test("one not started at the cap leaves one that spent nothing, as its record says", async () => {
    scriptModel(answeringAtCost(0.05));
    const { deployment, context } = await contextWithItsDeployment();
    await deployment.call(hand, "set_spend_cap", { cap: 0.01 });
    await context.callAny(hand, "send_message", { words: marked("Past the cap") });
    await context.runsEnded();
    deployment.advance(1000);

    await context.callAny(hand, "send_message", { words: marked("And again") });

    const [refused, answered] = await runs(context);
    expect(refused).toMatchObject({ ended: "cap_reached", cost: 0 });
    expect(linesOf("run")).toEqual([runLine(answered as RunRecord), runLine(refused as RunRecord)]);
    expect(linesOf("run")[1]).toMatchObject({ input: 0, output: 0, cost: 0 });
  });

  test("a Brief not started at the cap leaves one, as the clock's record says", async () => {
    scriptModel(answeringAtCost(0.05));
    const deployment = newDeployment("2026-11-16T06:00:00.000Z");
    await deployment.call(hand, "set_spend_cap", { cap: 0.05 });
    const { context } = await contextIn(deployment);
    await context.callAny(hand, "send_message", { words: marked("Past the cap") });
    await context.runsEnded();
    deployment.advance(60 * 60 * 1000);

    await context.fireAlarm();
    await context.runsEnded();

    const records = await runs(context);
    const brief = records.find(({ started_by }) => started_by === "brief");
    expect(brief).toMatchObject({ ended: "cap_reached", cost: 0 });
    expect(linesOf("run")).toEqual([...records].reverse().map((record) => runLine(record)));
  });

  test("holds what the Run spent while going, a compaction summary's, as its record does", async () => {
    const context = newContext();
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("The boiler again. ".repeat(1_700)),
      }),
    ).record;
    let summarized = false;
    scriptModel(
      (request) => {
        const [first] = request.messages;
        if (first?.role === "system" && textOf(first) === COMPACTION_SYSTEM) {
          summarized = true;
          return fauxAssistantMessage(`Sorting the boiler. ${"More of the same. ".repeat(2_222)}`);
        }
        if (summarized) return fauxAssistantMessage("Done.");
        return fauxAssistantMessage(fauxToolCall("get_entry", { id: entry.id }), {
          stopReason: "toolUse",
        });
      },
      { contextWindow: 40_000, compaction: { reserveTokens: 16_384, keepRecentTokens: 2_000 } },
    );

    await context.callAny(hand, "send_message", { words: marked("Read it until you are full") });
    await context.runsEnded();

    expect(summarized).toBe(true);
    const [record] = await runs(context);
    // Ten thousand tokens of the summary, at ten dollars a million, are in the record's cost.
    expect(record?.cost).toBeGreaterThan(0.09);
    expect(linesOf("run")).toEqual([runLine(record as RunRecord)]);
  });
});

describe("a Call's line", () => {
  test("one ended as the Device reports leaves one, equal to its record", async () => {
    const context = newContext();
    const call = await started(context);
    context.advance(90_000);

    const record = await ended(context, {
      call: call.id,
      ended: "hung_up",
      provider_end: { reason: "close_requested" },
    });

    expect(record).toMatchObject({ seconds: 90 });
    expect(linesOf("call")).toEqual([callLine(record)]);
  });

  test("one the Device did not hear end, ended by the object at the provider, leaves one", async () => {
    const context = newContext();
    const call = await started(context);
    context.advance(30_000);

    const record = await ended(context, { call: call.id, ended: "lost", provider_end: null });

    expect(record).toMatchObject({ ended: "lost", seconds: 30 });
    expect(linesOf("call")).toEqual([callLine(record)]);
  });

  test("one the object ended for want of a sign of life leaves one, equal to its record", async () => {
    const context = newContext();
    const call = await started(context);
    context.advance(45_000);
    await context.fireAlarm();

    const record = await alive(context, call.id);

    expect(record).toMatchObject({ ended: "no_sign_of_life" });
    expect(linesOf("call")).toEqual([callLine(record)]);
  });

  test("one the Device reports ended earlier, after the object ended it for want of a sign of life, leaves a line of the difference, which added to the first equals its record", async () => {
    const context = newContext();
    const call = await started(context);
    const { at } = await alive(context, call.id);
    context.advance(45_000);
    await context.fireAlarm();
    const unheard = await alive(context, call.id);
    expect(unheard).toMatchObject({ ended: "no_sign_of_life", seconds: 45 });
    context.advance(10 * 60_000);
    const late = {
      call: call.id,
      ended: "left",
      ended_at: new Date(Date.parse(at) + 12_000).toISOString(),
      provider_end: null,
    };

    const record = await ended(context, late);

    expect(record).toMatchObject({ ended: "left", seconds: 12 });
    const lines = linesOf("call");
    expect(lines).toEqual([
      callLine(unheard),
      {
        call: "corrected",
        how: "left",
        seconds: -33,
        cost: expect.closeTo((record.cost ?? 0) - (unheard.cost ?? 0), 10),
      },
    ]);
    const sum = (key: "seconds" | "cost") =>
      lines.reduce((total, line) => total + (line[key] as number), 0);
    expect(sum("seconds")).toBe(record.seconds);
    expect(sum("cost")).toBeCloseTo(record.cost ?? Number.NaN, 10);

    // Reported again, it changes nothing, and leaves no other line.
    await ended(context, late);
    expect(linesOf("call")).toHaveLength(2);
  });

  test("ending one already ended leaves no other", async () => {
    const context = newContext();
    const call = await started(context);
    context.advance(10_000);
    const first = await ended(context, {
      call: call.id,
      ended: "hung_up",
      provider_end: { reason: "close_requested" },
    });
    context.advance(5_000);

    await ended(context, { call: call.id, ended: "lost", provider_end: null });
    await ended(context, { call: call.id, ended: "hung_up", provider_end: { reason: null } });

    expect(linesOf("call")).toEqual([callLine(first)]);
  });

  test("one going as its Context is deleted leaves one, equal to what the month counts", async () => {
    const { deployment, context, id } = await contextWithItsDeployment();
    await contextIn(deployment, "Home");
    await started(context);
    deployment.advance(20_000);
    // The object's clock runs from the last call to reach it.
    value(await context.call(hand, "list_entries", {}));
    value(await deployment.call(hand, "retire_context", { id }));

    value(await deployment.call(hand, "delete_context", { id, name: "Work" }));

    const { spent } = value(await deployment.call(hand, "get_spend", {}));
    expect(spent).toBeGreaterThanOrEqual(0.05 / 3);
    expect(linesOf("call")).toEqual([
      { call: "ended", how: "context_deleted", seconds: expect.any(Number), cost: spent },
    ]);
  });
});

describe("an embedding's line", () => {
  test("each counted leaves one, with how many texts and what was added to the month", async () => {
    meanAlike("dentist", "molar");
    const deployment = newDeployment();
    const { context } = await contextIn(deployment, "Personal");
    const words = marked("The molar aches");

    value(await context.call(hand, "record_entry", { words }));
    await context.meaningSettled();
    // The Entry's embedding is all the month has spent, and its line says what that was.
    const { spent } = value(await deployment.call(hand, "get_spend", {}));
    expect(linesOf("meaning")).toEqual([{ meaning: "embedded", texts: 1, cost: spent }]);

    value(await context.call(hand, "search", { words: "dentist" }));

    expect(linesOf("meaning")).toEqual([
      { meaning: "embedded", texts: 1, cost: embeddingCost([words]) },
      { meaning: "embedded", texts: 1, cost: embeddingCost(["dentist"]) },
    ]);
  });
});

describe("the spend lines", () => {
  test("carry no words from the Journal or the Conversation: codes and figures alone", async () => {
    const [asked, words, answer] = [
      marked("Note the plumber"),
      marked("Call the plumber"),
      marked("Recorded it"),
    ];
    scriptModel(calling([() => ["record_entry", { words }]], answer));
    const context = newContext();
    await context.callAny(hand, "send_message", { words: asked });
    await context.runsEnded();
    await context.meaningSettled();
    const call = await started(context);
    const { at } = await alive(context, call.id);
    context.advance(45_000);
    await context.fireAlarm();
    await alive(context, call.id);
    await ended(context, {
      call: call.id,
      ended: "left",
      ended_at: new Date(Date.parse(at) + 12_000).toISOString(),
      provider_end: null,
    });

    const lines = [...linesOf("run"), ...linesOf("call"), ...linesOf("meaning")];
    expect(lines.map((line) => Object.keys(line)[0])).toEqual(["run", "call", "call", "meaning"]);
    expect(linesOf("call").map(({ call }) => call)).toEqual(["ended", "corrected"]);
    const codes = new Set([
      "answered",
      "message",
      "ended",
      "corrected",
      "no_sign_of_life",
      "left",
      "embedded",
    ]);
    for (const line of lines) {
      expect(markersIn(JSON.stringify(line))).toEqual([]);
      for (const [key, figure] of Object.entries(line)) {
        if (key === "model") continue;
        expect(typeof figure === "number" || codes.has(figure as string), key).toBe(true);
      }
    }
  });
});
