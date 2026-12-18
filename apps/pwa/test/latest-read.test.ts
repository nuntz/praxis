import { describe, expect, test } from "bun:test";
import { type Current, latestRead, latestReadEach } from "../src/latest-read.ts";

// The last answer wins (CODING_STANDARDS.md, Reads and changes): each read is held until the test
// lets it land, so its answers land in the order the test chooses.

/** A read whose every send is held, recording what it was asked and what it showed. */
function heldReads<A extends unknown[]>() {
  const sent: {
    args: A;
    current: Current;
    land: () => Promise<void>;
    fail: (message?: string) => Promise<void>;
  }[] = [];
  const shown: A[] = [];
  const read = (current: Current, ...args: A) =>
    new Promise<void>((done, failed) => {
      sent.push({
        args,
        current,
        land: async () => {
          if (current()) shown.push(args);
          done();
          await settle();
        },
        fail: async (message = "Unreached") => {
          failed(new Error(message));
          await settle();
        },
      });
    });
  return { sent, shown, read };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** How a read waited on ended, "ended" or what it threw, its name put in `said` as it does. */
function howEnded(read: Promise<void>, said: string[], name: string) {
  return read.then(
    () => {
      said.push(name);
      return "ended";
    },
    (error: Error) => {
      said.push(name);
      return error.message;
    },
  );
}

describe("latestRead()", () => {
  test("drops a read a later read overtook, whichever lands first", async () => {
    const reads = heldReads<[string]>();
    const latest = latestRead(reads.read);
    void latest.read("first");
    void latest.read("second");
    expect(reads.sent[0]?.current()).toBe(false);
    await reads.sent[1]?.land();
    await reads.sent[0]?.land();
    expect(reads.shown).toEqual([["second"]]);
  });

  test("sends again, with the same arguments, a read a change overtook", async () => {
    const reads = heldReads<[string]>();
    const latest = latestRead(reads.read);
    void latest.read("page");
    latest.changed();
    expect(reads.sent[0]?.current()).toBe(false);
    await reads.sent[0]?.land();
    expect(reads.sent.map((each) => each.args)).toEqual([["page"], ["page"]]);
    await reads.sent[1]?.land();
    expect(reads.shown).toEqual([["page"]]);
  });

  test("sends nothing again for a change overtaking a read a later read overtook too", async () => {
    const reads = heldReads<[string]>();
    const latest = latestRead(reads.read);
    void latest.read("first");
    latest.changed();
    void latest.read("second");
    await reads.sent[0]?.land();
    await reads.sent[1]?.land();
    expect(reads.sent).toHaveLength(2);
    expect(reads.shown).toEqual([["second"]]);
  });

  test("a change with no read out sends nothing, and leaves the next read current", async () => {
    const reads = heldReads<[]>();
    const latest = latestRead(reads.read);
    latest.changed();
    expect(reads.sent).toHaveLength(0);
    void latest.read();
    await reads.sent[0]?.land();
    expect(reads.shown).toEqual([[]]);
  });
});

describe("latestReadEach()", () => {
  test("a read of one record drops an earlier read of it, and none of another's", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    void each("task-1");
    void each("task-2");
    void each("task-1");
    await reads.sent[2]?.land();
    await reads.sent[1]?.land();
    await reads.sent[0]?.land();
    expect(reads.shown).toEqual([["task-1"], ["task-2"]]);
  });

  test("a change to one record sends its read still out again, and leaves another's", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    void each("entry-1");
    void each("entry-2");
    each.changed("entry-1");
    each.changed("entry-3");
    expect(reads.sent[0]?.current()).toBe(false);
    expect(reads.sent[1]?.current()).toBe(true);
    await reads.sent[0]?.land();
    await reads.sent[1]?.land();
    expect(reads.sent.map((sent) => sent.args)).toEqual([["entry-1"], ["entry-2"], ["entry-1"]]);
    await reads.sent[2]?.land();
    expect(reads.shown).toEqual([["entry-2"], ["entry-1"]]);
  });

  test("a read waited on ends once the record is shown: overtaken, once the read that overtook it lands", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    let ended = false;
    void each("entry-1").then(() => {
      ended = true;
    });
    void each("entry-1");
    await reads.sent[0]?.land();
    expect(reads.shown).toEqual([]);
    expect(ended).toBe(false);
    await reads.sent[1]?.land();
    expect(reads.shown).toEqual([["entry-1"]]);
    expect(ended).toBe(true);
  });

  test("a read overtaken waits on the last read of the record, one sent while it waits too", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    let ended = false;
    void each("entry-1").then(() => {
      ended = true;
    });
    void each("entry-1");
    await reads.sent[0]?.land();
    void each("entry-1");
    await reads.sent[1]?.land();
    expect(reads.shown).toEqual([]);
    expect(ended).toBe(false);
    await reads.sent[2]?.land();
    expect(reads.shown).toEqual([["entry-1"]]);
    expect(ended).toBe(true);
  });

  test("a read overtaken ends as the read that overtook it does: failed, it throws to both callers", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    const said: string[] = [];
    const first = howEnded(each("entry-1"), said, "first");
    const second = howEnded(each("entry-1"), said, "second");
    await reads.sent[0]?.land();
    expect(said).toEqual([]);
    await reads.sent[1]?.fail();
    expect(reads.shown).toEqual([]);
    expect(await first).toBe("Unreached");
    expect(await second).toBe("Unreached");
  });

  test("a read overtaken that fails, and the read that overtook it too, throws the last one's error: the record went unshown", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    const said: string[] = [];
    const first = howEnded(each("entry-1"), said, "first");
    void each("entry-1").catch(() => undefined);
    await reads.sent[0]?.fail("First unreached");
    expect(said).toEqual([]);
    await reads.sent[1]?.fail("Last unreached");
    expect(await first).toBe("Last unreached");
  });

  test("a read overtaken that fails, as with Praxis unreached, still waits on the read that overtook it, and throws nothing", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    const said: string[] = [];
    const first = howEnded(each("entry-1"), said, "first");
    void each("entry-1");
    await reads.sent[0]?.fail();
    expect(said).toEqual([]);
    await reads.sent[1]?.land();
    expect(reads.shown).toEqual([["entry-1"]]);
    expect(await first).toBe("ended");
  });

  test("a read that fails, overtaken by none, throws to its caller", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    const said: string[] = [];
    const first = howEnded(each("entry-1"), said, "first");
    await reads.sent[0]?.fail();
    expect(said).toEqual(["first"]);
    expect(await first).toBe("Unreached");
  });

  test("forgets a record once no read of it is out", async () => {
    const reads = heldReads<[string]>();
    const each = latestReadEach(reads.read);
    void each("task-1");
    await reads.sent[0]?.land();
    void each("task-1");
    expect(reads.sent[0]?.current()).toBe(true);
    await reads.sent[1]?.land();
    expect(reads.shown).toEqual([["task-1"], ["task-1"]]);
  });
});
