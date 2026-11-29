import { Show } from "solid-js";

/**
 * Said out of sight, politely and whole, as a status is: what the screen shows and does not say in
 * words, as an Entry recorded or a picker's choices. It is always on the page, a live region of its
 * own, so each change of its words is announced, and a screen's one status line stays its own.
 * Words given as a string are said as they change; given as `{ text }`, each time they are given,
 * the same words too.
 */
export function Said(props: { words: string | { text: string } | null }) {
  return (
    <p class="visually-hidden" aria-live="polite" aria-atomic="true">
      <Show when={props.words} keyed>
        {(said) => (typeof said === "string" ? said : said.text)}
      </Show>
    </p>
  );
}
