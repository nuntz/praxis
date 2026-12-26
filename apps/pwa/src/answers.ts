import type { Project, Task } from "@praxis/domain";
import { createSignal } from "solid-js";

/**
 * What the last answer to a finish or a Reopen of each Task gave, by the Task's id, and which answer
 * it was, counted from the first. An answer is in before the places that show its Task are read
 * again: each read notes how many answers were in as it was sent, so a Task it holds that was
 * answered since is shown as answered, until a read sent after the answer is shown. Counted as a
 * read is sent, not as it lands: one sent before the change may land after its answer.
 */
type Answers = { count: number; last: ReadonlyMap<string, { task: Task; at: number }> };

const [answers, setAnswers] = createSignal<Answers>({ count: 0, last: new Map() });

/** How many finishes and Reopens have been answered: what a read notes as it is sent. */
export const answersSoFar = () => answers().count;

/** A finish or a Reopen of this Task is answered: the Task as the server then said it is. */
export function answeredAs(task: Task) {
  setAnswers(({ count, last }) => {
    const at = count + 1;
    return { count: at, last: new Map(last).set(task.id, { task, at }) };
  });
}

/** A Task as a read gave it, sent with this many answers in, or as it has been answered since. */
export function asAnswered(task: Task, answersIn: number): Task {
  const answer = answers().last.get(task.id);
  return answer && answer.at > answersIn ? answer.task : task;
}

/** A Project as a read gave it, each of its Tasks as `asAnswered` has it. */
export function tasksAsAnswered(project: Project, answersIn: number): Project {
  const tasks = project.tasks.map((task) => asAnswered(task, answersIn));
  const same = tasks.every((task, at) => task === project.tasks[at]);
  return same ? project : { ...project, tasks };
}
