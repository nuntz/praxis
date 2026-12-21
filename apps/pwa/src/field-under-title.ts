import { onCleanup, onMount } from "solid-js";

/**
 * From 1024px the search's field stands at the end of the Journal's header, on its title's line.
 * When the title and the field do not both fit on that line, as at twice the text size, the field
 * goes to a line of its own under the title, as wide as it is beside it, so it never covers the
 * title (section 8.4): the search is marked `data-under`, which the stylesheet places it by. Where
 * the field would stand beside the title is reckoned from the header's end, the same in either
 * place, so the field is never sent back and forth. From 720px to 1023px it is always under the
 * title, which the stylesheet sees to alone, marked or not. Called from the field's row's `ref`.
 */
export function fieldUnderTitle(row: HTMLElement) {
  const titleOf = () => row.closest(".peer")?.querySelector<HTMLElement>(".peer-title");
  function place() {
    const search = row.closest(".journal-search");
    const title = titleOf();
    const header = title?.parentElement;
    if (!search || !title || !header) return;
    const headed = getComputedStyle(header);
    const end = header.getBoundingClientRect().right - Number.parseFloat(headed.paddingRight);
    const gap = Number.parseFloat(headed.columnGap) || 0;
    const fits = title.getBoundingClientRect().right + gap <= end - row.offsetWidth;
    search.toggleAttribute("data-under", !fits);
  }
  // The title grows with its text, the header with the window, and the field with its column.
  const resized = new ResizeObserver(place);
  onMount(() => {
    const title = titleOf();
    if (title) resized.observe(title);
    if (title?.parentElement) resized.observe(title.parentElement);
    resized.observe(row);
  });
  onCleanup(() => resized.disconnect());
}
