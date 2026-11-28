import { expect, test } from "bun:test";
import {
  type Beat,
  FROZEN_AFTER_MS,
  HEARTBEAT,
  type Placed,
  Pulse,
  replayed,
  withHeartbeat,
} from "./phone-loop";

test("the heartbeat is added to the page's head, and runs before the screen's own script", () => {
  // The screen's script is a module, run once the page is parsed, so the plain one added runs first.
  const page =
    '<html><head><script type="module" src="/assets/index-a.js"></script></head><body></body></html>';
  expect(withHeartbeat(page)).toBe(
    `<html><head><script type="module" src="/assets/index-a.js"></script><script src="${HEARTBEAT}.js"></script></head><body></body></html>`,
  );
  // What is no page is passed on as it came.
  expect(withHeartbeat("{}")).toBe("{}");
});

test("a Context's tool given a replay answers its first read, and nothing else is replayed", () => {
  const replays = new Map([["view_attention", '{"ok":true}']]);
  const tool = "/api/contexts/abc123/tools/view_attention";
  expect(replayed("POST", tool, "{}", replays)).toBe('{"ok":true}');
  expect(replayed("POST", tool, "", replays)).toBe('{"ok":true}');
  // A later page, the same tool from the Deployment, another tool, or a GET: the Deployment's own.
  expect(replayed("POST", tool, '{"cursor":"x"}', replays)).toBeNull();
  expect(replayed("POST", "/api/deployment/tools/view_attention", "{}", replays)).toBeNull();
  expect(replayed("POST", "/api/contexts/abc123/tools/list_entries", "{}", replays)).toBeNull();
  expect(replayed("GET", tool, "", replays)).toBeNull();
});

const beat = (over: Partial<Beat>): Beat => ({
  load: "l1",
  beat: 0,
  ms: 0,
  rows: 0,
  build: "index-a.js",
  state: "shown",
  ...over,
});

test("a load that drew its rows and goes on beating is told once, and never frozen", () => {
  const pulse = new Pulse();
  expect(pulse.heard(beat({}), 0)).toEqual([
    "load l1 index-a.js beat 0 at 0ms: started, 0 counted",
  ]);
  expect(pulse.heard(beat({ beat: 1, ms: 250, rows: 23 }), 250)).toEqual([
    "load l1 index-a.js beat 1 at 250ms: 23 counted",
  ]);
  expect(pulse.heard(beat({ beat: 2, ms: 500, rows: 23 }), 500)).toEqual([]);
  expect(pulse.verdicts(500 + FROZEN_AFTER_MS - 1)).toEqual([]);
});

test("a load shown that stops beating is frozen, told once; one hidden or left is not", () => {
  const pulse = new Pulse();
  pulse.heard(beat({ load: "frozen" }), 0);
  pulse.heard(beat({ load: "hidden" }), 0);
  pulse.heard(beat({ load: "hidden", beat: 1, ms: 250, state: "hidden" }), 250);
  pulse.heard(beat({ load: "left" }), 0);
  expect(pulse.heard(beat({ load: "left", beat: 1, ms: 250, state: "left" }), 250)).toEqual([
    "load left index-a.js beat 1 at 250ms: left, 0 counted",
  ]);
  expect(pulse.verdicts(FROZEN_AFTER_MS + 250)).toEqual([
    "load frozen index-a.js FROZEN, or closed unsaid: silent after beat 0 at 0ms, 0 counted",
  ]);
  expect(pulse.verdicts(FROZEN_AFTER_MS * 2)).toEqual([]);
});

/** A field as the heartbeat places it: its box, and what is shown above the keyboard. */
const placed = (over: Partial<Placed> & { shownBottom?: number }): Placed => {
  const { shownBottom = 800, ...rest } = over;
  return {
    name: "New Task for this Entry",
    watched: false,
    focused: true,
    box: { top: 500, bottom: 544 },
    shown: { top: 0, bottom: shownBottom },
    layoutHeight: 800,
    ...rest,
  };
};

test("the focused field is told as in view, then as covered once the keyboard hides it", () => {
  const pulse = new Pulse();
  pulse.heard(beat({}), 0);
  expect(pulse.heard(beat({ beat: 1, ms: 250, placed: placed({}) }), 250)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: focus "New Task for this Entry" in view, keyboard down: its box 500–544, shown 0–800',
  ]);
  // The keyboard comes up over the field: what is shown ends above it.
  expect(
    pulse.heard(beat({ beat: 2, ms: 500, placed: placed({ shownBottom: 420 }) }), 500),
  ).toEqual([
    'load l1 index-a.js beat 2 at 500ms: focus "New Task for this Entry" COVERED, keyboard up: its box 500–544, shown 0–420',
  ]);
  // Told again only when the verdict changes, not as the numbers move under the same one.
  expect(
    pulse.heard(beat({ beat: 3, ms: 750, placed: placed({ shownBottom: 330 }) }), 750),
  ).toEqual([]);
  expect(pulse.heard(beat({ beat: 4, ms: 1000 }), 1000)).toEqual([
    "load l1 index-a.js beat 4 at 1000ms: no field focused",
  ]);
});

test("a field scrolled above what is shown is covered too, and one inside it in view", () => {
  const pulse = new Pulse();
  pulse.heard(beat({}), 0);
  const shown = { top: 100, bottom: 520 };
  expect(
    pulse.heard(
      beat({ beat: 1, ms: 250, placed: placed({ box: { top: 20, bottom: 64 }, shown }) }),
      250,
    ),
  ).toEqual([
    'load l1 index-a.js beat 1 at 250ms: focus "New Task for this Entry" COVERED, keyboard up: its box 20–64, shown 100–520',
  ]);
  expect(
    pulse.heard(
      beat({ beat: 2, ms: 500, placed: placed({ box: { top: 400, bottom: 444 }, shown }) }),
      500,
    ),
  ).toEqual([
    'load l1 index-a.js beat 2 at 500ms: focus "New Task for this Entry" in view, keyboard up: its box 400–444, shown 100–520',
  ]);
});

test("an element watched is told by its selector, focused or not, and said not found when gone", () => {
  const pulse = new Pulse(true);
  pulse.heard(beat({}), 0);
  const watched = { name: ".entry-page-add", watched: true, focused: false, shownBottom: 384 };
  expect(pulse.heard(beat({ beat: 1, ms: 250, placed: placed(watched) }), 250)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: watch ".entry-page-add" COVERED, keyboard up: its box 500–544, shown 0–384',
  ]);
  expect(
    pulse.heard(
      beat({
        beat: 2,
        ms: 500,
        placed: placed({ ...watched, focused: true, box: { top: 282, bottom: 338 } }),
      }),
      500,
    ),
  ).toEqual([
    'load l1 index-a.js beat 2 at 500ms: watch ".entry-page-add" (focused) in view, keyboard up: its box 282–338, shown 0–384',
  ]);
  expect(pulse.heard(beat({ beat: 3, ms: 750 }), 750)).toEqual([
    "load l1 index-a.js beat 3 at 750ms: nothing watched found",
  ]);
});

test("with no visual viewport to read, a field is said not measured rather than in view", () => {
  const pulse = new Pulse();
  pulse.heard(beat({}), 0);
  expect(pulse.heard(beat({ beat: 1, ms: 250, placed: placed({ shown: null }) }), 250)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: focus "New Task for this Entry" not measured: no visual viewport',
  ]);
});
