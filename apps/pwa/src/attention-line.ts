import type { Task } from "@praxis/domain";
import { type Accessor, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import type { FocusKeeper } from "./focus-keeper.ts";
import { type GoneLate, type LateRefusal, lateRefusalsIn } from "./late-refusals.ts";
import { latestRead } from "./latest-read.ts";
import { finishSaid, notPutInSaid, type Said } from "./line-said.ts";
import { onNotPutIn } from "./next-task.ts";
import type { Finish } from "./TaskItem.tsx";
import type { CallTool } from "./tools.ts";
import { onSent, unsentFinishOf } from "./unsent.ts";
import { isInContext } from "./where-now.ts";

/**
 * What the line at Attention's top says of a change, apart from the late refusals under it
 * (section 8.3): one thing, the last to come, until another change replaces it. Kept here, by
 * Context, as the late refusals are, and not by the column: a change can be answered once the
 * column it was sent from has gone, by a switch of Context or a new time zone, and is said on the
 * line of the Context it was made in, there on coming back.
 */

/** The column now drawn for a Context, for what an answer does there besides the line's words. */
export type ColumnDrawn = {
  /** Its focus moves, in its list and its line. */
  focusKeeper: Pick<FocusKeeper, "replaceLine" | "emptyLine" | "undoing" | "undone">;
  /** The Context's time zone, for the days the line says. */
  timeZone: string;
  /** Read each of its views afresh: settled once Attention's own is read. */
  read: () => Promise<void>;
};

/** A change sent from the column, on its way. */
export type ChangeOut = {
  /**
   * It is in, accepted or kept Unsent: what another was refused, said on the line as this one was
   * sent, is said no more, on the line or late since. One refused meanwhile is said still.
   */
  accepted: () => void;
  /**
   * Whether the line says another change made since. A refusal is none, and one whose words have
   * gone, as those of a record out of the Trash, is said no more.
   */
  saidSince: () => boolean;
};

/** The undo, or Try again, of what the line says, on its way. */
export type UndoOut = ChangeOut & {
  /** The late refusals those words became as their column went, where they were a refusal. */
  late: () => LateRefusal[];
  /**
   * It is made: only what it undid goes from the line, said undone where it is a Reopen. What came
   * on the line meanwhile stays said.
   */
  undone: () => void;
  /** Its answer is in, whatever it was. */
  answered: () => void;
};

/** One Context's line. Said in place of what it said, it keeps the focus it had where it is drawn. */
export type AttentionLine = {
  said: Accessor<Said | null>;
  /** A change is in, and says this. */
  say: (shown: Said) => void;
  /** A Task was finished from its row, and the line says so. */
  sayFinish: (finish: Finish) => void;
  /**
   * A finish kept Unsent is in, whether it changed the Task given back or found it finished
   * already. A recurring Task's has made its next Occurrence: where the line still says that
   * finish, or was refused to undo it, it says the next Occurrence in place of Reopen.
   */
  finishSent: (finished: Task, changed: boolean) => void;
  /**
   * A change from the column was refused, in place of what the line said (`over`) to offer it. Said
   * still as the column goes, it is a late refusal from then on, by `goesLate`, its Try again on its
   * way or not. A Try again not sent (`isSent`) is no newer a refusal than the one it was to try
   * again, which a change sent under that one ends.
   */
  sayRefused: (
    shown: Said,
    goesLate: (out: boolean) => GoneLate,
    over?: { said: Said; isSent: boolean },
  ) => void;
  /** The words that offered an action refused late go, that refusal in their place. */
  givesWay: (shown: Said) => void;
  /** A change is sent from the column. */
  sends: () => ChangeOut;
  /**
   * The undo, or Try again, of what the line says is pressed: null while it is on its way already,
   * from whichever column it was pressed.
   */
  undoSent: (shown: Said) => UndoOut | null;
  /**
   * The Context is shown, as the person comes back to it: where the line says a record is in the
   * Trash, the record is read, and found back, as restored elsewhere, those words and their Restore
   * go. Not where it cannot be read, nor once another change is said, nor while that Restore is on
   * its way, whose answer says what became of it.
   */
  cameBack: (callTool: CallTool) => Promise<void>;
  /** The column drawn for the Context now, or null while another is shown. */
  column: () => ColumnDrawn | null;
  /** Called in a column's setup: it is the one drawn until it is disposed. */
  shows: (column: ColumnDrawn) => void;
};

/** A Context's line, the same for each column drawn for it. */
export const attentionLineIn = keptByContext(createAttentionLine);

// Told of a Context, shown or not, and said on its own line.
onSent((sent) => {
  if (sent.kind === "finish") attentionLineIn(sent.context).finishSent(sent.task, sent.changed);
});

// Tasks an Entry aimed at a Project made and could not put in it, said as a change made from a page
// is, with Try again. Nothing is undone: they stay made, where they are (section 8.3).
onNotPutIn((left) =>
  attentionLineIn(left.context).say(notPutInSaid(left, lateRefusalsIn(left.context))),
);

/** What a change refused says on the line, and once its column has gone, what it says late. */
type LineRefusal = { said: Said; goesLate: (out: boolean) => GoneLate; late?: GoneLate };

function createAttentionLine(): AttentionLine {
  const [said, setSaid] = createSignal<Said | null>(null);
  let column: ColumnDrawn | null = null;
  // The time zone of the column drawn last, for the days the line says.
  let timeZone = "UTC";
  // The finish the line says, so that one sent later can say what it became.
  let saidFinish: { said: Said; finish: Finish } | null = null;
  // What a change from the column was refused, while the line says it: until the person's next
  // change from the column, or another said in its place (section 8.3). A change sent under it holds
  // on to it, and ends it once it is in, gone late since too.
  let refusal: LineRefusal | null = null;
  // What the line said whose undo, or Try again, is on its way.
  let undoOut: Said | null = null;
  // How many changes made the line has said, and which of them it says now: 0 for none.
  let changesSaid = 0;
  let saysChange = 0;

  function set(shown: Said | null) {
    refusal = null;
    saysChange = 0;
    setSaid(shown);
  }
  function changeSaid() {
    changesSaid += 1;
    saysChange = changesSaid;
  }
  function replace(shown: Said | null) {
    if (column) column.focusKeeper.replaceLine(() => set(shown));
    else set(shown);
  }
  function empty() {
    if (column) column.focusKeeper.emptyLine(() => set(null));
    else set(null);
  }
  const cameBack = latestRead(async (current, callTool: CallTool) => {
    const shown = said();
    if (!shown?.inTrash) return;
    const back = await isInContext(current, callTool, shown.inTrash);
    if (back && said() === shown && undoOut !== shown) empty();
  });
  function sayFinish(finish: Finish) {
    const shown = finishSaid(finish, timeZone);
    saidFinish = { said: shown, finish };
    replace(shown);
  }
  /**
   * The recurring finish `shown` is said of, while it is Unsent and still to be answered: once in,
   * the line says its next Occurrence. One the server refused has none to say.
   */
  function finishToCome(shown: Said): Finish | null {
    if (saidFinish?.said !== shown) return null;
    const { finish } = saidFinish;
    return finish.task.recurrence !== null && unsentFinishOf(finish.task.id) ? finish : null;
  }
  function sends(): ChangeOut {
    const stood = refusal;
    const before = changesSaid;
    return {
      accepted() {
        if (stood === null) return;
        if (refusal === stood) set(null);
        stood.late?.end();
      },
      saidSince: () => saysChange > before,
    };
  }

  return {
    said,
    say(shown) {
      replace(shown);
      changeSaid();
    },
    sayFinish(finish) {
      sayFinish(finish);
      changeSaid();
    },
    finishSent(finished, changed) {
      if (saidFinish === null || said() !== saidFinish.said) return;
      const { finish } = saidFinish;
      if (finish.task.id !== finished.id || finish.task.recurrence === null) return;
      const same = saysChange;
      sayFinish({ ...finish, finished, changed });
      saysChange = same;
    },
    sayRefused(shown, goesLate, over) {
      const was = { refusal, saysChange };
      replace(shown);
      refusal = { said: shown, goesLate };
      if (over === undefined) return;
      // A recurring finish's Reopen refused while the finish is on its way is still that finish's
      // line: once it is in, it says the next Occurrence, with no Try again to reopen it.
      const finish = finishToCome(over.said);
      if (finish) {
        saidFinish = { said: shown, finish };
        saysChange = was.saysChange;
      }
      // Not sent, it is the refusal it was to try again, in other words.
      if (!over.isSent && was.refusal?.said === over.said) {
        refusal = Object.assign(was.refusal, refusal);
      }
    },
    givesWay(shown) {
      if (said() === shown) replace(null);
    },
    sends,
    undoSent(shown) {
      if (undoOut === shown) return null;
      undoOut = shown;
      const stood = refusal;
      const out = sends();
      return {
        ...out,
        late: () => stood?.late?.refusals ?? [],
        undone() {
          // Its words gone meanwhile, as ended by another change, it is said all the same.
          if (said() !== shown && said() !== null) return;
          if (shown.undone === undefined) return set(null);
          set({ text: shown.undone });
          changeSaid();
        },
        answered() {
          if (undoOut === shown) undoOut = null;
        },
      };
    },
    cameBack: cameBack.read,
    column: () => column,
    shows(drawn) {
      column = drawn;
      timeZone = drawn.timeZone;
      onCleanup(() => {
        if (column !== drawn) return;
        column = null;
        if (refusal === null) return;
        const ended = refusal;
        // A recurring finish's Reopen refused while the finish is on its way is still that finish's
        // line, as in `sayRefused`: offered late, it would reopen it once in, and leave two open.
        if (finishToCome(ended.said)) return;
        // Said by its reason alone, a refusal is a late one from now on.
        set(null);
        ended.late = ended.goesLate(undoOut === ended.said);
      });
    },
  };
}
