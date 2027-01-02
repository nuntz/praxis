import { describe, expect, test } from "bun:test";
import {
  AWAITING_NOTHING,
  type Focus,
  type Happened,
  type Move,
  whereFocusGoes,
} from "../src/focus-keeper.ts";
import type { KeyedRow } from "../src/open-key.ts";

// Where the focus goes in Attention's list as a read, a page shut, an undo or a finish changes it
// (section 8.3), and whether the list scrolls. Each case is one a journey checks or a bug its fix
// named: the browser journeys stay the check on timing, and this on every case of the decision.

/** A row of a Task's or a Project's, listed in its own place, or where a place lists it twice. */
const rowsOf =
  (kind: "task" | "project") =>
  (id: string, listed?: string): KeyedRow => {
    const own = `${kind}-${id}`;
    return { key: listed === undefined ? own : `${listed}-${own}`, record: own };
  };
const task = rowsOf("task");
const project = rowsOf("project");

/** The errands of a Loose section, in order. */
const first = task("errand-1");
const second = task("errand-2");
const third = task("errand-3");
const errands = [first, second, third];

/** The focus on the part of a row it is found by. */
const onRow = (row: KeyedRow): Focus => ({ on: "row", key: row.key });
const lost: Focus = { on: "nothing" };

/**
 * What the person meets as one thing after another happens: each move, or null for none. The weeks
 * ahead are not shown unless `ahead` says so, for every step or for one.
 */
function attention(ahead: { aheadShown?: boolean } = {}) {
  let awaiting = AWAITING_NOTHING;
  return (
    happened: Happened,
    now: { rows: KeyedRow[]; focus: Focus; wayBack?: boolean; aheadShown?: boolean },
  ) => {
    const decided = whereFocusGoes(awaiting, happened, {
      wayBack: false,
      aheadShown: false,
      ...ahead,
      ...now,
    });
    awaiting = decided.awaiting;
    return decided.move;
  };
}

/** The weeks ahead shown under Due, their read one the list is drawn from. */
const AHEAD_SHOWN = { aheadShown: true };

/** Attention's own read drawn over `before`, the focus `was` there, its row `stillDrawn` or not. */
function read(before: KeyedRow[], was: Focus, stillDrawn = false): Happened {
  return { kind: "read", by: "attention", before, was, stillDrawn };
}

/** The weeks ahead's read, drawn as `read()` has Attention's. */
function aheadRead(before: KeyedRow[], was: Focus): Happened {
  return { kind: "read", by: "weeks ahead", before, was, stillDrawn: false };
}

const kept = (row: KeyedRow, put = true): Move => ({
  to: { row: row.key },
  scroll: "keep",
  ...(put ? { put: true } : {}),
});

describe("a read takes away the row the focus is on", () => {
  test("the focus goes to the row now in its place, and the list keeps the scroll", () => {
    const happen = attention();
    expect(happen(read(errands, onRow(second)), { rows: [first, third], focus: lost })).toEqual(
      kept(third),
    );
  });

  test("from the round control of a row, as from the row itself", () => {
    const happen = attention();
    const control: Focus = { on: "control", key: second.key };
    expect(happen(read(errands, control), { rows: [first, third], focus: lost })).toEqual(
      kept(third),
    );
  });

  test("its record's row in another section takes it, as a Project gone from Due to Projects", () => {
    const due = project("garden", "due");
    const projects = project("garden");
    const happen = attention();
    expect(
      happen(read([due, first, second], onRow(due)), {
        rows: [first, second, projects],
        focus: lost,
      }),
    ).toEqual(kept(projects));
  });

  test("the row drawn afresh takes it back, under the same key", () => {
    const happen = attention();
    expect(happen(read(errands, onRow(second)), { rows: errands, focus: lost })).toEqual(
      kept(second),
    );
  });

  test("the last row gone, the row before it takes it", () => {
    const happen = attention();
    expect(happen(read(errands, onRow(third)), { rows: [first, second], focus: lost })).toEqual(
      kept(second),
    );
  });

  test("no row left, Attention's heading takes it, so a screen reader stays in Attention", () => {
    const happen = attention();
    expect(happen(read([first], onRow(first)), { rows: [], focus: lost })).toEqual({
      to: "heading",
      scroll: "keep",
      put: true,
    });
  });

  test("by the weeks ahead's read, as by Attention's", () => {
    const happen = attention(AHEAD_SHOWN);
    expect(
      happen(aheadRead(errands, onRow(second)), { rows: [first, third], focus: lost }),
    ).toEqual(kept(third));
  });

  test("taken from the list, where an undo put it, it is handed on as from nothing", () => {
    const happen = attention();
    expect(
      happen(read(errands, onRow(second)), { rows: [first, third], focus: { on: "list" } }),
    ).toEqual(kept(third));
  });
});

