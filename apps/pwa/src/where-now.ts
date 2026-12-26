import type { RecordKind, ToolResult } from "@praxis/domain";
import { inTrash } from "./in-trash.ts";
import type { Current } from "./latest-read.ts";
import type { Opened } from "./open-key.ts";
import { type CallTool, SignInLapsed, Unreachable } from "./tools.ts";

/**
 * Where on the screen a record named elsewhere is shown: an Entry in the Journal, a Task or a
 * Project on its page in Attention, a Person, who has no place of their own, in the search narrowed
 * to them, and one deleted in the Trash, where its Restore is (ADR 0005: one way back, by ordinary
 * means).
 */
export type RecordShown =
  | { in: "journal"; entry: string }
  | { in: "page"; of: Opened }
  | { in: "person"; id: string; name: string }
  | { in: "trash"; id: string };

/**
 * Where a record is now: where the screen shows it, in the Context or in the Trash, or `neither`,
 * as once removed for good or moved to another Context, or `unknown`, as Praxis could not be
 * reached to say.
 */
export type WhereNow = RecordShown | "neither" | "unknown";

/**
 * Where a record is now, by its kind and its id, for a link to it, read as the link is followed and
 * never kept: wherever the change that names it left it, it may have been deleted, restored, moved
 * or removed for good since. It runs in the read `current` is of, whose caller drops the answer
 * once a later one overtook it.
 */
export async function whereNow(
  current: Current,
  callTool: CallTool,
  record: { kind: RecordKind; id: string },
): Promise<WhereNow> {
  try {
    const found = await inContext(current, callTool, record);
    if (found !== "neither" || !current()) return found;
    const trashed = await inTrash(current, callTool, record.id);
    if (trashed === null) return "unknown";
    return trashed ? { in: "trash", id: record.id } : "neither";
  } catch (error) {
    if (error instanceof Unreachable || error instanceof SignInLapsed) return "unknown";
    throw error;
  }
}

/**
 * Whether the Context holds a record, out of the Trash, read once of the record itself, since
 * Attention lists not every Task: false too where that cannot be read, or was overtaken.
 */
export async function isInContext(
  current: Current,
  callTool: CallTool,
  record: { kind: RecordKind; id: string },
): Promise<boolean> {
  try {
    const found = await inContext(current, callTool, record);
    return typeof found === "object";
  } catch (error) {
    if (error instanceof Unreachable || error instanceof SignInLapsed) return false;
    throw error;
  }
}

/** Where the Context shows a record: `neither` when it holds none of that id out of the Trash. */
async function inContext(
  current: Current,
  callTool: CallTool,
  { kind, id }: { kind: RecordKind; id: string },
): Promise<WhereNow> {
  /** What a read of the record found: where it is shown, unless it was refused. */
  const shownIf = <T>(result: ToolResult<T>, shown: (read: T) => RecordShown): WhereNow => {
    if (!current()) return "unknown";
    if (result.ok) return shown(result.value);
    return result.error.code === "not_found" ? "neither" : "unknown";
  };
  switch (kind) {
    case "entry":
      return shownIf(await callTool("get_entry", { id }), () => ({
        in: "journal",
        entry: id,
      }));
    case "task":
      return shownIf(await callTool("get_task", { id }), () => ({ in: "page", of: { kind, id } }));
    case "project":
      return shownIf(await callTool("get_project", { id }), () => ({
        in: "page",
        of: { kind, id },
      }));
    case "person":
      return shownIf(await callTool("get_person", { id }), ({ name }) => ({
        in: "person",
        id,
        name,
      }));
  }
}
