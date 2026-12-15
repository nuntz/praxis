import { onCleanup } from "solid-js";

/**
 * How a box cuts what it holds: sideways as it scrolls, by default, or at its height, with `axis`
 * "block". With `padded`, sideways only, its padding is no part of what it holds, so a gutter
 * scrolled past cuts nothing, as for the search's chips.
 */
type Cutting = { axis?: "inline"; padded?: boolean } | { axis: "block" };

/**
 * Mark where a box cuts what it holds, while more lies beyond that edge: `data-cut` holds "start",
 * "end" or both, which the stylesheet draws there, as a hairline for code, a table and a Task's
 * Origin Entry, as a fade for the search's chips. Read again as it scrolls and as it changes size;
 * what it holds changing size without it is read again by the mark it returns. A box cut at its
 * height is held there as what it holds grows, so what it holds is watched too.
 */
export function showCut(box: HTMLElement, cutting: Cutting = {}): () => void {
  const atHeight = cutting.axis === "block";
  const padded = cutting.axis !== "block" && cutting.padded === true;
  const mark = () => {
    const style = padded ? getComputedStyle(box) : null;
    const [start, end] = style
      ? [Number.parseFloat(style.paddingInlineStart), Number.parseFloat(style.paddingInlineEnd)]
      : [0, 0];
    const [along, shown, whole] = atHeight
      ? [box.scrollTop, box.clientHeight, box.scrollHeight]
      : [box.scrollLeft, box.clientWidth, box.scrollWidth];
    const cut = [
      along > start + 0.5 ? "start" : null,
      along + shown < whole - end - 0.5 ? "end" : null,
    ].filter((edge) => edge !== null);
    if (cut.length > 0) box.dataset.cut = cut.join(" ");
    else delete box.dataset.cut;
  };
  // What the box holds is drawn after it, so it is watched as each size is read, each element
  // once: watched again, it would be read again at once, and so on.
  const watched = new WeakSet<Element>();
  const resized = new ResizeObserver(() => {
    if (atHeight) {
      for (const held of box.children) {
        if (watched.has(held)) continue;
        watched.add(held);
        resized.observe(held);
      }
    }
    mark();
  });
  box.addEventListener("scroll", mark, { passive: true });
  resized.observe(box);
  onCleanup(() => resized.disconnect());
  return mark;
}
