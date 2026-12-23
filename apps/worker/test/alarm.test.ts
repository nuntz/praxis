import type { AgentMessage, MessagesPage } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { deviceSwitchedOn } from "./devices.ts";
import { marked } from "./markers.ts";
import { embeddingHeld, holdEmbedding } from "./meaning-fake.ts";
import {
  answering,
  failing,
  heldAnswer,
  lastWords,
  scriptModel,
  UNAVAILABLE,
} from "./model-fake.ts";
import { holdPush, received } from "./push-fake.ts";
import { connection, contextIn, contextWithItsDeployment, DAY, hand, value } from "./seam.ts";
import { refuseRunChecks } from "./spend-faults.ts";

// When a Context's object next wakes (section 9.2, docs/pi-durable.md): one alarm serves all it
// waits for, and the Agent's heartbeat stands in it only while a Run is going. An object evicted
// takes the platform's clock again, so these tests start at the real now, with the next Brief set
// some hours ahead of it and no Review.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** As `Date` counts them. */
const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

type Made = Awaited<ReturnType<typeof contextWithItsDeployment>>;
type Context = Made["context"];

/** A Context whose clock is the real one, with neither a Brief nor a Review. */
async function contextWithNoClock(): Promise<Made> {
  const made = await contextWithItsDeployment(new Date().toISOString());
  value(await made.context.call(hand, "set_review_time", { day: "sunday", time: null }));
  value(await made.context.call(hand, "set_brief_time", { time: null }));
  return made;
}

/** A Context whose clock is the real one, and when its next Brief or Review is: in two to three hours. */
async function contextWithAhead(kind: "Brief" | "Review"): Promise<Made & { at: number }> {
  const made = await contextWithNoClock();
  // A Context is made with a Brief at 07:00, and keeps the alarm set for it once that is taken away:
  // from 05:00 to 07:00 UTC it is sooner than the one set here, so it goes first.
  await made.context.runScheduledAlarm();
  const at = Math.floor((Date.now() + 3 * HOUR) / HOUR) * HOUR;
  const time = new Date(at).toISOString().slice(11, 16);
  if (kind === "Brief") value(await made.context.call(hand, "set_brief_time", { time }));
  else {
    const day = WEEKDAYS[new Date(at).getUTCDay()];
    value(await made.context.call(hand, "set_review_time", { day, time }));
  }
  return { ...made, at };
}

async function contextWithBriefAhead(): Promise<Made & { brief: number }> {
  const { at: brief, ...made } = await contextWithAhead("Brief");
  return { ...made, brief };
}

async function messages(context: Context): Promise<MessagesPage["items"]> {
  return (value(await context.callAny(hand, "list_messages", {})) as MessagesPage).items;
}

/**
 * An alarm to the second: a request arrives by the test's clock, some milliseconds behind, and an
 * object that wakes can put its own a millisecond off the platform's.
 */
function toTheSecond(at: number | null): number | null {
  return at === null ? null : Math.round(at / 1000) * 1000;
}

describe("the alarm of a Context with nothing to do", () => {
  test.each(["Brief", "Review"] as const)(
    "is at its next %s after each wake, though the object is evicted before every one",
    async (kind) => {
      const { deployment, id, context, at } = await contextWithAhead(kind);

      for (let wake = 0; wake < 3; wake += 1) {
        await deployment.wakeAgain(id);
        expect(await context.runScheduledAlarm()).toBe(true);

        await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(at);
      }
    },
  );

  test("stays where it was when a request that reads the Conversation wakes the object", async () => {
    const { deployment, id, context } = await contextWithBriefAhead();
    const before = toTheSecond(await deployment.alarmOf(id));

    await deployment.wakeAgain(id);
    await messages(context);

    await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(before);
  });

  test("is not put off when it is the daily wake for pruning, by requests in between", async () => {
    // With neither a Brief nor a Review, the daily wake is all the change log leaves it.
    const { deployment, id, context } = await contextWithNoClock();
    await context.runScheduledAlarm();
    await expect.poll(() => deployment.alarmOf(id)).toBeGreaterThan(Date.now() + 23 * HOUR);
    const daily = await deployment.alarmOf(id);

    for (let request = 0; request < 3; request += 1) {
      await deployment.wakeAgain(id);
      deployment.advance(HOUR);
      await messages(context);

      await expect.poll(() => deployment.alarmOf(id)).toBe(daily);
    }
  });

  test("is cleared once nothing is left to wake for", async () => {
    const { deployment, id, context } = await contextWithNoClock();

    // The change log is kept 90 days, so this wake empties it.
    deployment.advance(91 * DAY);
    value(await context.call(hand, "list_entries", {}));
    expect(await context.runScheduledAlarm()).toBe(true);

    await expect.poll(() => deployment.alarmOf(id)).toBe(null);
  });

  test("still comes for a move to finish, which the Agent going idle does not put off", async () => {
    const { deployment, id, context, brief } = await contextWithBriefAhead();
    const { id: home } = await contextIn(deployment, "Home");
    const entry = value(await context.call(hand, "record_entry", { words: marked("Garden") }));
    if (!("record" in entry)) throw new Error("The Entry was not recorded at once");
    value(
      await deployment.beginMoveUnheard(id, {
        record: { kind: "entry", id: entry.record.id },
        unit: [entry.record.id],
        to: home,
      }),
    );
    const retry = await deployment.alarmOf(id);
    expect(retry).toBeLessThan(brief);

    await deployment.wakeAgain(id);
    await messages(context);

    await expect.poll(() => deployment.alarmOf(id)).toBe(retry);
  });
});

