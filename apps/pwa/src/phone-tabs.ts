import { onCleanup, onMount } from "solid-js";

/**
 * Lays out the phone's tabs by the text's size and the bar's width (DESIGN.md, Phone tabs): one tab
 * on each of three lines where the text is too large for their names on one line of the bar, their
 * `nav` marked `data-stacked`, which the stylesheet lays them out by, as `placeTabs()` does the side
 * panel's. Given the `nav`'s hidden measure, drawn as wide as the bar is with the three names on one
 * line, so a count that changes and a tab chosen move nothing. Called as the `nav` is made.
 */
export function placePhoneTabs(tabs: HTMLElement) {
  const measure = () => tabs.querySelector<HTMLElement>(".text-measure");
  function place() {
    const room = measure();
    // Wider than a phone, or behind Settings, nothing is laid out: placed once it is shown.
    if (!room || tabs.clientWidth === 0) return;
    tabs.toggleAttribute("data-stacked", room.offsetWidth > tabs.clientWidth);
  }
  // The measure grows with the text, and the bar with the screen.
  const resized = new ResizeObserver(place);
  onMount(() => {
    const room = measure();
    if (room) resized.observe(room);
    resized.observe(tabs);
  });
  onCleanup(() => resized.disconnect());
}
