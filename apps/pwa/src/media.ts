import { type Accessor, batch, createSignal } from "solid-js";

/** Reads each media query below again. */
const readAgain: (() => void)[] = [];

/**
 * Whether a media query holds, as the browser last said, followed as it changes. Outside a browser
 * it is `otherwise`. The browser tells each query's change apart, so all are read at the first one
 * told: crossing 720px, the screen is never read as neither a phone nor the side panel.
 */
function holds(query: string, otherwise: boolean): Accessor<boolean> {
  const media = typeof window === "undefined" ? undefined : window.matchMedia(query);
  const [matches, setMatches] = createSignal(media?.matches ?? otherwise);
  if (media) {
    readAgain.push(() => setMatches(media.matches));
    media.addEventListener("change", () =>
      batch(() => {
        for (const read of readAgain) read();
      }),
    );
  }
  return matches;
}

/**
 * Whether the Device has a fine pointer that hovers, as a mouse or a trackpad. An Entry's actions
 * are a toolbar shown on hover where it has, and a menu behind one button on a touch screen
 * (section 8.4).
 */
export const pointerHovers = holds("(hover: hover) and (pointer: fine)", true);

/**
 * Whether the screen is a phone's width (section 8.1), the stylesheet's `(width < 720px)`, which a
 * media query there cannot take from anywhere else. A phone shows Settings' list of sections and a
 * section as screens of their own; wider, the list is beside the section shown.
 */
export const onPhone = holds("(width < 720px)", false);

/**
 * Whether the screen shows the side panel (section 8.1, ADR 0029), the stylesheet's
 * `(720px <= width < 1800px)`: the Journal beside one side panel, which shows Attention or the
 * Conversation, chosen by the two tabs at its head.
 */
export const sidePanel = holds("(720px <= width < 1800px)", false);

/**
 * Whether the screen is narrower than 1200px, the stylesheet's `(width < 1200px)`: a phone, or the
 * side panel at up to 360px, where a Release ready and a Call in Settings take lines of their own
 * under the top bar (section 8.1).
 */
export const belowDesktop = holds("(width < 1200px)", false);
