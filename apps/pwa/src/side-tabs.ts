import { onCleanup, onMount } from "solid-js";

/**
 * The side panel's tab for a column, from 720px to 1799px (section 8.1), as that column draws it at
 * its head: each of the two columns draws both tabs, so the one shown's are those in view.
 */
export function sideTabOf(column: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(
    `#${column} .side-tabs [aria-controls="${column}"]`,
  );
}

/**
 * Puts the side panel's tabs one on each of two lines where the text is too large for both on one
 * line of the panel (section 8.1): their `nav` is marked `data-stacked`, which the stylesheet lays
 * them out by. Given the `nav`'s hidden measure, drawn as wide as the pill is on one line with 1,000
 * on Attention's tab, so it is decided from the text's size and the panel's width alone, and a count
 * that changes moves nothing. A container query would say it in the stylesheet, but nothing on the
 * screen is a size container, since iOS Safari locked up in one (lint/no-size-container.test.ts).
 * Called from the measure's `ref`.
 */
export function stackTabs(room: HTMLElement) {
  function place() {
    const tabs = room.parentElement;
    const header = tabs?.parentElement;
    if (!tabs || !header) return;
    const headed = getComputedStyle(header);
    const line =
      header.clientWidth -
      Number.parseFloat(headed.paddingLeft) -
      Number.parseFloat(headed.paddingRight);
    // In the column behind the other tab nothing is laid out: placed once it is shown.
    if (line <= 0) return;
    tabs.toggleAttribute("data-stacked", room.offsetWidth > line);
  }
  // The measure grows with the text, and the header with the panel.
  const resized = new ResizeObserver(place);
  onMount(() => {
    resized.observe(room);
    const header = room.parentElement?.parentElement;
    if (header) resized.observe(header);
  });
  onCleanup(() => resized.disconnect());
}
