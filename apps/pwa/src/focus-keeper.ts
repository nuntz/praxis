import { type Accessor, createComputed, createEffect, on, onCleanup } from "solid-js";
import { sidePanel } from "./media.ts";
import { type KeyedRow, keyedPart, keyedPartOf, listedAhead, rowOf, rowsIn } from "./open-key.ts";
import { sideTabOf } from "./side-tabs.ts";

/**
 * Attention's focus keeper: every focus move the Attention column makes in its list and its said
 * line, after a read is drawn, as a page shuts, as an undo lands or is refused, as a Task is
 * finished from its row and as the line is replaced (section 8.3). The column says what happened,
 * and keeps its own reads. Where the focus goes and whether the list scrolls is decided by
 * `whereFocusGoes()`, from plain data, and carried out here.
 */

/** What the Attention column tells its keeper, each for something it did. */
export type FocusKeeper = {
  /** A page opened from the row with this key, of this record (its own key). */
  opened: (key: string, record: string) => void;
  /**
   * The page shut: the focus goes back to the row it was opened from, or, not the page's to hand on
   * (`handsOn`), stays where it is, then and as the reads since are drawn.
   */
  shut: (handsOn: boolean) => void;
  /**
   * An undo's change made, as each view shown is asked to read it: the reads that draw what it
   * brings back are counted from here.
   */
  undoing: () => void;
  /** An undo's own read done, with the key of the row it brings back, or null. */
  undone: (returnsTo: string | null) => void;
  /** An undo or a Try again refused, its button gone from what the line says now. */
  refused: () => void;
  /** A Task finished from its row, by `control`, and said on the line. */
  finished: (control: HTMLElement) => void;
  /**
   * A late refusal gone from the line with the focus on its Try again, no other's there to take it:
   * the focus goes to the row of its record (its own key), as from a page of it shut.
   */
  refusalGone: (record: string) => void;
  /** The said line replaced by `replace`, keeping the focus where the line had it. */
  replaceLine: (replace: () => void) => void;
  /** The said line's words taken away by `empty`: the list has the focus the line had, if any. */
  emptyLine: (empty: () => void) => void;
  /**
   * The weeks ahead's read, the signal set once each of their reads is drawn, and the count of
   * their reads that failed, given as they are shown and followed while they are: a row it takes
   * away hands the focus on as Attention's rows do, a wait on a row they list, or may, is settled
   * by it, and each failure ends a page shut's wait on their read.
   */
  followAhead: (read: Accessor<unknown>, failures: Accessor<number>) => void;
};

/**
 * Made once in the Attention column's setup, given its list and its said line, each read late, its
 * own read (a signal set once each read is drawn), and the count of its reads that failed, each of
 * which ends a page shut's wait on its read. A change refused from the column is said on its line
 * and leaves the focus where it is, or on the line where it was there (`replaceLine`, `refused`).
 */
