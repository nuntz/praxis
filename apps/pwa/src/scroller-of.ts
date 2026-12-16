/** What scrolls `element`: its nearest ancestor that scrolls. */
export function scrollerOf(element: Element | null | undefined): HTMLElement | null {
  let scroller = element?.parentElement ?? null;
  while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) {
    scroller = scroller.parentElement;
  }
  return scroller;
}
