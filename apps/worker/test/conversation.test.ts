import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import type { JsonObject } from "@earendil-works/pi-durable";
import {
  ANSWER_IN_PIECES,
  type LiveMessage,
  type MessagesPage,
  type PersonMessage,
} from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { HEARD } from "../src/agent.ts";
import { marked } from "./markers.ts";
import { embeddingHeld, holdEmbedding } from "./meaning-fake.ts";
import {
  answering,
  answeringAtCost,
  calling,
  lastWords,
  noModel,
  type Script,
  sayingFirst,
  scriptModel,
  textOf,
} from "./model-fake.ts";
import {
  contextIn,
  contextWithItsDeployment,
  hand,
  MANY_WRITES_TIMEOUT,
  newContext,
  newDeployment,
  value,
} from "./seam.ts";
import { holdRunCheck, refuseRunChecks } from "./spend-faults.ts";

describe("send_message starts a Run", () => {
  test("the person's Message is added and the Agent's answer is read back after it", async () => {
    scriptModel(answering(marked("Hello")));
    const context = newContext();

    const sent = value(
      await context.callAny(hand, "send_message", { words: marked("Hi there") }),
    ) as { message: PersonMessage };
    await context.runsEnded();
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;

    expect(page.agent).toBe("available");
    expect(page.items.map((message) => message.from)).toEqual(["agent", "person"]);
    expect(page.items[1]).toEqual(sent.message);
    expect(page.items[0]).toMatchObject({ from: "agent", run: { ended: "answered", calls: [] } });
  });
});

