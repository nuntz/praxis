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
 * Lays out the head of the side panel by the text's size and the panel's width (section 8.1): its
 * tabs one on each of two lines where the text is too large for both on one line of the panel, their
 * `nav` marked `data-stacked`; and what stands beside them, the Call button, on a line of its own
 * where it is too large for all three, the `nav` marked `data-alone`. The stylesheet lays them out
 * by the marks. Given the `nav`'s two hidden measures: one drawn as wide as the pill is on one line
 * with 1,000 on Attention's tab, the other as the Call button starting a Call, its longest word, so
 * neither a count that changes nor a Call that starts moves them. A container query would say it in
 * the stylesheet, but nothing on the screen is a size container, since iOS Safari locked up in one
 * (lint/no-size-container.test.ts). Called as the `nav` is made.
 */
export function placeTabs(tabs: HTMLElement) {
  const measures = () => [...tabs.querySelectorAll<HTMLElement>(".text-measure")];
  function place() {
    const header = tabs.parentElement;
    const [pill, call] = measures();
    if (!header || !pill || !call) return;
    const headed = getComputedStyle(header);
    const line =
      header.clientWidth -
      Number.parseFloat(headed.paddingLeft) -
      Number.parseFloat(headed.paddingRight);
    // In the column behind the other tab nothing is laid out: placed once it is shown.
    if (line <= 0) return;
    const both = pill.offsetWidth + Number.parseFloat(headed.columnGap) + call.offsetWidth;
    tabs.toggleAttribute("data-stacked", pill.offsetWidth > line);
    tabs.toggleAttribute("data-alone", both > line);
  }
  // The measures grow with the text, and the header with the panel.
  const resized = new ResizeObserver(place);
  onMount(() => {
    for (const measure of measures()) resized.observe(measure);
    if (tabs.parentElement) resized.observe(tabs.parentElement);
  });
  onCleanup(() => resized.disconnect());
}
