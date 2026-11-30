import { onCleanup } from "solid-js";

/**
 * Mark where a box that scrolls sideways cuts what it holds, while more lies beyond that edge:
 * `data-cut` holds "start", "end" or both, which the stylesheet draws there, as a hairline for code
 * and a table, as a fade for the search's chips. Read again as it scrolls and as it changes size;
 * what it holds changing size without it is read again by the mark it returns. With `padded`, its
 * padding is no part of what it holds, so a gutter scrolled past cuts nothing, as for the chips.
 */
export function showCut(box: HTMLElement, { padded = false } = {}): () => void {
  const mark = () => {
    const style = padded ? getComputedStyle(box) : null;
    const [start, end] = style
      ? [Number.parseFloat(style.paddingInlineStart), Number.parseFloat(style.paddingInlineEnd)]
      : [0, 0];
    // Scrolled from its start, whichever way its words run: negative from the right to left.
    const along = Math.abs(box.scrollLeft);
    const cut = [
      along > start + 0.5 ? "start" : null,
      along + box.clientWidth < box.scrollWidth - end - 0.5 ? "end" : null,
    ].filter((edge) => edge !== null);
    if (cut.length > 0) box.dataset.cut = cut.join(" ");
    else delete box.dataset.cut;
  };
  box.addEventListener("scroll", mark, { passive: true });
  const resized = new ResizeObserver(mark);
  resized.observe(box);
  onCleanup(() => resized.disconnect());
  return mark;
}
