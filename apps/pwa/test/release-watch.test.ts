import { describe, expect, test } from "bun:test";
import {
  ASK_AT_MOST_EVERY,
  ASK_EVERY,
  type ReleaseClock,
  type ReleaseWorker,
  type ShownPage,
  watchRelease,
} from "../src/release-watch.ts";

// When a newer Release of the screen is ready, and when the screen asks the browser for one
// (section 8.8). A journey stages a Release for real, but it cannot wait 15 minutes, nor count the
// browser's checks without timing them.

const MINUTE = 60_000;

/** A clock of the test's own: what waits runs only as the test moves the time on. */
function testClock() {
  let now = 0;
  const waiting = new Map<number, { at: number; act: () => void }>();
  let handles = 0;
  const clock: ReleaseClock = {
    now: () => now,
    set(act, ms) {
      handles += 1;
      waiting.set(handles, { at: now + ms, act });
      return handles;
    },
    clear(handle) {
      waiting.delete(handle as number);
    },
  };
  function advance(ms: number) {
    const until = now + ms;
    for (;;) {
      const due = [...waiting]
        .filter(([, { at }]) => at <= until)
        .sort(([, a], [, b]) => a.at - b.at)[0];
      if (!due) break;
      const [handle, { at, act }] = due;
      waiting.delete(handle);
      now = at;
      act();
    }
    now = until;
  }
  return { clock, advance };
}

/**
 * The browser's service workers for this screen: the one active, whether it controls the screen,
 * as it does unless a hard reload opened the screen past it, and each claim.
 */
function testWorker(controlled: boolean, active = controlled) {
  let activeNow: object | null = active ? {} : null;
  let controller: object | null = controlled ? activeNow : null;
  const listeners = new Set<() => void>();
  let asked = 0;
  const registration = {
    get active() {
      return activeNow;
    },
    update: async () => {
      asked += 1;
    },
  };
  const worker: ReleaseWorker = {
    get controller() {
      return controller;
    },
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    getRegistration: async () => registration,
  };
  return {
    worker,
    /** A service worker goes active, its Release's screen kept whole, and claims nothing yet. */
    activate(): object {
      activeNow = {};
      return activeNow;
    },
    /** A service worker claims this screen: a new one, unless given. */
    claim(by: object = {}) {
      activeNow = by;
      controller = by;
      for (const listener of listeners) listener();
    },
    /** How often the browser was asked to look for a newer service worker. */
    asked: () => asked,
  };
}

