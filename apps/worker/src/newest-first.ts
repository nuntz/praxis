import { failure, PAGE_SIZE, rankedByName, type ToolResult } from "@praxis/domain";

/** A page of rows read newest first, and the cursor to the next, or null on the last page. */
export type RowPage<R> = { rows: R[]; next_cursor: string | null };

/**
 * One page of a list read newest first by order of arrival (`seq`), 50 to a page, from a cursor
 * this list gave. `read` gives the rows before a `seq`, newest first, and `keep` narrows them
 * where SQL cannot, such as a Connection's calls that only read. Rows are read only until a page
 * and one more are kept, to learn whether another page follows.
 */
export function newestFirst<R extends { seq: number }>(
  list: string,
  cursor: string | undefined,
  read: (before: number) => Iterable<R>,
  keep: (row: R) => boolean = () => true,
): ToolResult<RowPage<R>> {
  let before = Number.MAX_SAFE_INTEGER;
  if (cursor !== undefined) {
    const position = listPosition(list, cursor);
    if (position === null) return failure("invalid_input", "The cursor is not one this list gave.");
    before = position;
  }
  const kept: R[] = [];
  for (const row of read(before)) {
    if (!keep(row)) continue;
    kept.push(row);
    if (kept.length > PAGE_SIZE) break;
  }
  const rows = kept.slice(0, PAGE_SIZE);
  const last = rows.at(-1);
  return {
    ok: true,
    value: {
      rows,
      next_cursor: kept.length > PAGE_SIZE && last ? listCursor(list, last.seq) : null,
    },
  };
}

/** A row of a list of records with names, read with only what ranking it by name needs. */
export type NameRow = { seq: number; name: string };

/** Where a page of a list ranked by name starts: after this rank's row of this `seq`. */
type RankedPosition = { rank: number; seq: number };

/**
 * How a list of records with names is read: its rows before a `seq`, newest first; each row's
 * `seq` and name alone, newest first; and the rows of some `seq`s, in any order. Each read keeps
 * to the same rows, as narrowed by what was asked.
 */
export type NamedRows<R> = {
  before: (seq: number) => Iterable<R>;
  names: () => Iterable<NameRow>;
  at: (seqs: number[]) => Iterable<R>;
};

/**
 * One page of a list of records with names, as `newestFirst` reads it, or, given what was typed,
 * narrowed to the rows whose name holds it and ranked as a picker offers them (section 3.2): those
 * whose name starts with it, then those with a word that starts with it, then the rest, each
 * newest first, 50 to a page across the three. Every row's name is read then, since the oldest may
 * lead, but only its name and `seq`: the whole rows are read for the page alone. Its cursor says
 * the rank too, so no row of a rank is left to a later page while one of a lower rank shows on an
 * earlier one.
 */
export function byName<R extends { seq: number }>(
  list: string,
  cursor: string | undefined,
  typed: string | undefined,
  rows: NamedRows<R>,
): ToolResult<RowPage<R>> {
  if (typed === undefined) return newestFirst(list, cursor, rows.before);
  let after: RankedPosition = { rank: 0, seq: Number.MAX_SAFE_INTEGER };
  if (cursor !== undefined) {
    const position = rankedPosition(list, cursor);
    if (position === null) return failure("invalid_input", "The cursor is not one this list gave.");
    after = position;
  }
  const ranked = rankedByName(rows.names(), typed, (row) => row.name).flatMap((named, rank) =>
    named.map(({ seq }) => ({ rank, seq })),
  );
  const kept = ranked
    .filter(({ rank, seq }) => rank > after.rank || (rank === after.rank && seq < after.seq))
    .slice(0, PAGE_SIZE + 1);
  const page = kept.slice(0, PAGE_SIZE);
  const bySeq = new Map(
    [...rows.at(page.map(({ seq }) => seq))].map((row) => [row.seq, row] as const),
  );
  const last = page.at(-1);
  return {
    ok: true,
    value: {
      rows: page.flatMap(({ seq }) => bySeq.get(seq) ?? []),
      next_cursor: kept.length > PAGE_SIZE && last ? cursorTo(list, [last.rank, last.seq]) : null,
    },
  };
}

/** The rows of a list of records with names at these `seq`s, in any order, as `byName` reads a page. */
export function rowsAt<R extends Record<string, SqlStorageValue>>(
  sql: SqlStorage,
  view: "untrashed_persons" | "untrashed_projects" | "untrashed_tasks",
  seqs: number[],
): Iterable<R> {
  return sql.exec<R>(
    `SELECT * FROM ${view} WHERE seq IN (SELECT value FROM json_each(?))`,
    JSON.stringify(seqs),
  );
}

/** A cursor to a position in a list, such as a `seq`, which `listPosition` reads back for that list alone. */
export function listCursor(list: string, position: number): string {
  return cursorTo(list, [position]);
}

/** A cursor to a position in a list: a `seq`, or a rank and a `seq` in a list ranked by name. */
function cursorTo(list: string, position: readonly number[]): string {
  return btoa(JSON.stringify([list, ...position]));
}

/** The position a cursor this list gave stands at, in a list ranked by name, or null. */
function rankedPosition(list: string, cursor: string): RankedPosition | null {
  const [rank, seq] = positionOf(list, cursor, 2) ?? [];
  return rank === undefined || seq === undefined ? null : { rank, seq };
}

/** The position a cursor this list gave stands at, or null for any other string. */
export function listPosition(list: string, cursor: string): number | null {
  return positionOf(list, cursor, 1)?.[0] ?? null;
}

/** The numbers of a cursor this list gave, as many as its positions hold, or null. */
function positionOf(list: string, cursor: string, numbers: number): number[] | null {
  try {
    const value: unknown = JSON.parse(atob(cursor));
    if (
      Array.isArray(value) &&
      value.length === numbers + 1 &&
      value[0] === list &&
      value.slice(1).every((each) => Number.isSafeInteger(each) && each >= 0)
    ) {
      return value.slice(1);
    }
  } catch {
    // Not base64 or not JSON: not a cursor this list gave.
  }
  return null;
}