describe("send_message with a key", () => {
  test("sent again with the same key, it returns the first Message and starts no second Run", async () => {
    const context = newContext();
    const input = { words: marked("Only once"), key: "send-1" };

    const first = await context.callAny(hand, "send_message", input);
    const again = await context.callAny(hand, "send_message", input);
    await context.runsEnded();

    expect(again).toEqual(first);
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    expect(page.items.map((message) => message.from)).toEqual(["agent", "person"]);
  });

  test("sent many times at once with one key, it makes one Message and one Run, and every call gives the first's result", async () => {
    const context = newContext();
    const input = { words: marked("Only once, at once"), key: "send-1" };

    const answers = await Promise.all(
      Array.from({ length: 5 }, () => context.callAny(hand, "send_message", input)),
    );
    await context.runsEnded();

    const [first] = answers;
    expect(first).toMatchObject({ ok: true });
    expect(answers).toEqual(answers.map(() => first));
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    expect(page.items.map((message) => message.from)).toEqual(["agent", "person"]);
    expect(value(await context.call(hand, "list_runs", {})).items).toHaveLength(1);
  });

  test("given again while the first is on its way and fails with no result, the key is new, and makes the Message", async () => {
    const context = newContext();
    const input = { words: marked("Sent as the first failed"), key: "send-1" };
    refuseRunChecks(1);

    const answers = await Promise.allSettled(
      Array.from({ length: 3 }, () => context.callAny(hand, "send_message", input)),
    );
    await context.runsEnded();

    expect(answers.filter(({ status }) => status === "rejected")).toHaveLength(1);
    const made = answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
    expect(made).toEqual([made[0], made[0]]);
    expect(made[0]).toMatchObject({ ok: true });
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    expect(page.items.map((message) => message.from)).toEqual(["agent", "person"]);
  });

  test("given to another tool while the Message is on its way, it is invalid input there", async () => {
    const context = newContext();
    value(await context.call(hand, "list_entries", {}));
    const check = holdRunCheck();
    const sending = context.callAny(hand, "send_message", { words: marked("First"), key: "k" });
    await check.reached;

    const noting = context.callAny(hand, "note_shown", { message: "no-such-message", key: "k" });
    // Time for it to be answered, were it not to wait for the Message.
    await Promise.race([noting, scheduler.wait(100)]);
    check.release();

    expect(await noting).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(await sending).toMatchObject({ ok: true });
    await context.runsEnded();
  });

  test("refused at the cap, a key is refused again once the cap is raised, having made no Message, and a new one makes it", async () => {
    scriptModel(answeringAtCost(0.05));
    const { deployment, context } = await contextWithItsDeployment();
    value(await context.callAny(hand, "send_message", { words: marked("Spend something") }));
    await context.runsEnded();
    await deployment.call(hand, "set_spend_cap", { cap: 0.01 });
    const input = { words: marked("Over the cap"), key: "send-1" };
    const refused = await context.callAny(hand, "send_message", input);
    await deployment.call(hand, "set_spend_cap", { cap: 10 });

    const again = await context.callAny(hand, "send_message", input);
    const afresh = await context.callAny(hand, "send_message", { ...input, key: "send-2" });
    await context.runsEnded();

    expect(refused).toMatchObject({
      ok: false,
      error: { code: "refused", in_the_way: [{ kind: "spend_cap" }] },
    });
    expect(again).toEqual(refused);
    expect(afresh).toMatchObject({ ok: true, value: { message: { key: "send-2" } } });
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    expect(page.items.filter(({ from }) => from === "person")).toHaveLength(2);
  });

  test("sent again with the same key once there is no Agent, it returns the first Message", async () => {
    const { deployment, id, context } = await contextWithItsDeployment();
    const input = { words: marked("Sent while there was an Agent"), key: "send-1" };
    const first = await context.callAny(hand, "send_message", input);
    await context.runsEnded();
    noModel();
    await deployment.wakeAgain(id);

    const again = await context.callAny(hand, "send_message", input);
    const afresh = await context.callAny(hand, "send_message", { ...input, key: "send-2" });

    expect(first).toMatchObject({ ok: true });
    expect(again).toEqual(first);
    expect(afresh).toMatchObject({ ok: false, error: { code: "refused" } });
  });

  test("the Message holds its key, as answered, as carried live and as read back, and the Agent is not shown it", async () => {
    const shown: string[] = [];
    scriptModel((request) => {
      shown.push(JSON.stringify(request));
      return fauxAssistantMessage("Noted.");
    });
    const context = newContext();
    const channel = await context.listen();
    await channel.next();
    const key = crypto.randomUUID();

    const sent = value(
      await context.callAny(hand, "send_message", { words: marked("Keyed"), key }),
    ) as { message: PersonMessage };
    const carried = await channel.next();
    channel.close();
    await context.runsEnded();
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;

    expect(sent.message.key).toBe(key);
    expect(carried).toEqual({ kind: "message", message: sent.message });
    expect(page.items[1]).toEqual(sent.message);
    expect(shown).toHaveLength(1);
    expect(shown[0]).not.toContain(key);
  });

  test("a Message sent with none has a null key, and so has a spoken one, whatever it was sent with", async () => {
    const context = newContext();

    for (const input of [{}, { spoken: true }, { spoken: true, key: "spoken-1" }]) {
      await context.callAny(hand, "send_message", { words: marked("Hello"), ...input });
    }
    await context.runsEnded();

    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    const keys = page.items.flatMap((message) => (message.from === "person" ? [message.key] : []));
    expect(keys).toEqual([null, null, null]);
  });
});

