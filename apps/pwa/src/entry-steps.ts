import { onCleanup } from "solid-js";
import { plainKey } from "./arrow-list.ts";
import { entryActionsOf } from "./EntryActions.tsx";

/**
 * Up and Down on an Entry's actions move the focus to the Entry before or after, across days, at
 * the same place on its toolbar: from More to More, else the Nth button, or More where that one is
 * disabled or missing; on a touch screen, its one button (section 8.4). An Unsent Entry has fewer
 * buttons, so More is never found by its place. At either end they do nothing, and never press Show
 * earlier Entries. Within an open menu the keys are the menu's. Takes in the element the Entries
 * are drawn in, as its `ref`, and how to find them in it, in order, oldest first.
 */
export function stepAlongEntries(
  within: HTMLElement,
  entries: (within: HTMLElement) => Element[],
): void {
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    if (event.defaultPrevented || !plainKey(event)) return;
    const target = event.target as HTMLElement;
    // The open menu's own keys are its own.
    if (target.closest("[role=menu]")) return;
    const all = entries(within);
    const entry = all.find((each) => each.contains(target));
    const from = entry ? entryActionsOf(entry) : [];
    const at = from.indexOf(target as HTMLButtonElement);
    if (!entry || at === -1) return;
    const to = all[all.indexOf(entry) + (event.key === "ArrowUp" ? -1 : 1)];
    // At either end too, the key is the actions' own, and scrolls nothing.
    event.preventDefault();
    if (!to) return;
    const actions = entryActionsOf(to);
    const same = at === from.length - 1 ? undefined : actions[at];
    const landing = same && !same.disabled ? same : actions.at(-1);
    // Moved by the person to an Entry, which is meant to be scrolled to.
    landing?.focus({ preventScroll: false });
  }
  // A listener of the element's own, heard before Solid's `on*` props, which are delegated to the
  // document; an open menu's own listener, on the menu, is heard before it.
  within.addEventListener("keydown", onKeyDown);
  onCleanup(() => within.removeEventListener("keydown", onKeyDown));
}
