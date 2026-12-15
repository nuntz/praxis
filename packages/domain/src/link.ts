/**
 * A span of an Entry's words, from `start` up to but not including `end`, counted as JavaScript
 * counts a string: in UTF-16 code units, as a text field's caret is.
 */
export type Anchor = { start: number; end: number };

/** What a link names: a Task or Project for a Reference, a Person for a Mention. */
export type LinkTarget = { kind: "task" | "project" | "person"; id: string };

/** A new Person or Project for a link to name, made in the same call (section 4.8). */
export type NewLinkTarget = { kind: "new_person" | "new_project"; name: string };

/** A link as a write takes it: what it names, and the span of the words it is anchored to. */
export type NewLink = { to: LinkTarget | NewLinkTarget; anchor?: Anchor | undefined };

/**
 * A Reference or a Mention as every read returns it, kept beside the Entry's words (ADR 0008):
 * what it names, with that record's one-line summary, and its anchor, or null when it has none
 * or its span is gone. While the record it names is in the Trash the link is dormant, marked
 * `deleted`, and comes back on restore (section 3.8).
 */
export type Link = {
  kind: "reference" | "mention";
  to: LinkTarget & { summary: string; deleted?: true };
  anchor: Anchor | null;
};

/** A Mention names a Person; a Reference names a Task or a Project. */
export function linkKind(to: LinkTarget): Link["kind"] {
  return to.kind === "person" ? "mention" : "reference";
}

/** Whether a span lies within these words. */
export function liesWithin(words: string, anchor: Anchor): boolean {
  return anchor.end <= words.length;
}

/**
 * A link's anchor as it reads against the words now. It is kept with the text it spanned when it
 * was made, and while the words still hold that text there it is the anchor; once they do not,
 * its span is gone and the link stays on the Entry without one (section 3.2).
 */
export function anchorIn(words: string, kept: Anchor & { text: string }): Anchor | null {
  return words.slice(kept.start, kept.end) === kept.text
    ? { start: kept.start, end: kept.end }
    : null;
}

/**
 * What the person is typing to link something, when the caret is in it: `@` opens a picker of
 * the Context's Persons and `#` one of its Tasks and Projects (section 3.2). `start` is where the
 * `@` or `#` is, and `typed` what follows it up to the caret.
 */
export type LinkQuery = { kind: Link["kind"]; start: number; typed: string };

/** The longest name a picker looks for. Past it, what is typed is taken to be prose. */
const LONGEST_TYPED = 60;

/** What may come straight before an `@` or `#` that opens a picker: nothing, a space, or an opening mark. */
const OPENS_BEFORE = /[\s([{"'“‘]/u;

/**
 * The picker open at the caret, if any. The `@` or `#` starts its line or follows a space or an
 * opening mark, so an address or `C#` opens nothing. What follows it is on one line, starts with
 * no space and holds no two in a row, so `# Heading` opens nothing, and `#` opens only once a
 * character follows it. The parser never looks a name up: only a pick makes a link.
 */
export function linkQueryAt(words: string, caret: number): LinkQuery | null {
  const lineStart =
    Math.max(words.lastIndexOf("\n", caret - 1), words.lastIndexOf("\r", caret - 1)) + 1;
  const line = words.slice(lineStart, caret);
  const start = lineStart + Math.max(line.lastIndexOf("@"), line.lastIndexOf("#"));
  if (start < lineStart) return null;
  const before = words[start - 1];
  if (before !== undefined && !OPENS_BEFORE.test(before)) return null;
  const typed = words.slice(start + 1, caret);
  const kind = words[start] === "@" ? "mention" : "reference";
  if (/^\s|\s\s/u.test(typed) || typed.length > LONGEST_TYPED) return null;
  if (kind === "reference" && typed === "") return null;
  return { kind, start, typed };
}

/** The words after a pick, where the caret goes, and the span the link is anchored to. */
export type Picked = { words: string; caret: number; anchor: Anchor };

/**
 * Pick a record in an open picker: what was typed gives way to its name, with the `@` or `#`
 * kept, and the link is anchored to that. A space follows unless a space or a mark already
 * does. A picked Reference never has a space after its `#`, so it never makes a heading.
 */
export function pickLink(words: string, query: LinkQuery, caret: number, name: string): Picked {
  const text = `${query.kind === "mention" ? "@" : "#"}${name.trimStart()}`;
  const after = words.slice(caret);
  const space = /^[\s\p{P}]/u.test(after) ? "" : " ";
  const end = query.start + text.length;
  return {
    words: `${words.slice(0, query.start)}${text}${space}${after}`,
    caret: end + space.length,
    anchor: { start: query.start, end },
  };
}

/**
 * The words and caret once the edit after a pick is made, when that edit typed a single space
 * straight after the space the pick added: the space typed takes the place of the pick's own, so
 * the words keep one, and they stand as the pick left them (section 3.2). Null when the edit is
 * kept as typed: any other edit, or one after a pick that added no space.
 */
export function spaceAfterPick(
  picked: Picked,
  after: string,
): { words: string; caret: number } | null {
  const { words, caret, anchor } = picked;
  if (caret === anchor.end) return null;
  return after === `${words.slice(0, caret)} ${words.slice(caret)}` ? { words, caret } : null;
}

/**
 * The records whose names hold what was typed, whatever its case and accents, in the three ranks
 * a picker offers them by (section 3.2): those whose name starts with it, then those with a word
 * that starts with it, then the rest that hold it, each rank in the order the records were given,
 * newest first where they are listed so. How a list is narrowed and ordered for a picker; never
 * how a link is made, since two records can share a name.
 */
export function rankedByName<T>(
  records: Iterable<T>,
  typed: string,
  nameOf: (record: T) => string,
): [T[], T[], T[]] {
  const ranks: [T[], T[], T[]] = [[], [], []];
  const part = folded(typed);
  for (const record of records) {
    const whole = folded(nameOf(record));
    let at = whole.indexOf(part);
    if (at === -1) continue;
    let rank = at === 0 ? 0 : 2;
    for (; rank === 2 && at !== -1; at = whole.indexOf(part, at + 1)) {
      if (!/[\p{L}\p{N}]/u.test(whole.charAt(at - 1))) rank = 1;
    }
    ranks[rank]?.push(record);
  }
  return ranks;
}

/** Text with its case and accents set aside and its spaces run together. */
function folded(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}
