/**
 * What removes itself, or turns itself off, as it is pressed hands the keyboard's focus on, so the
 * next Tab goes on from there and a screen reader keeps its place (section 8.4). It hands on only
 * the focus it held: a press that never gave it the focus, as a tap in Safari does not, leaves the
 * focus where it was, so a touch screen's keyboard never opens for it.
 */

/** Whether the keyboard's focus is on `element` or inside it. */
export function focusIn(element: Element | null | undefined): boolean {
  const at = document.activeElement;
  return at !== null && !!element?.contains(at);
}

/**
 * Whether the focus is on or inside `element`, or already on nothing, as it is once what held it
 * went while an answer was awaited: a row taken by the live channel, or a control turned off.
 */
export function focusInOrLost(element: Element | null | undefined): boolean {
  const at = document.activeElement;
  return at === null || at === document.body || focusIn(element);
}

/**
 * Do what takes `from` away, or turns it off, and hand the focus it held on to `to`: only if the
 * focus was on or inside `from` as it began, and is still there or lost once it is done. What is
 * done once an answer comes, as Try again is, hands it on once it has, and only if it was done.
 */
export function handFocus(
  from: Element | null | undefined,
  act: () => void,
  to: HTMLElement | null | undefined,
  options?: FocusOptions,
): void;
export function handFocus(
  from: Element | null | undefined,
  act: () => Promise<boolean>,
  to: HTMLElement | null | undefined,
  options?: FocusOptions,
): Promise<void>;
export function handFocus(
  from: Element | null | undefined,
  act: () => unknown,
  to: HTMLElement | null | undefined,
  options?: FocusOptions,
): void | Promise<void> {
  const held = focusIn(from);
  const handOn = () => {
    if (held && focusInOrLost(from)) to?.focus(options);
  };
  const done = act();
  if (!(done instanceof Promise)) return handOn();
  return done.then((acted) => {
    if (acted) handOn();
  });
}
