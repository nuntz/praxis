import RefreshCw from "lucide-solid/icons/refresh-cw";
import {
  createEffect,
  createSignal,
  createUniqueId,
  Index,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { placeMenu } from "./design/Menu.tsx";
import { sendMarksBeforeReload } from "./leaving.tsx";
import { belowDesktop } from "./media.ts";
import { afterPress } from "./press.ts";
import { watchRelease } from "./release-watch.ts";
import { type Loss, whatReloadLoses } from "./reload-loses.ts";
import { keepPlace } from "./reload-place.ts";
import { writesOnTheirWay } from "./tools.ts";

/** What the button and the status say of a Release ready (section 8.11). */
export const RELEASE_READY = "A new Release of Praxis is ready";

/** What the screen says of a fault on the way to the reload, as it stays. */
const RELOAD_FAULT = "Something went wrong on the way to the reload, so the screen stayed.";

/** How long a reload may take before the button says it is waiting on the network. */
const WAITING_AFTER = 4000;

const RELEASE_WHY = "release-why";
const RELEASE_BOX = "release-box";

/** Whether a newer Release of the screen is ready (section 8.8), once the watch is following. */
const [releaseReady, setReleaseReady] = createSignal(false);

/**
 * Follow the release watch, one for the whole screen, for as long as the screen is open. Without a
 * service worker no Release is ever ready, and the screen works as before.
 */
export function followRelease(): () => void {
  const worker = navigator.serviceWorker;
  if (!worker) return () => {};
  return watchRelease({
    worker,
    page: document,
    clock: {
      now: () => Date.now(),
      set: (act, ms) => setTimeout(act, ms),
      clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    onReady: () => setReleaseReady(true),
  });
}

/**
 * Reload into the Release ready: the one way the screen reloads itself, and only at the person's
 * tap, never on its own (section 8.8). It leaves the screen as closing a section of Settings does:
 * the section's marks are sent first, and the writes already on their way are let finish. What
 * could not be sent, or a write that did not land, is said, and the screen stays to say it:
 * whether it reloads. So it does too unless `goOn` still holds once all is sent, as it does not
 * when something a reload would lose came to be held meanwhile. A lapsed sign-in lets it go on,
 * to Access's login page and back. Unsent writes are not waited for, nor their sends on their way:
 * they are stored, and the new screen sends them. A Run going on carries on, and shows once the
 * new screen reads the Conversation. With no network the service worker of the new Release opens
 * the screen it kept.
 */
export async function reloadIntoRelease(goOn: () => boolean = () => true): Promise<boolean> {
  const [sent, landed] = await Promise.all([sendMarksBeforeReload(), writesOnTheirWay()]);
  if (!sent || !landed || !goOn()) return false;
  // The place, for this tab's next load alone: the tab, the pages open, the scroll, the search.
  keepPlace();
  location.reload();
  return true;
}

/**
 * "New Release · Reload" (section 8.1): in the top bar, just before Settings or Done, from 1200px
 * up; below 1200px on a line of its own under the top bar, as the stylesheet places it. Drawn
 * from the Call button's own style. It stays until the reload: there is no dismissing it, and a
 * second Release while it shows changes nothing. A tap reloads at once, the button reading
 * "Reloading…", at full strength and busy, and saying after a few seconds still on the page that
 * the reload waits on the network. Its status says the Release is ready once, politely, and only
 * while the top bar is shown: a phone's search hides the bar, and the button in it, so it is said
 * once the search is left. With something only this screen holds, which a reload would lose or
 * end, the tap asks first instead, in a box under it (`LossBox`), and the button says with
 * `aria-expanded` whether its box is open. A fault on the way to the reload is said, with
 * `onProblem`, and the button is as it was, for another tap.
 */
export function ReleaseButton(props: { onProblem: (message: string) => void }) {
  const [reloading, setReloading] = createSignal(false);
  const [waiting, setWaiting] = createSignal(false);
  const [announced, setAnnounced] = createSignal(false);
  const [asking, setAsking] = createSignal(false);
  let status: HTMLParagraphElement | undefined;
  let button!: HTMLButtonElement;
  // A press that took the box away began on the button: its click then opens nothing again.
  let pressedShut = false;

  // The status is there all along, and filled once both a Release is ready and the bar is shown.
  function sayIfShown() {
    if (status && releaseReady() && status.getClientRects().length > 0) setAnnounced(true);
  }
  createEffect(sayIfShown);
  onMount(() => {
    if (!status) return;
    // The bar hidden, as by a phone's search, or shown again, changes the status's box.
    const shown = new ResizeObserver(sayIfShown);
    shown.observe(status);
    onCleanup(() => shown.disconnect());
  });

  let waited: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(waited));

  /** The tap: the box opened first while a reload would lose something, else the reload at once. */
  function tap() {
    if (pressedShut) {
      pressedShut = false;
      return;
    }
    if (reloading()) return;
    if (asking()) return shut();
    if (whatReloadLoses().length > 0) return setAsking(true);
    void reload([]);
  }

  /** The box taken away, the focus back on the button. */
  function shut() {
    setAsking(false);
    button.focus();
  }

  /**
   * Reload, once what the person chose to end is ended: a Call, so it is over at the provider
   * before the screen goes, rather than left to end as the page is left.
   */
  async function reload(ending: Loss[]) {
    // What the person chose to lose, with the box's lines as the tap found them: what comes to be
    // held while the reload waits on the network is asked about before it goes.
    const chosen = new Set(whatReloadLoses().map((loss) => loss.says));
    const unasked = () => whatReloadLoses().filter((loss) => !chosen.has(loss.says));
    if (asking()) shut();
    setReloading(true);
    waited = setTimeout(() => setWaiting(true), WAITING_AFTER);
    try {
      await Promise.allSettled(ending.map((loss) => loss.ends?.end()));
      if (await reloadIntoRelease(() => unasked().length === 0)) return;
      if (unasked().length > 0) setAsking(true);
    } catch {
      // A fault, as an answer no tool gave to a mark sent: said, as the screen says what failed.
      props.onProblem(RELOAD_FAULT);
    }
    // Stayed, to say what went wrong: the button is as it was, for another tap.
    clearTimeout(waited);
    setWaiting(false);
    setReloading(false);
  }

  return (
    <>
      <p ref={status} class="visually-hidden" role="status">
        {announced() ? RELEASE_READY : ""}
      </p>
      <Show when={releaseReady()}>
        <span id={RELEASE_WHY} hidden>
          {RELEASE_READY}
        </span>
        {/* Before the button, which Settings follows in the bar; drawn in the top layer, under it. */}
        <Show when={asking()}>
          <LossBox
            id={RELEASE_BOX}
            under={button}
            onClose={(focusBack) => (focusBack ? shut() : setAsking(false))}
            onPressedButton={() => {
              setAsking(false);
              pressedShut = true;
              afterPress(() => {
                pressedShut = false;
              });
            }}
            onReload={(ending) => void reload(ending)}
          />
        </Show>
        <button
          ref={button}
          type="button"
          class="release-button"
          aria-describedby={RELEASE_WHY}
          aria-busy={reloading() ? "true" : undefined}
          aria-expanded={asking()}
          aria-controls={asking() ? RELEASE_BOX : undefined}
          onClick={tap}
        >
          <RefreshCw size={18} aria-hidden="true" />
          <Show
            when={reloading()}
            fallback={
              <span>
                {/* Its dot held to what it follows, so a line that wraps never begins with it. */}
                New Release{"\u00a0"}
                <span class="release-dot" aria-hidden="true">
                  ·
                </span>{" "}
                Reload
              </span>
            }
          >
            {waiting() ? "Reloading, waiting on the network…" : "Reloading…"}
          </Show>
        </button>
      </Show>
    </>
  );
}

/**
 * The box the Release button asks in (section 8.8): an alert dialog under the button, drawn as a
 * menu is, named by its first line, each thing a reload would lose on a line of its own as its
 * holder words it, read live from the register: a line goes as its thing is saved, sent or ended,
 * and the box closes once nothing is left at stake. What a reload takes away only for a while, as
 * the Journal and Attention with no network and no Offline Copy, it says after the rest, apart,
 * and asks with that alone when nothing else is at stake. The focus starts on "Not yet";
 * Escape, a press outside or the focus leaving it close it, the focus back on the button.
 */
function LossBox(props: {
  id: string;
  /** The Release button it is drawn under. */
  under: HTMLButtonElement;
  /** Close it, with the focus back on the button or left where it went. */
  onClose: (focusBack: boolean) => void;
  /** A press on the button itself took it away: the press's click opens nothing. */
  onPressedButton: () => void;
  /** Reload, ending first what a reload ends, as a Call. */
  onReload: (ending: Loss[]) => void;
}) {
  const firstLine = createUniqueId();
  const listed = createUniqueId();
  const apart = createUniqueId();
  const lost = () => whatReloadLoses().filter((loss) => !loss.forAWhile);
  const forAWhile = () => whatReloadLoses().filter((loss) => loss.forAWhile);
  const ending = () => whatReloadLoses().filter((loss) => loss.ends);
  let box!: HTMLDivElement;
  let notYet!: HTMLButtonElement;

  function place() {
    const under = props.under.getBoundingClientRect();
    const drawn = box.getBoundingClientRect();
    const view = {
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight,
    };
    const placed = placeMenu(under, drawn, view, "under");
    // Below 1200px the button starts a line of its own on the screen's gutter (section 8.1): the
    // box opens from its start, that gutter kept on either side.
    const left = belowDesktop()
      ? Math.max(0, Math.min(under.left, view.width - under.left - drawn.width))
      : placed.left;
    box.style.top = `${placed.top}px`;
    box.style.left = `${left}px`;
    box.style.maxHeight = `${placed.maxHeight}px`;
  }

  onMount(() => {
    box.showPopover();
    place();
    notYet.focus();
    window.addEventListener("resize", place);
    onCleanup(() => window.removeEventListener("resize", place));
    // A Call's line going moves the button with no resize, and a resize across 1200px is heard
    // before the media queries say so: the bar's size changing places the box again, once both
    // are settled.
    const bar = props.under.parentElement;
    if (bar === null) throw new Error("The Release button sits in the top bar");
    const barSized = new ResizeObserver(place);
    barSized.observe(bar);
    onCleanup(() => barSized.disconnect());
    // A press outside takes it away, and gives the focus back to the button unless the press gave
    // it to something else.
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (box.contains(target)) return;
      if (props.under.contains(target)) return props.onPressedButton();
      props.onClose(false);
      afterPress(() => {
        const fell = document.activeElement;
        if (fell === null || fell === document.body) props.under.focus();
      });
    };
    document.addEventListener("pointerdown", outside, true);
    onCleanup(() => document.removeEventListener("pointerdown", outside, true));
  });

  // Nothing left at stake, it closes, the focus back on the button if it was in the box.
  createEffect(() => {
    if (whatReloadLoses().length === 0) props.onClose(box.contains(document.activeElement));
  });

  return (
    <div
      ref={box}
      id={props.id}
      class="release-box"
      popover="manual"
      role="alertdialog"
      aria-labelledby={firstLine}
      aria-describedby={`${listed} ${apart}`}
      on:keydown={(event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        // Spent here, so Settings or a search around the bar does not take it too.
        event.preventDefault();
        event.stopPropagation();
        props.onClose(true);
      }}
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null;
        if (to && !box.contains(to)) props.onClose(true);
      }}
    >
      <p id={firstLine} class="release-box-said">
        A reload would lose what only this screen holds:
      </p>
      <Show when={lost().length > 0}>
        <ul id={listed} class="release-box-lines">
          <Index each={lost()}>
            {(loss) => (
              <li>
                {loss().says}
                <Show when={loss().ends}>{(ends) => ` ${ends().offer}`}</Show>
              </li>
            )}
          </Index>
        </ul>
      </Show>
      <Show when={forAWhile().length > 0}>
        <div id={apart} class="release-box-for-a-while">
          <Index each={forAWhile()}>{(loss) => <p>{loss().says}</p>}</Index>
        </div>
      </Show>
      <div class="release-box-acts">
        <button ref={notYet} type="button" class="quiet" onClick={() => props.onClose(true)}>
          Not yet
        </button>
        <button type="button" class="release-box-go" onClick={() => props.onReload(ending())}>
          {ending().length > 0 ? "End and reload" : "Lose them and reload"}
        </button>
      </div>
    </div>
  );
}
