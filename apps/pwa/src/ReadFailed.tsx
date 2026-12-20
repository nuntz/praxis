import { onCleanup, Show } from "solid-js";

/**
 * A read of Attention or the weeks ahead that failed, said in the list's flow above their sections
 * in the view's words, with Try again, which reads again, the rows of the last read shown staying
 * under it (section 8.3), as a search does above what it found (section 8.4). It is no change of
 * the person's, so it leaves the said line as it is.
 * Once a read is shown it goes, whichever read it was, and the focus its Try again had goes to
 * `focusAfter`, the list kept where it is scrolled. Its words are drawn afresh for each failure
 * (`failures`), so a read failing again with the same words is said again, the Try again pressed
 * keeping the focus.
 */
export function ReadFailed(props: {
  message: string;
  /** How many reads of the view have failed: each is said, the same words too. */
  failures: number;
  read: () => Promise<void>;
  focusAfter: () => HTMLElement | undefined;
}) {
  let again!: HTMLButtonElement;
  // Still drawn as it goes: once it is taken away, a focus nothing else took goes to the list.
  onCleanup(() => {
    if (document.activeElement !== again) return;
    queueMicrotask(() => {
      if (document.activeElement === document.body) {
        props.focusAfter()?.focus({ preventScroll: true });
      }
    });
  });
  return (
    <p class="problem" role="alert">
      <Show when={props.failures} keyed>
        {(_failure) => <span>{props.message}</span>}
      </Show>{" "}
      <button ref={again} type="button" class="text-act" onClick={() => void props.read()}>
        Try again
      </button>
    </p>
  );
}
