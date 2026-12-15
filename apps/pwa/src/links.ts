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
 */
export function oneLink(entry: string, link: Link) {
  return {
    entry_id: entry,
    to: { kind: link.to.kind, id: link.to.id },
    anchor: link.anchor ? { start: link.anchor.start, end: link.anchor.end } : null,
  };
}

/**
 * Hand the focus to the remove of an Entry's link at this place under it, else the last one before
 * it, else the Entry, keeping the scroll: it takes the place of what is in view, and the Journal's
 * scroller counts its foot as covered (CODING_STANDARDS.md, The screen).
 */
export function focusLinkRemove(row: HTMLElement, at: number) {
  const removes = row.querySelectorAll<HTMLElement>(".link-list button.link-remove");
  (removes[Math.min(at, removes.length - 1)] ?? row).focus({ preventScroll: true });
}
