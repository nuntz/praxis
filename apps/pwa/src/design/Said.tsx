import { createEffect, createSignal, type JSX, on, Show, untrack } from "solid-js";

/**
 * Said out of sight, politely and whole, as a status is: what the screen shows and does not say in
 * words, as an Entry recorded or a picker's choices. It is always on the page, a live region of its
 * own, so each change of its words is announced, and a screen's one status line stays its own.
 * Words given as a string are said as they change; given as `{ text }`, each time they are given,
 * the same words too. While `held`, as while a page the person is in leaves the region out of
 * hearing, nothing is said, and the latest words given are said once it is not. Another speaker's
 * sayings stand beside the words, as `children`, each an element announced whole as it is added.
 */
export function Said(props: {
  words: string | { text: string } | null;
  held?: boolean;
  children?: JSX.Element;
}) {
  const [shown, setShown] = createSignal(untrack(() => props.words));
  // Whether words were given while held, to say once it is not.
  let waiting = false;
  createEffect(
    on(
      () => props.words,
      (words) => {
        if (untrack(() => props.held)) waiting = true;
        else setShown(() => words);
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => props.held,
      (held) => {
        if (held || !waiting) return;
        waiting = false;
        setShown(() => untrack(() => props.words));
      },
      { defer: true },
    ),
  );
  // Each saying drawn afresh, in an element of its own: the same words given as text again would
  // change nothing of the page, and so be heard no more.
  return (
    // Not whole, so that what is said is what comes, and never what stands beside it again.
    <p class="visually-hidden" aria-live="polite" aria-atomic="false">
      <Show when={shown()} keyed>
        {(said) => <span aria-atomic="true">{typeof said === "string" ? said : said.text}</span>}
      </Show>
      {props.children}
    </p>
  );
}
