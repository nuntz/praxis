/**
 * What was opened in a section of Settings and is closed by Escape, with how each is closed
 * (section 8.6): New Context, New Connection, a Context's Delete form and the question about
 * Unsent writes in Devices.
 */
const closes = new WeakMap<Element, () => void>();

/**
 * Have Escape with the focus in `opened` do `close`, what its Cancel or its Keep it does, in place
 * of leaving Settings: called as it is drawn, from its `ref`. Where that button does nothing, as
 * while a delete is out, `close` does nothing too, and the Escape is spent all the same.
 */
export function closedByEscape(opened: Element, close: () => void) {
  closes.set(opened, close);
}

/**
 * Close what was opened in Settings and holds `at`, where the focus is, and say whether anything
 * did. Asked where Settings' own Escape is heard, after whatever is inside it, as the time zone's
 * list, had its chance to take the Escape first.
 */
export function closeOpenedAt(at: Element | null): boolean {
  for (let each = at; each; each = each.parentElement) {
    const close = closes.get(each);
    if (!close) continue;
    close();
    return true;
  }
  return false;
}
