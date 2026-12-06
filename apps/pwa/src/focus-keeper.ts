import { type Accessor, createComputed, createEffect, on } from "solid-js";
import { type KeyedRow, keyedPartOf, rowOf, rowsIn } from "./open-key.ts";

/**
 * Attention's focus keeper: every focus move the Attention column makes in its list and its said
 * line, after a read is drawn, as a page shuts, as an undo lands or is refused, as a Task is
 * finished from its row and as the line is replaced (section 8.3). The column says what happened,
 * and keeps its own reads. Where the focus goes and whether the list scrolls is decided by
 * `whereFocusGoes()`, from plain data, and carried out here.
 */

export type { KeyedRow };

/** What the Attention column tells its keeper, each for something it did. */
export type FocusKeeper = {
  /** A page opened from the row with this key, of this record (its own key). */
  opened: (key: string, record: string) => void;
  /** The page shut: the focus goes back to the row it was opened from. */
  shut: () => void;
  /** An undo pressed on the said line. */
  undoing: () => void;
  /** An undo's own read done, with the key of the row it brings back, or null. */
  undone: (returnsTo: string | null) => void;
  /** An undo refused, what it left said on a new line. */
  refused: () => void;
  /** A Task finished from its row, by `control`, and said on the line. */
  finished: (control: HTMLElement) => void;
  /** The said line replaced by `replace`, keeping the focus where the line had it. */
  replaceLine: (replace: () => void) => void;
};

/**
 * Made once in the Attention column's setup, given its list and its said line, each read late, the
 * reads whose drawing may take a row away (`reads`, each a signal set once a read is), and the
 * signal of a read that failed, which leaves nothing to wait for.
 */
export function createFocusKeeper(options: {
  list: () => HTMLElement | undefined;
  line: () => HTMLElement | undefined;
  reads: Accessor<unknown>[];
  failed: Accessor<unknown>;
}): FocusKeeper {
  let pending = NOTHING_PENDING;
  // Where the keeper put the focus itself, until it leaves: a change the person makes meanwhile
  // takes it from there as from a focus lost.
  let put: Element | null = null;

  /** The line's way back, where it offers one. */
  const wayBack = () => options.line()?.querySelector<HTMLElement>("button") ?? null;
  const rows = () => {
    const list = options.list();
    return list ? rowsIn(list) : [];
  };

  function focus(): Focus {
    const at = document.activeElement;
    const list = options.list();
    if (at === document.body) return { on: "nothing" };
    if (at === null) return { on: "elsewhere" };
    if (at === list) return { on: "list" };
    if (options.line()?.contains(at)) return { on: "line" };
    const mine = at === put;
    const part = list ? keyedPartOf(list, at) : null;
    const key = part?.dataset.openKey;
    if (key === undefined) return mine ? { on: "elsewhere", put: true } : { on: "elsewhere" };
    if (part !== at) return { on: "control", key };
    return mine ? { on: "row", key, put: true } : { on: "row", key };
  }

  function happen(happened: Happened): Move | null {
    const decided = whereFocusGoes(pending, happened, {
      rows: rows(),
      focus: focus(),
      wayBack: wayBack() !== null,
    });
    pending = decided.pending;
    return decided.move;
  }

  function target(to: Target): HTMLElement | null {
    const list = options.list();
    if (typeof to === "object") return list ? rowOf(list, to.row) : null;
    if (to === "line") return wayBack() ?? options.line() ?? null;
    if (to === "list") return list ?? null;
    return columnHeading(list);
  }

  function carryOut(move: Move | null) {
    if (move === null) return;
    const to = target(move.to);
    to?.focus({ preventScroll: move.scroll !== "to it" });
    if (move.scroll === "nearest") to?.scrollIntoView({ block: "nearest" });
    if (!move.put) return;
    put = to;
    // Once the focus leaves it, the focus put back there is the person's own.
    to?.addEventListener(
      "focusout",
      () => {
        if (put === to) put = null;
      },
      { once: true },
    );
  }

  // Each read takes the rows as they stood before it is drawn, run ahead of the screen's own
  // effects, and the focus is moved once it is drawn: what was waited for first, then the
  // hand-over, in one microtask.
  for (const read of options.reads) {
    createComputed(
      on(
        read,
        () => {
          const before = rows();
          const was = focus();
          queueMicrotask(() => carryOut(happen({ kind: "read", before, was })));
        },
        { defer: true },
      ),
    );
  }
  createEffect(
    on(
      options.failed,
      (failed) => {
        if (failed !== null) happen({ kind: "failed" });
      },
      { defer: true },
    ),
  );

  return {
    opened: (key, record) => void happen({ kind: "opened", from: { key, record } }),
    // Once the page has gone, and the list is no longer inert under it.
    shut: () => queueMicrotask(() => carryOut(happen({ kind: "shut" }))),
    undoing: () => void happen({ kind: "undoing" }),
    undone: (returnsTo) => carryOut(happen({ kind: "undone", returnsTo })),
    refused: () => later(happen({ kind: "refused" })),
    finished: (control) => {
      later(happen({ kind: "finished", onControl: document.activeElement === control }));
    },
    replaceLine: (replace) => {
      const lineHadFocus = focus().on === "line";
      replace();
      later(happen({ kind: "replaced", lineHadFocus }));
    },
  };

  /** Carried out once the line said meanwhile is drawn. */
  function later(move: Move | null) {
    if (move !== null) queueMicrotask(() => carryOut(move));
  }
}

