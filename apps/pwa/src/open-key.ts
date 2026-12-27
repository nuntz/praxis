import type { RecordKind } from "@praxis/domain";

/**
 * The key a row of Attention, or of a page over it, is found by (`data-open-key`), so the focus can
 * come back to it once a page it opened closes or a read draws it afresh (section 8.3). A record
 * listed in one place has its own key, "task-<id>" or "project-<id>"; one a place can list twice,
 * as Due lists a Project the Projects section lists too, or the weeks ahead a Task on each of its
 * days, has where it is listed before it: "due-project-<id>", "ahead-due_date-task-<id>".
 */

/**
 * Where the weeks ahead list a row: a Project's key starts with it, and a Task's with it and the
 * date it is listed on, "ahead-due_date-task-<id>".
 */
export const AHEAD = "ahead";

/** The row with this key is one the weeks ahead list, drawn by their read and not Attention's. */
export function listedAhead(key: string): boolean {
  return key.startsWith(`${AHEAD}-`);
}

/** A row as it is found: by its key, and by its record's own key (`data-record`). */
export type KeyedRow = { key: string; record: string };

/** A Task or a Project, as a row shows it or a page is of it. */
export type Opened = { kind: "task" | "project"; id: string };

/** The key a row of this record is found by, where it is `listed` if a place lists it twice. */
export function openKey(record: { kind: RecordKind; id: string }, listed?: string): string {
  const own = `${record.kind}-${record.id}`;
  return listed === undefined ? own : `${listed}-${own}`;
}

/**
 * Of `rows`, the row with this key, or else one of the same record (its own key) listed elsewhere,
 * as a Project moved from Due to the Projects section is.
 */
export function rowOf(rows: KeyedRow[], key: string, record?: string): KeyedRow | undefined {
  return (
    rows.find((row) => row.key === key) ??
    (record === undefined ? undefined : rows.find((row) => row.record === record))
  );
}

/** The part the row with this key is found by, within `within`. */
export function keyedPart(within: ParentNode, key: string): HTMLElement | null {
  return within.querySelector<HTMLElement>(`[data-open-key="${key}"]`);
}

/** Every row drawn within `within` that has a key, in the order drawn. */
export function rowsIn(within: ParentNode): KeyedRow[] {
  return [...within.querySelectorAll<HTMLElement>(".attention-row [data-open-key]")].flatMap(
    (part) => {
      const { openKey: key, record } = part.dataset;
      return key === undefined || record === undefined ? [] : [{ key, record }];
    },
  );
}

/**
 * The part a row is found by, of the row `element` is in within `within`: the element itself, or
 * the part that opens its page where `element` is another control of it, as its round control.
 */
export function keyedPartOf(within: Element, element: Element): HTMLElement | null {
  if (!within.contains(element)) return null;
  return element.closest(".attention-row")?.querySelector<HTMLElement>("[data-open-key]") ?? null;
}