describe("a read leaves the focus where it is", () => {
  test("on a row the read still draws", () => {
    const happen = attention();
    expect(happen(read(errands, onRow(second)), { rows: errands, focus: onRow(second) })).toBe(
      null,
    );
  });

  test("on nothing, where the row is still drawn and its control took the focus with it", () => {
    // A checkbox disabled with the focus on it leaves the focus on nothing, its row still there.
    const happen = attention();
    expect(happen(read(errands, onRow(second)), { rows: [first, third], focus: lost })).toEqual(
      kept(third),
    );
    expect(happen(read(errands, onRow(third), true), { rows: errands, focus: lost })).toBe(null);
  });

  test("where the person moved it meanwhile", () => {
    const happen = attention();
    const meanwhile: Focus = { on: "elsewhere" };
    expect(happen(read(errands, onRow(second)), { rows: [first, third], focus: meanwhile })).toBe(
      null,
    );
  });

  test("on the line, or anywhere not a row, a read takes nothing from", () => {
    const happen = attention();
    expect(happen(read(errands, { on: "line" }), { rows: [first], focus: { on: "line" } })).toBe(
      null,
    );
    expect(happen(read(errands, lost), { rows: [first], focus: lost })).toBe(null);
  });
});

/** The said line's way back has the focus, or the line where it has none, the list kept still. */
const toLine: Move = { to: "line", scroll: "keep" };

/** A Task finished from its row, the focus on the control pressed or not. */
const finished = (onControl: boolean): Happened => ({ kind: "finished", onControl });

describe("a Task finished from its row", () => {
  test("gives the focus to the line's Reopen, or to the line, from the round control pressed", () => {
    const happen = attention();
    const control: Focus = { on: "control", key: second.key };
    expect(happen(finished(true), { rows: errands, focus: control })).toEqual(toLine);
  });

  test("gives it to the line where the control left with it", () => {
    const happen = attention();
    expect(happen(finished(false), { rows: errands, focus: lost })).toEqual(toLine);
  });

  test("leaves it where the person moved it before the line was said", () => {
    const happen = attention();
    expect(happen(finished(false), { rows: errands, focus: onRow(third) })).toBe(null);
    expect(happen(finished(false), { rows: errands, focus: { on: "elsewhere" } })).toBe(null);
  });
});

describe("a focus the keeper put somewhere", () => {
  test("counts as lost, so a finish meanwhile takes it to the line", () => {
    const happen = attention();
    const handed = happen(read(errands, onRow(second)), { rows: [first, third], focus: lost });
    expect(handed).toEqual(kept(third));
    const there: Focus = { on: "row", key: third.key, put: true };
    expect(happen(finished(false), { rows: [first], focus: there })).toEqual(toLine);
  });

  test("on the heading, counts as lost too", () => {
    const happen = attention();
    const heading: Focus = { on: "elsewhere", put: true };
    expect(happen(finished(false), { rows: [], focus: heading })).toEqual(toLine);
  });

  test("is the person's own once it has left and come back", () => {
    const happen = attention();
    happen(read(errands, onRow(second)), { rows: [first, third], focus: lost });
    expect(happen(finished(false), { rows: [first], focus: onRow(third) })).toBe(null);
  });
});

const opened = (from: KeyedRow): Happened => ({ kind: "opened", from });
/** Shut by the person going back, or with the focus the page's to hand on. */
const shut: Happened = { kind: "shut", handsOn: true };
/** Closed as its record went elsewhere, or a change made from it came in, the focus not its own. */
const shutUnder: Happened = { kind: "shut", handsOn: false };
const onPage: Focus = { on: "elsewhere" };
/** The person leaves what has the focus for nothing, as Tab past the last of the page does. */
const left: Happened = { kind: "left" };

