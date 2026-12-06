import type { Timers } from "./typing-pause.ts";

/** How long the screen in view goes between asks for a newer Release (section 8.8). */
export const ASK_EVERY = 15 * 60_000;
/** The least time between two asks, however often the screen comes into view. */
export const ASK_AT_MOST_EVERY = 60_000;

/**
 * The browser's service workers for this screen: the one controlling it, each claim of it, and
 * the registration, with the one active.
 */
export type ReleaseWorker = {
  readonly controller: object | null;
  addEventListener(type: "controllerchange", listener: () => void): void;
  removeEventListener(type: "controllerchange", listener: () => void): void;
  getRegistration(): Promise<
    { readonly active: object | null; update(): Promise<unknown> } | undefined
  >;
};

/** The document, which is in view or hidden. */
export type ShownPage = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

/** Timers to wait on, and the time now: the Device's own, or a test's. */
export type ReleaseClock = Timers & { now: () => number };

/**
 * The release watch (section 8.8): one for the whole screen. A Release is ready when the screen,
 * opened under a service worker, is claimed by another, as the service worker of a new Release
 * claims it once it has kept the whole of that Release's screen. The screen opened under the one
 * controlling it, or, opened by a hard reload past it, under the one already active; the first
 * service worker's claim of a screen none was active for is never a Release, and nor is the claim
 * of the one active as it opened. A Worker-only deploy makes no new service worker, so it is
 * never one either. It asks the browser for a newer service worker on opening, on coming into
 * view and every 15 minutes in view, at most once a minute and never while hidden, and once a
 * Release is ready asks no more. `onReady` is called once. The watch stops when the function it
 * gives back is called.
 */
export function watchRelease(options: {
  worker: ReleaseWorker;
  page: ShownPage;
  clock: ReleaseClock;
  onReady: () => void;
}): () => void {
  const { worker, page, clock, onReady } = options;
  // The service worker the screen opened under, as far as is known yet.
  let openedUnder = worker.controller;
  if (openedUnder === null) {
    void worker
      .getRegistration()
      .then((registration) => {
        openedUnder ??= registration?.active ?? null;
      })
      .catch(() => {});
  }
  let ready = false;
  let lastAsked: number | null = null;
  let next: unknown;

  function putOff() {
    if (next !== undefined) clock.clear(next);
    next = undefined;
  }

  function askLater(ms: number) {
    putOff();
    next = clock.set(() => {
      next = undefined;
      ask();
    }, ms);
  }

  function ask() {
    if (ready || page.visibilityState !== "visible") return;
    const now = clock.now();
    if (lastAsked !== null && now - lastAsked < ASK_AT_MOST_EVERY) {
      askLater(lastAsked + ASK_EVERY - now);
      return;
    }
    lastAsked = now;
    // A browser that cannot look, as with no network, is asked again at the next ask.
    void worker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
    askLater(ASK_EVERY);
  }

  function claimed() {
    const now = worker.controller;
    if (openedUnder === null || now === openedUnder) {
      openedUnder = now;
      return;
    }
    if (ready) return;
    ready = true;
    putOff();
    onReady();
  }

  function shownOrHidden() {
    if (page.visibilityState === "visible") ask();
    else putOff();
  }

  worker.addEventListener("controllerchange", claimed);
  page.addEventListener("visibilitychange", shownOrHidden);
  ask();
  return () => {
    ready = true;
    putOff();
    worker.removeEventListener("controllerchange", claimed);
    page.removeEventListener("visibilitychange", shownOrHidden);
  };
}