describe("send_message: the Agent acts at once", () => {
  test("an Entry it records is in the Journal, came through the Conversation, and folds under its Message", async () => {
    const words = marked("Call the plumber");
    scriptModel(calling([() => ["record_entry", { words }]]));
    const context = newContext();

    await context.callAny(hand, "send_message", {
      words: marked("Note that I must call the plumber"),
    });
    await context.runsEnded();

    const [entry] = value(await context.call(hand, "list_entries", {})).items;
    expect(entry).toMatchObject({ words, author: { kind: "agent" }, through_conversation: true });
    const changes = value(await context.call(hand, "list_changes", {})).items;
    expect(changes).toMatchObject([{ caller: { kind: "agent" }, tool: "record_entry" }]);
    const [answer] = (value(await context.callAny(hand, "list_messages", {})) as MessagesPage)
      .items;
    expect(answer).toMatchObject({
      from: "agent",
      run: {
        ended: "answered",
        calls: [
          {
            tool: "record_entry",
            result: "ok",
            effects: [{ kind: "entry", id: entry?.id, what: "made" }],
          },
        ],
      },
    });
  });

  test("an Entry of the person's words, filler and punctuation aside, has the person as its Author", async () => {
    const said = marked("Um, so I need to call the plumber, like, about the boiler on Friday");
    // The words the Agent keeps: the same words in the same order, some dropped, none added.
    const kept = said.replace("Um, so I", "I").replace(", like,", "").replace("Friday", "Friday.");
    scriptModel(calling([() => ["record_entry", { words: kept }]]));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: said });
    await context.runsEnded();

    const [entry] = value(await context.call(hand, "list_entries", {})).items;
    expect(entry).toMatchObject({
      words: kept,
      author: { kind: "person" },
      through_conversation: true,
    });
  });

  test("an Entry the Agent composed, with a word the person never said, is the Agent's", async () => {
    const said = marked("Note that the boiler is broken");
    scriptModel(calling([() => ["record_entry", { words: `${said} again` }]]));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: said });
    await context.runsEnded();

    const [entry] = value(await context.call(hand, "list_entries", {})).items;
    expect(entry?.author).toEqual({ kind: "agent" });
  });

  test("the person's words in another order are the Agent's: it rewrote them", async () => {
    const marker = marked("").trim();
    scriptModel(calling([() => ["record_entry", { words: `${marker} broken boiler the` }]]));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: `${marker} the boiler broken` });
    await context.runsEnded();

    const [entry] = value(await context.call(hand, "list_entries", {})).items;
    expect(entry?.author).toEqual({ kind: "agent" });
  });

  test("the Agent's change to an Entry it recorded of the person's words is held for their tap", async () => {
    const said = marked("Pay the gas bill");
    let recorded: { id: string; version: number } | undefined;
    scriptModel(
      calling([
        () => ["record_entry", { words: said }],
        ([made = ""]) => {
          recorded = (JSON.parse(made) as { value: { record: { id: string; version: number } } })
            .value.record;
          return ["edit_entry", { id: recorded.id, version: recorded.version, words: "Paid" }];
        },
      ]),
    );
    const context = newContext();

    await context.callAny(hand, "send_message", { words: said });
    await context.runsEnded();

    const entry = value(await context.call(hand, "get_entry", { id: recorded?.id ?? "" }));
    expect(entry).toMatchObject({ words: said, author: { kind: "person" } });
    expect(value(await context.call(hand, "list_held_changes", {})).items).toHaveLength(1);
  });

  test("a call the Agent is not offered is refused, and changes nothing", async () => {
    scriptModel(calling([() => ["set_time_zone", { time_zone: "Europe/Paris" }]]));
    const context = newContext();

    await context.callAny(hand, "send_message", { words: "Move me to Paris time" });
    await context.runsEnded();

    expect(value(await context.call(hand, "get_settings", {})).time_zone).toBe("UTC");
    const [answer] = (value(await context.callAny(hand, "list_messages", {})) as MessagesPage)
      .items;
    expect(answer).toMatchObject({
      from: "agent",
      run: { calls: [{ tool: "set_time_zone", result: "not_offered", effects: [] }] },
    });
  });
});

describe("send_message: what the Agent is told at the start of a Run", () => {
  test("today's date in the Context, its name, and the other shown Contexts' names, nothing more", async () => {
    const seen: string[] = [];
    scriptModel((context) => {
      seen.push(textOf(context.messages.findLast((message) => message.role === "user")));
      return fauxAssistantMessage("Noted.");
    });
    const deployment = newDeployment("2026-11-15T23:30:00.000Z");
    const { context } = await contextIn(deployment, "Work", { time_zone: "Pacific/Auckland" });
    await contextIn(deployment, "Home");
    const { id: retired } = await contextIn(deployment, "Old job");
    await deployment.call(hand, "retire_context", { id: retired });

    await context.callAny(hand, "send_message", { words: "What is on today?" });
    await context.runsEnded();

    expect(seen).toHaveLength(1);
    // Half past eleven in UTC is the next day in Auckland.
    expect(seen[0]).toContain("2026-11-16");
    expect(seen[0]).toContain('"Work"');
    expect(seen[0]).toContain('"Home"');
    expect(seen[0]).not.toContain("Old job");
  });
});