describe("a page shut, its row still there", () => {
  test("gives the row the focus with the list kept still, until the change made on it is read", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(second, false));
  });

  test("scrolls the row to its nearest edge once the change is read, as it may have moved", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage });
    const moved = [first, third, second];
    expect(happen(read(errands, onRow(second)), { rows: moved, focus: onRow(second) })).toEqual({
      to: { row: second.key },
      scroll: "nearest",
    });
  });

  test("follows its record to another section once read, as a Project from Due to Projects", () => {
    const due = project("garden", "due");
    const projects = project("garden");
    const happen = attention();
    happen(opened(due), { rows: [due, first], focus: onRow(due) });
    happen(shut, { rows: [due, first], focus: onPage });
    expect(
      happen(read([due, first], onRow(due)), { rows: [first, projects], focus: lost }),
    ).toEqual({ to: { row: projects.key }, scroll: "nearest" });
  });

  test("scrolls nothing once the person has moved the focus on", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(second, false));
    expect(happen(read(errands, onRow(first)), { rows: errands, focus: onRow(first) })).toBe(null);
  });

  test("scrolls nothing once a second read is drawn", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(second, false));
    expect(happen(read(errands, onRow(second)), { rows: errands, focus: onRow(second) })).toEqual({
      to: { row: second.key },
      scroll: "nearest",
    });
    expect(happen(read(errands, onRow(second)), { rows: errands, focus: onRow(second) })).toBe(
      null,
    );
  });

  test("whose change then takes the row away gives the focus to the line's way back", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage, wayBack: true });
    expect(
      happen(read(errands, onRow(second)), { rows: [first, third], focus: lost, wayBack: true }),
    ).toEqual(toLine);
  });

  test("waits for Attention's own read: the weeks ahead's, drawn first, scrolls nothing", () => {
    const happen = attention(AHEAD_SHOWN);
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(second, false));
    expect(happen(aheadRead(errands, onRow(second)), { rows: errands, focus: onRow(second) })).toBe(
      null,
    );
    const moved = [first, third, second];
    expect(happen(read(errands, onRow(second)), { rows: moved, focus: onRow(second) })).toEqual({
      to: { row: second.key },
      scroll: "nearest",
    });
  });

  test("leaves to the hand-over a row the person moved to, which the read takes away", () => {
    const happen = attention();
    happen(opened(third), { rows: errands, focus: onRow(third) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(third, false));
    expect(happen(read(errands, onRow(first)), { rows: [second, third], focus: lost })).toEqual(
      kept(second),
    );
  });

  test("whose change takes the row away, the line offering nothing, hands it on as a read does", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage });
    expect(happen(read(errands, onRow(second)), { rows: [first, third], focus: lost })).toEqual(
      kept(third),
    );
  });
});

describe("a page shut, its row gone", () => {
  test("gives the focus to the line's way back, the list kept still", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: [first, third], focus: onPage, wayBack: true })).toEqual(toLine);
  });

  test("gives it to the list where the line offers nothing, the list kept still", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    const onList: Focus = { on: "list" };
    expect(happen(shut, { rows: [first, third], focus: onPage })).toEqual(toList);
    // Its read, once drawn, leaves the focus there and the list where it was.
    expect(happen(read([first, third], onList), { rows: [first, third], focus: onList })).toEqual(
      toList,
    );
  });
});

describe("a page shut that did not hold the focus", () => {
  // In the Journal's composer, and on nothing after a press in the Journal.
  for (const [where, focus] of [
    ["elsewhere", { on: "elsewhere" }],
    ["on nothing", lost],
  ] as [string, Focus][]) {
    test(`leaves it ${where}, its row gone or still there, the line offering a way back or not`, () => {
      for (const rows of [errands, [first, third]]) {
        for (const wayBack of [true, false]) {
          const happen = attention();
          happen(opened(second), { rows: errands, focus: onRow(second) });
          expect(happen(shutUnder, { rows, focus, wayBack })).toBe(null);
        }
      }
    });

    test(`leaves it ${where} as each view's read since is drawn, in either order, and scrolls nothing`, () => {
      const inOrder = [read(errands, focus), aheadRead(errands, focus)];
      for (const reads of [inOrder, inOrder.toReversed()]) {
        for (const rows of [errands, [first, third]]) {
          const happen = attention(AHEAD_SHOWN);
          happen(opened(second), { rows: errands, focus: onRow(second) });
          happen(shutUnder, { rows: errands, focus, wayBack: true });
          for (const drawn of reads) {
            expect(happen(drawn, { rows, focus, wayBack: true })).toBe(null);
          }
        }
      }
    });

    test(`leaves it ${where} as either view's read since fails`, () => {
      for (const by of ["attention", "weeks ahead"] as const) {
        const happen = attention(AHEAD_SHOWN);
        happen(opened(second), { rows: errands, focus: onRow(second) });
        happen(shutUnder, { rows: errands, focus, wayBack: true });
        expect(happen({ kind: "failed", by }, { rows: errands, focus, wayBack: true })).toBe(null);
      }
    });
  }

  test("forgets its row: a page opened after goes back to its own", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shutUnder, { rows: errands, focus: onPage });
    happen(opened(third), { rows: errands, focus: onRow(third) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(third, false));
  });
});

