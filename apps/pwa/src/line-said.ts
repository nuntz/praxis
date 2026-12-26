import type { ToolResult } from "@praxis/domain";
import { madeOrNot, type NotMade } from "./late-words.ts";
import { latestRead } from "./latest-read.ts";
import { type NotPutIn, putTasksIn } from "./next-task.ts";
import { type Opened, openKey } from "./open-key.ts";
import type { PageChange } from "./page-changes.ts";
import {
  FINISH_ON_ITS_WAY,
  type Finish,
  finishedSaid,
  madeNextOccurrence,
  reopenedSaid,
} from "./TaskItem.tsx";
import type { CallTool } from "./tools.ts";
import { beingSent, discardUnsent, unsentFinishOf } from "./unsent.ts";
import { isInContext } from "./where-now.ts";

/**
 * A way back, or a Try again, that the line offers: null once it is done, or why it was refused.
 * Its first call through `callTool` is the person's next change sent; one that makes its change
 * otherwise, as on this Device, says so with `sending`, and one that waits for an answer says none.
 */
export type LineAction = (callTool: CallTool, sending: () => void) => Promise<NotMade | null>;

/** What a change said in Attention's status line, and how to undo it, where it can be. */
export type Said = {
  text: string;
  /**
   * Undoes the change, or tries again what it could not do: null once that is done, or why it was
   * refused. `change` is the one it sends, by which it is named as refused late: once the column is
   * gone, or, where these words are a refusal's, from when it goes.
   */
  undo?: { label: string; run: LineAction; change?: PageChange };
  /** The row an undo brings back, by its `data-open-key`, which the focus then goes to. */
  returnsTo?: string;
  /** What the line says once the undo is done: a Reopen is said, until another change. */
  undone?: string;
  /** The record it says is in the Trash, where it says so. */
  inTrash?: Opened;
};

/** A write sent from the line: null once it is made, or why it was not. */
export async function refusal(answer: Promise<ToolResult<unknown>>): Promise<NotMade | null> {
  const result = await madeOrNot(answer);
  return "notMade" in result ? result.notMade : null;
}

/**
 * What a Task or a Project gone from its page says, `named` by its title or name: deleted from its
 * page or elsewhere while it was shown, it is in the Trash, with Restore; gone any other way, as
 * moved to another Context, it is no longer in this one, with nothing to undo here.
 */
export function goneSaid(of: Opened, named: string, trashed: boolean): Said {
  const shown = of.kind === "task" ? `“${named}”` : named;
  if (!trashed) return { text: `${shown} is no longer in this Context.` };
  return {
    text:
      of.kind === "task"
        ? `${shown} is in the Trash.`
        : `${shown} is in the Trash. Its Tasks stay, in no Project.`,
    undo: { label: "Restore", run: (call) => restore(call, of) },
    inTrash: of,
  };
}

/**
 * Restore a record from the line: null once it is back, or why it is not. Refused as not in the
 * Trash, one found back in the Context already, as restored elsewhere, is as was wanted.
 */
async function restore(callTool: CallTool, of: Opened): Promise<NotMade | null> {
  const why = await refusal(callTool("restore", { id: of.id }));
  if (why?.kind !== "refused" || why.code !== "not_found") return why;
  let back = false;
  await latestRead(async (current) => {
    back = await isInContext(current, callTool, of);
  }).read();
  return back ? null : why;
}

/**
 * What a finish from a row says: Finished, with Reopen, or for a Task with a Recurrence whose
 * finish has reached the server, the next Occurrence's Due Date and the day it is Deferred until,
 * since reopening the one finished would leave two open (section 3.5). A finish still Unsent is
 * undone by Reopen.
 */
export function finishSaid(finish: Finish, timeZone: string): Said {
  const { task } = finish;
  const text = finishedSaid(finish, timeZone);
  if (madeNextOccurrence(finish)) return { text };
  return {
    text,
    returnsTo: openKey({ kind: "task", id: task.id }),
    undone: reopenedSaid(task.title),
    undo: {
      label: "Reopen",
      run: async (call, sending) => {
        const unsent = unsentFinishOf(task.id);
        if (unsent === null) return refusal(call("reopen_task", { id: task.id }));
        if (beingSent() === unsent.id) return { kind: "not sent", message: FINISH_ON_ITS_WAY };
        sending();
        discardUnsent(unsent.id);
        return null;
      },
    },
  };
}

/**
 * What Tasks made but not put in their Project say, and how to try again to put them there. A
 * try refused is said in its place, naming those still not put in, and its Try again tries them.
 */
export function notPutInSaid({ project, tasks: left }: NotPutIn): Said {
  // Those still not put in, as each try leaves them.
  let tasks = left;
  return {
    text: notPutInWords(tasks, project.name),
    undo: {
      label: "Try again",
      run: async (call) => {
        const still = await putTasksIn(call, project.id, tasks);
        tasks = still.map(({ task }) => task);
        const last = still.at(-1)?.why;
        if (last === undefined) return null;
        return { ...last, message: `${notPutInWords(tasks, project.name)} ${last.message}` };
      },
    },
  };
}

/** What Tasks made but not put in their Project say: "“<title>” was made but not put in <Project>." */
function notPutInWords(tasks: NotPutIn["tasks"], project: string): string {
  const titles = tasks.map((task) => `“${task.title}”`);
  const named =
    titles.length === 1
      ? titles[0]
      : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
  return `${named} ${titles.length === 1 ? "was" : "were"} made but not put in ${project}.`;
}
