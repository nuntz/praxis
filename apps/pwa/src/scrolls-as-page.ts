import { type Accessor, createSignal, onCleanup, onMount } from "solid-js";
import { onPhone } from "./media.ts";

/**
 * How tall the column must be to hold its header and its foot with the composer open, as drawn:
 * a Follow-up's and an aim's lines, the field at its least, two lines, and the send's row under
 * it, with whatever else stands under the column's Entries. A composer at rest is opened for the
 * reading and folded again before anything is drawn, so the screen does not change as it is
 * focused; a field grown with its words is read at its least, its growth held by its own ceiling;
 * a picker open over the composer is left out, as it scrolls within the room above it
 * (`pickerRoom()`). A column with no foot, as Attention, needs only its header.
 */
function needed(column: HTMLElement): number {
  const header = column.querySelector<HTMLElement>(":scope > .peer-header");
  const foot = column.querySelector<HTMLElement>(":scope > .peer-foot");
  const headed = header?.offsetHeight ?? 0;
  if (!foot) return headed;
  const composer = foot.querySelector<HTMLElement>(".composer");
  const area = composer?.parentElement;
  if (!composer || !area || composer.offsetHeight === 0) return headed + foot.offsetHeight;
  const field = composer.querySelector("textarea");
  const folded = composer.hasAttribute("data-folded");
  const grown = field?.style.height ?? "";
  if (folded) composer.removeAttribute("data-folded");
  if (field) field.style.height = "";
  const around = foot.getBoundingClientRect();
  // From the foot's top to the composer's area, then from the composer's top to the foot's end.
  const under =
    area.getBoundingClientRect().top -
    around.top +
    (around.bottom - composer.getBoundingClientRect().top);
  if (field) field.style.height = grown;
  if (folded) composer.setAttribute("data-folded", "");
  return headed + under;
}

/**
 * Whether the screen scrolls as a page (section 8.2): while the phone's layout holds the screen,
 * the column shown cannot hold its header and its open composer, as drawn, between the top bar and
 * the tabs, as at 400% zoom, or at 200% with a Follow-up and an aim set. The room is the window's
 * height less everything on the screen but the columns, the same whether the screen scrolls as a
 * page or not, so the answer does not change with it. Measured again as anything it reads changes
 * size: the window, the top bar and what is said under it, a column shown by its tab, its header,
 * its foot as a Follow-up or an aim is set or removed. Turning on with a composer's field focused,
 * the field is scrolled to, its send's row under it, as the stylesheet's margin under it asks.
 */
export function scrollsAsPage(screen: () => HTMLElement): Accessor<boolean> {
  const [paged, setPaged] = createSignal(false);

  function measure() {
    const peers = screen().querySelector<HTMLElement>(":scope > .peers:not([hidden])");
    const column = [...(peers?.children ?? [])].find(
      (each): each is HTMLElement => each instanceof HTMLElement && each.offsetHeight > 0,
    );
    if (!onPhone() || !peers || !column) {
      setPaged(false);
      return;
    }
    const room =
      document.documentElement.clientHeight - (screen().offsetHeight - peers.offsetHeight);
    const now = needed(column) > room;
    if (now === paged()) return;
    setPaged(now);
    const focused = document.activeElement;
    const composing = focused instanceof HTMLTextAreaElement && focused.closest(".composer");
    if (now && composing && column.contains(focused)) {
      focused.scrollIntoView({ block: "nearest" });
    }
  }

  const resized = new ResizeObserver(measure);
  const watched = new Set<Element>();
  /** What the measure reads, watched as it comes: a Context's columns, the Journal's once zoned. */
  function watch() {
    const parts = screen().querySelectorAll(
      ":scope, :scope > .peers, .peers > .peer > .peer-header, .peers > .peer > .peer-foot",
    );
    for (const part of parts) {
      if (watched.has(part)) continue;
      watched.add(part);
      resized.observe(part);
    }
    for (const part of watched) {
      if (part.isConnected) continue;
      watched.delete(part);
      resized.unobserve(part);
    }
  }
  let frame = 0;
  // Only what adds or takes away a column, its header or its foot; nothing inside them.
  const parts = ".peers, .peer, .peer-header, .peer-foot";
  const changed = new MutationObserver((records) => {
    if (frame) return;
    const moved = records.some((record) =>
      [...record.addedNodes, ...record.removedNodes].some(
        (node) => node instanceof Element && node.matches(parts),
      ),
    );
    if (!moved) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      watch();
    });
  });
  onMount(() => {
    watch();
    changed.observe(screen(), { childList: true, subtree: true });
    // Scrolled as a page, the screen may keep its size as the window changes, its column held at
    // 320px.
    window.addEventListener("resize", measure);
  });
  onCleanup(() => {
    window.removeEventListener("resize", measure);
    cancelAnimationFrame(frame);
    changed.disconnect();
    resized.disconnect();
  });
  return paged;
}