describe("a page shut from a row of the weeks ahead, whose change takes that row away", () => {
  const garden = project("garden", "ahead");
  const shed = project("shed", "ahead");
  const before = [first, garden, shed];
  const after = [first, shed];
  const shown = { aheadShown: true, wayBack: true };

  test("gives the focus to the line's way back in one move, their read drawn first", () => {
    const happen = attention();
    happen(opened(garden), { rows: before, focus: onRow(garden), ...shown });
    expect(happen(shut, { rows: before, focus: onPage, ...shown })).toEqual(kept(garden, false));
    // Attention's read, still to come, may draw its record's row: the focus waits for it.
    expect(happen(aheadRead(before, onRow(garden)), { rows: after, focus: lost, ...shown })).toBe(
      null,
    );
    expect(happen(read(after, lost), { rows: after, focus: lost, ...shown })).toEqual(toLine);
    const onLine: Focus = { on: "line" };
    expect(happen(read(after, onLine), { rows: after, focus: onLine, ...shown })).toBe(null);
  });

  test("held on nothing for Attention's read, gives the line's way back the focus once that read fails", () => {
    const happen = attention();
    happen(opened(garden), { rows: before, focus: onRow(garden), ...shown });
    happen(shut, { rows: before, focus: onPage, ...shown });
    happen(aheadRead(before, onRow(garden)), { rows: after, focus: lost, ...shown });
    expect(
      happen({ kind: "failed", by: "attention" }, { rows: after, focus: lost, ...shown }),
    ).toEqual(toLine);
  });

  test("gives the focus to the line's way back in one move, Attention's read drawn first", () => {
    const happen = attention();
    happen(opened(garden), { rows: before, focus: onRow(garden), ...shown });
    expect(happen(shut, { rows: before, focus: onPage, ...shown })).toEqual(kept(garden, false));
    expect(
      happen(read(before, onRow(garden), true), { rows: before, focus: onRow(garden), ...shown }),
    ).toBe(null);
    expect(
      happen(aheadRead(before, onRow(garden)), { rows: after, focus: lost, ...shown }),
    ).toEqual(toLine);
  });

  test("the line offering nothing, hands it on in one move, as from a row of Attention's", () => {
    const happen = attention();
    const nothingBack = { ...shown, wayBack: false };
    happen(opened(garden), { rows: before, focus: onRow(garden), ...nothingBack });
    happen(shut, { rows: before, focus: onPage, ...nothingBack });
    expect(
      happen(read(before, onRow(garden), true), {
        rows: before,
        focus: onRow(garden),
        ...nothingBack,
      }),
    ).toBe(null);
    expect(
      happen(aheadRead(before, onRow(garden)), { rows: after, focus: lost, ...nothingBack }),
    ).toEqual(kept(shed));
  });

  test("waits on Attention's read instead once the weeks ahead are no longer shown", () => {
    const happen = attention();
    happen(opened(garden), { rows: before, focus: onRow(garden), ...shown });
    happen(shut, { rows: before, focus: onPage, ...shown });
    const hidden = { aheadShown: false, wayBack: true };
    expect(happen(read([first], lost), { rows: [first], focus: lost, ...hidden })).toEqual(toLine);
  });
});

describe("a page shut from a row of the weeks ahead, whose change moves its record into Attention", () => {
  // A Project's Due Date set to today from its page: Due lists it, and the weeks ahead no longer.
  // Attention's Projects section lists it before and after.
  const ahead = project("garden", "ahead");
  const due = project("garden", "due");
  const projects = project("garden");
  const before = [ahead, first, projects];
  const shown = { aheadShown: true, wayBack: true };
  const inDue: Move = { to: { row: due.key }, scroll: "nearest" };

  function shutFrom() {
    const happen = attention();
    happen(opened(ahead), { rows: before, focus: onRow(ahead), ...shown });
    expect(happen(shut, { rows: before, focus: onPage, ...shown })).toEqual(kept(ahead, false));
    return happen;
  }

  test("gives the focus to its row in Due, scrolled to, their read drawn first", () => {
    const happen = shutFrom();
    // Attention's read is still to come, and may draw it: nothing moves yet.
    const between = [first, projects];
    expect(happen(aheadRead(before, onRow(ahead)), { rows: between, focus: lost, ...shown })).toBe(
      null,
    );
    expect(
      happen(read(between, lost), { rows: [due, first, projects], focus: lost, ...shown }),
    ).toEqual(inDue);
  });

  test("gives the focus to its row in Due, scrolled to, Attention's read drawn first", () => {
    const happen = shutFrom();
    // Their row is still drawn by a read from before the change: nothing moves yet.
    const between = [due, ahead, first, projects];
    expect(
      happen(read(before, onRow(ahead), true), { rows: between, focus: onRow(ahead), ...shown }),
    ).toBe(null);
    expect(
      happen(aheadRead(between, onRow(ahead)), {
        rows: [due, first, projects],
        focus: lost,
        ...shown,
      }),
    ).toEqual(inDue);
  });
});

