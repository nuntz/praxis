import type { ContextListing } from "@praxis/domain";
import Check from "lucide-solid/icons/check";
import ChevronDown from "lucide-solid/icons/chevron-down";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { plainKey } from "./arrow-list.ts";
import { moveInMenu } from "./design/Menu.tsx";
import { followRoom, roomBelowNow, roomBesideNow } from "./room-shown.ts";

/** The id of the Context list, which is in the page only while it is open. */
const CONTEXT_LIST = "context-list";

/**
 * The Context switcher, in the top bar at every width (section 8.1). It names the current Context
 * in its accent and lists the others not retired. Switching changes what is shown and where new
 * records go; there is no combined view. While a Call goes on, its list says switching ends it.
 *
 * Its list is a menu, with a menu's keys (`moveInMenu`): opened, by a press or by Enter, Space or
 * Down on its button, it gives the current Context the focus; the arrows, Home and End move along
 * it, and a letter to the next Context whose name starts with it. It closes on a choice and on
 * Escape, the focus back on its button, and when it is left: the focus gone from it and its
 * button, as Tab takes it on, a press outside them, or Attention opened, which it would cover in
 * between. The focus stays where it went.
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
  /** Its button, for what goes as the Context is shown to hand the focus on to (section 8.4). */
  buttonRef?: (button: HTMLButtonElement) => void;
}) {
  const [open, setOpen] = createSignal(false);
  let toggle!: HTMLButtonElement;
  let switcher!: HTMLDivElement;
  let list: HTMLDivElement | undefined;
  const shown = () => props.contexts.filter((context) => !context.retired);

  const choices = () => [
    ...(list?.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]") ?? []),
  ];

  /**
   * Open the list, the focus on the current Context, as a menu opens on its checked item; open
   * already, only the focus goes there.
   */
  function show() {
    if (!open()) props.onOpen();
    measureRoom();
    setOpen(true);
    const all = choices();
    (all.find((choice) => choice.getAttribute("aria-checked") === "true") ?? all[0])?.focus();
  }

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

  /**
   * The room shown under the switcher and beside it (room-shown.ts), which the
   * list's styles keep within, a gutter short of each edge, so many Contexts, a phone held sideways
   * or its keyboard up scroll the list and never the page, and a long name wraps inside the screen.
   * Measured from the switcher, before the list opens: a list past the edge would widen a phone's
   * page, and the room read with it.
   */
  function measureRoom() {
    const at = switcher.getBoundingClientRect();
    switcher.style.setProperty("--context-list-below", `${roomBelowNow(at.bottom)}px`);
    switcher.style.setProperty("--context-list-beside", `${roomBesideNow(at.left)}px`);
  }

  // Again as the screen turns or resizes, or the keyboard moves, while it is open.
  createEffect(() => {
    if (!open()) return;
    onCleanup(followRoom(measureRoom));
  });

  function pick(id: string) {
    setOpen(false);
    toggle.focus();
    if (id !== props.current.id) props.onSwitch(id);
  }

  return (
    <div ref={switcher} class="switcher">
      <button
        ref={(button) => {
          toggle = button;
          props.buttonRef?.(button);
        }}
        type="button"
        class={`context accent-${props.current.accent}`}
        aria-haspopup="menu"
        aria-expanded={open()}
        // It names its list only while the list is in the page: what it controls must be there.
        aria-controls={open() ? CONTEXT_LIST : undefined}
        onClick={() => (open() ? setOpen(false) : show())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && plainKey(event)) {
            // Down opens it, as Enter and Space do, or goes back into it, open.
            event.preventDefault();
            show();
          } else putAway(event);
        }}
      >
        <span class="visually-hidden">Context: </span>
        <span class="context-name">{props.current.name}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <Show when={open()}>
        <div
          ref={list}
          id={CONTEXT_LIST}
          class="context-list"
          role="menu"
          aria-label="Contexts"
          // No stop of its own as it scrolls: Tab and Shift+Tab leave it from its Contexts.
          tabIndex={-1}
          on:keydown={(event) => {
            if (!moveInMenu(event, choices(), true)) putAway(event);
          }}
        >
          <Show when={props.callGoing}>
            {/* Not a choice: each choice is described by it. */}
            <div id="switch-ends-call" class="switch-ends-call" aria-hidden="true">
              Switching ends the Call.
            </div>
          </Show>
          <For each={shown()}>
            {(context) => (
              <button
                type="button"
                class="context-choice"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={context.id === props.current.id}
                aria-describedby={
                  props.callGoing && context.id !== props.current.id
                    ? "switch-ends-call"
                    : undefined
                }
                onClick={() => pick(context.id)}
              >
                {/* Each mark is a line high, so it sits by the name's first line when it wraps. */}
                <span class="context-choice-mark" aria-hidden="true">
                  <span class={`swatch accent-${context.accent}`} />
                </span>
                <span class="context-choice-name">{context.name}</span>
                {/* Drawn, not heard: the item already says it is the one checked. */}
                <Show when={context.id === props.current.id}>
                  <span class="context-choice-mark" aria-hidden="true">
                    <Check size={16} />
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