/** The heading of the column the list is shown in. */
function columnHeading(list: HTMLElement | undefined): HTMLElement | null {
  const heading = list?.closest("[aria-labelledby]")?.getAttribute("aria-labelledby");
  return heading ? document.getElementById(heading) : null;
}

/** Where the keyboard's focus is, as the keeper tells it. */
export type Focus =
  /** On the part of a row it is found by. `put` where the keeper put it there itself. */
  | { on: "row"; key: string; put?: true }
  /** On another control of a row, as its round control where the row opens a page. */
  | { on: "control"; key: string }
  /** On the said line, or its way back. */
  | { on: "line" }
  /** On the list itself, given it where nothing else could take it. */
  | { on: "list" }
  /** On nothing, as once what held it was taken away. */
  | { on: "nothing" }
  /** Anywhere else, as on a page or another column. `put` where the keeper put it there. */
  | { on: "elsewhere"; put?: true };

/** What the keeper waits for: one thing at a time. */
export type Pending =
  | { kind: "none" }
  /** A page open over the list, and the row it was opened from, which the focus goes back to. */
  | { kind: "open"; from: KeyedRow }
  /** A page shut, from its row where it was opened from one: the first read since is waited for. */
  | { kind: "shut"; from: KeyedRow | null }
  /** The row an undo brought back that its own read did not draw, by its key. */
  | { kind: "coming back"; key: string };

export const NOTHING_PENDING: Pending = { kind: "none" };

/** What the Attention column, or a read, did. */
export type Happened =
  | {
      kind: "read";
      /** The rows as they stood before the read was drawn. */
      before: KeyedRow[];
      /** Where the focus was then. */
      was: Focus;
    }
  /** A page opened, from the row it was opened from. */
  | { kind: "opened"; from: KeyedRow }
  /** The page shut. */
  | { kind: "shut" }
  /** An undo pressed on the said line. */
  | { kind: "undoing" }
  /** An undo's own read done, with the key of the row it returns to, if any. */
  | { kind: "undone"; returnsTo: string | null }
  /** An undo refused, what it left said on a new line. */
  | { kind: "refused" }
  /** A Task finished from its row, the focus on the control pressed or not. */
  | { kind: "finished"; onControl: boolean }
  /** The said line replaced, as the line had the focus or not. */
  | { kind: "replaced"; lineHadFocus: boolean }
  /** A read failed: it draws nothing to wait for. */
  | { kind: "failed" };

