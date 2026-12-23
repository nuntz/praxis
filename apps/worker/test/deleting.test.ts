import type { Caller, RunRecord, ToolResult } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { embeddingCost } from "../src/meaning.ts";
import { holdNextAsk, loseNextAnswer } from "./answer-faults.ts";
import { deviceSwitchedOn } from "./devices.ts";
import { logs, marked } from "./markers.ts";
import {
  embeddingHeld,
  failMeaningAfter,
  heldEmbeddings,
  holdEmbedding,
  holdRemoval,
  setMeaningFailing,
  setRemovalBatch,
} from "./meaning-fake.ts";
import {
  answering,
  answeringAtCost,
  failing,
  heldAnswer,
  KEY_REFUSED,
  scriptModel,
} from "./model-fake.ts";
import { received } from "./push-fake.ts";
import { atOnce, connection, contextIn, contextWithItsDeployment, hand, value } from "./seam.ts";
import { holdRunCheck, holdSpendReport } from "./spend-faults.ts";
import { holdEnd, holdSetUp, setEndFailing, setEndReason, voiceSessions } from "./voice-fake.ts";

// Deleting a Context for good while its object is in the middle of something (section 10.4). The
// Deployment object waits on the Context's object in `delete_context`, so whatever that object asks
// it from then on waits for the deletion: the deletion goes ahead of it, and never waits on it. The
// tests make the ask once the write has begun, held as the Context is asked what it has yet to tell
// of its spend: one held inside the Deployment object has got through already, and shows no lock-up.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** What a Device offers to start a Call. */
const OFFER = "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=device\r\n";

type Made = Awaited<ReturnType<typeof contextWithItsDeployment>>;

/** Long enough for what a Context's object asks to be on its way: nothing says it has been sent. */
const onItsWay = () => scheduler.wait(100);

/** A Context, Work, beside another, so it can be retired, with its first Brief at 07:00, a minute off. */
async function contextBeforeBrief(): Promise<Made> {
  const made = await contextWithItsDeployment("2026-11-16T06:59:00.000Z");
  await contextIn(made.deployment, "Home");
  return made;
}

/** Record an Entry with these words, and wait until they are being embedded, held there. */
async function embeddingWords(context: Made["context"], words: string) {
  const held = embeddingHeld();
  const { record } = atOnce(await context.call(hand, "record_entry", { words }));
  await held;
  return record;
}

const retire = async ({ deployment, id }: Made) =>
  value(await deployment.call(hand, "retire_context", { id }));

const bringBack = async ({ deployment, id }: Made) =>
  value(await deployment.call(hand, "bring_back_context", { id }));

const deleting = ({ deployment, id }: Made) =>
  deployment.call(hand, "delete_context", { id, name: "Work" });

/** Delete the Context, `during` running once the Deployment object's write has begun. */
async function deletingWhile(made: Made, during: () => unknown) {
  const begun = holdNextAsk("spendDue");
  const deleted = deleting(made);
  await begun.reached;
  await during();
  await onItsWay();
  begun.release();
  return deleted;
}

async function runs({ context }: Made): Promise<RunRecord[]> {
  return value(await context.call(hand, "list_runs", {})).items;
}

async function spent({ deployment }: Made): Promise<number> {
  return value(await deployment.call(hand, "get_spend", {})).spent;
}