describe("send_message spoken in a Call", () => {
  test("tells the Agent it is being heard, and a typed Message does not; the words are the same", async () => {
    const seen: string[] = [];
    const read: string[] = [];
    scriptModel((context) => {
      seen.push(textOf(context.messages.findLast((message) => message.role === "user")));
      read.push(lastWords(context));
      return fauxAssistantMessage("Noted.");
    });
    const context = newContext();
    const spoken = marked("What is due today");

    const sent = value(
      await context.callAny(hand, "send_message", { words: spoken, spoken: true }),
    ) as { message: PersonMessage };
    await context.callAny(hand, "send_message", { words: "Typed" });
    await context.runsEnded();

    expect(sent.message).toMatchObject({ words: spoken, spoken: true });
    expect(seen[0]).toContain(HEARD);
    expect(seen[1]).not.toContain(HEARD);
    expect(read).toEqual([spoken, "Typed"]);
  });

  test("the Agent's Message names the Message it answers, as read back and as carried live", async () => {
    const context = newContext();
    const channel = await context.listen();
    await channel.next();

    const sent = value(
      await context.callAny(hand, "send_message", { words: "First", spoken: true }),
    ) as { message: PersonMessage };
    await context.runsEnded();

    let carried: LiveMessage | undefined;
    while (!(carried?.kind === "message" && carried.message.from === "agent")) {
      carried = await channel.next();
    }
    channel.close();
    expect(carried).toMatchObject({ message: { answers: sent.message.id } });
    const [answer] = (value(await context.callAny(hand, "list_messages", {})) as MessagesPage)
      .items;
    expect(answer).toMatchObject({ from: "agent", answers: sent.message.id });
  });
});

describe("send_message: the person's words as a scripted model reads them", () => {
  test("come last and alone, whatever the bearings hold", async () => {
    const read: string[] = [];
    scriptModel((context) => {
      read.push(lastWords(context));
      return fauxAssistantMessage("Noted.");
    });
    const context = newContext();
    const standing = value(
      await context.call(hand, "record_entry", { words: marked("Keep Fridays free\n\nAlways") }),
    ).record;
    value(await context.call(hand, "mark_standing", { id: standing.id }));
    const words = marked("Record: what is due?\n\nAnd tomorrow");

    await context.callAny(hand, "send_message", { words });
    await context.runsEnded();

    expect(read).toEqual([words]);
  });
});

describe("list_messages without the model's key", () => {
  test("there is no Agent: the Conversation says so, and a Message is refused and kept nowhere", async () => {
    noModel();
    const context = newContext();

    const sent = await context.callAny(hand, "send_message", { words: "Hello?" });
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;

    expect(sent).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(page).toEqual({ items: [], next_cursor: null, agent: "no_key", voice: "available" });
  });
});

describe("list_messages with a model the code ships no price for", () => {
  test("there is no Agent, and the Conversation says that is why", async () => {
    noModel("model_has_no_price");
    const context = newContext();

    const sent = await context.callAny(hand, "send_message", { words: "Hello?" });
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;

    expect(sent).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(page.agent).toBe("model_has_no_price");
  });
});

describe("send_message: Runs in a Context", () => {
  test("happen one after another, each answering its own Message in the order they were sent", async () => {
    const asked: string[][] = [];
    scriptModel((context) => {
      asked.push(
        context.messages
          .filter((message) => message.role === "user")
          .map((message) => textOf(message).split("\n").at(-1) ?? ""),
      );
      return fauxAssistantMessage("Noted.");
    });
    const context = newContext();

    await context.callAny(hand, "send_message", { words: "First" });
    await context.callAny(hand, "send_message", { words: "Second" });
    await context.runsEnded();

    // The second Run starts only once the first has answered, and sees that answer.
    expect(asked).toEqual([["First"], ["First", "Second"]]);
    const page = value(await context.callAny(hand, "list_messages", {})) as MessagesPage;
    expect(page.items.map((message) => [message.from, message.words])).toEqual([
      ["agent", "Noted."],
      ["person", "Second"],
      ["agent", "Noted."],
      ["person", "First"],
    ]);
  });

  test("an ended Run says what it cost, by the price shipped with the code", async () => {
    const context = newContext();

    await context.callAny(hand, "send_message", { words: "Hello" });
    await context.runsEnded();

    const [answer] = (value(await context.callAny(hand, "list_messages", {})) as MessagesPage)
      .items;
    expect(answer?.from === "agent" && answer.run.cost).toBeGreaterThan(0);
  });
});

