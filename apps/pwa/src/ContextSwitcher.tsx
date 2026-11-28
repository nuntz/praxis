import type { ContextListing } from "@praxis/domain";
import ChevronDown from "lucide-solid/icons/chevron-down";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

/** The id of the Context list, which is in the page only while it is open. */
export const CONTEXT_LIST = "context-list";

/**
 * The Context switcher, in the top bar at every width (section 8.1). It names the current Context
 * in its accent and lists the others not retired. Switching changes what is shown and where new
 * records go; there is no combined view. While a Call goes on, its list says switching ends it.
 * Its list closes when it is left: the focus gone from it and its button, a press outside them, or
 * Attention opened, which it would cover in between. The focus stays where it went.
 */
export function ContextSwitcher(props: {
  current: ContextListing;
  contexts: ContextListing[];
  /** As the list opens: in between, Attention is closed first (section 8.1). */
  onOpen: () => void;
  /** Attention is open, so the list is put away (section 8.1). */
  attentionOpen: boolean;
  onSwitch: (id: string) => void;
  /** A Call goes on in the current Context, which switching ends (section 6). */
  callGoing: boolean;
}) {
  const [open, setOpen] = createSignal(false);
  let toggle!: HTMLButtonElement;
  let switcher!: HTMLDivElement;
  const shown = () => props.contexts.filter((context) => !context.retired);

  /**
   * Put the list away, with Escape from it or its button, and go back to the button. The Escape is
   * spent, so Settings, whose top bar the switcher is in too, stays open.
   */
  function putAway(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open()) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  }

  /**
   * Put the list away on a press, or a focus, that lands outside it and its button. A focus is
   * watched where it arrives, not as it leaves the switcher: Safari gives a pressed button no
   * focus, so a list opened by a press may never have held it, and a press on a Context in the
   * list takes it from the button to nothing, which is no leaving.
   */
  createEffect(() => {
    if (!open()) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && switcher.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    });
  });

  createEffect(() => {
    if (props.attentionOpen) setOpen(false);
  });

  function pick(id: string) {
    setOpen(false);
    toggle.focus();
    if (id !== props.current.id) props.onSwitch(id);
  }

  return (
    <div ref={switcher} class="switcher">
      <button
        ref={toggle}
        type="button"
        class={`context accent-${props.current.accent}`}
        aria-expanded={open()}
        // It names its list only while the list is in the page: what it controls must be there.
        aria-controls={open() ? CONTEXT_LIST : undefined}
        onClick={() => {
          if (!open()) props.onOpen();
          setOpen((was) => !was);
        }}
        onKeyDown={putAway}
      >
        <span class="visually-hidden">Context: </span>
        <span class="context-name">{props.current.name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <Show when={open()}>
        <ul id={CONTEXT_LIST} class="context-list" aria-label="Contexts">
          <Show when={props.callGoing}>
            {/* Not a choice: each choice is described by it. */}
            <li id="switch-ends-call" class="switch-ends-call" aria-hidden="true">
              Switching ends the Call.
            </li>
          </Show>
          <For each={shown()}>
            {(context) => (
              <li>
                <button
                  type="button"
                  class="context-choice"
                  aria-current={context.id === props.current.id ? "true" : undefined}
                  aria-describedby={
                    props.callGoing && context.id !== props.current.id
                      ? "switch-ends-call"
                      : undefined
                  }
                  onClick={() => pick(context.id)}
                  onKeyDown={putAway}
                >
                  <span class={`swatch accent-${context.accent}`} aria-hidden="true" />
                  {context.name}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
