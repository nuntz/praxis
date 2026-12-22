import type { RunRecord } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { embeddingCost } from "../src/meaning.ts";
import { holdNextAsk } from "./answer-faults.ts";
import { marked } from "./markers.ts";
import {
  embeddingHeld,
  failMeaningAfter,
  heldEmbeddings,
  holdEmbedding,
  holdRemoval,
  setMeaningFailing,
  setRemovalBatch,
} from "./meaning-fake.ts";
import { answering, heldAnswer, scriptModel } from "./model-fake.ts";
import { atOnce, contextIn, contextWithItsDeployment, hand, value } from "./seam.ts";
import { holdRunCheck, holdSpendReport } from "./spend-faults.ts";

// Deleting a Context for good while its object is in the middle of something (section 10.4). The
// Deployment object waits on the Context's object in `delete_context`, so whatever that object asks
// it from then on waits for the deletion: the deletion goes ahead of it, and never waits on it. The
// tests make the ask once the write has begun, held as the Context is asked for its corrections:
// one held inside the Deployment object has got through already, and shows no lock-up.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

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
  async function deletedUnder(made: Made, start: () => Promise<unknown>) {
    // Opened first, so the next commit is the Run being taken in.
    value(await made.context.callAny(hand, "list_messages", {}));
    await onItsWay();
    const commit = await made.deployment.holdNextCommit(made.id);
    const started = start();
    await commit.reached;
    await retire(made);
    let answered = false;
    const deleted = deleting(made).finally(() => {
      answered = true;
    });
    await onItsWay();
    expect(answered).toBe(false);
    commit.release();
    const result = await deleted;
    await started;
    return result;
  }

  test("is refused for a Brief whose record is not written yet, which goes on", async () => {
    const { script, answer } = heldAnswer("One is due.");
    scriptModel(script);
    const made = await contextBeforeBrief();
    made.deployment.advance(MINUTE);

    const result = await deletedUnder(made, () => made.deployment.fireAlarmOf(made.id));

    expect(result).toMatchObject({ ok: false, error: { code: "refused" } });
    answer();
    await bringBack(made);
    await made.context.runsEnded();
    expect(await runs(made)).toMatchObject([{ started_by: "brief", ended: "answered" }]);
  });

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

  test("refused, leaves the words to be embedded as if nothing had been asked", async () => {
    // A Run going is what refuses it, so the meaning index answers throughout.
    const { script, answer } = heldAnswer();
    const model = scriptModel(script);
    const made = await contextBeforeBrief();
    value(await made.context.callAny(hand, "send_message", { words: marked("Hello") }));
    await expect.poll(() => model.state.callCount).toBe(1);
    const letGo = holdEmbedding();
    const first = await embeddingWords(made.context, marked("Weeded the garden"));
    const second = atOnce(
      await made.context.call(hand, "record_entry", { words: marked("Fixed the bike") }),
    ).record;
    await retire(made);

    const refused = await deletingWhile(made, letGo);

    expect(refused).toMatchObject({ ok: false, error: { code: "refused" } });
    await made.deployment.meaningSettledOf(made.id);
    expect([...heldEmbeddings(made.id).keys()].sort()).toEqual([first.id, second.id].sort());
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