describe("delete_context as a Brief starts", () => {
  test("deletes the Context, and the Brief waiting to start never does", async () => {
    const model = scriptModel(answering("One is due."));
    const made = await contextBeforeBrief();
    await retire(made);
    made.deployment.advance(MINUTE);
    let waking = Promise.resolve();

    value(
      await deletingWhile(made, () => {
        waking = made.deployment.fireAlarmOf(made.id);
      }),
    );

    await waking;
    await onItsWay();
    expect(model.state.callCount).toBe(0);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });

  test("deletes it though the platform's own alarm is what started the Brief", async () => {
    const model = scriptModel(answering("One is due."));
    const made = await contextBeforeBrief();
    made.deployment.advance(MINUTE);
    // Its clock is put on by a request, since a retired Context takes none and the alarm sets none.
    value(await made.context.call(hand, "list_entries", {}));
    await retire(made);
    let waking = Promise.resolve(false);

    value(
      await deletingWhile(made, () => {
        waking = made.deployment.runScheduledAlarmOf(made.id);
      }),
    );

    expect(await waking).toBe(true);
    expect(model.state.callCount).toBe(0);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });

  test("refused, leaves the Brief to start as if nothing had been asked", async () => {
    scriptModel(answering("One is due."));
    const made = await contextBeforeBrief();
    atOnce(await made.context.call(hand, "record_entry", { words: marked("Budget") }));
    await made.context.meaningSettled();
    await retire(made);
    made.deployment.advance(MINUTE);
    let waking = Promise.resolve();
    setMeaningFailing(true);

    const refused = await deletingWhile(made, () => {
      waking = made.deployment.fireAlarmOf(made.id);
    });

    expect(refused).toMatchObject({ ok: false, error: { code: "refused" } });
    setMeaningFailing(false);
    await waking;
    await bringBack(made);
    await made.context.runsEnded();
    expect(await runs(made)).toMatchObject([{ started_by: "brief", ended: "answered" }]);
  });

  test.each([
    ["starts no Brief once the Context is deleted", false],
    ["starts the Brief once the deletion is refused", true],
  ])("answered before the deletion is decided, %s", async (_, refused) => {
    const model = scriptModel(answering("One is due."));
    const made = await contextBeforeBrief();
    atOnce(await made.context.call(hand, "record_entry", { words: marked("Budget") }));
    await made.context.meaningSettled();
    await retire(made);
    made.deployment.advance(MINUTE);
    const check = holdRunCheck();
    const waking = made.deployment.fireAlarmOf(made.id);
    await check.reached;
    const removal = holdRemoval();

    const answer = deleting(made);
    await removal.reached;
    check.release();
    await onItsWay();
    expect(model.state.callCount).toBe(0);
    setMeaningFailing(refused);
    removal.release();

    expect((await answer).ok).toBe(!refused);
    await waking;
    if (!refused) {
      expect(model.state.callCount).toBe(0);
      expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
      return;
    }
    setMeaningFailing(false);
    await bringBack(made);
    await made.context.runsEnded();
    expect(await runs(made)).toMatchObject([{ started_by: "brief", ended: "answered" }]);
  });
});

describe("delete_context once a Run has been handed to the Agent's runtime", () => {
  /** Delete the Context while the runtime is taking the Run in, before its record is written. */
  async function deletedUnder(
    made: Made,
    start: () => Promise<unknown>,
    ask: (made: Made) => Promise<ToolResult<unknown>> = deleting,
  ) {
    // Opened first, so the next commit is the Run being taken in.
    value(await made.context.callAny(hand, "list_messages", {}));
    await onItsWay();
    const commit = await made.deployment.holdNextCommit(made.id);
    const started = start();
    await commit.reached;
    await retire(made);
    let answered = false;
    const deleted = ask(made).finally(() => {
      answered = true;
    });
    await onItsWay();
    expect(answered).toBe(false);
    commit.release();
    const result = await deleted;
    await started;
    return result;
  }

  test.each<[string, (made: Made) => Promise<ToolResult<unknown>>]>([
    ["asked as delete_context asks", deleting],
    // The Run may be handed over once the Context has told of its spend, which waits for one too.
    ["asked of the object alone", ({ deployment, id }) => deployment.deleteObjectUnheard(id)],
  ])(
    "%s, is refused for a Brief whose record is not written yet, which goes on",
    async (_, ask) => {
      const { script, answer } = heldAnswer("One is due.");
      scriptModel(script);
      const made = await contextBeforeBrief();
      made.deployment.advance(MINUTE);

      const result = await deletedUnder(made, () => made.deployment.fireAlarmOf(made.id), ask);

      expect(result).toMatchObject({ ok: false, error: { code: "refused" } });
      answer();
      await bringBack(made);
      await made.context.runsEnded();
      expect(await runs(made)).toMatchObject([{ started_by: "brief", ended: "answered" }]);
    },
  );

  test("is refused for a Message sent just before the Context was retired", async () => {
    const { script, answer } = heldAnswer();
    scriptModel(script);
    const made = await contextBeforeBrief();

    const result = await deletedUnder(made, () =>
      made.context.callAny(hand, "send_message", { words: marked("Hello") }),
    );

    expect(result).toMatchObject({ ok: false, error: { code: "refused" } });
    answer();
    await bringBack(made);
    await made.context.runsEnded();
    expect(await runs(made)).toMatchObject([{ started_by: "message", ended: "answered" }]);
  });
});