/** The document, shown or hidden as the test says. */
function testPage(shown = true) {
  let state: DocumentVisibilityState = shown ? "visible" : "hidden";
  const listeners = new Set<() => void>();
  const page: ShownPage = {
    get visibilityState() {
      return state;
    },
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  function set(to: DocumentVisibilityState) {
    state = to;
    for (const listener of listeners) listener();
  }
  return { page, show: () => set("visible"), hide: () => set("hidden") };
}

/** Let the asks begun settle, as each goes through the registration's promise. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

function watching(options: { controlled?: boolean; active?: boolean; shown?: boolean } = {}) {
  const time = testClock();
  const browser = testWorker(options.controlled ?? true, options.active);
  const document = testPage(options.shown ?? true);
  let ready = 0;
  const stop = watchRelease({
    worker: browser.worker,
    page: document.page,
    clock: time.clock,
    onReady: () => {
      ready += 1;
    },
  });
  return { ...time, ...browser, ...document, stop, ready: () => ready };
}

describe("watchRelease", () => {
  test("its intervals are 15 minutes between asks, and a minute at the least", () => {
    expect(ASK_EVERY).toBe(15 * MINUTE);
    expect(ASK_AT_MOST_EVERY).toBe(MINUTE);
  });

  test("the first service worker's claim of a screen none was active for is never a Release", async () => {
    const watch = watching({ controlled: false });
    await settled();
    watch.claim();
    expect(watch.ready()).toBe(0);
    // Once controlled, the next claim is a Release kept whole.
    watch.claim();
    expect(watch.ready()).toBe(1);
  });

  test("the first service worker, gone active before it claims the screen, claiming it is no Release either", async () => {
    const watch = watching({ controlled: false });
    const first = watch.activate();
    await settled();
    watch.claim(first);
    expect(watch.ready()).toBe(0);
    watch.claim();
    expect(watch.ready()).toBe(1);
  });

  test("a screen a hard reload opened past the service worker active, claimed by a new one, has a Release ready", async () => {
    const watch = watching({ controlled: false, active: true });
    await settled();
    watch.claim();
    expect(watch.ready()).toBe(1);
  });

  test("a screen already controlled, claimed again, has a Release ready, said once however many follow", () => {
    const watch = watching();
    expect(watch.ready()).toBe(0);
    watch.claim();
    expect(watch.ready()).toBe(1);
    watch.claim();
    expect(watch.ready()).toBe(1);
  });

  test("it asks the browser for a newer Release on opening, and every 15 minutes while in view", async () => {
    const watch = watching();
    await settled();
    expect(watch.asked()).toBe(1);
    watch.advance(15 * MINUTE - 1);
    await settled();
    expect(watch.asked()).toBe(1);
    watch.advance(1);
    await settled();
    expect(watch.asked()).toBe(2);
    watch.advance(30 * MINUTE);
    await settled();
    expect(watch.asked()).toBe(4);
  });

  test("hidden, it never asks, and asks on coming into view", async () => {
    const watch = watching({ shown: false });
    await settled();
    expect(watch.asked()).toBe(0);
    watch.advance(60 * MINUTE);
    await settled();
    expect(watch.asked()).toBe(0);
    watch.show();
    await settled();
    expect(watch.asked()).toBe(1);
  });

  test("hidden partway, it stops asking until in view again", async () => {
    const watch = watching();
    await settled();
    watch.advance(5 * MINUTE);
    watch.hide();
    watch.advance(60 * MINUTE);
    await settled();
    expect(watch.asked()).toBe(1);
    watch.show();
    await settled();
    expect(watch.asked()).toBe(2);
    // Its 15 minutes run from that ask.
    watch.advance(15 * MINUTE);
    await settled();
    expect(watch.asked()).toBe(3);
  });

  test("it asks at most once a minute, however often the screen comes into view", async () => {
    const watch = watching();
    await settled();
    watch.advance(20_000);
    watch.hide();
    watch.show();
    await settled();
    expect(watch.asked()).toBe(1);
    // Brought into view within the minute, it still asks 15 minutes on from the last ask.
    watch.advance(15 * MINUTE - 20_000);
    await settled();
    expect(watch.asked()).toBe(2);
    watch.advance(MINUTE);
    watch.hide();
    watch.show();
    await settled();
    expect(watch.asked()).toBe(3);
  });

  test("once a Release is ready it asks no more, as nothing it could find would change the screen", async () => {
    const watch = watching();
    await settled();
    watch.claim();
    watch.advance(60 * MINUTE);
    watch.hide();
    watch.show();
    await settled();
    expect(watch.asked()).toBe(1);
  });

  test("stopped, it asks nothing and says nothing", async () => {
    const watch = watching();
    await settled();
    watch.stop();
    watch.advance(60 * MINUTE);
    watch.hide();
    watch.show();
    watch.claim();
    await settled();
    expect(watch.asked()).toBe(1);
    expect(watch.ready()).toBe(0);
  });

  test("a browser that cannot look for one, as with no network, is asked again later", async () => {
    const time = testClock();
    const browser = testWorker(true);
    let asked = 0;
    const failing: ReleaseWorker = {
      ...browser.worker,
      controller: {},
      getRegistration: async () => ({
        active: {},
        update: () => {
          asked += 1;
          return Promise.reject(new TypeError("Failed to update a ServiceWorker"));
        },
      }),
    };
    const stop = watchRelease({
      worker: failing,
      page: testPage().page,
      clock: time.clock,
      onReady: () => {},
    });
    await settled();
    time.advance(15 * MINUTE);
    await settled();
    expect(asked).toBe(2);
    stop();
  });
});
