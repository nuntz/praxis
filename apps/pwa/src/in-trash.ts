import type { ToolOutput } from "@praxis/domain";
import type { CallTool } from "./tools.ts";

/**
 * Whether the Trash holds a record, by itself or gone with another, read page by page from its
 * newest delete; null when a page of it could not be read. A record gone from a page that showed
 * it is in the Trash, or else gone another way, as moved to another Context.
 */
export async function inTrash(callTool: CallTool, id: string): Promise<boolean | null> {
  let cursor: string | null = null;
  do {
    const result = await callTool("list_trash", cursor === null ? {} : { cursor });
    if (!result.ok) return null;
    const listed: ToolOutput["list_trash"] = result.value;
    const holds = listed.items.some(
      (item) => item.record.id === id || item.went_with.some((record) => record.id === id),
    );
    if (holds) return true;
    cursor = listed.next_cursor;
  } while (cursor !== null);
  return false;
}
