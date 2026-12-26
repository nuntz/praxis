import { type Accessor, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import type { FocusKeeper } from "./focus-keeper.ts";
import { finishSaid, type Said } from "./line-said.ts";
import type { Finish } from "./TaskItem.tsx";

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
  focusKeeper: Pick<FocusKeeper, "replaceLine" | "undoing" | "undone">;
  /** Read each of its views afresh: settled once Attention's own is read. */
  read: () => Promise<void>;
};

/** One Context's line. Said in place of what it said, it keeps the focus it had where it is drawn. */
export type AttentionLine = {
  said: Accessor<Said | null>;
  /** A change is in, and says this. */
  say: (shown: Said) => void;
  /** A Task was finished from its row, and the line says so, with its days in this time zone. */
  sayFinish: (finish: Finish, timeZone: string) => void;
  /** The finish the line says, or was refused to undo, while it does. */
  finish: () => Finish | null;
  /** A change from the column was refused, in place of what the line said (`over`) to offer it. */
  sayRefused: (shown: Said, over?: Said) => void;
  /** The refusal last said, unless it was ended. */
  refusal: () => Said | null;
  /** The person made another change from the column: what one was refused is said no more. */
  endRefusal: () => void;
  /**
   * The undo, or Try again, of what the line says is pressed: null while it is on its way already,
   * from whichever column it was pressed, or what to call once it is answered.
   */
  undoSent: (shown: Said) => (() => void) | null;
  /**
   * The undo of this is made: only what it undid goes from the line, said undone where it is a
   * Reopen. A change said meanwhile stays said.
   */
  undone: (shown: Said) => void;
  /** The column drawn for the Context now, or null while another is shown. */
  column: () => ColumnDrawn | null;
  /** Called in a column's setup: it is the one drawn until it is disposed. */
  shows: (column: ColumnDrawn) => void;
};

/** A Context's line, the same for each column drawn for it. */
export const attentionLineIn = keptByContext(createAttentionLine);

function createAttentionLine(): AttentionLine {
  const [said, setSaid] = createSignal<Said | null>(null);
  let column: ColumnDrawn | null = null;
  // The finish the line says, so that one sent later can say what it became.
  let saidFinish: { said: Said; finish: Finish } | null = null;
  // What a change from the column was refused, while the line says it: until the person's next
  // change from the column, or another said in its place (section 8.3).
  let refusal: Said | null = null;
  // What the line said whose undo, or Try again, is on its way.
  let undoOut: Said | null = null;
  // A refusal ended with its column while its Try again was out, until another change is said: made
  // since, it says what it undid all the same.
  let endedOut: Said | null = null;

  function set(shown: Said | null) {
    endedOut = null;
    setSaid(shown);
  }
  function replace(shown: Said) {
    if (column) column.focusKeeper.replaceLine(() => set(shown));
    else set(shown);
  }
  function endRefusal() {
    if (refusal !== null && said() === refusal) set(null);
    refusal = null;
  }

  return {
    said,
    say: replace,
    sayFinish(finish, timeZone) {
      const shown = finishSaid(finish, timeZone);
      saidFinish = { said: shown, finish };
      replace(shown);
    },
    finish: () => (saidFinish !== null && said() === saidFinish.said ? saidFinish.finish : null),
    sayRefused(shown, over) {
      // A recurring finish's Reopen refused while the finish is on its way is still that finish's
      // line: once it is in, it says the next Occurrence, with no Try again to reopen it.
      if (over !== undefined && saidFinish?.said === over) {
        saidFinish = { ...saidFinish, said: shown };
      }
      refusal = shown;
      replace(shown);
    },
    refusal: () => refusal,
    endRefusal,
    undoSent(shown) {
      if (undoOut === shown) return null;
      undoOut = shown;
      return () => {
        if (undoOut === shown) undoOut = null;
      };
    },
    undone(shown) {
      if (said() !== shown && endedOut !== shown) return;
      set(shown.undone === undefined ? null : { text: shown.undone });
    },
    column: () => column,
    shows(drawn) {
      column = drawn;
      onCleanup(() => {
        if (column !== drawn) return;
        column = null;
        // Said by its reason alone, a refusal ends with its column until it is a late one from then
        // on: #674 has it so for a row's, #675 for the line's own actions'.
        const ended = refusal !== null && said() === refusal ? refusal : null;
        endRefusal();
        if (ended !== null && undoOut === ended) endedOut = ended;
      });
    },
  };
}