describe("delete_context as a Message sent before the Context was retired waits to start its Run", () => {
  test("deletes the Context, and the Message is answered as sent to no Context", async () => {
    const model = scriptModel(answering("Noted."));
    const made = await contextBeforeBrief();
    const check = holdRunCheck();
    const sent = made.deployment.callUnjudgedIn(made.id, hand, "send_message", {
      words: marked("Hello"),
      key: crypto.randomUUID(),
    });
    await check.reached;
    await retire(made);

    value(await deleting(made));
    check.release();

    expect(await sent).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(model.state.callCount).toBe(0);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });
});

describe("delete_context while a call sent before the Context was retired is under way", () => {
  const calling = ({ deployment, id }: Made, tool: string, input: object, by: Caller = hand) =>
    deployment.callUnjudgedIn(id, by, tool, input);

  async function startedCall(made: Made): Promise<string> {
    const result = await made.context.callAny(hand, "start_call", { offer: OFFER });
    return (value(result) as { call: { id: string } }).call.id;
  }

  /** Delete the Context as this call waits on the Deployment object, and give the call's answer. */
  async function overtaken(made: Made, tool: string, input: object, by?: Caller) {
    await retire(made);
    let answer: Promise<unknown> = Promise.resolve();
    value(
      await deletingWhile(made, () => {
        answer = calling(made, tool, input, by);
      }),
    );
    const answered = await answer;
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
    return answered;
  }

  const NOT_REACHED = { ok: false, error: { code: "not_found" } };

  test.each([
    ["the hand", hand],
    ["a Connection", connection],
  ])(
    "a search by %s embeds nothing once the Context is deleted, and is answered as made in none",
    async (_, by) => {
      const made = await contextBeforeBrief();
      const words = marked("Weeded the garden");
      atOnce(await made.context.call(hand, "record_entry", { words }));
      await made.context.meaningSettled();

      expect(await overtaken(made, "search", { words: "garden" }, by)).toMatchObject(NOT_REACHED);

      expect(await spent(made)).toBeCloseTo(embeddingCost([words]), 12);
    },
  );

  test("a search at the cap is answered as made in none", async () => {
    scriptModel(answeringAtCost(2));
    const made = await contextBeforeBrief();
    value(await made.context.callAny(hand, "send_message", { words: marked("Hello") }));
    await made.context.runsEnded();
    value(await made.deployment.call(hand, "set_spend_cap", { cap: 1 }));

    expect(await overtaken(made, "search", { words: "garden" })).toMatchObject(NOT_REACHED);
  });

  test("a search whose words are being embedded is waited for, and what it cost counts", async () => {
    const made = await contextBeforeBrief();
    const words = marked("Weeded the garden");
    atOnce(await made.context.call(hand, "record_entry", { words }));
    await made.context.meaningSettled();
    const letGo = holdEmbedding();
    const held = embeddingHeld();
    const searching = calling(made, "search", { words: "garden" });
    await held;
    await retire(made);

    const deleted = deleting(made);
    await onItsWay();
    letGo();

    value(await deleted);
    // It had its answer before anything was deleted.
    expect(await searching).toMatchObject({ ok: true });
    expect(await spent(made)).toBeCloseTo(embeddingCost([words]) + embeddingCost(["garden"]), 12);
  });

  test("the standing Notices are answered as asked of none", async () => {
    const made = await contextBeforeBrief();

    expect(await overtaken(made, "list_notices", {})).toMatchObject(NOT_REACHED);
  });

  test("a Conversation cleared as its Brief starts is answered as in none", async () => {
    const made = await contextBeforeBrief();
    value(await made.context.callAny(hand, "list_messages", {}));
    await retire(made);
    made.deployment.advance(MINUTE);
    let waking = Promise.resolve();
    let clearing: Promise<unknown> = Promise.resolve();

    value(
      await deletingWhile(made, async () => {
        waking = made.deployment.fireAlarmOf(made.id);
        await onItsWay();
        clearing = calling(made, "clear_conversation", {
          up_to: "2026-11-16T07:00:00.000Z",
          key: crypto.randomUUID(),
        });
      }),
    );

    await waking;
    expect(await clearing).toMatchObject(NOT_REACHED);
  });

  test("a Call is not set up once the Context is deleted", async () => {
    const made = await contextBeforeBrief();

    expect(await overtaken(made, "start_call", { offer: OFFER })).toMatchObject(NOT_REACHED);

    expect(voiceSessions()).toEqual([]);
  });

  test("a Call set up as the Context is deleted is ended at the provider", async () => {
    const made = await contextBeforeBrief();
    const letGo = holdSetUp();
    const starting = calling(made, "start_call", { offer: OFFER });
    await onItsWay();
    await retire(made);

    value(await deleting(made));
    letGo();

    expect(await starting).toMatchObject(NOT_REACHED);
    expect(voiceSessions()).toMatchObject([{ endedByObject: true, timesEnded: 1 }]);
  });

  test("a Call set up once the deletion has begun is ended at the provider too", async () => {
    const made = await contextBeforeBrief();
    const letGo = holdSetUp();
    const starting = calling(made, "start_call", { offer: OFFER });
    await onItsWay();
    await retire(made);

    value(await deletingWhile(made, letGo));

    expect(await starting).toMatchObject(NOT_REACHED);
    expect(voiceSessions()).toMatchObject([{ endedByObject: true, timesEnded: 1 }]);
  });

  test("the end of a Call waiting behind its sign of life is answered as in none", async () => {
    const made = await contextBeforeBrief();
    const call = await startedCall(made);
    await retire(made);
    let answers: Promise<unknown>[] = [];

    value(
      await deletingWhile(made, () => {
        answers = [
          calling(made, "note_call_alive", { call }),
          calling(made, "end_call", {
            call,
            ended: "hung_up",
            provider_end: null,
            key: crypto.randomUUID(),
          }),
        ];
      }),
    );

    expect(await Promise.all(answers)).toMatchObject([NOT_REACHED, NOT_REACHED]);
  });

  test("a sign of life in a Call is answered as in none", async () => {
    const made = await contextBeforeBrief();
    const call = await startedCall(made);

    expect(await overtaken(made, "note_call_alive", { call })).toMatchObject(NOT_REACHED);
  });

  test("the end of a Call is answered as in none", async () => {
    const made = await contextBeforeBrief();
    const call = await startedCall(made);

    expect(
      await overtaken(made, "end_call", {
        call,
        ended: "hung_up",
        provider_end: { reason: null },
      }),
    ).toMatchObject(NOT_REACHED);
  });
});