describe("the alarm while a Run is going", () => {
  test("is within the minute, takes the Run up in an object evicted, and then goes back", async () => {
    const { script, answer } = heldAnswer("Done.");
    const model = scriptModel(script);
    const { deployment, id, context, brief } = await contextWithBriefAhead();
    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));
    await expect.poll(() => model.state.callCount).toBe(1);

    await deployment.wakeAgain(id);

    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);
    answer();
    expect(await context.runScheduledAlarm()).toBe(true);
    await context.runsEnded();
    const [answered] = (await messages(context)) as [AgentMessage];
    expect(answered).toMatchObject({ from: "agent", words: "Done.", run: { ended: "answered" } });
    await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(brief);
  });

  test("goes back though a call that read it before the Run ends up setting it after", async () => {
    const { script, answer } = heldAnswer();
    const model = scriptModel(script);
    const { deployment, id, context, brief } = await contextWithBriefAhead();
    await messages(context);
    await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(brief);
    // A Connection's call is recorded, which keeps the alarm: this one has read it, and no more.
    const early = await deployment.holdAlarmReads(id, 1);
    const reading = context.call(connection, "list_entries", {});
    await early.reached;
    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));
    await expect.poll(() => model.state.callCount).toBe(1);
    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);
    const late = await deployment.holdAlarmReads(id);
    answer();
    await late.reached;
    await scheduler.wait(100);

    early.release();
    await scheduler.wait(20);
    late.release();

    await reading;
    await context.runsEnded();
    await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(brief);
  });

  test("is no later than the next try, while the Agent waits to ask the model again", async () => {
    const wait = 20_000;
    const model = scriptModel(failing(UNAVAILABLE), {
      retry: { maxRetries: 1, baseDelayMs: wait, maxAgentDelayMs: wait },
    });
    const { deployment, id, context } = await contextWithBriefAhead();

    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));

    await expect.poll(() => model.state.callCount).toBe(1);
    await expect.poll(() => deployment.alarmOf(id)).toBeLessThan(Date.now() + MINUTE / 2);
  });

  test("is within the minute before the runtime takes the Run in", async () => {
    const { deployment, id, context, brief } = await contextWithBriefAhead();
    await messages(context);
    await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(brief);
    const { alarm } = await deployment.alarmAtNextCommit(id);

    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));

    expect(await alarm).toBeLessThanOrEqual(Date.now() + MINUTE);
    await context.runsEnded();
  });

  test("stays within the minute until the Run has wound up, once the runtime is done with it", async () => {
    scriptModel(answering("One is due."));
    const { deployment, id, context } = await contextWithBriefAhead();
    const device = await deviceSwitchedOn(deployment);
    const push = holdPush();
    deployment.advance(3 * HOUR);
    await context.fireAlarm();
    await push.reached;
    // The runtime says it is idle a moment after the Run's answer is in.
    await scheduler.wait(100);

    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);

    push.release();
    await context.runsEnded();
    expect(received(device)).toHaveLength(1);
    await expect.poll(() => deployment.alarmOf(id)).toBeGreaterThan(Date.now() + MINUTE);
  });

  test("stays within the minute when a Run of the Conversation cleared before it winds up", async () => {
    const hello = marked("Hello");
    const { script, answer } = heldAnswer("Done.");
    const model = scriptModel((...args) =>
      lastWords(args[0]) === hello ? script(...args) : answering("One is due.")(...args),
    );
    const { deployment, id, context } = await contextWithBriefAhead();
    const device = await deviceSwitchedOn(deployment);
    // The Brief has ended by its record, and its Run is still telling the Devices.
    const push = holdPush();
    deployment.advance(3 * HOUR);
    await context.fireAlarm();
    await push.reached;
    value(
      await context.call(hand, "clear_conversation", {
        up_to: new Date(Date.now() + DAY).toISOString(),
      }),
    );
    value(await context.callAny(hand, "send_message", { words: hello }));
    await expect.poll(() => model.state.callCount).toBe(2);

    push.release();
    await expect.poll(() => received(device)).toHaveLength(1);
    // What the Run does once the Devices are told has no end a test can see.
    await scheduler.wait(100);

    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);
    answer();
    await context.runsEnded();
  });
});