describe("send_message on the live channel", () => {
  test("carries the answer as it is written, then the Message whole", async () => {
    scriptModel(answering("One two three four five six seven eight"), { wordsPerSecond: 10 });
    const context = newContext();
    const channel = await context.listen();
    await channel.next();

    await context.callAny(hand, "send_message", { words: "Count" });
    await context.runsEnded();

    const carried: LiveMessage[] = [];
    for (;;) {
      const message = await channel.next();
      carried.push(message);
      if (message.kind === "message" && message.message.from === "agent") break;
    }
    expect(carried[0]).toMatchObject({
      kind: "message",
      message: { from: "person", words: "Count" },
    });
    const written = carried.flatMap((message) => (message.kind === "answer" ? [message] : []));
    const whole = "One two three four five six seven eight";
    expect(written.length).toBeGreaterThan(1);
    // Each carries only what was added, placed where the answer so far ends.
    let soFar = "";
    for (const piece of written) {
      expect(piece.from).toBe(soFar.length);
      soFar += piece.words;
    }
    // The Message whole follows what was carried of it, which need not have reached its end.
    expect(whole.startsWith(soFar)).toBe(true);
    expect(carried.at(-1)).toMatchObject({ kind: "message", message: { words: whole } });
    channel.close();
  });

  test("a channel opened part-way is given the answer so far whole, then what is added", async () => {
    const whole = "One two three four five six seven eight nine ten";
    scriptModel(answering(whole), { wordsPerSecond: 20 });
    const context = newContext();
    const first = await context.listen();
    await first.next();

    await context.callAny(hand, "send_message", { words: "Count" });
    let heard = "";
    while (heard.length < 5) {
      const message = await first.next();
      if (message.kind === "answer") heard = heard.slice(0, message.from) + message.words;
    }
    const joining = await context.listen();
    expect(await joining.next()).toMatchObject({ kind: "changes" });
    const joined = await joining.next();
    expect(joined).toMatchObject({ kind: "answer", from: 0 });
    let soFar = joined.kind === "answer" ? joined.words : "";
    expect(soFar.startsWith(heard)).toBe(true);
    for (;;) {
      const message = await joining.next();
      if (message.kind === "message" && message.message.from === "agent") break;
      if (message.kind !== "answer") continue;
      expect(message.from).toBe(soFar.length);
      soFar += message.words;
    }
    expect(soFar.length).toBeGreaterThan(heard.length);
    expect(whole.startsWith(soFar)).toBe(true);
    first.close();
    joining.close();
  });

  test("a channel opened by a screen of the release before, which asks for no pieces, is given the answer so far whole at every piece, as that screen draws it", async () => {
    const whole = "One two three four five six seven eight";
    scriptModel(answering(whole), { wordsPerSecond: 20 });
    const context = newContext();
    const earlier = await context.listen("https://praxis.test/live");
    await earlier.next();

    await context.callAny(hand, "send_message", { words: "Count" });
    const written: LiveMessage[] = [];
    for (;;) {
      const message = await earlier.next();
      if (message.kind === "message" && message.message.from === "agent") break;
      if (message.kind === "answer") written.push(message);
    }

    expect(written.length).toBeGreaterThan(1);
    let before = "";
    for (const piece of written) {
      expect(piece).not.toHaveProperty("from");
      const words = piece.kind === "answer" ? piece.words : "";
      expect(words.startsWith(before)).toBe(true);
      expect(whole.startsWith(words)).toBe(true);
      before = words;
    }
    earlier.close();
  });

  test("a channel opened once the Run has ended is given no answer being written", async () => {
    const context = newContext();
    await context.callAny(hand, "send_message", { words: "Hello" });
    await context.runsEnded();

    const channel = await context.listen();
    expect(await channel.next()).toMatchObject({ kind: "changes" });
    await context.callAny(hand, "send_message", { words: "Again" });
    expect(await channel.next()).toMatchObject({
      kind: "message",
      message: { from: "person", words: "Again" },
    });
    await context.runsEnded();
    channel.close();
  });
});

