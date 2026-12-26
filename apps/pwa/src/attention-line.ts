import type { Task } from "@praxis/domain";
import { type Accessor, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import type { FocusKeeper } from "./focus-keeper.ts";
import type { LateRefusal } from "./late-refusals.ts";
import { latestRead } from "./latest-read.ts";
import { finishSaid, notPutInSaid, type Said } from "./line-said.ts";
import { onNotPutIn } from "./next-task.ts";
import type { Finish } from "./TaskItem.tsx";
import type { CallTool } from "./tools.ts";
import { onSent } from "./unsent.ts";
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

/** The undo, or Try again, of what the line says, on its way. */
export type UndoSent = {
  /** The late refusal those words became as their column went, where they were a refusal. */
  late: () => LateRefusal | null;
  /** Its answer is in, whatever it was. */
  answered: () => void;
};

/** One Context's line. Said in place of what it said, it keeps the focus it had where it is drawn. */
export type AttentionLine = {
  said: Accessor<Said | null>;
  /** A change is in, and says this. */
  say: (shown: Said) => void;
  /** A Task was finished from its row, and the line says so, with its days in this time zone. */
  sayFinish: (finish: Finish, timeZone: string) => void;
  /**
   * A finish kept Unsent is in, whether it changed the Task given back or found it finished
   * already. A recurring Task's has made its next Occurrence: where the line still says that
   * finish, or was refused to undo it, it says the next Occurrence in place of Reopen.
   */
  finishSent: (finished: Task, changed: boolean) => void;
  /**
   * A change from the column was refused, in place of what the line said (`over`) to offer it. Said
   * still as the column goes, it is a late refusal from then on, by `goesLate`, its Try again on its
   * way or not; with none, as its words name what they are of already, it stays as it is.
   */
  sayRefused: (shown: Said, over?: Said, goesLate?: (out: boolean) => LateRefusal) => void;
  /** The words that offered an action refused late go, that refusal in their place. */
  givesWay: (shown: Said) => void;
  /** The refusal last said, unless it was ended. */
  refusal: () => Said | null;
  /** The person made another change from the column: what one was refused is said no more. */
  endRefusal: () => void;
  /**
   * The undo, or Try again, of what the line says is pressed: null while it is on its way already,
   * from whichever column it was pressed.
   */
  undoSent: (shown: Said) => UndoSent | null;
  /**
   * The undo of this is made: only what it undid goes from the line, said undone where it is a
   * Reopen. A change said meanwhile stays said.
   */
  undone: (shown: Said) => void;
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
onNotPutIn((left) => attentionLineIn(left.context).say(notPutInSaid(left)));

function createAttentionLine(): AttentionLine {
  const [said, setSaid] = createSignal<Said | null>(null);
  let column: ColumnDrawn | null = null;
  // The finish the line says, so that one sent later can say what it became, in the time zone of
  // the column drawn last.
  let saidFinish: { said: Said; finish: Finish; timeZone: string } | null = null;
  // What a change from the column was refused, while the line says it: until the person's next
  // change from the column, or another said in its place (section 8.3).
  let refusal: { said: Said; goesLate?: ((out: boolean) => LateRefusal) | undefined } | null = null;
  // What the line said whose undo, or Try again, is on its way, and the late refusal it became.
  let undoOut: { said: Said; late: LateRefusal | null } | null = null;
  // A refusal ended with its column while its Try again was out, until another change is said: made
  // since, it says what it undid all the same.
  let endedOut: Said | null = null;

  function set(shown: Said | null) {
    endedOut = null;
    setSaid(shown);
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
    if (back && said() === shown && undoOut?.said !== shown) empty();
  });
  function sayFinish(finish: Finish, timeZone: string) {
    const shown = finishSaid(finish, timeZone);
    saidFinish = { said: shown, finish, timeZone };
    replace(shown);
  }
  function endRefusal() {
    if (refusal !== null && said() === refusal.said) set(null);
    refusal = null;
  }

  return {
    said,
    say: replace,
    sayFinish,
    finishSent(finished, changed) {
      if (saidFinish === null || said() !== saidFinish.said) return;
      const { finish, timeZone } = saidFinish;
      if (finish.task.id !== finished.id || finish.task.recurrence === null) return;
      sayFinish({ ...finish, finished, changed }, timeZone);
    },
    sayRefused(shown, over, goesLate) {
      // A recurring finish's Reopen refused while the finish is on its way is still that finish's
      // line: once it is in, it says the next Occurrence, with no Try again to reopen it.
      if (over !== undefined && saidFinish?.said === over) {
        saidFinish = { ...saidFinish, said: shown };
      }
      refusal = { said: shown, goesLate };
      replace(shown);
    },
    givesWay(shown) {
      if (said() === shown) replace(null);
    },
    refusal: () => refusal?.said ?? null,
    endRefusal,
    undoSent(shown) {
      if (undoOut?.said === shown) return null;
      const out: NonNullable<typeof undoOut> = { said: shown, late: null };
      undoOut = out;
      return {
        late: () => out.late,
        answered() {
          if (undoOut === out) undoOut = null;
        },
      };
    },
    undone(shown) {
      if (said() !== shown && endedOut !== shown) return;
      set(shown.undone === undefined ? null : { text: shown.undone });
    },
    cameBack: cameBack.read,
    column: () => column,
    shows(drawn) {
      column = drawn;
      if (saidFinish !== null) saidFinish = { ...saidFinish, timeZone: drawn.timeZone };
      onCleanup(() => {
        if (column !== drawn) return;
        column = null;
        // Said by its reason alone, a refusal is a late one from now on.
        const goesLate = refusal?.goesLate;
        if (refusal === null || goesLate === undefined || said() !== refusal.said) return;
        const ended = refusal.said;
        // A recurring finish's Reopen refused while the finish is on its way is still that finish's
        // line, as in `sayRefused`: offered late, it would reopen it once in, and leave two open.
        if (saidFinish?.said === ended && saidFinish.finish.task.recurrence !== null) return;
        endRefusal();
        const out = undoOut?.said === ended ? undoOut : null;
        const late = goesLate(out !== null);
        if (out === null) return;
        out.late = late;
        endedOut = ended;
      });
    },
  };
}