describe("the alarm while the object is at work", () => {
  test("comes back within the minute for a Brief that could not be started, which it then starts", async () => {
    scriptModel(answering("One is due."));
    const { deployment, id, context } = await contextWithBriefAhead();
    deployment.advance(3 * HOUR);
    value(await context.call(hand, "list_entries", {}));
    refuseRunChecks(1);

    await expect(context.runScheduledAlarm()).rejects.toThrow("The check before a Run");
    // The Agent opened for it says it is idle a moment after.
    await scheduler.wait(100);

    expect(await messages(context)).toEqual([]);
    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);
    expect(await context.runScheduledAlarm()).toBe(true);
    await context.runsEnded();
    expect(await messages(context)).toMatchObject([
      { words: "One is due.", clock: { kind: "brief" } },
    ]);
    await expect.poll(() => deployment.alarmOf(id)).toBeGreaterThan(Date.now() + MINUTE);
  });

  test("comes back within the minute for a Brief whose next try passed before it had failed", async () => {
    const { script, answer } = heldAnswer();
    // Asked once: the model's own next try arms the alarm for at once, which starts the Brief again.
    const model = scriptModel(
      async (...args) => {
        await script(...args);
        return failing(UNAVAILABLE)(...args);
      },
      { retry: { maxRetries: 0, baseDelayMs: 1, maxAgentDelayMs: 1 } },
    );
    const { deployment, id, context } = await contextWithBriefAhead();
    deployment.advance(3 * HOUR);
    await context.fireAlarm();
    await expect.poll(() => model.state.callCount).toBe(1);

    // It is tried again five minutes after it started, and fails six minutes after.
    deployment.advance(6 * MINUTE);
    value(await context.call(hand, "list_entries", {}));
    answer();
    await context.runsEnded();
    await scheduler.wait(100);

    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);
    await context.runScheduledAlarm();
    await context.runsEnded();
    expect(value(await context.call(hand, "list_runs", {})).items).toHaveLength(2);
  });

  test("comes back within the minute for a Brief that came while one was going", async () => {
    const { script, answer } = heldAnswer("One is due.");
    const model = scriptModel(script);
    const { deployment, id, context, brief } = await contextWithBriefAhead();
    deployment.advance(brief - Date.now() + MINUTE);
    await context.fireAlarm();
    await expect.poll(() => model.state.callCount).toBe(1);
    const time = new Date(brief + 2 * MINUTE).toISOString().slice(11, 16);
    value(await context.call(hand, "set_brief_time", { time }));
    deployment.advance(2 * MINUTE);
    await context.fireAlarm();
    expect(value(await context.call(hand, "list_runs", {})).items).toHaveLength(1);

    answer();
    await context.runsEnded();
    await scheduler.wait(100);

    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);
    await context.runScheduledAlarm();
    await context.runsEnded();
    expect(value(await context.call(hand, "list_runs", {})).items).toHaveLength(2);
  });

  test("does not come back every minute for a Brief a Conversation that cannot be opened takes none of", async () => {
    const { deployment, id, context } = await contextWithBriefAhead();
    await messages(context);
    await deployment.leaveRuntimeUnopenable(id);
    await deployment.wakeAgain(id);
    deployment.advance(3 * HOUR);
    value(await context.call(hand, "list_entries", {}));

    expect(await context.runScheduledAlarm()).toBe(true);

    await expect.poll(() => deployment.alarmOf(id)).toBeGreaterThan(Date.now() + 20 * HOUR);
  });

  test("does not come back every minute for a Run left going in a Conversation that cannot be opened", async () => {
    const { script, answer } = heldAnswer();
    const model = scriptModel(script);
    const { deployment, id, context, brief } = await contextWithBriefAhead();
    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));
    await expect.poll(() => model.state.callCount).toBe(1);
    await deployment.leaveLiveStateNewer(id);
    await deployment.wakeAgain(id);
    answer();

    expect(await context.runScheduledAlarm()).toBe(true);

    expect(await context.callAny(hand, "list_messages", {})).toMatchObject({
      value: { agent: "unavailable" },
    });
    await expect.poll(async () => toTheSecond(await deployment.alarmOf(id))).toBe(brief);
  });

  test("is within the minute while words are being embedded, and then goes back", async () => {
    const { deployment, id, context } = await contextWithBriefAhead();
    const before = toTheSecond(await deployment.alarmOf(id));
    const release = holdEmbedding();
    const held = embeddingHeld();
    value(await context.call(hand, "record_entry", { words: marked("Garden") }));
    await held;

    expect(await deployment.alarmOf(id)).toBeLessThanOrEqual(Date.now() + MINUTE);

    release();
    await context.meaningSettled();
    expect(toTheSecond(await deployment.alarmOf(id))).toBe(before);
  });
});
