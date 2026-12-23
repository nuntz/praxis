import { describe, expect, test } from "bun:test";
import { type Change, failure, type Page, success, type ToolResult } from "@praxis/domain";
import { createComponent, createComputed, createRoot } from "solid-js";
import { isServer } from "solid-js/web";
import { followedRead, type PageFrom } from "../src/followed-read.ts";
import type { LiveListener } from "../src/live.ts";
import { CurrentContextLive, type CurrentLive } from "../src/live-context.ts";
import { Unanswered, Unreachable } from "../src/tools.ts";

// A view's read as the screen follows it (CODING_STANDARDS.md, Reads and changes): against a tool
// whose answers the test holds and lets land in its own order, and a live channel it speaks down.
// Run with Solid's browser build (`--conditions browser`, as `bun run test:pwa` passes), where a
// signal set notifies what follows it. What a view draws from it is the browser journeys' to show.

if (isServer) {
  throw new Error(
    "Solid resolved to its server build, where a signal set notifies nothing: run with `--conditions browser`, as `bun run test:pwa` does.",
  );
}

/** A call to a tool, held until the test answers it, fails it or finds it never reached the tool. */
type Held<T, C> = {
  /** The cursor a page was asked from, or null for the first page or a view's one answer. */
  cursor: C | null;
  answer(value: T): Promise<void>;
  refuse(message: string): Promise<void>;
  unreachable(): Promise<void>;
  /** Praxis answered with no tool's answer, as a server error. */
  unanswered(): Promise<void>;
};

/** A tool that holds every call until the test lets it land. */
function fakeTool<T, C = string>() {
  const calls: Held<T, C>[] = [];
  const call = (cursor: C | null) =>
    new Promise<ToolResult<T>>((resolve, reject) => {
      calls.push({
        cursor,
        answer: (value) => landed(() => resolve(success(value))),
        refuse: (message) => landed(() => resolve(failure("invalid_input", message))),
        unreachable: () =>
          landed(() =>
            reject(new Unreachable("Praxis could not be reached: this needs the network.")),
          ),
        unanswered: () => landed(() => reject(new Unanswered("Praxis could not answer just now."))),
      });
    });
  return {
    calls,
    call,
    /** The call made `back` calls ago, the last by default. */
    last: (back = 0): Held<T, C> => calls.at(-1 - back) ?? fail("No call made"),
  };
}

/**
 * The current Context's live channel, ready when the test says, speaking down to its listeners.
 * Unlike the screen's it waits on none of them, since what they read is held until the test answers.
 */
function fakeLive() {
  const listeners = new Set<LiveListener>();
  let open: () => void = () => fail("Not made");
  const live: CurrentLive = {
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ready: new Promise<void>((resolve) => {
      open = resolve;
    }),
  };
  return {
    live,
    listeners,
    async ready() {
      open();
      await settle();
    },
    async changed(change: Change) {
      for (const listener of listeners) void listener.changed?.(change);
      await settle();
    },
    async readAfresh() {
      for (const listener of listeners) void listener.readAfresh?.();
      await settle();
    },
  };
}

/** A change by the hand whose Effects are on records of these kinds. */
function change(...kinds: ("entry" | "task")[]): Change {
  return {
    at: "2026-12-12T09:00:00.000Z",
    caller: { kind: "hand" },
    tool: "edit",
    effects: kinds.map((kind) => ({
      kind,
      id: `${kind}-1`,
      what: "changed",
      summary: "Edited",
      by: "call",
    })),
  };
}

/** Made inside the Context's live channel, as a view is, until `dispose` takes it down. */
function within<R>(live: CurrentLive, make: () => R): R & { dispose: () => void } {
  return createRoot((dispose) => {
    let made: R | undefined;
    createComponent(CurrentContextLive.Provider, {
      value: live,
      get children() {
        made = make();
        return undefined;
      },
    });
    return { ...(made ?? fail("Not made")), dispose };
  });
}

/** Let what is queued run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Let a held call land, and what follows it run. */
async function landed(land: () => void) {
  land();
  await settle();
}

function fail(why: string): never {
  throw new Error(why);
}