/**
 * A script that answers each Message by calling `list_tasks` three times, then answering, holding
 * the third call until `third()` is called, so a test opens a channel after the second has ended.
 */
function threeCallsHeldAtTheThird(): { script: Script; third: () => void } {
  let third = () => {};
  const released = new Promise<void>((resolve) => {
    third = resolve;
  });
  const calls = calling(
    [() => ["list_tasks", {}], () => ["list_tasks", {}], () => ["list_tasks", {}]],
    "Nothing is due.",
  );
  return {
    script: async (context, ...rest) => {
      const results = context.messages.filter((message) => message.role === "toolResult");
      if (results.length === 2) await released;
      return calls(context, ...rest);
    },
    third,
  };
}

/** The tool calls counted on a channel, until the Agent's Message arrives whole. */
async function countsUntilAnswered(channel: { next(): Promise<LiveMessage> }) {
  const counts: LiveMessage[] = [];
  for (;;) {
    const message = await channel.next();
    if (message.kind === "tools") counts.push(message);
    if (message.kind === "message" && message.message.from === "agent") return counts;
  }
}

describe("send_message on the live channel, its tool calls counted", () => {
  test("each tool call ended is counted with the Message it answers, a channel opened part-way is given the count so far first, and none carries a call's words", async () => {
    const { script, third } = threeCallsHeldAtTheThird();
    scriptModel(script);
    const context = newContext();
    const first = await context.listen();
    await first.next();

    const sent = value(await context.callAny(hand, "send_message", { words: "What is due?" })) as {
      message: PersonMessage;
    };
    const answers = sent.message.id;
    const counted: LiveMessage[] = [];
    while (counted.length < 2) {
      const message = await first.next();
      if (message.kind === "tools") counted.push(message);
    }
    const joining = await context.listen();
    expect(await joining.next()).toMatchObject({ kind: "changes" });
    // Given the count so far, whole: what the Message answered is named, and nothing of the calls.
    expect(await joining.next()).toEqual({ kind: "tools", answers, count: 2 });
    third();
    await context.runsEnded();

    counted.push(...(await countsUntilAnswered(first)));
    expect(counted).toEqual([
      { kind: "tools", answers, count: 1 },
      { kind: "tools", answers, count: 2 },
      { kind: "tools", answers, count: 3 },
    ]);
    expect(await countsUntilAnswered(joining)).toEqual([{ kind: "tools", answers, count: 3 }]);
    first.close();
    joining.close();
  });

  test("a channel opened once the Run has ended is given no count, and the next Run counts from 1", async () => {
    scriptModel(calling([() => ["list_tasks", {}]]));
    const context = newContext();
    await context.callAny(hand, "send_message", { words: "What is due?" });
    await context.runsEnded();

    const channel = await context.listen();
    expect(await channel.next()).toMatchObject({ kind: "changes" });
    const again = value(await context.callAny(hand, "send_message", { words: "And now?" })) as {
      message: PersonMessage;
    };
    expect(await channel.next()).toMatchObject({ kind: "message", message: { from: "person" } });
    expect(await countsUntilAnswered(channel)).toEqual([
      { kind: "tools", answers: again.message.id, count: 1 },
    ]);
    channel.close();
  });

  test("a channel opened by a screen of the release before, which asks for no count, is given none", async () => {
    scriptModel(calling([() => ["list_tasks", {}], () => ["list_tasks", {}]]));
    const context = newContext();
    const asking = await context.listen();
    const piecesOnly = await context.listen(`https://praxis.test/live?${ANSWER_IN_PIECES}`);
    const earliest = await context.listen("https://praxis.test/live");
    for (const channel of [asking, piecesOnly, earliest]) await channel.next();

    await context.callAny(hand, "send_message", { words: "What is due?" });
    await context.runsEnded();

    // The channel that asked shows the calls were counted, so the others' none is not for want of any.
    expect(await countsUntilAnswered(asking)).toHaveLength(2);
    expect(await countsUntilAnswered(piecesOnly)).toEqual([]);
    expect(await countsUntilAnswered(earliest)).toEqual([]);
    for (const channel of [asking, piecesOnly, earliest]) channel.close();
  });
});