describe("delete_context while a Call is going", () => {
  /** A retired Context with a Call going there for 20 seconds, its session the first set up. */
  async function retiredInCall(): Promise<Made> {
    const made = await contextBeforeBrief();
    value(await made.context.callAny(hand, "start_call", { offer: OFFER }));
    made.deployment.advance(20 * 1000);
    // The object's clock runs from the last call to reach it.
    value(await made.context.call(hand, "list_entries", {}));
    await retire(made);
    return made;
  }

  test("ends it at the provider, and counts it until then", async () => {
    const made = await retiredInCall();

    value(await deleting(made));

    expect(voiceSessions()).toMatchObject([{ endedByObject: true, timesEnded: 1 }]);
    made.deployment.advance(MINUTE);
    // A third of a minute at $0.05 a minute, and whatever real time the test took on top.
    expect(await spent(made)).toBeGreaterThanOrEqual(0.05 / 3);
    expect(await spent(made)).toBeLessThan(0.05);
  });

  test("leaves a Call started elsewhere afterwards the only one going", async () => {
    const made = await retiredInCall();
    const { context: garden } = await contextIn(made.deployment, "Garden");
    value(await deleting(made));

    value(await garden.callAny(hand, "start_call", { offer: OFFER }));

    expect(voiceSessions()).toMatchObject([{ timesEnded: 1 }, { timesEnded: 0 }]);
  });

  test("answers before the provider has, and keeps nothing of what it says", async () => {
    const made = await retiredInCall();
    const letGo = holdEnd();

    value(await deleting(made));

    expect(voiceSessions()).toMatchObject([{ timesEnded: 1 }]);
    letGo();
    await onItsWay();
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });

  test.each([
    ["says nothing", () => setEndReason(null)],
    ["fails", () => setEndFailing(true)],
  ])("goes on when the provider %s, asked once", async (_, unanswering) => {
    const made = await retiredInCall();
    unanswering();

    value(await deleting(made));

    await onItsWay();
    expect(voiceSessions()).toMatchObject([{ timesEnded: 1 }]);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });

  test("refused, leaves it going, and the alarm ends it once its Device is silent", async () => {
    const made = await contextBeforeBrief();
    atOnce(await made.context.call(hand, "record_entry", { words: marked("Weeded the beds") }));
    await made.context.meaningSettled();
    value(await made.context.call(hand, "set_brief_time", { time: null }));
    value(await made.context.callAny(hand, "start_call", { offer: OFFER }));
    await retire(made);
    setMeaningFailing(true);

    expect(await deleting(made)).toMatchObject({ ok: false, error: { code: "refused" } });

    await onItsWay();
    expect(voiceSessions()).toMatchObject([{ timesEnded: 0 }]);
    setMeaningFailing(false);
    made.deployment.advance(MINUTE);
    await made.deployment.fireAlarmOf(made.id);
    expect(voiceSessions()).toMatchObject([{ timesEnded: 1 }]);
  });
});