describe("a page shut from a row of the weeks ahead, which changed nothing", () => {
  const garden = project("garden", "ahead");
  const rows = [first, garden];
  const shown = { aheadShown: true };

  test("stops waiting once each view has read since, in either order: a later read scrolls nothing", () => {
    for (const [earlier, later] of [
      [read, aheadRead],
      [aheadRead, read],
    ] as const) {
      const happen = attention();
      happen(opened(garden), { rows, focus: onRow(garden), ...shown });
      happen(shut, { rows, focus: onPage, ...shown });
      const still = { rows, focus: onRow(garden), ...shown };
      const moves = [
        happen(earlier(rows, onRow(garden)), still),
        happen(later(rows, onRow(garden)), still),
      ];
      expect(moves).toContainEqual({ to: { row: garden.key }, scroll: "nearest" });
      expect(happen(aheadRead(rows, onRow(garden)), still)).toBe(null);
      expect(happen(read(rows, onRow(garden)), still)).toBe(null);
    }
  });
});

describe("a page shut stops waiting for its read", () => {
  test("once the read failed: a later one, minutes on, scrolls nothing", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(second, false));
    happen({ kind: "failed", by: "attention" }, { rows: errands, focus: onRow(second) });
    const moved = [first, third, second];
    expect(happen(read(errands, onRow(second)), { rows: moved, focus: onRow(second) })).toBe(null);
  });

  test("once the read of the view listing its row failed, the weeks ahead's", () => {
    const garden = project("garden", "ahead");
    const happen = attention(AHEAD_SHOWN);
    happen(opened(garden), { rows: [first, garden], focus: onRow(garden) });
    happen(shut, { rows: [first, garden], focus: onPage });
    happen({ kind: "failed", by: "weeks ahead" }, { rows: [first, garden], focus: onRow(garden) });
    const moved = [garden, first];
    expect(
      happen(aheadRead([first, garden], onRow(garden)), { rows: moved, focus: onRow(garden) }),
    ).toBe(null);
  });

  test("not once the other view's read failed: the weeks ahead's leaves a wait on Attention's", () => {
    const happen = attention(AHEAD_SHOWN);
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage });
    happen({ kind: "failed", by: "weeks ahead" }, { rows: errands, focus: onRow(second) });
    const moved = [first, third, second];
    expect(happen(read(errands, onRow(second)), { rows: moved, focus: onRow(second) })).toEqual({
      to: { row: second.key },
      scroll: "nearest",
    });
  });

  test("once the person has left its row for nothing: the read takes them back to no row", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(second, false));
    expect(happen(left, { rows: errands, focus: lost })).toBe(null);
    expect(happen(read(errands, lost), { rows: errands, focus: lost })).toBe(null);
  });

  test("once the person has left the line or the list, which had the place of its row gone", () => {
    for (const wayBack of [true, false]) {
      const happen = attention();
      const now = { rows: [first, third], wayBack };
      happen(opened(second), { rows: errands, focus: onRow(second) });
      expect(happen(shut, { ...now, focus: onPage })?.to).toBe(wayBack ? "line" : "list");
      expect(happen(left, { ...now, focus: lost })).toBe(null);
      expect(happen(read([first, third], lost), { ...now, focus: lost })).toBe(null);
    }
  });

  test("once the person has left its row for nothing: a read that failed moves nothing either", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage });
    happen(left, { rows: errands, focus: lost });
    expect(happen({ kind: "failed", by: "attention" }, { rows: errands, focus: lost })).toBe(null);
  });

  test("not once the person is back on its row before the read: it is scrolled to where that has it", () => {
    const happen = attention();
    happen(opened(third), { rows: errands, focus: onRow(third) });
    happen(shut, { rows: errands, focus: onPage });
    happen(left, { rows: errands, focus: lost });
    // Drawn afresh in another place, the row's own element went with the focus.
    const moved = [third, first, second];
    expect(happen(read(errands, onRow(third)), { rows: moved, focus: lost })).toEqual({
      to: { row: third.key },
      scroll: "nearest",
    });
  });

  test("not once the person is back on its row and a read takes it away: the last read owed gives the line's way back the focus", () => {
    const garden = project("garden", "ahead");
    const happen = attention({ aheadShown: true });
    const before = { rows: [first, garden], wayBack: true };
    happen(opened(garden), { ...before, focus: onRow(garden) });
    happen(shut, { ...before, focus: onPage });
    happen(left, { ...before, focus: lost });
    const after = { rows: [first], wayBack: true, focus: lost };
    expect(happen(aheadRead([first, garden], onRow(garden)), after)).toBe(null);
    expect(happen(read([first], lost), after)).toEqual(toLine);
  });

  test("not as a page still open is left for nothing: shut, the focus goes back to its row", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    expect(happen(left, { rows: errands, focus: lost })).toBe(null);
    expect(happen(shut, { rows: errands, focus: lost })).toEqual(kept(second, false));
  });

  test("as one an undo's change was made after, which gives the focus where its own read says", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage });
    happen({ kind: "undoing" }, { rows: errands, focus: { on: "line" } });
    expect(happen(read(errands, lost), { rows: errands, focus: lost })).toBe(null);
  });

  test("not a page opened while the undo was out: shut, the focus goes back to its row", () => {
    const happen = attention();
    happen(opened(third), { rows: errands, focus: onRow(third) });
    happen({ kind: "undoing" }, { rows: errands, focus: onPage });
    expect(happen(undone(second), { rows: errands, focus: onPage })).toBe(null);
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(third, false));
  });

  test("as one another page was opened over meanwhile, its own row then waited for", () => {
    const happen = attention();
    happen(opened(second), { rows: errands, focus: onRow(second) });
    happen(shut, { rows: errands, focus: onPage });
    happen(opened(third), { rows: errands, focus: onRow(third) });
    expect(happen(read(errands, onPage), { rows: errands, focus: onPage })).toBe(null);
    expect(happen(shut, { rows: errands, focus: onPage })).toEqual(kept(third, false));
  });
});

