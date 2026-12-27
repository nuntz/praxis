import type { Link } from "@praxis/domain";
import { type Accessor, batch, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import type { LeftOff } from "./draft.ts";
import {
  createLateRefusals,
  type LateRefusals,
  lateRefusalsIn,
  type SaidAlone,
  type SentInOrder,
} from "./late-refusals.ts";
import type { Changed, ChangeSent, NotMade } from "./late-words.ts";
import { latestRead } from "./latest-read.ts";
import { nextInOrder } from "./page-changes.ts";
import type { CallTool } from "./tools.ts";
import { isInContext } from "./where-now.ts";

/**
 * What the line under the Journal says of a change, and the changes sent from the Journal's column
 * that were refused late (section 8.4). Kept here, by Context, as Attention's are, and not by the
 * column: a change can be answered once the column it was sent from has gone, by a switch of
 * Context or a new time zone, and is said in the Context it was made in, there on coming back.
 */

/** An Entry as what is said of it names it: by its summary. */
export type EntrySaid = { id: string; named: string };

/** The link a remove took off an Entry, as it was, and the words it was removed from. */
export type PutBack = { entry: string; link: Link; words: string };

/**
 * What the Journal's status line says, and the Entry its Restore brings back, or the link its Put
 * back puts back, where it has one.
 */
export type Told = { text: string; restores?: EntrySaid; putsBack?: PutBack };

/** Says why a change was refused, by its reason alone, where it was made. */
export type SaysHere = (why: NotMade, alone: SaidAlone) => void;

/** A change sent from the Journal, on its way. */
export type JournalChangeOut = {
  /** It is in, made or kept Unsent: what was refused, said as it was sent, is said no more. */
  isIn: () => void;
  /**
   * It is in, and the line says this, in the place of what it said, but for what a change answered
   * since says: whether it does.
   */
  says: (told: Told) => boolean;
  /** It took the draft with it: what the line said in front of its words of that draft goes. */
  tookDraft: () => void;
  /** It was not made: said where it was made, or late once the column it was sent from has gone. */
  refused: (sent: ChangeSent<Changed>, why: NotMade) => void;
  /** It was not made, and what it was made on has gone, with its column there still or not. */
  refusedLate: (sent: ChangeSent<Changed>, why: NotMade) => void;
};

/** The Journal's column as drawn, from which changes are sent. */
export type JournalColumn = {
  /**
   * A change is sent from it, or from the Entry's page over it: refused while it is still the one
   * drawn, that is said by `saysHere`.
   */
  sends: (saysHere: SaysHere) => JournalChangeOut;
};

/** One Context's line under the Journal, and what was refused late there. */
export type JournalLine = {
  /** What it shows: a draft's links left off, in front of the words kept. */
  shown: Accessor<Told | null>;
  /** The words kept: what the last change to come says, until another replaces it. */
  told: Accessor<Told | null>;
  /** The switch that left the draft's links off, while the line says so. */
  leftOff: Accessor<LeftOff | null>;
  /** The draft shown was brought here with links left off, or was not, or holds nothing more. */
  sayLeftOff: (leftOff: LeftOff | null) => void;
  /** A Save or a new Task is sent from an Entry's page, which says itself why one is not made. */
  sendsFromPage: () => Pick<JournalChangeOut, "isIn">;
  /** These words go, or give way to others, unless a change has replaced them since. */
  gives: (told: Told, way: Told | null) => void;
  /**
   * The Restore or the Put back of these words is pressed: null while it is on its way already, from
   * whichever column it was pressed, or what to call once it is answered.
   */
  undoSent: (told: Told) => (() => void) | null;
  /** Whether the way back these words offer is on its way. */
  undoOut: (told: Told) => boolean;
  /**
   * The Context is shown, as the person comes back to it: where the line says an Entry is in the
   * Trash, it is read, and found back, as restored elsewhere, those words and their Restore go. Not
   * where it cannot be read, nor once another change is said, nor while that Restore is on its way,
   * whose answer says what became of it.
   */
  cameBack: (callTool: CallTool) => Promise<void>;
  /** Called in a column's setup: it is the one drawn until it is disposed. */
  shows: () => JournalColumn;
  /** What was refused late, with no Try again. */
  late: LateRefusals<SentInOrder>;
};

/** Said when the composer's draft comes from another Context, whose records its links were to. */
const LINKS_LEFT_OFF: Told = {
  text: "The draft came from another Context, and its links were left off: each was to a record there, so pick them again here.",
};

/** A Context's line under the Journal, the same for each column drawn for it. */
export const journalLineIn = keptByContext(createJournalLine);

function createJournalLine(context: string): JournalLine {
  const [told, setTold] = createSignal<Told | null>(null);
  const [leftOff, sayLeftOff] = createSignal<LeftOff | null>(null);
  const [undoing, setUndoing] = createSignal<Told | null>(null);
  const late = createLateRefusals<SentInOrder>({ tryAgain: false });
  // The column drawn now, told apart from any before it: null while another Context is shown.
  let column: JournalColumn | null = null;
  // The place, among the answers, of the change whose words the line last took.
  let toldAt = 0;

  function gives(was: Told, way: Told | null) {
    if (told() === was) setTold(way);
  }

  /** A Task's is said on its own page over Attention, where that is the one shown, and not here. */
  function refusedLate(change: SentInOrder, why: NotMade) {
    const { of } = change.sent;
    if (of.kind === "task" && lateRefusalsIn(context).saidOnItsPage(of, why)) return;
    late.refused(change, of, why);
  }

  function sends(from: JournalColumn, saysHere: SaysHere): JournalChangeOut {
    const under = leftOff();
    const order = nextInOrder();
    const ends = late.endOnceIn();
    let answeredAt: number | null = null;
    // What came in front of the words since this was sent, by a switch, stays in front of them.
    const tookDraft = () => {
      if (leftOff() === under) sayLeftOff(null);
    };
    return {
      isIn() {
        answeredAt ??= nextInOrder();
        ends();
      },
      tookDraft,
      says(now) {
        // Said once something is read, as a Delete's may be: one answered since is the last to come.
        const at = answeredAt ?? nextInOrder();
        if (told() !== null && toldAt > at) return false;
        toldAt = at;
        batch(() => {
          tookDraft();
          setTold(now);
        });
        return true;
      },
      refused(sent, why) {
        const change = { sent, order };
        if (column !== from) return refusedLate(change, why);
        saysHere(why, late.saidAlone({ change, why, mayBeMade: false }));
      },
      refusedLate: (sent, why) => refusedLate({ sent, order }, why),
    };
  }

  const cameBack = latestRead(async (current, callTool: CallTool) => {
    const shown = told();
    if (!shown?.restores) return;
    const back = await isInContext(current, callTool, { kind: "entry", id: shown.restores.id });
    if (back && undoing() !== shown) gives(shown, null);
  });

  return {
    shown: () => (leftOff() === null ? told() : LINKS_LEFT_OFF),
    told,
    leftOff,
    sayLeftOff,
    sendsFromPage: () => ({ isIn: late.endOnceIn() }),
    gives,
    undoSent(shown) {
      if (undoing() === shown) return null;
      setUndoing(shown);
      return () => {
        if (undoing() === shown) setUndoing(null);
      };
    },
    undoOut: (shown) => undoing() === shown,
    cameBack: cameBack.read,
    shows() {
      const drawn: JournalColumn = { sends: (saysHere) => sends(drawn, saysHere) };
      column = drawn;
      onCleanup(() => {
        if (column !== drawn) return;
        column = null;
        late.columnGoes();
      });
      return drawn;
    },
    late,
  };
}