describe("delete_context while the Context's alarm is at work", () => {
  test("a Call it is ending at the provider ends there, and nothing is kept of it", async () => {
    const made = await contextBeforeBrief();
    value(await made.context.call(hand, "set_brief_time", { time: null }));
    value(await made.context.callAny(hand, "start_call", { offer: OFFER }));
    await retire(made);
    made.deployment.advance(MINUTE);
    const letGo = holdEnd();
    const waking = made.deployment.fireAlarmOf(made.id);
    await expect.poll(() => voiceSessions()[0]?.timesEnded).toBe(1);

    value(await deleting(made));
    letGo();

    await waking;
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });

  test("two Calls gone silent, it looks for the second in no table, and the deletion ends it", async () => {
    const made = await contextBeforeBrief();
    value(await made.context.call(hand, "set_brief_time", { time: null }));
    value(await made.context.callAny(hand, "start_call", { offer: OFFER }));
    // The second is going, and the first is yet to hear that it took its place.
    const replaced = holdNextAsk("endReplaced");
    const second = made.deployment.callUnjudgedIn(made.id, hand, "start_call", {
      offer: OFFER,
    });
    await replaced.reached;
    await retire(made);
    made.deployment.advance(MINUTE);
    let waking = Promise.resolve();

    value(
      await deletingWhile(made, () => {
        waking = made.deployment.fireAlarmOf(made.id);
      }),
    );

    await waking;
    replaced.release();
    expect(await second).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(voiceSessions()).toMatchObject([{ timesEnded: 1 }, { timesEnded: 1 }]);
    // Asked to end the first once deleted, the object answers: it has no Call left to end.
    expect(logs().filter((line) => line.includes("unended"))).toEqual([]);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });

  test("a unit it is carrying, let go meanwhile, is not looked for again", async () => {
    const made = await contextBeforeBrief();
    const { id: other } = await contextIn(made.deployment, "Garden");
    const entry = atOnce(
      await made.context.call(hand, "record_entry", { words: marked("Weeded the beds") }),
    ).record;
    await made.context.meaningSettled();
    const { move } = value(
      await made.deployment.beginMoveUnheard(made.id, {
        record: { kind: "entry", id: entry.id },
        unit: [entry.id],
        to: other,
      }),
    );
    await retire(made);
    const begun = holdNextAsk("spendDue");
    const deleted = made.deployment.callUnjudged(hand, "delete_context", {
      id: made.id,
      name: "Work",
    });
    await begun.reached;
    const waking = made.deployment.fireAlarmOf(made.id);
    await onItsWay();
    await made.deployment.moveArrivedAt(made.id, move.id);
    begun.release();

    value(await deleted);
    await waking;
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });
});

