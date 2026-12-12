import Ellipsis from "lucide-solid/icons/ellipsis";
import { createSignal, Index, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { type Action, keyShortcuts, Menu } from "./design/Menu.tsx";
import { spendKey } from "./held-key.ts";
import { pointerHovers } from "./media.ts";
import { rowKeyOf } from "./row-keys.ts";

/** The keys that move the focus along a toolbar, and where each sends it from `at` of `count`. */
const ALONG: Record<string, (at: number, count: number) => number> = {
  ArrowRight: (at, count) => (at + 1) % count,
  ArrowLeft: (at, count) => (at - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/**
 * An Entry's actions, never shown as words with every Entry (section 8.4). Where the Device has a
 * pointer that hovers, the frequent ones are icon buttons in a toolbar at the Entry's top right,
 * each a well-known action, since only those stand as an icon alone (DESIGN.md, Icon button); the
 * rest are behind its More button, by their words, shown while the Entry is hovered or anything in
 * it has the focus, and kept in view while a tall Entry fills the column. The toolbar is one Tab
 * stop, the button last focused in it, and Left, Right, Home and End move along it, as its role
 * promises. On a touch screen all of them are a menu behind one button. Up and Down step to the
 * Entry before or after, by `stepAlongEntries` (`entry-steps.ts`). An action's keys (`keys`)
 * choose it from the toolbar or the one button, never from an open menu, as `chooseByKey` does.
 */
export function EntryActions(props: {
  frequent: Action[];
  rest: Action[];
  /** The button the rest are behind, More or a touch screen's one button. */
  moreRef?: (button: HTMLButtonElement) => void;
}) {
  // Which of the toolbar's buttons is its Tab stop: the frequent ones in order, then More.
  const [stop, setStop] = createSignal(0);
  // A disabled button takes no focus, so while the stop is one, More is the Tab stop in its place.
  const tabStop = () => (props.frequent[stop()]?.disabled ? props.frequent.length : stop());
  let toolbar!: HTMLDivElement;
  let more!: HTMLButtonElement;
  // Its buttons in order, More's last; never those of More's open menu.
  const buttons = () => [...toolbar.querySelectorAll<HTMLButtonElement>(":scope > button"), more];
  const actions = () => [...props.frequent, ...props.rest];

  return (
    <Show
      when={pointerHovers()}
      fallback={
        <Menu
          label="Actions for this Entry"
          icon={Ellipsis}
          items={actions()}
          buttonRef={(button) => props.moreRef?.(button)}
          onButtonKey={(event, button) => chooseByKey(event, actions(), button)}
        />
      }
    >
      {/* The toolbar's rail runs down the Entry, so the toolbar stays in view on a tall one. */}
      <div class="entry-actions-rail">
        <div
          ref={toolbar}
          class="entry-actions"
          role="toolbar"
          aria-label="Entry actions"
          onFocusIn={(event) => {
            const at = buttons().indexOf(event.target as HTMLButtonElement);
            if (at !== -1) setStop(at);
          }}
          onKeyDown={(event) => {
            // The open menu's own keys are its own.
            if ((event.target as Element).closest("[role=menu]")) return;
            const on = event.target as HTMLButtonElement;
            if (buttons().includes(on) && chooseByKey(event, actions(), on)) return;
            const along = ALONG[event.key];
            // The arrows pass over a disabled button, which could not take the focus.
            const all = buttons().filter((button) => !button.disabled);
            const at = all.indexOf(event.target as HTMLButtonElement);
            if (!along || at === -1) return;
            event.preventDefault();
            all[along(at, all.length)]?.focus();
          }}
        >
          <Index each={props.frequent}>
            {(action, at) => (
              <button
                type="button"
                class="icon-button"
                tabIndex={tabStop() === at ? 0 : -1}
                aria-label={action().label}
                title={action().label}
                aria-keyshortcuts={keyShortcuts(action())}
                disabled={action().disabled}
                onClick={(event) => action().onSelect(event.currentTarget)}
              >
                <Dynamic component={action().icon} size={16} aria-hidden="true" />
              </button>
            )}
          </Index>
          <Menu
            label={`More: ${props.rest.map((action) => action.label).join(", ")}`}
            icon={Ellipsis}
            items={props.rest}
            buttonRef={(button) => {
              more = button;
              props.moreRef?.(button);
            }}
            tabIndex={tabStop() === props.frequent.length ? 0 : -1}
          />
        </div>
      </div>
    </Show>
  );
}

/**
 * Chooses the action whose keys hold the key pressed, from `from`, the button the focus is on, as
 * the menu chooses from its own button: not one that is disabled. Whether one was chosen; the key
 * is then spent, and held, chooses it once.
 */
function chooseByKey(event: KeyboardEvent, actions: Action[], from: HTMLButtonElement): boolean {
  const key = rowKeyOf(event);
  const action = key && actions.find((each) => each.keys?.includes(key));
  if (!action || action.disabled) return false;
  spendKey(event);
  action.onSelect(from);
  return true;
}

/**
 * An Entry's actions as the keys step along them: its toolbar's buttons in order, More's last, or a
 * touch screen's one button; never those of an open menu.
 */
export function entryActionsOf(entry: Element): HTMLButtonElement[] {
  return [
    ...entry.querySelectorAll<HTMLButtonElement>(
      ":scope > .entry-head > .entry-actions-rail > [role=toolbar] > button, " +
        ":scope > .entry-head > .entry-actions-rail > [role=toolbar] > .menu > button, " +
        ":scope > .entry-head > .menu > button",
    ),
  ];
}
