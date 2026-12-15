import { onCleanup } from "solid-js";

/**
 * Mark where a box cuts what it holds, while more lies beyond that edge: `data-cut` holds "start",
 * "end" or both, which the stylesheet draws there, as a hairline for code, a table and a Task's
 * Origin Entry, as a fade for the search's chips. Read again as it scrolls and as it changes size;
 * what it holds changing size without it is read again by the mark it returns. With `padded`, its
 * padding is no part of what it holds, so a gutter scrolled past cuts nothing, as for the chips.
 *
 * A box scrolls sideways unless `down` is given, as for a box cut at its height: one held at its
 * height does not change size as what it holds grows, so what it holds is watched too.
 */
export function showCut(box: HTMLElement, { padded = false, down = false } = {}): () => void {
  const mark = () => {
    const style = padded ? getComputedStyle(box) : null;
    const [start, end] = style
      ? down
        ? [Number.parseFloat(style.paddingBlockStart), Number.parseFloat(style.paddingBlockEnd)]
        : [Number.parseFloat(style.paddingInlineStart), Number.parseFloat(style.paddingInlineEnd)]
      : [0, 0];
    const [along, shown, whole] = down
      ? [box.scrollTop, box.clientHeight, box.scrollHeight]
      : [box.scrollLeft, box.clientWidth, box.scrollWidth];
    const cut = [
      along > start + 0.5 ? "start" : null,
      along + shown < whole - end - 0.5 ? "end" : null,
    ].filter((edge) => edge !== null);
    if (cut.length > 0) box.dataset.cut = cut.join(" ");
    else delete box.dataset.cut;
    if (down) watchHeld();
  };
  const resized = new ResizeObserver(mark);
  // What the box holds, watched once each: watched again, it would be read again at once, and so on.
  const watched = new WeakSet<Element>();
  const watchHeld = () => {
    for (const held of box.children) {
      if (watched.has(held)) continue;
      watched.add(held);
      resized.observe(held);
    }
  };
  box.addEventListener("scroll", mark, { passive: true });
  resized.observe(box);
  onCleanup(() => resized.disconnect());
  return mark;
}