/** The answer as a screen draws it at each piece, until the Agent's Message arrives whole. */
async function drawnUntilAnswered(channel: { next(): Promise<LiveMessage> }) {
  const drawn: string[] = [];
  for (;;) {
    const message = await channel.next();
    if (message.kind === "answer")
      drawn.push((drawn.at(-1) ?? "").slice(0, message.from) + message.words);
    if (message.kind === "message" && message.message.from === "agent") return drawn;
  }
}

/** An answer long enough, at 200 words a second, for some of it to be carried as it is written. */
const LONG_ANSWER = "Nothing is due today, nor on any day of this week. ".repeat(6).trim();

/** Send a Message to a new Context whose Agent plays `script`, and give the answer as it was drawn. */
async function drawnOf(script: Script, wordsPerSecond?: number): Promise<string[]> {
  scriptModel(script, wordsPerSecond === undefined ? {} : { wordsPerSecond });
  const context = newContext();
  const channel = await context.listen();
  await channel.next();
  await context.callAny(hand, "send_message", { words: "What is due?" });
  await context.runsEnded();
  const drawn = await drawnUntilAnswered(channel);
  channel.close();
  return drawn;
}

/** Hold the answer last drawn to `before`, once, then some of `LONG_ANSWER` and nothing else. */
function expectThenTheAnswer(drawn: string[], before: string) {
  const last = drawn.at(-1) ?? "";
  expect(last.slice(0, before.length + 2)).toBe(`${before}\n\n`);
  const after = last.slice(before.length + 2);
  expect(after).not.toBe("");
  expect(LONG_ANSWER.startsWith(after)).toBe(true);
}

describe("send_message on the live channel, over rounds", () => {
  test("what an earlier round said stays in the answer while a later one is written", async () => {
    const drawn = await drawnOf(sayingFirst("Let me look.", "Nothing is due today."), 20);

    expect(drawn.at(-1)).toContain("Let me look.");
    expect(drawn.at(-1)).toContain("Nothing is due");
  });

  test("a round over before any of it was carried is whole before the next round's words", async () => {
    expectThenTheAnswer(
      await drawnOf(sayingFirst("Let me look.", LONG_ANSWER), 200),
      "Let me look.",
    );
  });

  test("a round carried in part as it was written is made whole as it ends, and is there once", async () => {
    const first = "Let me look at each day of this week, one after the other. ".repeat(4).trim();
    const drawn = await drawnOf(sayingFirst(first, LONG_ANSWER), 200);

    // Some of it was carried before its end, and each piece goes on from the last.
    expect(drawn[0]).not.toBe(first);
    expect(first.startsWith(drawn[0] ?? "")).toBe(true);
    for (const [at, words] of drawn.entries())
      expect(words.startsWith(drawn[at - 1] ?? "")).toBe(true);
    expect(drawn).toContain(first);
    expectThenTheAnswer(drawn, first);
  });

  test("a round carried whole as it was written, before its call was, is not carried again", async () => {
    // The call takes long enough to write for all the words before it to be carried.
    const call: [string, JsonObject] = ["search", { words: "boiler ".repeat(40).trim() }];
    const drawn = await drawnOf(sayingFirst("Let me look.", LONG_ANSWER, call), 200);

    expect(drawn.filter((words) => words === "Let me look.")).toHaveLength(1);
    expectThenTheAnswer(drawn, "Let me look.");
  });

  test("a round none of which was carried as it was written is carried whole as it ends", async () => {
    expect(await drawnOf(sayingFirst("Let me look.", "Nothing is due today."))).toEqual([
      "Let me look.",
    ]);
  });

  test("a round that says nothing before its call adds nothing, no empty paragraph either", async () => {
    const said = ["", "Let me look.", ""];
    const drawn = await drawnOf((context) => {
      const words = said[context.messages.filter(({ role }) => role === "toolResult").length];
      if (words === undefined) return fauxAssistantMessage(LONG_ANSWER);
      return fauxAssistantMessage(
        [...(words === "" ? [] : [fauxText(words)]), fauxToolCall("list_tasks", {})],
        { stopReason: "toolUse" },
      );
    }, 200);

    expect(drawn[0]).toBe("Let me look.");
    expectThenTheAnswer(drawn, "Let me look.");
  });

  test("a channel opened while a round's tool is running is given that round's words whole", async () => {
    scriptModel(sayingFirst("Let me look.", "Nothing.", ["search", { words: "boiler" }]));
    const context = newContext();
    const release = holdEmbedding();
    const searching = embeddingHeld();
    await context.callAny(hand, "send_message", { words: "What of the boiler?" });
    await searching;

    const joining = await context.listen();
    expect(await joining.next()).toMatchObject({ kind: "changes" });
    expect(await joining.next()).toEqual({ kind: "answer", words: "Let me look.", from: 0 });
    release();
    await context.runsEnded();
    joining.close();
  });
});

