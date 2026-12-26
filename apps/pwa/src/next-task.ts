import type { Entry, Project, Task } from "@praxis/domain";
import { createSignal } from "solid-js";
import { madeOrNot, type NotMade } from "./late-words.ts";
import type { CallTool } from "./tools.ts";

// A Project's page with no open Task offers to write its next Task (section 8.3). A Task is made
// only with an Entry, and a Project has no Entry of its own, so the page aims the Journal's
// composer at the Project for one Entry, and every Task that Entry makes is put in it once the
// Entry is recorded. The aim is the screen's intent, not a rule of the model: nothing of it is in
// the words, and an Entry written any other way is recorded as any Entry is.

/** A Project as the aim names it. */
export type ProjectNamed = Pick<Project, "id" | "name">;

/** A Task as what is said of it names it. */
export type TaskTitled = Pick<Task, "id" | "title">;

/** The Project the composer's next Entry is written for, in the Context it is of. */
export type Aim = { context: string; project: ProjectNamed };

const [wanted, setWanted] = createSignal<Aim | null>(null);

/** Aim the composer at a Project, as it next shows, or now if it is shown. */
export const aimComposer: (aim: Aim) => void = setWanted;

/**
 * The aim asked for, for the composer of this Context, which it then has: asked once, it is given
 * once. One asked for another Context is let go, since it is of a Project there.
 */
export function takeAim(context: string): Aim | null {
  const aim = wanted();
  if (aim === null) return null;
  setWanted(null);
  return aim.context === context ? aim : null;
}

/** A Task not put in a Project, or that may be in it all the same, a try of it left with no answer. */
export type TaskLeft = TaskTitled & { mayBeIn: boolean };

/** Tasks an aimed Entry made that were not put in its Project. */
export type NotPutIn = Aim & { tasks: TaskLeft[] };

const listeners = new Set<(left: NotPutIn) => void>();

/** Hear of Tasks made but not put in their Project, as Attention says them. */
export function onNotPutIn(listener: (left: NotPutIn) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Put every Task an aimed Entry made in the Project it was aimed at. Those that could not be are
 * told to whoever hears, together; nothing is undone.
 */
export async function putTasksMadeIn(callTool: CallTool, aim: Aim, entry: Entry): Promise<void> {
  const left = await putTasksIn(callTool, aim.project.id, entry.tasks);
  if (left.length === 0) return;
  const tasks = left.map(({ task }) => task);
  for (const listener of listeners) listener({ ...aim, tasks });
}

/**
 * Put each Task in a Project, with `move_task`, one after another: those still not in it, each with
 * why. One not `wanted` there any more as its turn comes is left where it is, and is not among them.
 */
export async function putTasksIn<T extends TaskTitled & Partial<TaskLeft>>(
  callTool: CallTool,
  projectId: string,
  tasks: T[],
  wanted: (task: T) => boolean = () => true,
): Promise<{ task: T & TaskLeft; why: NotMade }[]> {
  const left: { task: T & TaskLeft; why: NotMade }[] = [];
  for (const task of tasks) {
    if (!wanted(task)) continue;
    const answer = await madeOrNot(callTool("move_task", { id: task.id, project_id: projectId }));
    if (!("notMade" in answer)) continue;
    const why = answer.notMade;
    const mayBeIn = (task.mayBeIn ?? false) || why.kind === "no answer";
    left.push({ task: { ...task, mayBeIn }, why });
  }
  return left;
}