export function createFocusKeeper(options: {
  list: () => HTMLElement | undefined;
  line: () => HTMLElement | undefined;
  read: Accessor<unknown>;
  failures: Accessor<number>;
}): FocusKeeper {
  let awaiting = AWAITING_NOTHING;
  // Where the keeper put the focus itself, until it leaves: a change the person makes meanwhile
  // takes it from there as from a focus lost.
  let put: Element | null = null;
  // The weeks ahead shown, their read followed: one to wait for.
  let aheadShown = false;

  /** What the line says of a change made, apart from the late refusals under it. */
  const words = () => options.line()?.querySelector<HTMLElement>(".attention-said-words") ?? null;
  /** The line's way back, where it offers one: never a late refusal's Try again. */
  const wayBack = () => words()?.querySelector<HTMLElement>("button") ?? null;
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
    if (at === options.line() || words()?.contains(at)) return { on: "line" };
    const mine = at === put;
    const part = list ? keyedPartOf(list, at) : null;
    const key = part?.dataset.openKey;
    if (key === undefined) return mine ? { on: "elsewhere", put: true } : { on: "elsewhere" };
    if (part !== at) return { on: "control", key };
    return mine ? { on: "row", key, put: true } : { on: "row", key };
  }

  function happen(happened: Happened): Move | null {
    const decided = whereFocusGoes(awaiting, happened, {
      rows: rows(),
      focus: focus(),
      wayBack: wayBack() !== null,
      aheadShown,
    });
    awaiting = decided.awaiting;
    return decided.move;
  }

  function target(to: Target): HTMLElement | null {
    const list = options.list();
    if (typeof to === "object") return list ? keyedPart(list, to.row) : null;
    if (to === "line") return wayBack() ?? options.line() ?? null;
    if (to === "list") return list ?? null;
    return columnHeading(list);
  }

  function carryOut(move: Move | null) {
    if (move === null) return;
    const to = target(move.to);
    to?.focus({ preventScroll: move.scroll !== "to it" });
    if (move.scroll === "nearest") to?.scrollIntoView({ block: "nearest" });
    // A target that refused the focus has not got it, so the focus is not the keeper's.
    if (!move.put || to === null || document.activeElement !== to) return;
    put = to;
    // Once the focus leaves it, the focus put back there is the person's own.
    to.addEventListener(
      "focusout",
      () => {
        if (put === to) put = null;
      },
      { once: true },
    );
  }

  /**
   * A read takes the rows as they stood before it is drawn, run ahead of the screen's own effects,
   * and the focus is moved once it is drawn: what was waited for first, then the hand-over, in one
   * microtask. Made in the setup of what reads, so it is followed as long as that is shown.
   */
  function follow(read: Accessor<unknown>, by: Reader) {
    createComputed(
      on(
        read,
        () => {
          const before = rows();
          const was = focus();
          const list = options.list();
          const at = document.activeElement;
          const row = list && at && list.contains(at) ? at.closest(".attention-row") : null;
          queueMicrotask(() => {
            const stillDrawn = row?.isConnected ?? false;
            carryOut(happen({ kind: "read", by, before, was, stillDrawn }));
          });
        },
        { defer: true },
      ),
    );
  }

  /**
   * Each read of either view that failed, made in the setup of what reads as `follow` is: counted,
   * not followed by its words, since one that says the same as the last is a failure of its own.
   */
  function followFailed(failures: Accessor<number>, by: Reader) {
    createEffect(
      on(
        failures,
        // A wait it ends with the focus on nothing gives the focus where a row gone does.
        () => carryOut(happen({ kind: "failed", by })),
        { defer: true },
      ),
    );
  }

  /**
   * The focus given to nothing by the person, from wherever it was, told once it has landed: what
   * it was on, taken away, hidden, disabled or made inert, lost it instead, and the window losing
   * the focus leaves it there. A row taken out to be put back elsewhere looks the same as one left,
   * but only its own view's read moves it, which is told before this and so has ended a wait on it.
   */
  function followLeft() {
    const onFocusOut = ({ target: from, relatedTarget }: FocusEvent) => {
      if (relatedTarget !== null || !(from instanceof Element)) return;
      queueMicrotask(() => {
        if (document.activeElement === document.body && canHaveFocus(from)) {
          void happen({ kind: "left" });
        }
      });
    };
    document.addEventListener("focusout", onFocusOut);
    onCleanup(() => document.removeEventListener("focusout", onFocusOut));
  }

  follow(options.read, "attention");
  followFailed(options.failures, "attention");
  followLeft();

  return {
    opened: (key, record) => void happen({ kind: "opened", from: { key, record } }),
    // Once the page has gone, and the list is no longer inert under it.
    shut: (handsOn) => queueMicrotask(() => carryOut(happen({ kind: "shut", handsOn }))),
    undoing: () => void happen({ kind: "undoing" }),
    undone: (returnsTo) => carryOut(happen({ kind: "undone", returnsTo })),
    refused: () => later(happen({ kind: "refused" })),
    refusalGone: (record) => carryOut(happen({ kind: "refusal gone", record })),
    finished: (control) => {
      later(happen({ kind: "finished", onControl: document.activeElement === control }));
    },
    replaceLine: (replace) => {
      const lineHadFocus = focus().on === "line";
      replace();
      later(happen({ kind: "replaced", lineHadFocus }));
    },
    emptyLine: (empty) => {
      const lineHadFocus = focus().on === "line";
      empty();
      // As an undo done that brings back no row.
      if (lineHadFocus) carryOut(happen({ kind: "undone", returnsTo: null }));
    },
    followAhead: (read, failures) => {
      aheadShown = true;
      // Called in the weeks ahead's setup, so this runs as they are no longer shown.
      onCleanup(() => {
        aheadShown = false;
      });
      follow(read, "weeks ahead");
      followFailed(failures, "weeks ahead");
    },
  };

  /** Carried out once the line said meanwhile is drawn. */
  function later(move: Move | null) {
    if (move !== null) queueMicrotask(() => carryOut(move));
  }
}

