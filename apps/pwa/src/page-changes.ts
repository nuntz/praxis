import type { Project, Task, ToolInput, ToolName, ToolOutput, ToolResult } from "@praxis/domain";
import { createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import { type ChangeSent, madeOrNot, type NotMade } from "./late-words.ts";
import type { Said } from "./line-said.ts";
import { type Opened, openKey } from "./open-key.ts";
import { type Finish, type FinishRefused, finishAgain } from "./TaskItem.tsx";
import type { CallTool } from "./tools.ts";

/** What a change made from a page, a row or the line does on the screen once it is in. */
export type Landed = {
  /** The record as the answer gave it, shown where its own page is the one shown. */
  shows?: { task: Task } | { project: Project };
  /** What the line at Attention's top says, where the change says anything. */
  says?: Said;
  /** A Task finished as from its row, which that line says. */
  finished?: Finish;
  /** The record has left Attention: every page of it closes. */
  leaves?: true;
  /** The Project a Task was turned into, whose page takes the Task's place. */
  turnedInto?: Project;
};

/**
 * A change made from a Task's or a Project's page, whole: refused once its page is gone, it is named
 * and sent again from here, by whatever column is then drawn for its Context (section 8.3). A
 * change made from the column is one too, by a row or by what its line offers, refused once the
 * column is gone.
 */
export type PageChange = {
  /** What was asked, as its words name it. */
  sent: ChangeSent;
  /** Its place among the changes made, in the order they were sent. */
  order: number;
  /** Whether it holds its record's pages while it is on its way: one whose answer moves them. */
  holds: boolean;
  /** Send it, or send it again. */
  send: (callTool: CallTool) => Promise<{ landed: Landed } | { notMade: NotMade }>;
};

/** A change that takes its place in the order as it is sent. */
export type ChangeToSend = Omit<PageChange, "order">;

let changesMade = 0;

/** The next place in the order changes are sent, whichever column or page each is sent from. */
export function nextInOrder(): number {
  changesMade += 1;
  return changesMade;
}

/** A change with its place in the order they were sent. */
export function pageChange(change: ChangeToSend): PageChange {
  return { ...change, order: nextInOrder() };
}

/**
 * A change one of the Context's tools makes to a record, `of` it and `named` as it was sent, and
 * what its answer does once it is in.
 */
export function toolChange<N extends ToolName>(
  record: Pick<ChangeSent, "of" | "named" | "other">,
  tool: N,
  input: ToolInput<N>,
  lands: (answer: ToolOutput[N]) => Landed,
  { holds = true } = {},
): PageChange {
  return pageChange({
    // The input is the tool's own, which the compiler cannot tell of a tool given by its type.
    sent: { ...record, tool, input } as ChangeSent,
    holds,
    async send(callTool) {
      // A Context tool's input and output are its own, whatever the caller also reaches.
      const call = callTool as unknown as (
        tool: N,
        input: ToolInput<N>,
      ) => Promise<ToolResult<ToolOutput[N]>>;
      const answer = await madeOrNot(call(tool, input));
      return "made" in answer ? { landed: lands(answer.made) } : answer;
    },
  });
}

/**
 * A round control's finish or Reopen, refused, as the change to send again with its control gone.
 * A finish `fromRow`, of Attention or the weeks ahead, is said once made as one from its row is.
 */
export function finishChange(
  contextId: string,
  { task, finish }: FinishRefused,
  { fromRow = false } = {},
): PageChange {
  const { id, title } = task;
  return pageChange({
    sent: {
      of: { kind: "task", id },
      named: title,
      tool: finish ? "finish_task" : "reopen_task",
      input: { id },
    },
    holds: false,
    async send(callTool) {
      const answer = await finishAgain(contextId, callTool, task, finish);
      if ("notMade" in answer) return answer;
      const { made } = answer;
      const landed: Landed = made ? { shows: { task: made.task } } : {};
      if (finish && fromRow) {
        landed.finished = { task, finished: made?.task ?? null, changed: made?.changed ?? false };
      }
      return { landed };
    },
  });
}

/**
 * What the answer to a change made from a page does in the panel of pages open over Attention as it
 * comes, which may be another than the one it was sent from (section 8.3).
 */
export type ShownPanel = {
  /** Show a Task or a Project as the answer gave it, where its own page is the one shown. */
  place: (record: { task: Task } | { project: Project }) => void;
  /** Close every page of this record, with any choice open over it. */
  leave: (of: Opened) => void;
  /** Put the page of the Project made from a Task in its Task's place: false where that is not shown. */
  turnInto: (from: Opened, made: Project) => boolean;
};

/**
 * The changes made from the pages over Attention whose answer is out, by the record each was sent
 * for, and the panel now shown. Kept here, by Context, and not by the panel or the column: the
 * person can open another record's page meanwhile and close it, which disposes the panel, or switch
 * to another Context and back, which disposes the column too, as a new time zone does, then open
 * the first again.
 */
export type PageChanges = {
  /** Whether this record's pages are held, a change made from one of them on its way. */
  holds: (of: Opened) => boolean;
  /** A change is sent: this record's pages are held until what this returns is called. */
  hold: (of: Opened) => () => void;
  /** The answer to a change is in that had this record leave Attention, and says where it went. */
  left: (of: Opened) => void;
  /** How many such answers have come: one more since a read was sent, that read has none to say. */
  timesLeft: (of: Opened) => number;
  /** The panel shown now, or null while no page is. */
  panel: () => ShownPanel | null;
  /** Called in a panel's setup: it is the one shown until it is disposed. */
  shows: (panel: ShownPanel) => void;
};

/** A Context's changes on their way, the same for each column drawn for it. */
export const pageChangesIn = keptByContext(createPageChanges);

function createPageChanges(): PageChanges {
  // The records whose pages are held, by their own keys.
  const [held, setHeld] = createSignal<ReadonlySet<string>>(new Set());
  // How many times each record has left by a change's answer, by its key.
  const lefts = new Map<string, number>();
  const timesLeft = (of: Opened) => lefts.get(openKey(of)) ?? 0;
  let shown: ShownPanel | null = null;
  return {
    holds: (of) => held().has(openKey(of)),
    hold(of) {
      const key = openKey(of);
      setHeld((records) => new Set(records).add(key));
      return () => setHeld((records) => new Set([...records].filter((each) => each !== key)));
    },
    left: (of) => void lefts.set(openKey(of), timesLeft(of) + 1),
    timesLeft,
    panel: () => shown,
    shows(panel) {
      shown = panel;
      onCleanup(() => {
        if (shown === panel) shown = null;
      });
    },
  };
}
