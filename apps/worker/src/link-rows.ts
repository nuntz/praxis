import {
  type Anchor,
  anchorIn,
  type Effect,
  type Entry,
  failure,
  followEdit,
  type Link,
  type LinkTarget,
  liesWithin,
  linkKind,
  type NewLink,
  type NewLinkTarget,
  summarizeWords,
  type ToolResult,
} from "@praxis/domain";
import { insertPerson, personEffect } from "./person-rows.ts";
import { insertProject, projectEffect } from "./project-rows.ts";
import { tableOf } from "./record-tables.ts";

type LinkRow = {
  entry: string;
  to_kind: LinkTarget["kind"];
  to_id: string;
  anchor_start: number | null;
  anchor_end: number | null;
  anchor_text: string | null;
  /** The title or name of the record it names, read with it. */
  target_name: string;
  /** 1 while the record it names is in the Trash, when the link is dormant. */
  dormant: number;
};

/** An Entry's id and its words, against which its links' anchors are read. */
type EntryWords = Pick<Entry, "id" | "words">;

/**
 * Whether a link can be added to an Entry with these words: its anchor lies within them, and the
 * record it names is in this Context. One in the Trash is linked dormant, as `keepableLinks` keeps
 * it (section 4.8). Checked before anything is written, since a failed call changes nothing.
 */
export function checkLink(
  sql: SqlStorage,
  words: string,
  { to, anchor }: NewLink,
): ToolResult<null> {
  if (anchor && !liesWithin(words, anchor)) {
    return failure(
      "invalid_input",
      `An anchor is a span of the words, which end at ${words.length}.`,
    );
  }
  if (!isNew(to) && !kept(sql, to)) {
    return failure("not_found", `No such ${to.kind} in this Context.`);
  }
  return { ok: true, value: null };
}

/**
 * The links that can be kept beside new words, which are never refused for a link (section
 * 4.8): one naming a record not in this Context is not kept, and an anchor past the words' end
 * is not, so its link is kept without one. One naming a record in the Trash is kept dormant.
 */
export function keepableLinks(sql: SqlStorage, words: string, links: NewLink[]): NewLink[] {
  return links.flatMap(({ to, anchor }) => {
    if (!isNew(to) && !kept(sql, to)) return [];
    return [{ to, anchor: anchor && liesWithin(words, anchor) ? anchor : undefined }];
  });
}

/** Whether a record a link names is in this Context, in the Trash or not. */
function kept(sql: SqlStorage, to: LinkTarget): boolean {
  return sql.exec(`SELECT 1 FROM ${tableOf[to.kind]} WHERE id = ?`, to.id).toArray().length > 0;
}

/**
 * Keep links beside an Entry's words, each anchor with the text it spans, making first any new
 * Person or Project one names. Returns the Effects of the records made. Check them first.
 */
export function insertLinks(
  sql: SqlStorage,
  entry: EntryWords,
  links: NewLink[],
  at: number,
): Effect[] {
  const made: Effect[] = [];
  for (const { to, anchor } of links) {
    const target = isNew(to) ? makeTarget(sql, to, at) : to;
    if (isNew(to)) made.push(madeEffect(target, to.name));
    sql.exec(
      `INSERT INTO entry_links (entry, to_kind, to_id, anchor_start, anchor_end, anchor_text)
       VALUES (?, ?, ?, ?, ?, ?)`,
      entry.id,
      target.kind,
      target.id,
      anchor?.start ?? null,
      anchor?.end ?? null,
      anchor ? entry.words.slice(anchor.start, anchor.end) : null,
    );
  }
  return made;
}

/**
 * Remove the links from an Entry to a record: every one, or given an anchor the one at that span
 * of its words now, and given `null` the one with no anchor, each as a read shows it, so two alike
 * that it reads as one go together. Returns whether there was one.
 */
export function deleteLinks(
  sql: SqlStorage,
  entry: EntryWords,
  to: LinkTarget,
  anchor: Anchor | null | undefined,
): boolean {
  if (anchor === undefined) {
    return (
      sql.exec(
        `DELETE FROM entry_links WHERE entry = ? AND to_kind = ? AND to_id = ?`,
        entry.id,
        to.kind,
        to.id,
      ).rowsWritten > 0
    );
  }
  // Every row alike goes, as a read shows them as one link.
  const alike = sql
    .exec<Pick<LinkRow, "anchor_start" | "anchor_end" | "anchor_text"> & { seq: number }>(
      `SELECT seq, anchor_start, anchor_end, anchor_text FROM entry_links
       WHERE entry = ? AND to_kind = ? AND to_id = ?`,
      entry.id,
      to.kind,
      to.id,
    )
    .toArray()
    .filter((row) => sameSpan(anchorAsRead(row, entry.words), anchor))
    .map(({ seq }) => seq);
  sql.exec(
    `DELETE FROM entry_links WHERE seq IN (SELECT value FROM json_each(?))`,
    JSON.stringify(alike),
  );
  return alike.length > 0;
}