describe("delete_context while a Context's words are being embedded", () => {
  test.each([
    ["a batch still to come", true],
    ["the last batch done, its spend being reported", false],
  ])("with %s, deletes it whole, and counts what it spent", async (_, more) => {
    const made = await contextBeforeBrief();
    const words = marked("Weeded the garden");
    const letGo = holdEmbedding();
    await embeddingWords(made.context, words);
    // Queued behind the words being embedded, so the pass takes them in its next batch.
    if (more) {
      atOnce(await made.context.call(hand, "record_entry", { words: marked("Fixed the bike") }));
    }
    await retire(made);

    value(await deletingWhile(made, letGo));

    await made.deployment.meaningSettledOf(made.id);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
    expect(await spent(made)).toBeCloseTo(embeddingCost([words]), 12);
  });

  test("waits for the meaning index, so nothing is put in after, and counts what that cost", async () => {
    const made = await contextBeforeBrief();
    const words = marked("Weeded the garden");
    const letGo = holdEmbedding();
    await embeddingWords(made.context, words);
    await retire(made);
    let answered = false;

    const deleted = deleting(made).finally(() => {
      answered = true;
    });
    await onItsWay();
    expect(answered).toBe(false);
    letGo();

    value(await deleted);
    await made.deployment.meaningSettledOf(made.id);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
    expect(await spent(made)).toBeCloseTo(embeddingCost([words]), 12);
  });

  test("counts what embedding cost while the deletion waited, its answer lost and the object evicted", async () => {
    const made = await contextBeforeBrief();
    const words = marked("Weeded the garden");
    const letGo = holdEmbedding();
    await embeddingWords(made.context, words);
    await retire(made);
    loseNextAnswer("deleteForGood");

    const unanswered = made.deployment.callUnjudged(hand, "delete_context", {
      id: made.id,
      name: "Work",
    });
    await onItsWay();
    letGo();

    expect(await unanswered).toMatchObject({ ok: false, error: { code: "refused" } });
    await made.deployment.wakeAgain(made.id);
    value(await deleting(made));
    expect(await spent(made)).toBeCloseTo(embeddingCost([words]), 12);
  });

  test.each([
    ["with a batch still to come", true],
    ["with the last batch done, its spend being reported", false],
  ])("refused %s, goes on as if nothing had been asked", async (_, more) => {
    // A Run going is what refuses it, so the meaning index answers throughout.
    const { script, answer } = heldAnswer();
    const model = scriptModel(script);
    const made = await contextBeforeBrief();
    value(await made.context.callAny(hand, "send_message", { words: marked("Hello") }));
    await expect.poll(() => model.state.callCount).toBe(1);
    const letGo = holdEmbedding();
    const first = await embeddingWords(made.context, marked("Weeded the garden"));
    const entries = [first.id];
    if (more) {
      const words = marked("Fixed the bike");
      entries.push(atOnce(await made.context.call(hand, "record_entry", { words })).record.id);
    }
    await retire(made);

    const refused = await deletingWhile(made, letGo);

    expect(refused).toMatchObject({ ok: false, error: { code: "refused" } });
    await made.deployment.meaningSettledOf(made.id);
    expect([...heldEmbeddings(made.id).keys()].sort()).toEqual(entries.sort());
    expect(await spent(made)).toBeGreaterThan(0);
    answer();
    await bringBack(made);
    await made.context.runsEnded();
  });
});

describe("delete_context as a Run winds up", () => {
  test("counts what the Run spent, though its report was yet to be taken", async () => {
    scriptModel(answering("Noted."));
    const made = await contextBeforeBrief();
    const report = holdSpendReport();
    value(await made.context.callAny(hand, "send_message", { words: marked("Hello") }));
    await report.reached;
    const cost = (await runs(made))[0]?.cost as number;
    expect(cost).toBeGreaterThan(0);
    await retire(made);

    value(await deleting(made));

    expect(await spent(made)).toBeCloseTo(cost, 12);
    // What the Run does once its report is taken reads nothing of the Context: a throw fails the run.
    report.release();
    await onItsWay();
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });
});