/** What is shown now: the rows in order, where the focus is, and whether the line has a way back. */
export type Now = { rows: KeyedRow[]; focus: Focus; wayBack: boolean };

/** Where the focus goes: a row by its key, the said line, the list or the column's heading. */
export type Target = { row: string } | "line" | "list" | "heading";

/**
 * Whether the list scrolls as the focus moves: kept where it is, scrolled to the target's nearest
 * edge only if it is out of view or under the line, or scrolled to it as the browser has it.
 */
export type Scroll = "keep" | "nearest" | "to it";

/** A focus moved. `put` where it counts as lost until the person moves it on. */
export type Move = { to: Target; scroll: Scroll; put?: true };

/**
 * Where the focus goes as something happens in Attention, and whether the list scrolls, from what
 * is shown and what the keeper waits for: no move, or one, and what it waits for after.
 */
export function whereFocusGoes(
  pending: Pending,
  happened: Happened,
  now: Now,
): { move: Move | null; pending: Pending } {
  // What a page open waits for is kept until it shuts.
  const stillOpen = pending.kind === "open" ? pending : NOTHING_PENDING;
  switch (happened.kind) {
    case "read":
      return { move: afterRead(pending, happened.before, happened.was, now), pending: stillOpen };
    case "opened":
      // Opened from a Run's fold or the Journal over a page already open, the focus still goes
      // back to the row the first was opened from.
      return {
        move: null,
        pending: pending.kind === "open" ? pending : { kind: "open", from: happened.from },
      };
    case "shut": {
      // Until the change made on the page is read, the row stays where it stood, even under a line
      // that change has just said: scrolled clear of it, every row would move, and the read may
      // take the row away. The line's way back and the list take the place of a row gone.
      const from = pending.kind === "open" ? pending.from : null;
      const row = from && drawnRow(now.rows, from.key, from.record);
      return {
        move: row ? { to: { row: row.key }, scroll: "keep" } : inPlace(now),
        pending: { kind: "shut", from },
      };
    }
    case "undoing":
      // The undo gives the focus where its own read draws what it brought back.
      return { move: null, pending: pending.kind === "shut" ? NOTHING_PENDING : pending };
    case "undone":
      return undone(pending, happened.returnsTo, now);
    case "refused":
      // A try that did part of it says the rest on a new line, and the pressed button went with
      // the old one: the new line takes the focus it had.
      return { move: now.focus.on === "nothing" ? toLine : null, pending };
    case "finished":
      // A control that left with the focus on it leaves the focus on nothing: a control gone while
      // the focus is elsewhere says nothing of whether the person moved on.
      return { move: happened.onControl || lost(now.focus) ? toLine : null, pending };
    case "replaced":
      return { move: happened.lineHadFocus ? toLine : null, pending };
    case "failed":
      // A later read, minutes on, would scroll a list the person has moved in.
      return { move: null, pending: stillOpen };
  }
}

/** The said line's way back, or the line where it has none, and the list stays put. */
const toLine: Move = { to: "line", scroll: "keep" };
/** The list itself, never what the eye was on, so it keeps the scroll. */
const toList: Move = { to: "list", scroll: "keep" };

/** What takes the place of a row gone: the line's way back, else the list, the list kept still. */
function inPlace(now: Now): Move {
  return now.wayBack ? toLine : toList;
}

/**
 * A read drawn: first what the keeper waited for, then the hand-over from a row the read took
 * away, which finds the focus where the first left it.
 */
function afterRead(pending: Pending, before: KeyedRow[], was: Focus, now: Now): Move | null {
  const waited =
    pending.kind === "shut"
      ? afterShut(pending.from, now)
      : pending.kind === "coming back"
        ? comingBack(pending.key, now)
        : null;
  const focus = waited === null ? now.focus : focusOn(waited.to);
  return handedOn(before, was, { ...now, focus }) ?? waited;
}

/**
 * The first read since a page shut scrolls its row into view if it is still there, as the change
 * may have moved it out of view or under the line, whether the read drew it afresh or kept its
 * element and the focus on it. Only where the focus is still on the row, or lost with it: the
 * person may have moved on.
 */