describe("a view's followed read", () => {
  test("reads once the live channel is ready, and shows the answer", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () => followedRead({ read: () => tool.call(null) }));
    await settle();
    expect(tool.calls).toHaveLength(0);
    await channel.ready();
    await tool.last().answer("first");
    expect(read.answered()).toBe("first");
    expect(read.problem()).toBeNull();
  });

  test("drops a read a later read overtook, whichever lands first", async () => {
    const { tool, read } = await shown();
    void read.read();
    void read.read();
    await tool.last().answer("later");
    await tool.last(1).answer("earlier");
    expect(read.answered()).toBe("later");
  });

  test("keeps the live channel waiting on no read of a change, only on one afresh", async () => {
    const { channel, tool } = await shown();
    const handedOn: string[] = [];
    const [listener] = channel.listeners;
    void Promise.resolve(listener?.changed?.(change("task"))).then(() => handedOn.push("change"));
    await settle();
    expect(tool.calls).toHaveLength(2);
    expect(handedOn).toEqual(["change"]);
    void Promise.resolve(listener?.readAfresh?.()).then(() => handedOn.push("afresh"));
    await settle();
    expect(tool.calls).toHaveLength(3);
    expect(handedOn).toEqual(["change"]);
    await tool.last().answer("afresh");
    expect(handedOn).toEqual(["change", "afresh"]);
  });

  test("changes that come while a read is out are read once, after it is shown", async () => {
    const { channel, tool, read } = await shown();
    await channel.changed(change("task"));
    await channel.changed(change("task"));
    await channel.changed(change("task"));
    expect(tool.calls).toHaveLength(2);
    await tool.last().answer("after the first change");
    expect(read.answered()).toBe("after the first change");
    expect(tool.calls).toHaveLength(3);
    await tool.last().answer("after every change");
    expect(read.answered()).toBe("after every change");
    expect(tool.calls).toHaveLength(3);
  });

  test("a change that comes while the view's own read is out is read after it is shown", async () => {
    const { channel, tool, read } = await shown();
    void read.read();
    await channel.changed(change("task"));
    expect(tool.calls).toHaveLength(2);
    await tool.last().answer("before the change");
    expect(read.answered()).toBe("before the change");
    await tool.last().answer("after the change");
    expect(read.answered()).toBe("after the change");
    expect(tool.calls).toHaveLength(3);
  });

  test("a read that failed, refused or never reaching the tool, still has the one owed sent", async () => {
    const { channel, tool, read } = await shown();
    await channel.changed(change("task"));
    await channel.changed(change("task"));
    await tool.last().refuse("The view could not be read.");
    expect(read.problem()).toBe("The view could not be read.");
    expect(tool.calls).toHaveLength(3);
    await channel.changed(change("task"));
    await tool.last().unreachable();
    expect(tool.calls).toHaveLength(4);
    await tool.last().answer("after every change");
    expect(read.answered()).toBe("after every change");
    expect(read.problem()).toBeNull();
  });

  test("a read sent for a change that throws a fault leaves nothing uncaught, and has the one owed sent", async () => {
    const channel = fakeLive();
    const faults: (() => void)[] = [];
    const read = within(channel.live, () =>
      followedRead<string>({
        read: () =>
          new Promise((_, reject) => faults.push(() => reject(new Error("A fault of the screen")))),
      }),
    );
    const uncaught: unknown[] = [];
    const hear = (error: unknown) => uncaught.push(error);
    process.on("unhandledRejection", hear);
    try {
      await channel.changed(change("task"));
      await channel.changed(change("task"));
      expect(faults).toHaveLength(1);
      await landed(() => faults[0]?.());
      expect(faults).toHaveLength(2);
      await landed(() => faults[1]?.());
    } finally {
      process.off("unhandledRejection", hear);
    }
    expect(uncaught).toEqual([]);
    expect(read.failures()).toBe(0);
  });

  test("the view's own read drops the live channel's still out, and leaves nothing owed", async () => {
    const { channel, tool, read } = await shown();
    await channel.changed(change("task"));
    await channel.changed(change("task"));
    void read.read();
    expect(tool.calls).toHaveLength(3);
    await tool.last(1).answer("the live channel's");
    expect(read.answered()).toBe("first");
    await tool.last().answer("the view's own");
    expect(read.answered()).toBe("the view's own");
    expect(tool.calls).toHaveLength(3);
  });

  test("a view changed by a write of its own leaves nothing owed, its read sent again after every change", async () => {
    const { channel, tool, read } = await shown();
    await channel.changed(change("task"));
    await channel.changed(change("task"));
    read.amend((shown) => `${shown}, renamed`);
    await tool.last().answer("from before the write");
    expect(read.answered()).toBe("first, renamed");
    expect(tool.calls).toHaveLength(3);
    await tool.last().answer("after the write");
    expect(read.answered()).toBe("after the write");
    expect(tool.calls).toHaveLength(3);
  });

  test("sends nothing owed once taken down", async () => {
    const { channel, tool, read } = await shown();
    await channel.changed(change("task"));
    await channel.changed(change("task"));
    read.dispose();
    await tool.last().answer("after the first change");
    expect(tool.calls).toHaveLength(2);
  });

  test("sends nothing owed while the view says the live channel moves it not, nor once it does again", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    let follows = true;
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), followsNow: () => follows }),
    );
    await channel.ready();
    await channel.changed(change("task"));
    follows = false;
    await tool.last().answer("first");
    expect(read.answered()).toBe("first");
    expect(tool.calls).toHaveLength(1);
    // Followed again, the view asks for its read itself, and nothing is owed after it.
    follows = true;
    void read.read();
    await tool.last().answer("as it is back");
    expect(tool.calls).toHaveLength(2);
  });

  test("reads again only on the changes the view says move it", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        readAgainOn: (made) => made.effects.some((effect) => effect.kind !== "entry"),
      }),
    );
    await channel.ready();
    await tool.last().answer("first");
    await channel.changed(change("entry"));
    expect(tool.calls).toHaveLength(1);
    await channel.changed(change("entry", "task"));
    expect(tool.calls).toHaveLength(2);
  });

  test("reads afresh when the live channel says to, and no more once taken down", async () => {
    const { channel, tool, read } = await shown();
    await channel.readAfresh();
    expect(tool.calls).toHaveLength(2);
    await tool.last().answer("afresh");
    expect(read.answered()).toBe("afresh");
    read.dispose();
    await channel.changed(change("task"));
    expect(tool.calls).toHaveLength(2);
  });

  test("while the view says the live channel moves it not, reads neither on a change nor afresh", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    let follows = true;
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), followsNow: () => follows }),
    );
    await channel.ready();
    await tool.last().answer("first");
    follows = false;
    await channel.changed(change("task"));
    await channel.readAfresh();
    expect(tool.calls).toHaveLength(1);
    void read.read();
    expect(tool.calls).toHaveLength(2);
    follows = true;
    await channel.readAfresh();
    expect(tool.calls).toHaveLength(3);
  });

  test("says a read's failure until a read is shown", async () => {
    const { tool, read } = await shown();
    void read.read();
    await tool.last().refuse("The view could not be read.");
    expect(read.problem()).toBe("The view could not be read.");
    expect(read.answered()).toBe("first");
    void read.read();
    await tool.last().answer("second");
    expect(read.problem()).toBeNull();
    expect(read.answered()).toBe("second");
  });

  test("keeps a refusal said while a read is out once the read is shown", async () => {
    const { tool, read } = await shown();
    void read.read();
    read.setProblem("That Task is finished already.");
    await tool.last().answer("second");
    expect(read.answered()).toBe("second");
    expect(read.problem()).toBe("That Task is finished already.");
    read.endRefusal();
    expect(read.problem()).toBeNull();
  });

  test("says a read failing after a refusal, and the refusal again once a read is shown", async () => {
    const { tool, read } = await shown();
    read.setProblem("That Task is finished already.");
    void read.read();
    await tool.last().unreachable();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    void read.read();
    await tool.last().answer("second");
    expect(read.problem()).toBe("That Task is finished already.");
  });

  test("ending a refusal leaves a read's failure said", async () => {
    const { tool, read } = await shown();
    void read.read();
    await tool.last().refuse("The view could not be read.");
    read.setProblem("That Task is finished already.");
    read.endRefusal();
    expect(read.problem()).toBe("The view could not be read.");
  });

  test("read of another record, says no more what the read of the one before met, and leaves a refusal said", async () => {
    const { tool, read } = await shown();
    void read.read();
    await tool.last().refuse("The view could not be read.");
    expect(read.problem()).toBe("The view could not be read.");
    const asked = tool.calls.length;
    void read.readAnother();
    expect(tool.calls).toHaveLength(asked + 1);
    expect(read.problem()).toBeNull();
    read.setProblem("That Task is finished already.");
    void read.readAnother();
    expect(read.problem()).toBe("That Task is finished already.");
    read.endRefusal();
    expect(read.problem()).toBeNull();
    await tool.last().refuse("The other could not be read.");
    expect(read.problem()).toBe("The other could not be read.");
  });

  test("read of another record, a read of the one before still out says nothing as it fails", async () => {
    const { tool, read } = await shown();
    void read.read();
    const before = tool.last();
    void read.readAnother();
    await before.refuse("The one before could not be read.");
    expect(read.problem()).toBeNull();
    await tool.last().answer("the other");
    expect(read.answered()).toBe("the other");
    expect(read.problem()).toBeNull();
  });

  test("read of another record with no network, shows what the view gives offline or says it is unreachable", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    let held: string | null = "the other, as held";
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), offline: () => held }),
    );
    await channel.ready();
    await tool.last().refuse("The one before could not be read.");
    void read.readAnother();
    await tool.last().unreachable();
    expect(read.answered()).toBe("the other, as held");
    expect(read.problem()).toBeNull();
    held = null;
    void read.readAnother();
    await tool.last().unreachable();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
  });

  test("counts the same failure said twice as two", async () => {
    const { tool, read } = await shown();
    expect(read.failures()).toBe(0);
    void read.read();
    await tool.last().refuse("The view could not be read.");
    void read.read();
    await tool.last().refuse("The view could not be read.");
    expect(read.failures()).toBe(2);
    read.setProblem("Refused.");
    read.setProblem("Refused.");
    expect(read.failures()).toBe(4);
  });

  test("a failure counted is said by then, as what follows the count reads it", async () => {
    const { tool, read } = await shown();
    const said: (string | null)[] = [];
    createRoot(() =>
      createComputed(() => {
        if (read.failures() > 0) said.push(read.problem());
      }),
    );
    void read.read();
    await tool.last().refuse("The view could not be read.");
    read.setProblem("Refused.");
    expect(said).toEqual(["The view could not be read.", "Refused."]);
  });

  test("a read overtaken says nothing of its failure", async () => {
    const { tool, read } = await shown();
    void read.read();
    void read.read();
    await tool.last(1).refuse("The view could not be read.");
    await tool.last().answer("later");
    expect(read.problem()).toBeNull();
    expect(read.failures()).toBe(0);
  });

  test("with no network, shows what the view gives to show offline", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const shownOffline: boolean[] = [];
    const read = within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        offline: () => "the Offline Copy",
        onShown: (offline) => shownOffline.push(offline),
      }),
    );
    await channel.ready();
    await tool.last().unreachable();
    expect(read.answered()).toBe("the Offline Copy");
    expect(read.problem()).toBeNull();
    void read.read();
    await tool.last().answer("read");
    expect(shownOffline).toEqual([true, false]);
  });

  test("with no network and nothing to show offline, says the view is unreachable", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), offline: () => null }),
    );
    await channel.ready();
    await tool.last().unreachable();
    expect(read.answered()).toBeNull();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    expect(read.failures()).toBe(1);
  });

  test("with no network and nothing to show offline, says it in the view's words", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), unreachedSaid: "The view needs the network." }),
    );
    await channel.ready();
    await tool.last().unreachable();
    expect(read.problem()).toBe("The view needs the network.");
    void read.read();
    await tool.last().refuse("The view could not be read.");
    expect(read.problem()).toBe("The view could not be read.");
  });

  test("a read that fails but for want of the network says the view's own words, a tool's refusal or Praxis answering with no tool's answer", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), failedSaid: "The view could not be read." }),
    );
    await channel.ready();
    await tool.last().refuse("Something inside went wrong.");
    expect(read.problem()).toBe("The view could not be read.");
    void read.read();
    await tool.last().unanswered();
    expect(read.problem()).toBe("The view could not be read.");
    expect(read.failures()).toBe(2);
    // For want of the network, it says so.
    void read.read();
    await tool.last().unreachable();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    void read.read();
    await tool.last().answer("read");
    expect(read.problem()).toBeNull();
  });

  test("a read Praxis answered with no tool's answer says it failed, never showing what the view keeps for no network", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        offline: () => "copy",
        failedSaid: "The view could not be read.",
      }),
    );
    await channel.ready();
    await tool.last().answer("read");
    void read.read();
    await tool.last().unanswered();
    expect(read.answered()).toBe("read");
    expect(read.problem()).toBe("The view could not be read.");
  });

  test("a view with its own words for a read Praxis answered with no tool's answer says them, the tool's refusal in the tool's words, and the network's want in its own", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        offline: () => "copy",
        unreachedSaid: "The view needs the network.",
        unansweredSaid: "The view could not be done.",
      }),
    );
    await channel.ready();
    await tool.last().answer("read");
    void read.read();
    await tool.last().unanswered();
    // A failure, not the network's want: what the view keeps offline is not shown in its place.
    expect(read.answered()).toBe("read");
    expect(read.problem()).toBe("The view could not be done.");
    expect(read.failure()).toBe("unanswered");
    void read.read();
    await tool.last().refuse("No such Project in this Context.");
    expect(read.problem()).toBe("No such Project in this Context.");
    expect(read.failure()).toBe("refused");
    void read.read();
    await tool.last().unreachable();
    expect(read.answered()).toBe("copy");
    expect(read.problem()).toBeNull();
    expect(read.failure()).toBeNull();
  });

  test("a view with no words of its own for a read Praxis answered with no tool's answer says it, and is told it, as unreachable", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const failed: string[] = [];
    const read = within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        unreachedSaid: "The view needs the network.",
        onFailed: (failure) => failed.push(failure),
      }),
    );
    await channel.ready();
    await tool.last().unanswered();
    expect(read.problem()).toBe("The view needs the network.");
    expect(read.failure()).toBe("unreachable");
    expect(failed).toEqual(["unreachable"]);
  });

  test("a view setting both `unansweredSaid` and `failedSaid` says the first for a read Praxis answered with no tool's answer, the second for the tool's refusal", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        unansweredSaid: "The view could not be done.",
        failedSaid: "The view could not be read.",
      }),
    );
    await channel.ready();
    await tool.last().unanswered();
    expect(read.problem()).toBe("The view could not be done.");
    expect(read.failure()).toBe("unanswered");
    void read.read();
    await tool.last().refuse("Something inside went wrong.");
    expect(read.problem()).toBe("The view could not be read.");
    expect(read.failure()).toBe("refused");
  });

  test("how a read failed is told only while its failure is the one said, a refusal said after it hiding it until ended", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), unansweredSaid: "The view could not be done." }),
    );
    await channel.ready();
    await tool.last().unanswered();
    expect(read.failure()).toBe("unanswered");
    // A write made from the view refused after it: its words are said, and no read's kind, so the
    // view never offers to read again what a write was refused.
    read.setProblem("That Task is finished already.");
    expect(read.problem()).toBe("That Task is finished already.");
    expect(read.failure()).toBeNull();
    read.endRefusal();
    expect(read.problem()).toBe("The view could not be done.");
    expect(read.failure()).toBe("unanswered");
    // A refusal said before the read's failure leaves the read's said, and told.
    read.setProblem("That Task is finished already.");
    void read.read();
    await tool.last().unanswered();
    expect(read.problem()).toBe("The view could not be done.");
    expect(read.failure()).toBe("unanswered");
  });

  test("ending a read's failure ends one the tool refused or Praxis answered with no tool's answer, whatever is said over it, and keeps the network's want", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), unansweredSaid: "The view could not be done." }),
    );
    await channel.ready();
    await tool.last().unanswered();
    expect(read.problem()).toBe("The view could not be done.");
    expect(read.failure()).toBe("unanswered");
    read.endFailure();
    expect(read.problem()).toBeNull();
    void read.read();
    await tool.last().refuse("No such Project in this Context.");
    expect(read.problem()).toBe("No such Project in this Context.");
    expect(read.failure()).toBe("refused");
    // A write's refusal said over it: ended in either order, both go.
    read.setProblem("That Task is finished already.");
    expect(read.problem()).toBe("That Task is finished already.");
    read.endFailure();
    read.endRefusal();
    expect(read.problem()).toBeNull();
    expect(read.failure()).toBeNull();
    // For want of the network, it is said until a read is shown.
    void read.read();
    await tool.last().unreachable();
    read.endFailure();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    expect(read.failure()).toBe("unreachable");
    void read.read();
    await tool.last().answer("read");
    expect(read.problem()).toBeNull();
  });

  test("hands a failure the tool answered to where the view says, keeping the one no tool answered", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const handed: string[] = [];
    const read = within(channel.live, () =>
      followedRead({
        read: () => tool.call(null),
        failureSaidBy: (message) => handed.push(message),
      }),
    );
    await channel.ready();
    await tool.last().unreachable();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    void read.read();
    await tool.last().refuse("The view could not be read.");
    expect(handed).toEqual(["The view could not be read."]);
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    expect(read.failures()).toBe(2);
    void read.read();
    await tool.last().answer("read");
    expect(read.problem()).toBeNull();
  });

  test("tells the view of each read's failure it says, and how it failed", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const failed: string[] = [];
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), onFailed: (failure) => failed.push(failure) }),
    );
    await channel.ready();
    await tool.last().refuse("The list could not be read.");
    void read.read();
    await tool.last().unreachable();
    void read.read();
    const overtaken = tool.last();
    void read.read();
    await overtaken.refuse("Overtaken.");
    read.setProblem("Refused.");
    expect(failed).toEqual(["refused", "unreachable"]);
    await tool.last().answer("shown");
    expect(failed).toEqual(["refused", "unreachable"]);
  });

  test("tells a paged view of an earlier page that never reached the tool", async () => {
    const channel = fakeLive();
    const tool = fakeTool<Page<string>>();
    const failed: string[] = [];
    const read = within(channel.live, () =>
      followedRead({
        page: (cursor) => tool.call(cursor),
        onFailed: (failure) => failed.push(failure),
      }),
    );
    await channel.ready();
    await tool.last().answer(page(["a"], "after-a"));
    void read.readEarlier();
    await tool.last().unreachable();
    void read.readEarlier();
    await tool.last().refuse("The page could not be read.");
    expect(failed).toEqual(["unreachable", "refused"]);
  });

  test("shows the same answer twice as two reads", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), offline: () => "the Offline Copy" }),
    );
    let reads = 0;
    createRoot(() =>
      createComputed(() => {
        read.answered();
        reads += 1;
      }),
    );
    await channel.ready();
    await tool.last().unreachable();
    void read.read();
    await tool.last().unreachable();
    expect(reads).toBe(3);
  });

  test("a read made of several calls is told once a later read overtook it", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const stands: (() => boolean)[] = [];
    const read = within(channel.live, () =>
      followedRead({
        read: (current) => {
          stands.push(current);
          return tool.call(null);
        },
      }),
    );
    await channel.ready();
    expect(stands[0]?.()).toBe(true);
    void read.read();
    expect(stands[0]?.()).toBe(false);
    expect(stands[1]?.()).toBe(true);
  });

  test("shows the view as a write of its own changed it, and reads again a read still out", async () => {
    const { tool, read } = await shown();
    void read.read();
    read.amend((shown) => `${shown}, renamed`);
    expect(read.answered()).toBe("first, renamed");
    await tool.last().answer("from before the write");
    expect(read.answered()).toBe("first, renamed");
    expect(tool.calls).toHaveLength(3);
    await tool.last().answer("after the write");
    expect(read.answered()).toBe("after the write");
  });

  test("a view changed by a write of its own still says what its read met", async () => {
    const { tool, read } = await shown();
    void read.read();
    await tool.last().refuse("The view could not be read.");
    read.amend((shown) => `${shown}, renamed`);
    expect(read.answered()).toBe("first, renamed");
    expect(read.problem()).toBe("The view could not be read.");
  });
});

