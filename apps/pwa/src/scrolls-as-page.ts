import { type Accessor, createSignal, onCleanup, onMount } from "solid-js";
import { onPhone } from "./media.ts";

/**
 * How tall the column must be to hold its header and its foot with the composer open, as drawn:
 * a Follow-up's and an aim's lines, the field at its least, two lines, the line of what its draft
 * will link, and the send's row under it, with whatever else stands under the column's Entries. A
 * composer at rest is opened for the reading and folded again before anything is drawn, so the
 * screen does not change as it is focused; a field grown with its words is read at its least, its
 * growth held by its own ceiling; a picker open over the composer is left out, as it scrolls
 * within the room above it (`pickerRoom()`). A column with no foot, as Attention, needs only its
 * header.
 */
function needed(column: HTMLElement): number {
  const header = column.querySelector<HTMLElement>(":scope > .peer-header");
  const foot = column.querySelector<HTMLElement>(":scope > .peer-foot");
  const headed = header?.offsetHeight ?? 0;
  if (!foot) return headed;
  const composer = foot.querySelector<HTMLElement>(".composer");
  const area = composer?.parentElement;
  if (!composer || !area || composer.offsetHeight === 0) return headed + foot.offsetHeight;
  const around = foot.getBoundingClientRect();
  // From the foot's top to the composer's area, and from the composer's end to the foot's end.
  const outside =
    area.getBoundingClientRect().top -
    around.top +
    (around.bottom - composer.getBoundingClientRect().bottom);
  const field = composer.querySelector("textarea");
  const folded = composer.hasAttribute("data-folded");
  const grown = field?.style.height ?? "";
  // The foot is held at its height while the composer is read at its least, as grow-with-words
  // holds the composer, so the column over it keeps its size and where it is scrolled to.
  foot.style.minHeight = `${foot.offsetHeight}px`;
  if (folded) composer.removeAttribute("data-folded");
  if (field) field.style.height = "";
  const least = composer.getBoundingClientRect().height;
  if (field) field.style.height = grown;
  if (folded) composer.setAttribute("data-folded", "");
  foot.style.minHeight = "";
  return headed + outside + least;
}

/**
 * Whether the screen scrolls as a page (section 8.2): while the phone's layout holds the screen,
 * it is under 370px tall, as at 400% zoom, whatever it shows, Attention and Settings too; or the
 * column shown cannot hold its header and its open composer, as drawn, between the top bar and
 * the tabs, as at 200% with a Follow-up and an aim set. The room is the window's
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
    let now = false;
    // Under 370px tall, as a 1280px window at 400% zoom is, whatever the screen shows.
    if (onPhone() && matchMedia("(height < 370px)").matches) now = true;
    else if (onPhone() && peers && column) {
      const room =
        document.documentElement.clientHeight - (screen().offsetHeight - peers.offsetHeight);
      now = needed(column) > room;
    }
    // Held only while the screen scrolls as a page, the one layout that reads it; on a desktop's
    // layout nothing of the screen is touched.
    if (onPhone()) held(now ? column : undefined);
    if (now === paged()) return;
    setPaged(now);
    const focused = document.activeElement;
    const composing = focused instanceof HTMLTextAreaElement && focused.closest(".composer");
    if (now && composing && column?.contains(focused)) {
      focused.scrollIntoView({ block: "nearest" });
    }
  }

  /**
   * The least height of the column shown as the screen scrolls as a page: its header and its foot
   * as drawn, so that at a large text size with a Follow-up and an aim set nothing of the composer,
   * Record included, is cut by the column's end and left under the tabs.
   */
  function held(column: HTMLElement | undefined) {
    const parts = column?.querySelectorAll<HTMLElement>(
      ":scope > .peer-header, :scope > .peer-foot",
    );
    const least = [...(parts ?? [])].reduce((sum, part) => sum + part.offsetHeight, 0);
    const value = least > 0 ? `${least}px` : "";
    if (screen().style.getPropertyValue("--column-least") === value) return;
    if (value) screen().style.setProperty("--column-least", value);
    else screen().style.removeProperty("--column-least");
  }

  const resized = new ResizeObserver(measure);
  const watched = new Set<Element>();
  /** What the measure reads, watched as it comes: a Context's columns, the Journal's once zoned. */
  function watch() {
    // What stands on the screen besides the columns, the top bar, what is said under it and the
    // tabs, is watched part by part: the room it leaves the columns is what the measure reads.
    const parts = screen().querySelectorAll(
      ":scope > *, .peers > .peer > .peer-header, .peers > .peer > .peer-foot",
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
  // Only what adds or takes away a part of the screen, a column, its header or its foot; nothing
  // inside them.
  const parts = ".peers, .peer, .peer-header, .peer-foot";
  const changed = new MutationObserver((records) => {
    if (frame) return;
    const moved = records.some((record) =>
      [...record.addedNodes, ...record.removedNodes].some(
        (node) => node instanceof Element && (record.target === screen() || node.matches(parts)),
      ),
    );
    if (!moved) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      watch();
      // A part that went is no longer watched, and what it gave back resizes nothing watched: the
      // screen scrolled as a page keeps its columns' height. A part that came is measured by its
      // first observation; one that went, only here.
      measure();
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
