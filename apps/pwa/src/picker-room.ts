import { onCleanup, onMount } from "solid-js";
import { followKeyboard, shownAboveKeyboardNow } from "./above-keyboard.ts";

/**
 * The Journal composer's `@` and `#` picker, drawn over the composer, is never taller than the
 * room the column shows above it, so it never takes the field or Record out of the column (section
 * 8.2): past that its choices scroll within it. The stylesheet keeps it inside the column; this
 * keeps it inside the part shown, above a phone's keyboard or of a screen scrolled as a page, by
 * the reckoning the composers grow by. The composer stays where it is as the picker is cut, so its
 * bottom edge is where it ends whatever its height. Called from the picker's `ref`.
 */
export function pickerRoom(picker: HTMLElement) {
  function fit() {
    const column = picker.closest(".peer");
    if (!column) return;
    const shown = shownAboveKeyboardNow(column);
    const room = picker.getBoundingClientRect().bottom - shown.top;
    picker.style.maxHeight = `${Math.max(0, room)}px`;
  }
  // The composer grows with its words, and the column with the window, each moving the picker's end.
  const resized = new ResizeObserver(fit);
  onMount(() => {
    const column = picker.closest(".peer");
    const composer = picker.parentElement?.querySelector(".composer");
    if (column) resized.observe(column);
    if (composer) resized.observe(composer);
    onCleanup(followKeyboard(fit));
  });
  onCleanup(() => resized.disconnect());
}