describe("a Deployment's view, which no Context's live channel moves", () => {
  test("reads at once, outside any Context", async () => {
    const tool = fakeTool<string>();
    const read = createRoot(() =>
      followedRead({ read: () => tool.call(null), followsLive: false }),
    );
    await settle();
    expect(tool.calls).toHaveLength(1);
    await tool.last().answer("the Devices");
    expect(read.answered()).toBe("the Devices");
  });

  test("inside a Context, reads neither once its channel is ready nor on what it brings", async () => {
    const channel = fakeLive();
    const tool = fakeTool<string>();
    const read = within(channel.live, () =>
      followedRead({ read: () => tool.call(null), followsLive: false }),
    );
    await settle();
    expect(tool.calls).toHaveLength(1);
    await channel.ready();
    await channel.changed(change("task"));
    await channel.readAfresh();
    expect(tool.calls).toHaveLength(1);
    expect(channel.listeners.size).toBe(0);
    void read.read();
    expect(tool.calls).toHaveLength(2);
  });
});

describe("a paged view's followed read", () => {
  test("reads the first page once ready, and the next page of earlier ones when asked", async () => {
    const { tool, read } = await paged();
    expect(read.answered()).toEqual(["a", "b"]);
    expect(read.more()).toBe(true);
    void read.readEarlier();
    expect(tool.last().cursor).toBe("after-b");
    await tool.last().answer(page(["c"], null));
    expect(read.answered()).toEqual(["a", "b", "c"]);
    expect(read.more()).toBe(false);
    void read.readEarlier();
    expect(tool.calls).toHaveLength(2);
  });

  test("read afresh, reads as many pages as are shown", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    await tool.last().answer(page(["c"], "after-c"));
    void read.read();
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["a", "b"], "after-b"));
    expect(tool.last().cursor).toBe("after-b");
    await tool.last().answer(page(["c2"], "after-c"));
    expect(tool.calls).toHaveLength(4);
    expect(read.answered()).toEqual(["a", "b", "c2"]);
    expect(read.more()).toBe(true);
  });

  test("drops a read overtaken between two pages, and asks no page more for it", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    await tool.last().answer(page(["c"], "after-c"));
    void read.read();
    await tool.last().answer(page(["a", "b"], "after-b"));
    const secondPage = tool.last();
    void read.read();
    const afresh = tool.last();
    await secondPage.answer(page(["c-before"], "after-c"));
    expect(read.answered()).toEqual(["a", "b", "c"]);
    expect(tool.calls).toHaveLength(5);
    await afresh.answer(page(["a", "b"], "after-b"));
    await tool.last().answer(page(["c-after"], "after-c"));
    expect(read.answered()).toEqual(["a", "b", "c-after"]);
  });

  test("a change that comes between two pages of a read afresh is read after it, as many pages", async () => {
    const { channel, tool, read } = await paged();
    void read.readEarlier();
    await tool.last().answer(page(["c"], "after-c"));
    await channel.changed(change("task"));
    await tool.last().answer(page(["a", "b"], "after-b"));
    await channel.changed(change("task"));
    expect(tool.last().cursor).toBe("after-b");
    await tool.last().answer(page(["c-between"], "after-c"));
    expect(read.answered()).toEqual(["a", "b", "c-between"]);
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["new", "a"], "after-a"));
    expect(tool.last().cursor).toBe("after-a");
    await tool.last().answer(page(["b"], "after-b"));
    expect(tool.calls).toHaveLength(6);
    expect(read.answered()).toEqual(["new", "a", "b"]);
    expect(read.more()).toBe(true);
  });

  test("a read overtaken between two pages says nothing of its later page's failure", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    await tool.last().answer(page(["c"], "after-c"));
    void read.read();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    const secondPage = tool.last();
    void read.read();
    await secondPage.refuse("The list could not be read.");
    expect(read.answered()).toEqual(["a", "b", "c"]);
    expect(read.problem()).toBeNull();
    expect(read.failures()).toBe(0);
  });

  test("an earlier page asked while a read afresh is out reads afresh, and one page more", async () => {
    const { channel, tool, read } = await paged();
    await channel.changed(change("task"));
    void read.readEarlier();
    await tool.last(1).answer(page(["dropped"], null));
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    expect(tool.last().cursor).toBe("after-b");
    await tool.last().answer(page(["c"], null));
    expect(read.answered()).toEqual(["a2", "b2", "c"]);
    expect(read.more()).toBe(false);
  });

  test("an earlier page still out when a change comes is shown, then read afresh with the pages before it", async () => {
    const { channel, tool, read } = await paged();
    void read.readEarlier();
    await channel.changed(change("task"));
    expect(tool.calls).toHaveLength(2);
    await tool.last().answer(page(["c"], null));
    expect(read.answered()).toEqual(["a", "b", "c"]);
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    expect(tool.last().cursor).toBe("after-b");
    await tool.last().answer(page(["c2"], null));
    expect(read.answered()).toEqual(["a2", "b2", "c2"]);
    expect(tool.calls).toHaveLength(4);
    void read.read();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    await tool.last().answer(page(["c2"], null));
    expect(tool.calls).toHaveLength(6);
  });

  test("an earlier page still out when the view reads afresh is read with it", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    void read.read();
    await tool.last(1).answer(page(["dropped"], null));
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    expect(tool.last().cursor).toBe("after-b");
    await tool.last().answer(page(["c"], null));
    expect(read.answered()).toEqual(["a2", "b2", "c"]);
    expect(tool.calls).toHaveLength(4);
  });

  test("an earlier page asked again once a change came is shown, and the change read after it", async () => {
    const { channel, tool, read } = await paged();
    void read.readEarlier();
    await channel.changed(change("task"));
    const first = tool.last();
    // Asked again, as the Trash reads on until it finds an item: an earlier page holds no change.
    void read.readEarlier();
    await first.answer(page(["dropped"], null));
    await tool.last().answer(page(["c"], "after-c"));
    expect(read.answered()).toEqual(["a", "b", "c"]);
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    await tool.last().answer(page(["c2"], "after-c"));
    expect(read.answered()).toEqual(["a2", "b2", "c2"]);
  });

  test("an earlier page asked after a read afresh failed reads afresh, and one page more", async () => {
    const { channel, tool, read } = await paged();
    await channel.changed(change("task"));
    await tool.last().refuse("The list could not be read.");
    void read.readEarlier();
    expect(tool.last().cursor).toBeNull();
    await tool.last().answer(page(["a2", "b2"], "after-b"));
    await tool.last().answer(page(["c"], null));
    expect(read.answered()).toEqual(["a2", "b2", "c"]);
    expect(read.problem()).toBeNull();
  });

  test("once the network is back, reads afresh from the first page, whatever was shown offline", async () => {
    const channel = fakeLive();
    const tool = fakeTool<Page<string>>();
    const read = within(channel.live, () =>
      followedRead({ page: (cursor) => tool.call(cursor), offline: () => ["k1", "k2", "k3"] }),
    );
    await channel.ready();
    await tool.last().unreachable();
    void read.readEarlier();
    expect(tool.calls).toHaveLength(1);
    await channel.readAfresh();
    await tool.last().answer(page(["a"], "after-a"));
    expect(tool.calls).toHaveLength(2);
    expect(read.answered()).toEqual(["a"]);
    expect(read.more()).toBe(true);
  });

  test("pages listed, then offline, then the network back, reads afresh from the first page", async () => {
    const channel = fakeLive();
    const tool = fakeTool<Page<string>>();
    const read = within(channel.live, () =>
      followedRead({ page: (cursor) => tool.call(cursor), offline: () => ["k1", "k2", "k3"] }),
    );
    await channel.ready();
    await tool.last().answer(page(["a", "b"], "after-b"));
    void read.readEarlier();
    await tool.last().answer(page(["c"], "after-c"));
    await channel.readAfresh();
    await tool.last().unreachable();
    expect(read.answered()).toEqual(["k1", "k2", "k3"]);
    expect(read.more()).toBe(false);
    await channel.readAfresh();
    await tool.last().answer(page(["a"], "after-a"));
    expect(tool.calls).toHaveLength(4);
    expect(read.answered()).toEqual(["a"]);
  });

  test("an earlier page that never reached the tool says so, keeping the pages shown, offline or not", async () => {
    const channel = fakeLive();
    const tool = fakeTool<Page<string>>();
    const read = within(channel.live, () =>
      followedRead({ page: (cursor) => tool.call(cursor), offline: () => ["kept"] }),
    );
    await channel.ready();
    await tool.last().answer(page(["a", "b"], "after-b"));
    void read.readEarlier();
    await tool.last().unreachable();
    expect(read.answered()).toEqual(["a", "b"]);
    expect(read.more()).toBe(true);
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
  });

  test("an earlier page that never reached the tool is not read with a later read afresh", async () => {
    const { channel, tool, read } = await paged();
    void read.readEarlier();
    await tool.last().unreachable();
    expect(read.problem()).toBe("Praxis could not be reached: this needs the network.");
    await channel.changed(change("task"));
    await tool.last().answer(page(["a", "b"], "after-b"));
    expect(tool.calls).toHaveLength(3);
    expect(read.answered()).toEqual(["a", "b"]);
  });

  test("an earlier page that failed is not read with a later read afresh", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    await tool.last().refuse("The list could not be read.");
    void read.read();
    await tool.last().answer(page(["a", "b"], "after-b"));
    expect(tool.calls).toHaveLength(3);
    expect(read.answered()).toEqual(["a", "b"]);
  });

  test("says a page's failure, keeping what was shown", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    await tool.last().refuse("The list could not be read.");
    expect(read.problem()).toBe("The list could not be read.");
    expect(read.answered()).toEqual(["a", "b"]);
    expect(read.more()).toBe(true);
  });

  test("asked anew, shows nothing until its first page, and drops what was out", async () => {
    const { tool, read } = await paged();
    void read.readEarlier();
    await tool.last().answer(page(["c"], "after-c"));
    void read.readEarlier();
    const earlier = tool.last();
    void read.readAnew();
    expect(read.answered()).toBeNull();
    expect(read.more()).toBe(false);
    expect(tool.last().cursor).toBeNull();
    const anew = tool.last();
    await earlier.answer(page(["d"], null));
    expect(read.answered()).toBeNull();
    await anew.answer(page(["p"], "after-p"));
    // No earlier page is owed: the one still out asked of what the view asked before.
    expect(tool.calls).toHaveLength(4);
    expect(read.answered()).toEqual(["p"]);
    expect(read.more()).toBe(true);
  });

  test("asked anew, says what the read before met until its first page is shown", async () => {
    const { tool, read } = await paged();
    void read.read();
    await tool.last().refuse("The list could not be read.");
    void read.readAnew();
    expect(read.problem()).toBe("The list could not be read.");
    await tool.last().answer(page(["p"], null));
    expect(read.problem()).toBeNull();
  });

  test("asked anew keeping what is shown, shows it until its own first page, read alone", async () => {
    const tool = fakeTool<PageFrom<string, string, string>>();
    const channel = fakeLive();
    const read = within(channel.live, () =>
      followedRead<string, string, string>({ page: (cursor) => tool.call(cursor) }),
    );
    await channel.ready();
    await tool.last().answer({ items: ["a", "b"], next_cursor: "after-b", about: "before" });
    void read.readEarlier();
    const earlier = tool.last();
    void read.readAnew({ keepShown: true });
    expect(read.answered()).toEqual(["a", "b"]);
    expect(read.about()).toBe("before");
    expect(read.more()).toBe(true);
    const anew = tool.last();
    expect(anew.cursor).toBeNull();
    await earlier.answer({ items: ["c"], next_cursor: null });
    expect(read.answered()).toEqual(["a", "b"]);
    // A change meanwhile is read once that page is shown, of what is asked now.
    await channel.changed(change("task"));
    await anew.answer({ items: ["o"], next_cursor: "after-o", about: "after" });
    expect(read.answered()).toEqual(["o"]);
    expect(read.about()).toBe("after");
    await tool.last().answer({ items: ["p"], next_cursor: "after-p", about: "after" });
    expect(tool.calls).toHaveLength(4);
    expect(read.answered()).toEqual(["p"]);
    expect(read.about()).toBe("after");
  });

  test("a page read from two tools goes on from where each stopped, as the view's cursor says", async () => {
    type From = { first: string | null; second: string | null };
    const channel = fakeLive();
    const tool = fakeTool<PageFrom<string, From>, From>();
    const read = within(channel.live, () =>
      followedRead<string, From>({ page: (from) => tool.call(from) }),
    );
    await channel.ready();
    await tool
      .last()
      .answer({ items: ["a", "x"], next_cursor: { first: "after-a", second: null } });
    expect(read.earlierFrom()).toEqual({ first: "after-a", second: null });
    void read.readEarlier();
    expect(tool.last().cursor).toEqual({ first: "after-a", second: null });
    await tool.last().answer({ items: ["b"], next_cursor: null });
    expect(read.answered()).toEqual(["a", "x", "b"]);
    expect(read.earlierFrom()).toBeNull();
    expect(read.more()).toBe(false);
  });

  test("keeps what the first page of the read shown says of the whole list, an earlier page leaving it", async () => {
    const channel = fakeLive();
    const tool = fakeTool<PageFrom<string, string, string>>();
    const read = within(channel.live, () =>
      followedRead<string, string, string>({ page: (cursor) => tool.call(cursor) }),
    );
    await channel.ready();
    expect(read.about()).toBeNull();
    await tool.last().answer({ items: ["a"], next_cursor: "after-a", about: "words alone" });
    expect(read.about()).toBe("words alone");
    void read.readEarlier();
    await tool.last().answer({ items: ["b"], next_cursor: "after-b", about: "a later page's" });
    expect(read.about()).toBe("words alone");
    void read.read();
    const dropped = tool.last();
    void read.read();
    await tool.last().answer({ items: ["a"], next_cursor: "after-a", about: "meaning too" });
    await tool.last().answer({ items: ["b"], next_cursor: null, about: "a later page's" });
    await dropped.answer({ items: ["a"], next_cursor: null, about: "overtaken" });
    expect(read.answered()).toEqual(["a", "b"]);
    expect(read.about()).toBe("meaning too");
    await channel.changed(change("task"));
    await tool.last().answer({ items: ["a"], next_cursor: null });
    expect(read.answered()).toEqual(["a"]);
    expect(read.about()).toBeNull();
  });

  test("with no network, shows what the view gives to show offline, with nothing earlier", async () => {
    const channel = fakeLive();
    const tool = fakeTool<Page<string>>();
    const read = within(channel.live, () =>
      followedRead({ page: (cursor) => tool.call(cursor), offline: () => ["kept"] }),
    );
    await channel.ready();
    await tool.last().unreachable();
    expect(read.answered()).toEqual(["kept"]);
    expect(read.more()).toBe(false);
  });
});

/** A page of a list, and where the next is read from. */
function page(items: string[], next: string | null): Page<string> {
  return { items, next_cursor: next };
}

/** A paged view read through a tool the test holds, its first page "a" and "b", with more. */
async function paged() {
  const channel = fakeLive();
  const tool = fakeTool<Page<string>>();
  const read = within(channel.live, () => followedRead({ page: (cursor) => tool.call(cursor) }));
  await channel.ready();
  await tool.last().answer(page(["a", "b"], "after-b"));
  return { channel, tool, read };
}

/** A view read through a tool the test holds, its first read answered "first". */
async function shown() {
  const channel = fakeLive();
  const tool = fakeTool<string>();
  const read = within(channel.live, () => followedRead({ read: () => tool.call(null) }));
  await channel.ready();
  await tool.last().answer("first");
  return { channel, tool, read };
}
