import { type Day, nextOccurrence, type Task } from "@praxis/domain";
import { insertTask, insertTaskEvent, readTask, setRecurrence } from "./task-rows.ts";

/**
 * An open Task is being closed on `closedOn`: if it is recurring, its rule moves on to the next
 * Occurrence, made here at `at`, and this one becomes a plain Task. The day it was closed is today,
 * unless it was finished Unsent on an earlier day (section 4.6). The next carries the title, the
 * Project, the rule, the delegation, the Origin Entry and the gap in days from its Defer Date to
 * its Due Date; its waits and the References to it stay behind. Returns the next Occurrence, or
 * null when the Task was not recurring.
 */
export function makeNextOccurrence(
  sql: SqlStorage,
  closing: Task,
  { at, today, closedOn }: { at: number; today: Day; closedOn: Day },
): Task | null {
  const { recurrence, due_date: due, defer_date: defer } = closing;
  if (recurrence === null || due === null) return null;
  setRecurrence(sql, closing.id, null);
  const id = insertTask(sql, {
    title: closing.title,
    originEntry: closing.origin_entry,
    at,
    author: closing.author,
    project: closing.project,
    dates: nextOccurrence(recurrence, { due_date: due, defer_date: defer }, closedOn),
    recurrence,
  });
  const delegated = closing.state.is === "open" ? closing.state.delegated : null;
  if (delegated) insertTaskEvent(sql, id, { what: "delegated", at, to: delegated.to });
  return readTask(sql, id, today);
}
