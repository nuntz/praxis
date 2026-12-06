import RefreshCw from "lucide-solid/icons/refresh-cw";
import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import { watchRelease } from "./release-watch.ts";

/** What the button and the status say of a Release ready (section 8.11). */
export const RELEASE_READY = "A new Release of Praxis is ready";

/** How long a reload may take before the button says it is waiting on the network. */
const WAITING_AFTER = 4000;

const RELEASE_WHY = "release-why";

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
 * tap, never on its own (section 8.8). Unsent writes are not waited for: they are stored, and the
 * new screen sends them. A Run going on carries on, and shows once the new screen reads the
 * Conversation. With no network the service worker of the new Release opens the screen it kept.
 */
export async function reloadIntoRelease(): Promise<void> {
  // #360 sends Settings' marks and the Trash's removals here, as leaving their section does, and
  // lets the writes already on their way finish.
  // #359 stores the place here (the tab, the pages open, the scroll, the search), for this tab's
  // next load alone.
  location.reload();
}

/**
 * "New Release · Reload" (section 8.6): in the top bar, just before Settings, from 720px up; on a
 * line of its own under the top bar on a phone and in Settings below about 900px, as the
 * stylesheet places it. Drawn from the Call button's own style. It stays until the reload: there
 * is no dismissing it, and a second Release while it shows changes nothing. A tap reloads at once,
 * the button reading "Reloading…", at full strength and busy, and saying after a few seconds still
 * on the page that the reload waits on the network. Its status says the Release is ready once,
 * politely, and only while the top bar is shown: a phone's search hides the bar, and the button in
 * it, so it is said once the search is left.
 */
export function ReleaseButton() {
  const [reloading, setReloading] = createSignal(false);
  const [waiting, setWaiting] = createSignal(false);
  const [said, setSaid] = createSignal(false);
  let status: HTMLParagraphElement | undefined;

  // The status is there all along, and filled once both a Release is ready and the bar is shown.
  function sayIfShown() {
    if (status && releaseReady() && status.getClientRects().length > 0) setSaid(true);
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

  function reload() {
    if (reloading()) return;
    // #358 asks first here, in a box under the button, when the register holds something a reload
    // would lose, and sets aria-expanded for it.
    setReloading(true);
    waited = setTimeout(() => setWaiting(true), WAITING_AFTER);
    void reloadIntoRelease();
  }

  return (
    <>
      <p ref={status} class="visually-hidden" role="status">
        {said() ? RELEASE_READY : ""}
      </p>
      <Show when={releaseReady()}>
        <span id={RELEASE_WHY} hidden>
          {RELEASE_READY}
        </span>
        <button
          type="button"
          class="release-button"
          aria-describedby={RELEASE_WHY}
          aria-busy={reloading() ? "true" : undefined}
          onClick={reload}
        >
          <RefreshCw size={16} aria-hidden="true" />
          <Show
            when={reloading()}
            fallback={
              <span>
                New Release{" "}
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