describe("send_message on the live channel, with Messages queued", () => {
  test("each Run's Message comes whole, in turn", async () => {
    const context = newContext();
    const channel = await context.listen();
    await channel.next();

    await context.callAny(hand, "send_message", { words: "First" });
    await context.callAny(hand, "send_message", { words: "Second" });
    await context.runsEnded();

    const whole: string[] = [];
    while (whole.length < 4) {
      const message = await channel.next();
      if (message.kind === "message") whole.push(message.message.from);
    }
    expect(whole.toSorted()).toEqual(["agent", "agent", "person", "person"]);
    channel.close();
  });
});

describe("list_messages", () => {
  test("reads the Conversation back to the start, a page at a time, newest first", {
    timeout: MANY_WRITES_TIMEOUT,
  }, async () => {
    const context = newContext();
    const sent = Array.from({ length: 30 }, (_, at) => `Message ${at + 1}`);
    for (const words of sent) await context.callAny(hand, "send_message", { words });
    await context.runsEnded();

    const read: string[] = [];
    let cursor: string | null | undefined;
    let pages = 0;
    do {
      const page = value(
        await context.callAny(hand, "list_messages", cursor ? { cursor } : {}),
      ) as MessagesPage;
      read.push(...page.items.filter((m) => m.from === "person").map((m) => m.words));
      cursor = page.next_cursor;
      pages++;
    } while (cursor);

    expect(pages).toBeGreaterThan(1);
    expect(read).toEqual(sent.toReversed());
  });

  test("a cursor that is not one it gave is invalid input", async () => {
    const result = await newContext().callAny(hand, "list_messages", { cursor: "not-a-cursor" });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });
});

describe("the Agent's tool schemas", () => {
  test("keeps write keys private and rejects a missing required argument before a valid write", async () => {
    const words = marked("A valid note");
    let requests = 0;
    const calls = calling([() => ["record_entry", {}], () => ["record_entry", { words }]]);
    scriptModel((given, ...rest) => {
      requests++;
      const offered = given.messages.flatMap((message) =>
        message.role === "system" ? (message.toolsAdded ?? []) : [],
      );
      const record = offered.find(({ name }) => name === "record_entry");
      expect(record?.parameters).toMatchObject({
        type: "object",
        properties: { words: { type: "string" } },
        additionalProperties: false,
      });
      expect(record?.parameters).not.toHaveProperty("properties.key");
      return calls(given, ...rest);
    });
    const context = newContext();
    await context.callAny(hand, "send_message", { words: marked("Record my note") });
    await context.runsEnded();
    expect(requests).toBe(3);
    expect(
      value(await context.call(hand, "list_entries", {})).items.map(({ words }) => words),
    ).toEqual([words]);
    const runs = value(await context.call(hand, "list_runs", {})).items;
    expect(runs[0]).toMatchObject({ ended: "answered", failure: null });
    expect(runs[0]?.changes).toHaveLength(1);
  });
});
