/**
 * A read of Attention or the weeks ahead that failed, said in the list's flow above their sections
 * in the view's words, with Try again, which reads again, the rows of the last read shown staying
 * under it (section 8.3). It is no change of the person's, so it leaves the said line as it is.
 * Once a read is shown it goes, and the focus its Try again had goes to `focusAfter`, the list kept
 * where it is scrolled.
 */
export function ReadFailed(props: {
  message: string;
  read: () => Promise<void>;
  focusAfter: () => HTMLElement | undefined;
}) {
  let again!: HTMLButtonElement;
  async function readAgain() {
    await props.read();
    // Gone with the focus on it, as a read shown takes the line away.
    if (!again.isConnected && document.activeElement === document.body) {
      props.focusAfter()?.focus({ preventScroll: true });
    }
  }
  return (
    <p class="problem" role="alert">
      {props.message}{" "}
      <button ref={again} type="button" class="quiet" onClick={() => void readAgain()}>
        Try again
      </button>
    </p>
  );
}