/** Whether two anchors are the same span, or both none. */
export function sameSpan(one: Anchor | null, other: Anchor | null): boolean {
  return one === null || other === null
    ? one === other
    : one.start === other.start && one.end === other.end;
}

/**
 * The links of each of these Entries, in the order they were added, read against their words. Two
 * alike, to one record at one span or both with none, are read as one, where it was first added.
 */
export function linksOf(sql: SqlStorage, entries: EntryWords[]): Map<string, Link[]> {
  const words = new Map(entries.map((entry) => [entry.id, entry.words]));
  const rows = sql
    .exec<LinkRow>(
      `SELECT l.*, coalesce(t.title, p.name, pe.name) AS target_name,
         EXISTS (SELECT 1 FROM trashed WHERE record_id = l.to_id) AS dormant
       FROM entry_links l
       LEFT JOIN tasks t ON l.to_kind = 'task' AND t.id = l.to_id
       LEFT JOIN projects p ON l.to_kind = 'project' AND p.id = l.to_id
       LEFT JOIN persons pe ON l.to_kind = 'person' AND pe.id = l.to_id
       WHERE l.entry IN (SELECT value FROM json_each(?))
       ORDER BY l.seq`,
      JSON.stringify([...words.keys()]),
    )
    .toArray();
  const links = new Map<string, Link[]>();
  for (const row of rows) {
    const link = toLink(row, words.get(row.entry) ?? "");
    const kept = links.get(row.entry) ?? [];
    const alike = kept.some(
      (each) =>
        each.to.kind === link.to.kind &&
        each.to.id === link.to.id &&
        sameSpan(each.anchor, link.anchor),
    );
    if (!alike) links.set(row.entry, [...kept, link]);
  }
  return links;
}

/** A link's anchor as a read shows it: none where its kept span no longer holds its text. */
function anchorAsRead(
  row: Pick<LinkRow, "anchor_start" | "anchor_end" | "anchor_text">,
  words: string,
): Anchor | null {
  return row.anchor_start === null || row.anchor_end === null || row.anchor_text === null
    ? null
    : anchorIn(words, { start: row.anchor_start, end: row.anchor_end, text: row.anchor_text });
}

function toLink(row: LinkRow, words: string): Link {
  const to = { kind: row.to_kind, id: row.to_id };
  return {
    kind: linkKind(to),
    to: {
      ...to,
      summary: summarizeWords(row.target_name),
      ...(row.dormant === 1 ? { deleted: true as const } : {}),
    },
    anchor: anchorAsRead(row, words),
  };
}

function isNew(to: LinkTarget | NewLinkTarget): to is NewLinkTarget {
  return to.kind === "new_person" || to.kind === "new_project";
}

function makeTarget(sql: SqlStorage, to: NewLinkTarget, at: number): LinkTarget {
  return to.kind === "new_person"
    ? { kind: "person", id: insertPerson(sql, { name: to.name, at }) }
    : { kind: "project", id: insertProject(sql, { name: to.name, dueDate: null, at }) };
}

function madeEffect(target: LinkTarget, name: string): Effect {
  const record = { id: target.id, name };
  return target.kind === "person" ? personEffect(record, "made") : projectEffect(record, "made");
}

/**
 * Move each anchored link of an Entry with a change to its words from `before` to `after`, to
 * where the text it spans now is. A link whose span the change inserted into or deleted from
 * stays on the Entry without its anchor (section 3.2); only a draft's pick is dropped.
 */
export function followAnchors(sql: SqlStorage, entry: string, before: string, after: string) {
  const rows = sql
    .exec<{ seq: number; anchor_start: number; anchor_end: number; anchor_text: string }>(
      `SELECT seq, anchor_start, anchor_end, anchor_text FROM entry_links
       WHERE entry = ? AND anchor_start IS NOT NULL`,
      entry,
    )
    .toArray();
  const held = rows.flatMap((row) => {
    const anchor = anchorIn(before, {
      start: row.anchor_start,
      end: row.anchor_end,
      text: row.anchor_text,
    });
    return anchor ? [{ seq: row.seq, anchor }] : [];
  });
  const followed = followEdit(
    before,
    after,
    held.map(({ anchor }) => anchor),
  );
  const movedTo = new Map(held.map(({ seq }, i) => [seq, followed[i]]));
  for (const row of rows) {
    const moved = movedTo.get(row.seq);
    if (!moved) {
      sql.exec(
        `UPDATE entry_links SET anchor_start = NULL, anchor_end = NULL, anchor_text = NULL
         WHERE seq = ?`,
        row.seq,
      );
    } else if (moved.start !== row.anchor_start) {
      sql.exec(
        `UPDATE entry_links SET anchor_start = ?, anchor_end = ? WHERE seq = ?`,
        moved.start,
        moved.end,
        row.seq,
      );
    }
  }
}
