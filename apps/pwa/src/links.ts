import type { Link } from "@praxis/domain";

/** A link as its pill names it: "@Priya Raman", "#Supplier onboarding". */
export function linkName(link: Link): string {
  return `${link.kind === "mention" ? "@" : "#"}${link.to.summary}`;
}

/**
 * An Entry's links in their place in its words, each anchored one where its span starts and those
 * with none after them, each kept in the order it was added among those placed alike.
 */
export function inTheirPlace(links: Link[]): Link[] {
  const place = (link: Link) => link.anchor?.start ?? Number.MAX_SAFE_INTEGER;
  return links.toSorted((one, other) => place(one) - place(other));
}

/** Whether two links name the same record at the same span, or both at none. */
export function sameLink(one: Link, other: Link): boolean {
  return (
    one.to.kind === other.to.kind &&
    one.to.id === other.to.id &&
    one.anchor?.start === other.anchor?.start &&
    one.anchor?.end === other.anchor?.end
  );
}

/** A link as it is now, apart from the store, which patches each in place as its Entry changes. */
export function copyLink(link: Link): Link {
  return {
    kind: link.kind,
    to: { ...link.to },
    anchor: link.anchor ? { start: link.anchor.start, end: link.anchor.end } : null,
  };
}

/**
 * What `remove_link` and `add_link` are given for one link of an Entry: its record, and its anchor,
 * or `null` for one with none, so the call takes that link alone and never another to the record.
 * Given the words the link was read with, as `add_link` is for Put back, the anchor carries the
 * text it spanned in them, so the link is refused rather than put on other words changed since.
 */
export function linkToolInput(entry: string, link: Link, words?: string) {
  const anchor = link.anchor && { start: link.anchor.start, end: link.anchor.end };
  return {
    entry_id: entry,
    to: { kind: link.to.kind, id: link.to.id },
    anchor:
      anchor && words !== undefined
        ? { ...anchor, text: words.slice(anchor.start, anchor.end) }
        : (anchor ?? null),
  };
}
