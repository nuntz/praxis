import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { focusInOrLost, focusInView } from "./hand-focus.ts";
import type { LateRefusal, LateRefusals, LateSaid } from "./late-refusals.ts";

/** A field typed in, or a day picked in, which sends what it holds as it is left. */
export const EDITED_FIELD = "input:not([type=checkbox]), textarea";

/**
 * The late refusals of the Context shown, together, on the page over Attention or on the line at
 * its top (section 8.3): each says what was not done, then why, with Try again where it is offered.
 * Each is announced as it comes, and again as its Try again is refused, the same words too, but for
 * one the screen's region reads out: an alert is announced as it comes into view, and that one would
 * be heard twice.
 */
export function LateRefusalsSaid(props: {
  late: LateRefusals;
  /** Where they are said: each on a page is an alert, as the page's own is, the line a status. */
  on: "page" | "line";
  /** Under a page, which says them in the line's place. */
  covered?: boolean;
  onTryAgain: (refusal: LateRefusal) => void;
  /**
   * A Try again went with the focus on it, and none after it is there to take it: with its refusal
   * (`gone`), or alone, its refusal said still.
   */
  onFocusLost: (refusal: LateRefusal, gone: boolean) => void;
}) {
  return (
    <Show when={!props.covered && props.late.standing().length > 0}>
      <div class="late-refusals">
        {/* By the refusal itself, so one refused again keeps its Try again, and the focus on it. */}
        <For each={props.late.standing()}>
          {(refusal) => (
            <p
              class="late-refusal"
              classList={{ problem: props.on === "page" }}
              role={props.on === "page" && !refusal.readOut() ? "alert" : undefined}
              aria-atomic="true"
            >
              <Show when={refusal.says()} keyed>
                {({ what, why }) => (
                  <span>
                    {what} {why}
                  </span>
                )}
              </Show>
              <Show when={refusal.again()}>
                {" "}
                <TryAgain
                  busy={refusal.out()}
                  onPress={() => props.onTryAgain(refusal)}
                  onFocusLost={() => {
                    const gone = !props.late.standing().includes(refusal);
                    // Said still, with its Try again, somewhere else: the page it was on closed.
                    if (gone || !refusal.again()) props.onFocusLost(refusal, gone);
                  }}
                />
              </Show>
            </p>
          )}
        </For>
      </div>
    </Show>
  );
}

/**
 * The late refusals of the Context shown that came unseen, in the screen's one region (section
 * 8.11), beside what the Conversation says there: each a piece of its own, added and never put in
 * another's place, so of two that come together both are heard. While `held`, none is added, and
 * all that came are once it is not. Each goes as its refusal does, which is announced by nothing.
 */
export function LateRefusalsReadOut(props: { late: LateRefusals; held: boolean }) {
  const [readOut, setReadOut] = createSignal<LateSaid[]>([]);
  createEffect(() => {
    if (props.held) return;
    const came = props.late.takeUnsaid();
    if (came.length > 0) setReadOut((all) => [...all, ...came]);
  });
  const stillSaid = () => {
    const standing = props.late.standing().map((refusal) => refusal.says());
    return readOut().filter((said) => standing.includes(said));
  };
  return (
    <For each={stillSaid()}>
      {({ what, why }) => (
        <span aria-atomic="true">
          {what} {why}
        </span>
      )}
    </For>
  );
}

function TryAgain(props: { busy: boolean; onPress: () => void; onFocusLost: () => void }) {
  let button!: HTMLButtonElement;
  // Still drawn as it goes: the focus it had goes to the next one's once the screen is drawn
  // without it, unless something else took it.
  onCleanup(() => {
    if (document.activeElement !== button) return;
    const each = [
      ...(button.closest(".late-refusals")?.querySelectorAll<HTMLElement>("button") ?? []),
    ];
    const after = each.slice(each.indexOf(button) + 1);
    const { onFocusLost } = props;
    queueMicrotask(() => {
      if (!focusInOrLost(null)) return;
      const next = after.find((later) => later.isConnected);
      if (next) focusInView(next);
      else onFocusLost();
    });
  });
  return (
    // Busy, not disabled, so it keeps the focus while its answer is awaited.
    <button
      ref={button}
      type="button"
      class="text-act"
      aria-busy={props.busy ? "true" : undefined}
      // Pressed while a field is edited, it leaves the focus and what is typed there. Left, the field
      // would send its title or date, which ends this refusal before the press lands.
      onMouseDown={(event) => {
        if (document.activeElement?.matches(EDITED_FIELD)) {
          event.preventDefault();
        }
      }}
      onClick={() => props.onPress()}
    >
      Try again
    </button>
  );
}
