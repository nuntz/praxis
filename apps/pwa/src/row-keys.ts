import { plainKey } from "./arrow-list.ts";
import { spendKey } from "./held-key.ts";

/**
 * The keys on a focused row (section 8.11): `x` and Enter on a Task's row in Attention, a Project's
 * page or a Task found, and `e`, `f`, Delete and Backspace on an Entry's actions. Each acts only
 * while the focus is on its row's or its Entry's own control, which is never a field, so where it
 * is typed it is typed. A key that acts is spent with `spendKey()` (`held-key.ts`), so held it acts
 * once.
 */
const ROW_KEYS = ["x", "e", "f", "Enter", "Delete", "Backspace"] as const;

export type RowKey = (typeof ROW_KEYS)[number];

/**
 * The row key `event` is, read as the main screen reads its letters: in lower case, so Caps Lock
 * on leaves it as it is, and none with Shift, `Ctrl`, `Meta` or `Alt` held, nor while something is
 * being composed. A repeat is none, since a key held acts once, nor is a key something took first.
 */
export function rowKeyOf(event: KeyboardEvent): RowKey | null {
  if (event.defaultPrevented || event.repeat || !plainKey(event)) return null;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return ROW_KEYS.find((each) => each === key) ?? null;
}

/**
 * `x` and Enter on a Task's row, heard in a listener of the row's own: `x` on its round control or
 * its other control finishes or reopens it, as its round control does, and Enter on its round
 * control opens it, as its other control does. Each acts only where it can, and is spent then.
 */
export function taskRowKey(
  event: KeyboardEvent,
  row: {
    /** Its round control, or a Task found's Finish or Reopen. */
    round: HTMLElement;
    /** The control that opens it, where it has one. */
    opener: HTMLElement | undefined;
    /** Finish or reopen it, as from the control focused; null while it cannot be. */
    finish: ((from: HTMLElement) => void) | null;
    /** Open it, as its opener does; undefined where it opens nothing. */
    open: (() => void) | undefined;
  },
): void {
  const key = rowKeyOf(event);
  const focused = event.target as HTMLElement;
  if (key === "x" && (focused === row.round || focused === row.opener) && row.finish) {
    spendKey(event);
    row.finish(focused);
  } else if (key === "Enter" && focused === row.round && row.open) {
    spendKey(event);
    row.open();
  }
}
