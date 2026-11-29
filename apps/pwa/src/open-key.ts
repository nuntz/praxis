/**
 * The key a row of Attention, or of a page over it, is found by (`data-open-key`), so the focus can
 * come back to it once a page it opened closes or a read draws it afresh (section 8.3). A record
 * listed in one place has its own key, "task-<id>" or "project-<id>"; one a place can list twice,
 * as Due lists a Project the Projects section lists too, or the weeks ahead a Task on each of its
 * days, has where it is listed before it: "due-project-<id>", "ahead-due_date-task-<id>".
 */

/** A Task or a Project, as a row shows it or a page is of it. */
export type Opened = { kind: "task" | "project"; id: string };

/** The key a row of this record is found by, where it is `listed` if a place lists it twice. */
export function openKey(record: Opened, listed?: string): string {
  const own = `${record.kind}-${record.id}`;
  return listed === undefined ? own : `${listed}-${own}`;
}

/**
 * The row with this key, or else one of the same record (`data-record`, its own key) listed
 * elsewhere, as a Project moved from Due to the Projects section is.
 */
export function rowOf(within: ParentNode, key: string, record?: string): HTMLElement | null {
  return (
    within.querySelector<HTMLElement>(`[data-open-key="${key}"]`) ??
    (record === undefined ? null : within.querySelector<HTMLElement>(`[data-record="${record}"]`))
  );
}
