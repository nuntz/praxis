import type { ToolResult } from "@praxis/domain";
import { answeredAs } from "./answers.ts";
import type { LateRefusals, RefusedChange } from "./late-refusals.ts";
import { type ChangeSent, madeOrNot, type NotMade } from "./late-words.ts";
import { readAlone } from "./latest-read.ts";
import { type NotPutIn, putTasksIn } from "./next-task.ts";
import { type Opened, openKey } from "./open-key.ts";
import { type ChangeToSend, type PageChange, toolChange } from "./page-changes.ts";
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
export type LineAction = (callTool: CallTool, sending: () => void) => Promise<LineRefused | null>;

/** Why a line's action was refused, and where it sent several changes, each one refused with why. */
export type LineRefused = NotMade & { each?: RefusedChange[] };

/** What a change said in Attention's status line, and how to undo it, where it can be. */
export type Said = {
  text: string;
  /**
   * Undoes the change, or tries again what it could not do: null once that is done, or why it was
   * refused. `change` is the one it sends, by which it is named as refused late: once the column is
   * gone, or, where these words are a refusal's, from when it goes. One that sends several has none:
   * its words name what each is of, and it gives those refused itself.
   */
  undo?: LineUndo;
  /** The row an undo brings back, by its `data-open-key`, which the focus then goes to. */
  returnsTo?: string;
  /** What the line says once the undo is done: a Reopen is said, until another change. */
  undone?: string;
  /** The record it says is in the Trash, where it says so. */
  inTrash?: Opened;
  /** Said of a refusal, one of whose tries had no answer: it may have been made, whatever it says. */
  mayBeMade?: boolean;
};

/** What the line offers of what it said. */
export type LineUndo = { label: string; run: LineAction; change?: ChangeToSend };

/** What the line offers by one change: refused late, its Try again runs the same, and says as much. */
function offers(label: string, sent: ChangeSent, run: LineAction, undone?: string): LineUndo {
  return {
    label,
    run,
    change: {
      sent,
      holds: false,
      async send(callTool) {
        const notMade = await run(callTool, () => {});
        if (notMade) return { notMade };
        return { landed: undone === undefined ? {} : { says: { text: undone } } };
      },
    },
  };
}

/**
 * What a change refused from the column says: why alone, with Try again, which sends it again. Once
 * that is in, the line says what it undid (`undone`), or nothing, and a focus lost with it goes to
 * the row it brings back (`returnsTo`), as an undo's does; a finish sent again says its own, the
 * focus on its Reopen.
 */
export function refusedSaid(
  why: NotMade,
  {
    undo,
    returnsTo,
    undone,
    mayBeMade = false,
  }: Omit<Said, "text" | "undo"> & {
    undo?: Omit<LineUndo, "label"> | undefined;
  },
): Said {
  const shown: Said = { text: why.message, mayBeMade: mayBeMade || why.kind === "no answer" };
  if (undo !== undefined) shown.undo = { ...undo, label: "Try again" };
  if (returnsTo !== undefined) shown.returnsTo = returnsTo;
  if (undone !== undefined) shown.undone = undone;
  return shown;
}

/** The Reopen of a Task or a Project at its end, by its title or name, and what it says once made. */
export function reopening(
  of: Opened,
  named: string,
  run?: LineAction,
): { undone: string; undo: LineUndo } {
  const input = { id: of.id };
  const task = of.kind === "task";
  const undone = task ? reopenedSaid(named) : `Reopened ${named}.`;
  const sent: ChangeSent = { of, named, tool: task ? "reopen_task" : "reopen_project", input };
  const reopen: LineAction = (call) =>
    task ? reopenTask(call, of.id) : refusal(call("reopen_project", input));
  return { undone, undo: offers("Reopen", sent, run ?? reopen, undone) };
}

/** A write sent from the line: null once it is made, or why it was not. */
async function refusal(answer: Promise<ToolResult<unknown>>): Promise<NotMade | null> {
  const result = await madeOrNot(answer);
  return "notMade" in result ? result.notMade : null;
}

/** Reopen a Task from the line, its rows showing it so before their list is read again. */
async function reopenTask(callTool: CallTool, id: string): Promise<NotMade | null> {
  const result = await madeOrNot(callTool("reopen_task", { id }));
  if ("notMade" in result) return result.notMade;
  answeredAs(result.made.record);
  return null;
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
    undo: offers("Restore", { of, named, tool: "restore", input: { id: of.id } }, (call) =>
      restore(call, of),
    ),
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
  const back = await readAlone((current) => isInContext(current, callTool, of));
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
  const of: Opened = { kind: "task", id: task.id };
  return {
    text,
    returnsTo: openKey(of),
    ...reopening(of, task.title, async (call, sending) => {
      const unsent = unsentFinishOf(task.id);
      if (unsent === null) return reopenTask(call, task.id);
      if (beingSent() === unsent.id) return { kind: "not sent", message: FINISH_ON_ITS_WAY };
      sending();
      discardUnsent(unsent.id);
      return null;
    }),
  };
}

/**
 * What Tasks made but not put in their Project say, and how to try again to put them there. A
 * try refused is said in its place, naming those still not put in, and its Try again tries them;
 * refused late, each of those is a refusal of its own.
 */
export function notPutInSaid(
  { project, tasks: left }: NotPutIn,
  late: Pick<LateRefusals, "sentByLine">,
): Said {
  // Those still not put in, as each try leaves them, and whether one of its tries had no answer.
  let tasks = left;
  return {
    text: notPutInWords(tasks, project.name),
    undo: {
      label: "Try again",
      run: async (call) => {
        // Each takes its place in the order as this is pressed, though they are sent one after
        // another: one put elsewhere from its page before its turn is put here all the same.
        const tries = tasks.map((task) => ({ ...task, change: putIn(project, task) }));
        late.sentByLine(tries.map(({ change }) => change));
        const still = await putTasksIn(call, project.id, tries);
        tasks = still.map(({ task }) => task);
        const last = still.at(-1)?.why;
        if (last === undefined) return null;
        return {
          ...last,
          message: `${notPutInWords(tasks, project.name)} ${last.message}`,
          each: still.map(({ task: { change, mayBeIn }, why }) => ({
            change,
            why,
            mayBeMade: mayBeIn,
          })),
        };
      },
    },
  };
}

/** A Task put in a Project, as its page puts it there. */
function putIn(project: NotPutIn["project"], { id, title }: NotPutIn["tasks"][number]): PageChange {
  return toolChange(
    {
      of: { kind: "task", id },
      named: title,
      other: { kind: "project", name: project.name },
    },
    "move_task",
    { id, project_id: project.id },
    ({ record }) => ({ shows: { task: record } }),
  );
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
