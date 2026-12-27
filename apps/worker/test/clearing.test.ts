import type { CallStarted, MessagesPage, PersonMessage } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { NOTHING_TO_RAISE } from "../src/agent.ts";
import { marked } from "./markers.ts";
import {
  answering,
  calling,
  failing,
  heldAnswer,
  noModel,
  scriptModel,
  UNAVAILABLE,
} from "./model-fake.ts";
import { contextWithItsDeployment, hand, newContext, value } from "./seam.ts";
import { holdRunCheck } from "./spend-faults.ts";

// Clearing a Conversation (section 5.8, ADR 0010): the person drops all of the runtime's record
// at once, by hand from the Context's settings, and the Journal, the change log and the Run
// records stay as they were. It is refused when anything came after the time of the newest Message
// the screen had read when Clear was tapped, so it never drops what the person was not shown.

/** The time the tests start at, which no Message comes after unless the clock is moved on. */
const SHOWN = "2026-11-15T09:00:00.000Z";

type Context = Awaited<ReturnType<typeof contextWithItsDeployment>>["context"];

async function messages(context: Context): Promise<MessagesPage> {
  return value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
}

describe("clear_conversation", () => {
  test("drops every Message, and leaves the Journal, the change log and the Run records as they were", async () => {
    scriptModel(calling([() => ["record_entry", { words: marked("Buy bread") }]], marked("Noted")));
    const { context } = await contextWithItsDeployment();
    await context.callAny(hand, "send_message", { words: marked("Remind me to buy bread") });
    await context.runsEnded();
    const journal = value(await context.call(hand, "list_entries", {}));
    const changes = value(await context.call(hand, "list_changes", {}));
    const runs = value(await context.call(hand, "list_runs", {}));

    const cleared = value(await context.call(hand, "clear_conversation", { up_to: SHOWN }));

    expect(cleared).toEqual({ conversation: "cleared" });
    expect(await messages(context)).toEqual({
      items: [],
      next_cursor: null,
      agent: "available",
      voice: "available",
    });
    expect(value(await context.call(hand, "list_entries", {}))).toEqual(journal);
    expect(value(await context.call(hand, "list_changes", {}))).toEqual(changes);
    expect(value(await context.call(hand, "list_runs", {}))).toEqual(runs);
  });

  test("a Message sent after it starts the Conversation afresh, with a Run of its own", async () => {
    const { context } = await contextWithItsDeployment();
    await context.callAny(hand, "send_message", { words: marked("Before") });
    await context.runsEnded();
    const [before] = value(await context.call(hand, "list_runs", {})).items;
    value(await context.call(hand, "clear_conversation", { up_to: SHOWN }));

    // The runtime opened afresh numbers its records from the start again: the change this Run
    // makes is its own, not the earlier Run's.
    scriptModel(calling([() => ["record_entry", { words: marked("Afresh") }]]));
    await context.callAny(hand, "send_message", { words: marked("After") });
    await context.runsEnded();

    const page = await messages(context);
    expect(page.items.map(({ from }) => from)).toEqual(["agent", "person"]);
    const runs = value(await context.call(hand, "list_runs", {})).items;
    expect(runs).toHaveLength(2);
    const [entry] = value(await context.call(hand, "list_entries", {})).items;
    expect(runs[0]).toMatchObject({
      ended: "answered",
      changes: [{ tool: "record_entry", changed: [{ kind: "entry", id: entry?.id }] }],
    });
    expect(runs[0]?.id).not.toBe(before?.id);
    expect(runs[1]).toEqual(before);
    expect(page.items[0]).toMatchObject({ from: "agent", run: { id: runs[0]?.id } });
  });

  test("a Run that failed before it cannot be tried again: its Message is gone", async () => {
    scriptModel(failing(UNAVAILABLE));
    const { context } = await contextWithItsDeployment();
    await context.callAny(hand, "send_message", { words: marked("Hello?") });
    await context.runsEnded();
    const [failed] = value(await context.call(hand, "list_runs", {})).items;
    expect(failed).toMatchObject({ ended: "failed" });
    value(await context.call(hand, "clear_conversation", { up_to: SHOWN }));

    const retried = await context.callAny(hand, "retry_run", { run: failed?.id });

    expect(retried).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  test("is refused while a Run is going, with nothing dropped", async () => {
    const { script, answer } = heldAnswer();
    scriptModel(script);
    const { context } = await contextWithItsDeployment();
    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));

    const refused = await context.call(hand, "clear_conversation", { up_to: SHOWN });

    expect(refused).toMatchObject({ ok: false, error: { code: "refused", in_the_way: [] } });
    answer();
    await context.runsEnded();
    expect((await messages(context)).items.map(({ from }) => from)).toEqual(["agent", "person"]);
  });

  test("is refused while a Message is on its way to a Run, which then answers it", async () => {
    scriptModel(answering("Noted."));
    const { context } = await contextWithItsDeployment();
    const check = holdRunCheck();
    const sending = context.callAny(hand, "send_message", { words: marked("Hello") });
    await check.reached;

    const refused = await context.call(hand, "clear_conversation", { up_to: SHOWN });

    expect(refused).toMatchObject({ ok: false, error: { code: "refused", in_the_way: [] } });
    check.release();
    value(await sending);
    await context.runsEnded();
    expect((await messages(context)).items.map(({ from }) => from)).toEqual(["agent", "person"]);
  });

  test("is refused while a failed Run is on its way to being tried again", async () => {
    let down = true;
    scriptModel((...args) => (down ? failing(UNAVAILABLE) : answering("Noted."))(...args));
    const { context } = await contextWithItsDeployment();
    value(await context.callAny(hand, "send_message", { words: marked("Hello") }));
    await context.runsEnded();
    down = false;
    const [failed] = value(await context.call(hand, "list_runs", {})).items;
    const check = holdRunCheck();
    const retrying = context.callAny(hand, "retry_run", { run: failed?.id });
    await check.reached;

    const refused = await context.call(hand, "clear_conversation", { up_to: SHOWN });

    expect(refused).toMatchObject({ ok: false, error: { code: "refused", in_the_way: [] } });
    check.release();
    value(await retrying);
    await context.runsEnded();
    expect((await messages(context)).items.map(({ from }) => from)).toEqual(["agent", "person"]);
  });

  test("a Conversation never opened holds nothing, and is cleared all the same", async () => {
    const { context } = await contextWithItsDeployment();

    expect(value(await context.call(hand, "clear_conversation", { up_to: SHOWN }))).toEqual({
      conversation: "cleared",
    });
    expect(await messages(context)).toEqual({
      items: [],
      next_cursor: null,
      agent: "available",
      voice: "available",
    });
  });

  test("is refused when a Message came after up_to, and leaves everything in place", async () => {
    scriptModel(answering("Noted."));
    const { deployment, context } = await contextWithItsDeployment(SHOWN);
    const { message: read } = value(
      await context.callAny(hand, "send_message", { words: marked("Read when Clear was tapped") }),
    ) as { message: PersonMessage };
    await context.runsEnded();
    deployment.advance(60_000);
    await context.callAny(hand, "send_message", {
      words: marked("Sent from another Device since"),
    });
    await context.runsEnded();
    const before = await messages(context);

    const refused = await context.call(hand, "clear_conversation", { up_to: read.at });

    expect(refused).toMatchObject({ ok: false, error: { code: "refused", in_the_way: [] } });
    expect(refused.ok ? "" : refused.error.message).toMatch(/came after/);
    expect(await messages(context)).toEqual(before);
    expect(before.items).toHaveLength(4);
  });

  test("clears when the newest Message came at up_to exactly", async () => {
    scriptModel(answering("Noted."));
    const { deployment, context } = await contextWithItsDeployment(SHOWN);
    await context.callAny(hand, "send_message", { words: marked("First") });
    await context.runsEnded();
    deployment.advance(60_000);
    const { message: newest } = value(
      await context.callAny(hand, "send_message", { words: marked("Read when Clear was tapped") }),
    ) as { message: PersonMessage };
    await context.runsEnded();

    const cleared = await context.call(hand, "clear_conversation", { up_to: newest.at });

    expect(value(cleared)).toEqual({ conversation: "cleared" });
    expect((await messages(context)).items).toEqual([]);
  });

  test("a Message tried again after up_to came at up_to all the same, and holds no clear", async () => {
    let reachable = false;
    const [unreachable, answers] = [failing(UNAVAILABLE), answering("Noted.")];
    scriptModel((...args) => (reachable ? answers(...args) : unreachable(...args)));
    const { deployment, context } = await contextWithItsDeployment(SHOWN);
    const { message: read } = value(
      await context.callAny(hand, "send_message", { words: marked("Hello?") }),
    ) as { message: PersonMessage };
    await context.runsEnded();
    const [failed] = value(await context.call(hand, "list_runs", {})).items;
    deployment.advance(60_000);
    reachable = true;
    value(await context.callAny(hand, "retry_run", { run: failed?.id }));
    await context.runsEnded();

    const cleared = await context.call(hand, "clear_conversation", { up_to: read.at });

    expect(value(cleared)).toEqual({ conversation: "cleared" });
  });

  test("a Brief after up_to holds a clear once it leaves a Message, and not when it had nothing to raise", async () => {
    // A Monday, a minute before the Brief's 07:00, and the Brief at 07:00 the next day.
    const raises = { brief: false };
    const [quiet, said] = [answering(NOTHING_TO_RAISE), answering("Two Tasks are due today.")];
    scriptModel((...args) => (raises.brief ? said(...args) : quiet(...args)));
    const context = newContext("2026-11-16T06:59:00.000Z");
    const { message: read } = value(
      await context.callAny(hand, "send_message", { words: marked("Read when Clear was tapped") }),
    ) as { message: PersonMessage };
    await context.runsEnded();
    context.advance(60_000);
    await context.fireAlarm();
    await context.runsEnded();

    const cleared = await context.call(hand, "clear_conversation", { up_to: read.at });
    const { message: next } = value(
      await context.callAny(hand, "send_message", { words: marked("Read the next day") }),
    ) as { message: PersonMessage };
    await context.runsEnded();
    raises.brief = true;
    context.advance(24 * 60 * 60 * 1000);
    await context.fireAlarm();
    await context.runsEnded();
    const refused = await context.call(hand, "clear_conversation", { up_to: next.at });

    expect(value(cleared)).toEqual({ conversation: "cleared" });
    expect(refused).toMatchObject({ ok: false, error: { code: "refused" } });
  });

  test("a repeated key answers as the first call did, though a Message came since", async () => {
    scriptModel(answering("Noted."));
    const { deployment, context } = await contextWithItsDeployment(SHOWN);
    await context.callAny(hand, "send_message", { words: marked("Before") });
    await context.runsEnded();
    const key = crypto.randomUUID();
    value(await context.call(hand, "clear_conversation", { up_to: SHOWN, key }));
    deployment.advance(60_000);
    // Unmarked: the repeat drops nothing, so the oracle would find these words left.
    await context.callAny(hand, "send_message", { words: "Since" });
    await context.runsEnded();

    const repeated = await context.call(hand, "clear_conversation", { up_to: SHOWN, key });

    expect(value(repeated)).toEqual({ conversation: "cleared" });
    expect((await messages(context)).items.map(({ from }) => from)).toEqual(["agent", "person"]);
  });

  test("forgets the keys of the Messages sent: one given again makes a new Message, and gives back nothing of the first", async () => {
    scriptModel(answering("Noted."));
    const { context } = await contextWithItsDeployment(SHOWN);
    const key = crypto.randomUUID();
    const first = marked("Before the Clear");
    const { message: before } = value(
      await context.callAny(hand, "send_message", { words: first, key }),
    ) as { message: PersonMessage };
    await context.runsEnded();
    value(await context.call(hand, "clear_conversation", { up_to: SHOWN }));

    const since = marked("Since the Clear");
    const again = await context.callAny(hand, "send_message", { words: since, key });
    await context.runsEnded();

    const { message } = value(again) as { message: PersonMessage };
    expect(message).toMatchObject({ words: since, key });
    expect(message.id).not.toBe(before.id);
    expect(JSON.stringify(again)).not.toContain(first);
    const { items } = await messages(context);
    expect(items.map(({ from }) => from)).toEqual(["agent", "person"]);
    expect(items[1]).toEqual(message);
  });

  test("forgets the keys of the Runs tried again: one given again finds no such Run", async () => {
    let down = true;
    scriptModel((...args) => (down ? failing(UNAVAILABLE) : answering("Noted."))(...args));
    const { context } = await contextWithItsDeployment(SHOWN);
    const words = marked("Hello?");
    value(await context.callAny(hand, "send_message", { words }));
    await context.runsEnded();
    down = false;
    const [failed] = value(await context.call(hand, "list_runs", {})).items;
    const input = { run: failed?.id, key: crypto.randomUUID() };
    value(await context.callAny(hand, "retry_run", input));
    await context.runsEnded();
    value(await context.call(hand, "clear_conversation", { up_to: SHOWN }));

    const again = await context.callAny(hand, "retry_run", input);

    expect(again).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(JSON.stringify(again)).not.toContain(words);
  });

  test("keeps every other key, which remembers no words: a Brief shown and a Call ended answer as they first did", async () => {
    scriptModel(answering("Two Tasks are due today."));
    // A Monday, a minute before the Brief's 07:00.
    const context = newContext("2026-11-16T06:59:00.000Z");
    context.advance(60_000);
    await context.fireAlarm();
    await context.runsEnded();
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    const shown = { message: page.items[0]?.id, key: "shown-1" };
    const noted = await context.callAny(hand, "note_shown", shown);
    const { call } = value(await context.callAny(hand, "start_call", { offer: "v=0" })) as {
      call: CallStarted;
    };
    const ending = { call: call.id, ended: "hung_up", provider_end: null, key: "ended-1" };
    const ended = await context.callAny(hand, "end_call", ending);
    expect([noted, ended]).toMatchObject([{ ok: true }, { ok: true }]);
    const upTo = "2026-11-16T07:00:00.000Z";
    value(await context.call(hand, "clear_conversation", { up_to: upTo }));

    expect(await context.callAny(hand, "note_shown", shown)).toEqual(noted);
    expect(await context.callAny(hand, "end_call", ending)).toEqual(ended);
    // Either would answer so with its key forgotten too: remembered, it is refused another tool.
    for (const { key } of [shown, ending]) {
      const elsewhere = await context.callAny(hand, "send_message", { words: "Hello", key });
      expect(elsewhere).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
  });

  test("is invalid input without up_to, and nothing is dropped", async () => {
    const { context } = await contextWithItsDeployment(SHOWN);
    await context.callAny(hand, "send_message", { words: marked("Hello") });
    await context.runsEnded();

    const refused = await context.call(hand, "clear_conversation", {});

    expect(refused).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect((await messages(context)).items).toHaveLength(2);
  });

  test("with no model to open it with, the Conversation kept shows no Message, and is cleared whole", async () => {
    const { deployment, id, context } = await contextWithItsDeployment();
    await context.callAny(hand, "send_message", { words: marked("Before the key went") });
    await context.runsEnded();
    noModel();
    await deployment.wakeAgain(id);
    expect(await messages(context)).toMatchObject({ items: [], agent: "no_key" });

    // The screen read no Message, so it clears up to before any; the one sent before is dropped.
    const cleared = value(
      await context.call(hand, "clear_conversation", { up_to: "1970-01-01T00:00:00.000Z" }),
    );

    expect(cleared).toEqual({ conversation: "cleared" });
    scriptModel(answering(marked("Back")));
    await deployment.wakeAgain(id);
    expect((await messages(context)).items).toEqual([]);
  });
});