function afterShut(from: KeyedRow | null, now: Now): Move | null {
  const row = from && drawnRow(now.rows, from.key, from.record);
  const onRow = now.focus.on === "row" && now.focus.key === row?.key;
  if (row && (onRow || lost(now.focus))) return { to: { row: row.key }, scroll: "nearest" };
  if (!row && lost(now.focus)) return inPlace(now);
  return null;
}

/**
 * The row an undo brought back, drawn by a later read, as the live channel's that overtook the
 * undo's own: it takes the focus, scrolled to, unless the person has put the focus somewhere since.
 * A read that does not draw it either, as a Task in a Project or Deferred is not listed, ends the
 * wait.
 */
function comingBack(key: string, now: Now): Move | null {
  const drawn = now.rows.some((row) => row.key === key);
  return drawn && lost(now.focus) ? { to: { row: key }, scroll: "to it" } : null;
}

/**
 * An undo's own read done. The line had the focus, and it is gone: the row it brought back has
 * it, scrolled to, as it may come back out of view or under the line, as from a page or the weeks
 * ahead; in view, nothing moves. Else the list has it, keeping the scroll, until a later read draws
 * the row: scrolled to its top, the row's focus after would scroll back only as far as the row is
 * in view, the rows lower than they were.
 */
function undone(
  pending: Pending,
  returnsTo: string | null,
  now: Now,
): { move: Move | null; pending: Pending } {
  if (!lost(now.focus)) return { move: null, pending };
  if (returnsTo !== null && now.rows.some((row) => row.key === returnsTo)) {
    return { move: { to: { row: returnsTo }, scroll: "to it" }, pending: NOTHING_PENDING };
  }
  return {
    move: toList,
    pending: returnsTo === null ? NOTHING_PENDING : { kind: "coming back", key: returnsTo },
  };
}

/**
 * A read that took away the row the focus was on hands the focus to that row drawn afresh, or to
 * its record's row in another section, else to the row now in its place, else to the one before
 * it, else to the column's heading (WCAG 2.4.3). It takes the place of the row the focus was on,
 * which was in view, so the list stays put: scrolled clear of the said line, the rows under it
 * would move. Nothing is said, since the change was not the person's, and the focus put there
 * counts as lost until the person moves it on.
 */
function handedOn(before: KeyedRow[], was: Focus, now: Now): Move | null {
  if (was.on !== "row" && was.on !== "control") return null;
  // A row still drawn keeps the focus on it, put there by the keeper or not.
  if (now.focus.on === "row" || !lost(now.focus)) return null;
  const index = before.findIndex((row) => row.key === was.key);
  const drawn = (row: KeyedRow) => now.rows.some((shown) => shown.key === row.key);
  const to =
    drawnRow(now.rows, was.key, before[index]?.record) ??
    before.slice(index + 1).find(drawn) ??
    before.slice(0, index).reverse().find(drawn);
  return { to: to ? { row: to.key } : "heading", scroll: "keep", put: true };
}

/**
 * The focus is not where the person put it: on nothing, with what it was on, on the list, or where
 * the keeper put it, until the person moves it on.
 */
function lost(focus: Focus): boolean {
  return (
    focus.on === "nothing" ||
    focus.on === "list" ||
    ((focus.on === "row" || focus.on === "elsewhere") && focus.put === true)
  );
}

/** Where the focus is once moved to `to`, which the person did not choose. */
function focusOn(to: Target): Focus {
  if (typeof to === "object") return { on: "row", key: to.row };
  if (to === "line" || to === "list") return { on: to };
  return { on: "elsewhere", put: true };
}

/** The row with this key, or else one of the same record listed elsewhere, as `rowOf()` finds it. */
function drawnRow(rows: KeyedRow[], key: string, record?: string): KeyedRow | undefined {
  return (
    rows.find((row) => row.key === key) ??
    (record === undefined ? undefined : rows.find((row) => row.record === record))
  );
}