describe("delete_context as a Run winds up, past what its report counts", () => {
  test("counts what a Run begun last month spent, in that month", async () => {
    const { script, answer } = heldAnswer();
    const model = scriptModel(script);
    const made = await contextWithItsDeployment("2026-11-30T23:59:00.000Z");
    await contextIn(made.deployment, "Home");
    value(await made.context.callAny(hand, "send_message", { words: marked("Hello") }));
    await expect.poll(() => model.state.callCount).toBe(1);
    made.deployment.advance(2 * MINUTE);
    value(await made.context.call(hand, "list_entries", {}));
    const report = holdSpendReport();
    answer();
    await report.reached;
    const cost = (await runs(made))[0]?.cost as number;
    expect(cost).toBeGreaterThan(0);
    await retire(made);

    value(await deleting(made));

    const exported = value(await made.deployment.call(hand, "make_export", {}));
    expect(exported.files[0]?.content).toMatchObject({
      deleted_contexts_spend: [{ month: "2026-11", dollars: cost }],
    });
    report.release();
    await onItsWay();
  });

  test("still tells the Deployment that the provider refused the key", async () => {
    scriptModel(failing(KEY_REFUSED));
    const made = await contextWithItsDeployment("2026-11-16T06:59:00.000Z");
    const { context: home } = await contextIn(made.deployment, "Home");
    const report = holdSpendReport();
    value(await made.context.callAny(hand, "send_message", { words: marked("Hello") }));
    await report.reached;
    await retire(made);
    value(await deleting(made));

    report.release();

    await expect
      .poll(async () => value(await home.call(hand, "list_notices", {})).items)
      .toMatchObject([{ kind: "key_refused" }]);
  });

  test("tells no Device of a Brief whose Context was deleted as it ended", async () => {
    const { script, answer } = heldAnswer("One is due.");
    const model = scriptModel(script);
    const made = await contextBeforeBrief();
    const device = await deviceSwitchedOn(made.deployment);
    made.deployment.advance(MINUTE);
    await made.deployment.fireAlarmOf(made.id);
    await expect.poll(() => model.state.callCount).toBe(1);
    const ended = made.context.runsEnded();
    await retire(made);
    // Its record says the Run has ended, and the clock is keeping the alarm before it tells them.
    const alarm = await made.deployment.holdAlarmReads(made.id);
    answer();
    await alarm.reached;
    await onItsWay();

    // Past the oracle, whose own read of the alarm would be held too.
    value(
      await made.deployment.callUnjudged(hand, "delete_context", { id: made.id, name: "Work" }),
    );
    alarm.release();

    await ended;
    await onItsWay();
    expect(received(device)).toEqual([]);
    expect(await made.deployment.leftBehindOf(made.id)).toEqual([]);
  });
});

describe("the alarm of a Context whose deletion was refused", () => {
  /** A Context on the real clock, as its alarm is, whose next Brief is in two to three hours. */
  async function contextWithBriefAhead(): Promise<Made & { brief: number }> {
    const made = await contextWithItsDeployment(new Date().toISOString());
    await contextIn(made.deployment, "Home");
    value(await made.context.call(hand, "set_review_time", { day: "sunday", time: null }));
    const brief = Math.floor((Date.now() + 3 * HOUR) / HOUR) * HOUR;
    const time = new Date(brief).toISOString().slice(11, 16);
    value(await made.context.call(hand, "set_brief_time", { time }));
    return { ...made, brief };
  }

  test("is set for the next thing due, though it fired while the deletion was going", async () => {
    const made = await contextWithBriefAhead();
    atOnce(await made.context.call(hand, "record_entry", { words: marked("Budget") }));
    await made.context.meaningSettled();
    await retire(made);
    const removal = holdRemoval();
    const deleted = deleting(made);
    await removal.reached;

    expect(await made.deployment.runScheduledAlarmOf(made.id)).toBe(true);
    expect(await made.deployment.alarmOf(made.id)).toBeNull();
    setMeaningFailing(true);
    removal.release();

    expect(await deleted).toMatchObject({ ok: false, error: { code: "refused" } });
    const alarm = (await made.deployment.alarmOf(made.id)) as number;
    expect(Math.abs(alarm - made.brief)).toBeLessThan(1000);
  });

  test("comes back to put in the meaning index what the deletion had taken out", async () => {
    const made = await contextWithBriefAhead();
    // Two Entries, one taken out at a time, so the index stops answering between them.
    setRemovalBatch(1);
    atOnce(await made.context.call(hand, "record_entry", { words: marked("Budget") }));
    atOnce(await made.context.call(hand, "record_entry", { words: marked("Garden") }));
    await made.context.meaningSettled();
    await retire(made);
    failMeaningAfter(1);
    expect(await deleting(made)).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(heldEmbeddings(made.id).size).toBe(1);
    setMeaningFailing(false);

    expect(await made.deployment.alarmOf(made.id)).toBeLessThanOrEqual(Date.now() + 10 * MINUTE);
    await made.deployment.runScheduledAlarmOf(made.id);

    await made.deployment.meaningSettledOf(made.id);
    expect(heldEmbeddings(made.id).size).toBe(2);
  });
});