/** An undo whose own read is done, returning to `row`. */
const undone = (row: KeyedRow | null): Happened => ({
  kind: "undone",
  returnsTo: row?.key ?? null,
});
const toList: Move = { to: "list", scroll: "keep" };

describe("an undo", () => {
  test("whose row its read drew gives it the focus, scrolled to", () => {
    const happen = attention();
    happen({ kind: "undoing" }, { rows: [first, third], focus: { on: "line" } });
    expect(happen(undone(second), { rows: errands, focus: lost })).toEqual({
      to: { row: second.key },
      scroll: "to it",
    });
  });

  test("whose row its read did not draw gives the list the focus, kept still, until a read draws it", () => {
    const happen = attention();
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(
      happen(read([first, third], { on: "list" }), { rows: errands, focus: { on: "list" } }),
    ).toEqual({ to: { row: second.key }, scroll: "to it" });
  });

  test("stops waiting once a read does not draw its row, as a Task in a Project", () => {
    const happen = attention();
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    happen(read([first, third], { on: "list" }), { rows: [first, third], focus: { on: "list" } });
    expect(
      happen(read([first, third], { on: "list" }), { rows: errands, focus: { on: "list" } }),
    ).toBe(null);
  });

  test("waits on no row once the person has moved the focus", () => {
    const happen = attention();
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(happen(read([first, third], onRow(first)), { rows: errands, focus: onRow(first) })).toBe(
      null,
    );
  });

  test("waits on no row once the person has left the list for nothing", () => {
    const happen = attention();
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(happen(left, { rows: [first, third], focus: lost })).toBe(null);
    expect(happen(read([first, third], lost), { rows: errands, focus: lost })).toBe(null);
  });

  test("keeps its count of the reads since where the person leaves the focus on nothing meanwhile", () => {
    const happen = attention(AHEAD_SHOWN);
    const without = [first, third];
    const onList: Focus = { on: "list" };
    happen({ kind: "undoing" }, { rows: without, focus: { on: "line" } });
    happen(aheadRead(without, { on: "line" }), { rows: without, focus: { on: "line" } });
    expect(happen(left, { rows: without, focus: lost })).toBe(null);
    expect(happen(undone(second), { rows: without, focus: lost })).toEqual(toList);
    // The weeks ahead have read since the undo, so Attention's read is the last one waited for.
    expect(happen(read(without, onList), { rows: without, focus: onList })).toBe(null);
    expect(happen(read(without, onList), { rows: errands, focus: onList })).toBe(null);
  });

  test("waits for Attention's own read: the weeks ahead's, not drawing its row, ends nothing", () => {
    const happen = attention(AHEAD_SHOWN);
    const onList: Focus = { on: "list" };
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(happen(aheadRead([first, third], onList), { rows: [first, third], focus: onList })).toBe(
      null,
    );
    expect(happen(read([first, third], onList), { rows: errands, focus: onList })).toEqual({
      to: { row: second.key },
      scroll: "to it",
    });
  });

  test("keeps waiting through a read that failed, or another undo refused", () => {
    const happen = attention();
    const onList: Focus = { on: "list" };
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(
      happen({ kind: "failed", by: "attention" }, { rows: [first, third], focus: onList }),
    ).toBe(null);
    expect(happen(read([first, third], onList), { rows: errands, focus: onList })).toEqual({
      to: { row: second.key },
      scroll: "to it",
    });
  });

  test("leaves to the hand-over a row the person moved to, which the read takes away", () => {
    const happen = attention();
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(
      happen(read([first, third], onRow(first)), { rows: [second, third], focus: lost }),
    ).toEqual(kept(third));
  });

  test("of a Task in the weeks ahead gives its row there the focus, as its record's row", () => {
    const later = task("errand-4", "ahead-defer_date");
    const happen = attention();
    expect(happen(undone(task("errand-4")), { rows: [first, later], focus: lost })).toEqual({
      to: { row: later.key },
      scroll: "to it",
    });
  });

  test("of a Task in the weeks ahead, drawn by a later read, gives its row there the focus", () => {
    const later = task("errand-4", "ahead-defer_date");
    const onList: Focus = { on: "list" };
    const happen = attention();
    expect(happen(undone(task("errand-4")), { rows: [first], focus: lost })).toEqual(toList);
    expect(happen(read([first], onList), { rows: [first, later], focus: onList })).toEqual({
      to: { row: later.key },
      scroll: "to it",
    });
  });

  test("of a Task finished in the weeks ahead waits for their read too, Attention's drawn first", () => {
    const later = task("errand-4", "ahead-defer_date");
    const onList: Focus = { on: "list" };
    const shown = { aheadShown: true };
    const happen = attention();
    expect(happen(undone(task("errand-4")), { rows: [first], focus: lost, ...shown })).toEqual(
      toList,
    );
    expect(happen(read([first], onList), { rows: [first], focus: onList, ...shown })).toBe(null);
    expect(
      happen(aheadRead([first], onList), { rows: [first, later], focus: onList, ...shown }),
    ).toEqual({ to: { row: later.key }, scroll: "to it" });
  });

  test("of a Task finished in the weeks ahead takes their read drawn first, Attention's then moving nothing", () => {
    const later = task("errand-4", "ahead-defer_date");
    const onList: Focus = { on: "list" };
    const shown = { aheadShown: true };
    const happen = attention();
    expect(happen(undone(task("errand-4")), { rows: [first], focus: lost, ...shown })).toEqual(
      toList,
    );
    expect(
      happen(aheadRead([first], onList), { rows: [first, later], focus: onList, ...shown }),
    ).toEqual({ to: { row: later.key }, scroll: "to it" });
    expect(
      happen(read([first, later], onRow(later)), {
        rows: [first, later],
        focus: onRow(later),
        ...shown,
      }),
    ).toBe(null);
  });

  test("stops waiting once each view shown has read without drawing its row, in either order", () => {
    const onList: Focus = { on: "list" };
    const notDrawn = { rows: [first, third], focus: onList };
    for (const [earlier, later] of [
      [aheadRead, read],
      [read, aheadRead],
    ] as const) {
      const happen = attention(AHEAD_SHOWN);
      expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
      expect(happen(earlier([first, third], onList), notDrawn)).toBe(null);
      expect(happen(later([first, third], onList), notDrawn)).toBe(null);
      expect(happen(read([first, third], onList), { rows: errands, focus: onList })).toBe(null);
    }
  });

  // Each view reads again after the undo's change, and either read can land before `undone`.
  test.each([
    ["weeks ahead", "attention", "undone"],
    ["attention", "weeks ahead", "undone"],
    ["weeks ahead", "undone", "attention"],
    ["attention", "undone", "weeks ahead"],
  ] as const)("counts the reads since its change was made: %s, %s, %s", (...order) => {
    const onList: Focus = { on: "list" };
    const notDrawn = { rows: [first, third], focus: onList };
    const happen = attention(AHEAD_SHOWN);
    happen({ kind: "undoing" }, { rows: [first, third], focus: { on: "line" } });
    for (const step of order) {
      if (step === "undone") {
        expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
      } else {
        const by = step === "attention" ? read : aheadRead;
        expect(happen(by([first, third], onList), notDrawn)).toBe(null);
      }
    }
    // Each view shown has read since without drawing it: a later read, as of another change, moves
    // nothing.
    expect(happen(read([first, third], onList), { rows: errands, focus: onList })).toBe(null);
    expect(happen(aheadRead([first, third], onList), { rows: errands, focus: onList })).toBe(null);
  });

  test("whose row a read drew before its own read was done gives it the focus, scrolled to", () => {
    const later = task("errand-4", "ahead-defer_date");
    const happen = attention(AHEAD_SHOWN);
    happen({ kind: "undoing" }, { rows: [first], focus: { on: "line" } });
    happen(aheadRead([first], lost), { rows: [first, later], focus: lost });
    happen(read([first, later], lost), { rows: [first, later], focus: lost });
    expect(happen(undone(task("errand-4")), { rows: [first, later], focus: lost })).toEqual({
      to: { row: later.key },
      scroll: "to it",
    });
  });

  test("stops waiting on the weeks ahead's read once they are no longer shown", () => {
    const onList: Focus = { on: "list" };
    const hidden = { aheadShown: false };
    const happen = attention(AHEAD_SHOWN);
    expect(happen(undone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    happen(read([first, third], onList), { rows: [first, third], focus: onList });
    happen(read([first, third], onList), { rows: [first, third], focus: onList, ...hidden });
    expect(happen(read([first, third], onList), { rows: errands, focus: onList, ...hidden })).toBe(
      null,
    );
  });

  test("returning to no row gives the list the focus, kept still", () => {
    const happen = attention();
    expect(happen(undone(null), { rows: errands, focus: lost })).toEqual(toList);
  });

  test("leaves the focus where the person moved it meanwhile", () => {
    const happen = attention();
    expect(happen(undone(second), { rows: errands, focus: onRow(first) })).toBe(null);
  });

  test("refused, gives the new line the focus the pressed button left with", () => {
    const happen = attention();
    expect(happen({ kind: "refused" }, { rows: errands, focus: lost })).toEqual(toLine);
    expect(happen({ kind: "refused" }, { rows: errands, focus: { on: "line" } })).toBe(null);
    expect(happen({ kind: "refused" }, { rows: errands, focus: { on: "list" } })).toBe(null);
  });
});

describe("a late refusal gone from the line, its Try again with the focus", () => {
  const gone = (row: KeyedRow): Happened => ({ kind: "refusal gone", record: row.record });

  test("its record's row takes it, kept still, and is scrolled to once the change is read", () => {
    const happen = attention();
    expect(happen(gone(second), { rows: errands, focus: lost })).toEqual(kept(second, false));
    expect(
      happen(read(errands, onRow(second), true), { rows: errands, focus: onRow(second) }),
    ).toEqual({ to: { row: second.key }, scroll: "nearest" });
  });

  test("its record's row listed elsewhere takes it", () => {
    const due = project("garden", "due");
    const happen = attention();
    expect(happen(gone(project("garden")), { rows: [first, due], focus: lost })).toEqual(
      kept(due, false),
    );
  });

  test("the change read takes that row away, and the line's way back takes it, as a Drop's Reopen", () => {
    const happen = attention();
    happen(gone(second), { rows: errands, focus: lost, wayBack: true });
    expect(
      happen(read(errands, onRow(second)), { rows: [first, third], focus: lost, wayBack: true }),
    ).toEqual(toLine);
  });

  test("the change read brings its row back, which takes it from the list", () => {
    const happen = attention();
    expect(happen(gone(second), { rows: [first, third], focus: lost })).toEqual(toList);
    expect(
      happen(read([first, third], { on: "list" }), { rows: errands, focus: { on: "list" } }),
    ).toEqual({ to: { row: second.key }, scroll: "nearest" });
  });

  test("a page opened meanwhile keeps the row it goes back to", () => {
    const happen = attention();
    happen({ kind: "opened", from: first }, { rows: errands, focus: onRow(first) });
    expect(happen(gone(second), { rows: errands, focus: { on: "elsewhere" } })).toBe(null);
    expect(happen({ kind: "shut", handsOn: true }, { rows: errands, focus: lost })).toEqual(
      kept(first, false),
    );
  });
});

describe("the line replaced", () => {
  test("keeps the focus it had, as a recurring Task's finish said while Unsent once it is in", () => {
    const happen = attention();
    const replaced = (lineHadFocus: boolean): Happened => ({ kind: "replaced", lineHadFocus });
    expect(happen(replaced(true), { rows: errands, focus: lost })).toEqual(toLine);
    expect(happen(replaced(false), { rows: errands, focus: lost })).toBe(null);
  });
});