/** Whether an element that had the focus could have it still: drawn, neither disabled nor inert. */
function canHaveFocus(element: Element): boolean {
  return element.checkVisibility() && !element.matches(":disabled") && !element.closest("[inert]");
}

/**
 * The heading of the column the list is shown in; from 720px to 1799px, where the side panel keeps
 * that heading for a screen reader with nothing drawn, its tab at the column's head, which a focus
 * ring is seen on (section 8.1).
 */
function columnHeading(list: HTMLElement | undefined): HTMLElement | null {
  const column = list?.closest("[aria-labelledby]");
  const heading = column?.getAttribute("aria-labelledby");
  const tab = sidePanel() && column ? sideTabOf(column.id) : null;
  return tab ?? (heading ? document.getElementById(heading) : null);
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

/** What the keeper awaits: one thing at a time. */
export type Awaiting =
  | { kind: "nothing" }
  /** A page over the list, and the row it was opened from, which the focus goes back to. */
  | { kind: "page"; from: KeyedRow }
  /**
   * A page shut, from its row where it was opened from one, and the views whose read since is still
   * owed: either view's may draw its record's row, under any key, so the wait ends at the read that
   * draws it, or once each view shown has read without. `left` once the person has left the focus on
   * nothing: while it is there still, no read moves it.
   */
  | { kind: "shut"; from: KeyedRow | null; owed: Reader[]; left: boolean }
  /**
   * An undo's change made, and the views that have read since: a read of its change can land
   * before its own read is done, and counts toward the row it brings back.
   */
  | { kind: "undoing"; readSince: Reader[] }
  /**
   * The row an undo brought back that its own read did not draw, by its key, and the views whose
   * read is still owed: either view's may draw it, so the wait ends once each view shown has read
   * without drawing it, as a Task in a Project or Deferred is not listed, or as the person leaves
   * the focus on nothing.
   */
  | { kind: "coming back"; key: string; owed: Reader[] };

export const AWAITING_NOTHING: Awaiting = { kind: "nothing" };

/**
 * Whose read is drawn: Attention's own, sent after a change as the page's or the undo's own or as
 * the live channel's after it, or the weeks ahead's, which the same change sets off and
 * which may be drawn first. A wait is settled by the read of the view that draws its row.
 */
export type Reader = "attention" | "weeks ahead";

/** What the Attention column, or a read, did. */
export type Happened =
  | {
      kind: "read";
      by: Reader;
      /** The rows as they stood before the read was drawn. */
      before: KeyedRow[];
      /** Where the focus was then. */
      was: Focus;
      /**
       * The row the focus was in still drawn, the same row and not one drawn afresh, though its
       * control may have taken the focus with it, as a checkbox disabled does.
       */
      stillDrawn: boolean;
    }
  /** A page opened, from the row it was opened from. */
  | { kind: "opened"; from: KeyedRow }
  /**
   * The page shut: `handsOn` where the person went back, or the focus was the page's as it closed.
   * Told by the page, since once it has gone a focus it held is on nothing, as any other lost is.
   */
  | { kind: "shut"; handsOn: boolean }
  /** An undo's change made, each view shown asked to read it. */
  | { kind: "undoing" }
  /** An undo's own read done, with the key of the row it returns to, if any. */
  | { kind: "undone"; returnsTo: string | null }
  /** An undo or a Try again refused, its button gone from what the line says now. */
  | { kind: "refused" }
  /** A late refusal gone, its Try again with the focus on it, by its record's own key. */
  | { kind: "refusal gone"; record: string }
  /** A Task finished from its row, the focus on the control pressed or not. */
  | { kind: "finished"; onControl: boolean }
  /** The said line replaced, as the line had the focus or not. */
  | { kind: "replaced"; lineHadFocus: boolean }
  /**
   * The person took the focus off what had it, still there to have it, and gave it to nothing: Tab
   * past the last of the page, or a press on nothing that takes it. What it was on gone is not that.
   */
  | { kind: "left" }
  /** A read of this view failed: what it showed draws nothing to wait for. */
  | { kind: "failed"; by: Reader };

/** A read drawn. */
type Read = Extract<Happened, { kind: "read" }>;

/** A page shut, waiting on the reads since. */
type ShutWait = Extract<Awaiting, { kind: "shut" }>;

/**
 * What is shown now: the rows in order, where the focus is, whether the line has a way back, and
 * whether the weeks ahead are shown, so that their read is one to wait for.
 */
export type Now = { rows: KeyedRow[]; focus: Focus; wayBack: boolean; aheadShown: boolean };

/** Where the focus goes: a row by its key, the said line, the list or the column's heading. */
export type Target = { row: string } | "line" | "list" | "heading";

/**
 * Whether the list scrolls as the focus moves: kept where it is, scrolled to the target's nearest
 * edge only if it is out of view or under the line, or scrolled to it as the browser has it.
 */
export type Scroll = "keep" | "nearest" | "to it";

/** A focus moved. `put` where it counts as lost until the person moves it on. */
export type Move = { to: Target; scroll: Scroll; put?: true };

/** What the keeper decided: no move, or one, and what it awaits after. */
export type Decided = { move: Move | null; awaiting: Awaiting };

/**
 * Where the focus goes as something happens in Attention, and whether the list scrolls, from what
 * is shown and what the keeper awaits: no move, or one, and what it awaits after.
 */
export function whereFocusGoes(awaiting: Awaiting, happened: Happened, now: Now): Decided {
  switch (happened.kind) {
    case "read":
      return afterRead(awaiting, happened, now);
    case "opened":
      // Opened from a Run's fold or the Journal over a page already open, the focus still goes
      // back to the row the first was opened from.
      return {
        move: null,
        awaiting: awaiting.kind === "page" ? awaiting : { kind: "page", from: happened.from },
      };
    case "refusal gone":
      // The line is covered while a page is open, so nothing on it has the focus to give.
      if (awaiting.kind === "page") return { move: null, awaiting };
      // As from a page of its record shut: its row, until the change is read, then where that has it.
      return shutOn({ key: happened.record, record: happened.record }, now);
    case "shut": {
      // Closed under a person who is elsewhere, it moves nothing, and leaves no wait for a read to
      // move the focus or scroll the list by.
      if (!happened.handsOn) return { move: null, awaiting: AWAITING_NOTHING };
      // Until the change made on the page is read, the row stays where it stood, even under a line
      // that change has just said: scrolled clear of it, every row would move, and the read may
      // take the row away. The line's way back and the list take the place of a row gone.
      return shutOn(awaiting.kind === "page" ? awaiting.from : null, now);
    }
    case "undoing":
      // The undo gives the focus where its own read draws what it brought back, and counts the
      // reads from here. A page opened while it was out keeps the row it goes back to.
      if (awaiting.kind === "page") return { move: null, awaiting };
      return { move: null, awaiting: { kind: "undoing", readSince: [] } };
    case "undone":
      return undone(awaiting, happened.returnsTo, now);
    case "refused":
      // A try that did part of it says the rest on a new line, and the pressed button went with
      // the old one: the new line takes the focus it had.
      return { move: now.focus.on === "nothing" ? toLine : null, awaiting };
    case "finished":
      // A control that left with the focus on it leaves the focus on nothing: a control gone while
      // the focus is elsewhere says nothing of whether the person moved on.
      return { move: happened.onControl || lost(now.focus) ? toLine : null, awaiting };
    case "replaced":
      return { move: happened.lineHadFocus ? toLine : null, awaiting };
    case "left":
      // A read since would find the focus on nothing, as one lost, and take the person back. A page
      // shut remembers it, as its row is still scrolled to for a person back on it by then. A page
      // still open keeps its row, and an undo whose own read is out its count of the reads since,
      // which its row may still be waited for by.
      if (awaiting.kind === "shut") return { move: null, awaiting: { ...awaiting, left: true } };
      return {
        move: null,
        awaiting: awaiting.kind === "coming back" ? AWAITING_NOTHING : awaiting,
      };
    case "failed":
      return awaiting.kind === "shut"
        ? shutFailed(awaiting, happened.by, now)
        : { move: null, awaiting };
  }
}

/** The said line's way back, or the line where it has none, and the list stays put. */
const toLine: Move = { to: "line", scroll: "keep" };
/** The list itself, never what the eye was on, so it keeps the scroll. */
const toList: Move = { to: "list", scroll: "keep" };

/** The focus to the row a page was opened from, still drawn, or else what takes its place. */
function shutOn(from: KeyedRow | null, now: Now): Decided {
  const row = from && rowOf(now.rows, from.key, from.record);
  return {
    move: row ? { to: { row: row.key }, scroll: "keep" } : inPlace(now),
    awaiting: { kind: "shut", from, owed: shownViews(now), left: false },
  };
}

/** What takes the place of a row gone: the line's way back, else the list, the list kept still. */
function inPlace(now: Now): Move {
  return now.wayBack ? toLine : toList;
}

/**
 * A read drawn: first what the keeper awaited, where this read settles it, then the hand-over from
 * a row the read took away, which finds the focus where the first left it.
 */
function afterRead(awaiting: Awaiting, read: Read, now: Now): Decided {
  const settled = settle(awaiting, read, now);
  // The row a page shut gave the focus, taken away while another view's read may still draw its
  // record's row, leaves the focus to that wait: handed on now, it would move twice.
  if (settled.awaiting.kind === "shut" && onShutRow(settled.awaiting, read)) return settled;
  const focus = settled.move === null ? now.focus : focusOn(settled.move.to);
  return { move: handedOn(read, { ...now, focus }) ?? settled.move, awaiting: settled.awaiting };
}

/**
 * What a read does to what the keeper awaits. A page shut's row and the row an undo brought back are
 * each taken from whichever read draws their record's row, under any key, but a row still drawn by
 * a view that has not read since stands as it did before the change.
 */
function settle(awaiting: Awaiting, read: Read, now: Now): Decided {
  switch (awaiting.kind) {
    case "nothing":
    case "page":
      return { move: null, awaiting };
    case "undoing":
      if (awaiting.readSince.includes(read.by)) return { move: null, awaiting };
      return { move: null, awaiting: { ...awaiting, readSince: [...awaiting.readSince, read.by] } };
    case "shut": {
      const owed = stillOwed(awaiting.owed, read.by, now);
      const { from } = awaiting;
      const row = from && rowOf(now.rows, from.key, from.record);
      // A row drawn by a view that has not read since stands as it did before the change.
      const waits = row ? owed.includes(listedBy(row, now)) : owed.length > 0;
      // Back on something since, as on its row, the person has left nothing.
      const left = awaiting.left && read.was.on === "nothing";
      if (waits) return { move: null, awaiting: { ...awaiting, owed, left } };
      return { move: left ? null : afterShut(from, read, now), awaiting: AWAITING_NOTHING };
    }
    case "coming back": {
      const row = rowOf(now.rows, awaiting.key, awaiting.key);
      if (row) return { move: comingBack(row, read.was, now), awaiting: AWAITING_NOTHING };
      const owed = stillOwed(awaiting.owed, read.by, now);
      return { move: null, awaiting: owed.length > 0 ? { ...awaiting, owed } : AWAITING_NOTHING };
    }
  }
}

/** Of the views whose read is owed, those still shown, `by` having read or failed. */
function stillOwed(owed: Reader[], by: Reader, now: Now): Reader[] {
  return owed.filter((view) => view !== by && shownViews(now).includes(view));
}

/** The read found the focus on the row the page shut gave it, or on its control. */
function onShutRow(awaiting: ShutWait, read: Read): boolean {
  const { from } = awaiting;
  const given = from && rowOf(read.before, from.key, from.record);
  return (read.was.on === "row" || read.was.on === "control") && read.was.key === given?.key;
}

/**
 * A read failed while a page shut waits: a later read, minutes on, would scroll a list the person
 * has moved in. The failure of the view that lists its row ends the wait; the other's leaves a
 * wait on the rest. Ended with the focus on nothing, as a read took the row away meanwhile, it goes
 * where it goes for a row gone.
 */
function shutFailed(awaiting: ShutWait, by: Reader, now: Now): Decided {
  const owed = stillOwed(awaiting.owed, by, now);
  if (by !== listedBy(awaiting.from, now) && owed.length > 0) {
    return { move: null, awaiting: { ...awaiting, owed } };
  }
  const gone = now.focus.on === "nothing" && !awaiting.left;
  return { move: gone ? inPlace(now) : null, awaiting: AWAITING_NOTHING };
}

/** The view whose read draws this row: the weeks ahead's if they list it and are shown. */
function listedBy(row: KeyedRow | null, now: Now): Reader {
  return row && listedAhead(row.key) && now.aheadShown ? "weeks ahead" : "attention";
}

/** The views shown now, whose reads draw the list: Attention's always, the weeks ahead's if shown. */
function shownViews(now: Now): Reader[] {
  return now.aheadShown ? ["attention", "weeks ahead"] : ["attention"];
}

/**
 * The first read since a page shut scrolls its row into view if it is still there, as the change
 * may have moved it out of view or under the line, whether the read drew it afresh or kept its
 * element and the focus on it. Only where the focus was still on the row the shut gave it, or lost:
 * the person may have moved on, and a row they moved to that the read takes away is handed on.
 */
function afterShut(from: KeyedRow | null, read: Read, now: Now): Move | null {
  const given = from && rowOf(read.before, from.key, from.record);
  const stayed = (read.was.on === "row" && read.was.key === given?.key) || lost(read.was);
  if (!stayed) return null;
  const row = from && rowOf(now.rows, from.key, from.record);
  const onRow = now.focus.on === "row" && now.focus.key === row?.key;
  if (row && (onRow || lost(now.focus))) return { to: { row: row.key }, scroll: "nearest" };
  if (!row && lost(now.focus)) return inPlace(now);
  return null;
}

/**
 * The row an undo brought back, found by its record, drawn by a later read, as the live channel's
 * after the undo's own failed or the weeks ahead's: it takes the focus, scrolled to, unless the
 * person has put the focus somewhere since.
 */
function comingBack(row: KeyedRow, was: Focus, now: Now): Move | null {
  return lost(was) && lost(now.focus) ? { to: { row: row.key }, scroll: "to it" } : null;
}

/**
 * An undo's own read done. The line had the focus, and it is gone: the row it brought back has
 * it, found by its record as the weeks ahead list it, scrolled to, as it may come back out of view
 * or under the line, as from a page or the weeks ahead; in view, nothing moves. Else the list has
 * it, keeping the scroll, until a later read draws the row: scrolled to its top, the row's focus
 * after would scroll back only as far as the row is in view, the rows lower than they were.
 */
function undone(awaiting: Awaiting, returnsTo: string | null, now: Now): Decided {
  if (!lost(now.focus)) {
    return { move: null, awaiting: awaiting.kind === "undoing" ? AWAITING_NOTHING : awaiting };
  }
  const row = returnsTo === null ? undefined : rowOf(now.rows, returnsTo, returnsTo);
  if (row) return { move: { to: { row: row.key }, scroll: "to it" }, awaiting: AWAITING_NOTHING };
  // A view that has read since the undo's change was made, without drawing the row, owes nothing more.
  const readSince = awaiting.kind === "undoing" ? awaiting.readSince : [];
  const owed = shownViews(now).filter((by) => !readSince.includes(by));
  return {
    move: toList,
    awaiting:
      returnsTo === null || owed.length === 0
        ? AWAITING_NOTHING
        : { kind: "coming back", key: returnsTo, owed },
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
function handedOn({ before, was, stillDrawn }: Read, now: Now): Move | null {
  if (was.on !== "row" && was.on !== "control") return null;
  // A row still drawn keeps the focus on it, put there by the keeper or not, and a row still drawn
  // whose control went with the focus, as a checkbox disabled, is not taken away.
  if (stillDrawn || now.focus.on === "row" || !lost(now.focus)) return null;
  const index = before.findIndex((row) => row.key === was.key);
  const drawn = (row: KeyedRow) => rowOf(now.rows, row.key) !== undefined;
  const to =
    rowOf(now.rows, was.key, before[index]?.record) ??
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
  // The heading the keeper put it on counts as lost, as a row it put it on does.
  return { on: "elsewhere", put: true };
}
