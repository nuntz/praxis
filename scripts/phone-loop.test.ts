import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
  type Beat,
  checkOut,
  commitIn,
  FROZEN_AFTER_MS,
  HEARTBEAT,
  LOG_LINE_MAX,
  optionsFrom,
  type Placed,
  Pulse,
  replayed,
  seed,
  seedCalls,
  servedBundle,
  toldFromPage,
  withHeartbeat,
} from "./phone-loop";

test("a --commit is named in the checkout the loop is run from, so HEAD is the checkout's own, not the loop's worktree's", () => {
  const repo = resolve(import.meta.dir, "..");
  const git = (...args: string[]) =>
    spawnSync("git", args, { cwd: repo, encoding: "utf8" }).stdout.trim();
  const head = git("rev-parse", "HEAD");
  expect(optionsFrom(["--commit", "HEAD"], repo).commit).toBe(head);
  expect(optionsFrom([], repo).commit).toBeNull();
  expect(commitIn(git("rev-parse", "--short", "HEAD"), repo)).toBe(head);
  expect(() => commitIn("no-such-commit", repo)).toThrow("no-such-commit");
  // A rev that starts with a dash names no commit, and is refused by its name.
  expect(() => commitIn("--all", repo)).toThrow("--all");
});

test("a patch that adds a file applies on one commit, then on the next, and the ignored files stay", () => {
  const at = mkdtempSync(join(tmpdir(), "phone-loop-checkout-"));
  try {
    const git = (...args: string[]) => {
      const done = spawnSync(
        "git",
        ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
        { cwd: at, encoding: "utf8" },
      );
      if (done.status !== 0) throw new Error(done.stderr);
      return done.stdout.trim();
    };
    git("init", "--quiet");
    writeFileSync(join(at, ".gitignore"), "node_modules\n");
    writeFileSync(join(at, "screen.ts"), "first\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "first");
    const first = git("rev-parse", "HEAD");
    writeFileSync(join(at, "screen.ts"), "second\n");
    git("commit", "--quiet", "-am", "second");
    const second = git("rev-parse", "HEAD");
    mkdirSync(join(at, "node_modules"));
    writeFileSync(join(at, "node_modules/installed.js"), "kept\n");
    const patch = join(at, "..", `${basename(at)}.patch`);
    writeFileSync(
      patch,
      [
        "diff --git a/probe.ts b/probe.ts",
        "new file mode 100644",
        "--- /dev/null",
        "+++ b/probe.ts",
        "@@ -0,0 +1 @@",
        "+probe",
        "",
      ].join("\n"),
    );
    try {
      checkOut(at, first, patch);
      checkOut(at, second, patch);
    } finally {
      rmSync(patch);
    }
    expect(readFileSync(join(at, "screen.ts"), "utf8")).toBe("second\n");
    expect(readFileSync(join(at, "probe.ts"), "utf8")).toBe("probe\n");
    expect(existsSync(join(at, "node_modules/installed.js"))).toBe(true);
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
});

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

test("a Context's tool given a replay answers each read of its first page, and nothing else is replayed", () => {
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

test("a seed is a list of a Context's tool calls, and anything else is refused, saying what it needs", () => {
  const calls = [
    { tool: "record_entry", input: { words: "Errands", tasks: [{ title: "Errand 01" }] } },
    { tool: "create_project", input: { name: "Kitchen" } },
  ];
  expect(seedCalls(JSON.stringify(calls))).toEqual(calls);
  for (const wrong of [
    "{}",
    '[{"tool":"record_entry"}]',
    '[{"tool":"x y","input":{}}]',
    "[1]",
    "not JSON",
  ]) {
    expect(() => seedCalls(wrong)).toThrow(
      'a seed is a JSON list of { "tool": a Context\'s tool, "input": its input }',
    );
  }
});

test("a seed is written, call by call in its order, only into a Context the run has just made", async () => {
  const calls = [
    { tool: "record_entry", input: { words: "Errands" } },
    { tool: "create_project", input: { name: "Kitchen" } },
  ];
  const made: string[] = [];
  const call = async (tool: string) => {
    made.push(tool);
  };
  await seed({ id: "c1", made: true }, calls, call);
  expect(made).toEqual(["record_entry", "create_project"]);
  // A store holding a Context holds an earlier run's records: seeded again, they would be twice.
  made.length = 0;
  await expect(seed({ id: "c1", made: false }, calls, call)).rejects.toThrow(
    "not seeded: the store holds a Context already",
  );
  expect(made).toEqual([]);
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

test("a load of another bundle than the one served is told as an older build, to be reloaded, on each of its lines", () => {
  const pulse = new Pulse(false, "index-new.js");
  expect(pulse.heard(beat({ build: "index-new.js" }), 0)).toEqual([
    "load l1 index-new.js beat 0 at 0ms: started, 0 counted",
  ]);
  // A tab reopened, or a page the service worker kept, runs the last build against this one's Worker.
  expect(pulse.heard(beat({ load: "l2", build: "index-old.js" }), 0)).toEqual([
    "load l2 index-old.js (older build) beat 0 at 0ms: started, 0 counted; not the build served, index-new.js: reload the page",
  ]);
  expect(
    pulse.heard(beat({ load: "l2", build: "index-old.js", beat: 1, ms: 250, rows: 3 }), 250),
  ).toEqual(["load l2 index-old.js (older build) beat 1 at 250ms: 3 counted"]);
  expect(pulse.verdicts(250 + FROZEN_AFTER_MS)).toEqual([
    "load l1 index-new.js FROZEN, or closed unsaid: silent after beat 0 at 0ms, 0 counted",
    "load l2 index-old.js (older build) FROZEN, or closed unsaid: silent after beat 1 at 250ms, 3 counted",
  ]);
});

test("the bundle served is read from the built page, named as a load names its own", () => {
  expect(
    servedBundle(
      '<head><script type="module" crossorigin src="/assets/index-BR-QiK_k.js"></script><link rel="modulepreload" href="/assets/vendor-x.js"></head>',
    ),
  ).toBe("index-BR-QiK_k.js");
  // The stylesheet the build links shares the bundle's prefix, and is no bundle, before it or not.
  expect(
    servedBundle(
      '<head><link rel="stylesheet" crossorigin href="/assets/index-DBbtVzRb.css"><script type="module" crossorigin src="/assets/index-BR-QiK_k.js"></script></head>',
    ),
  ).toBe("index-BR-QiK_k.js");
  expect(
    servedBundle('<head><link rel="stylesheet" href="/assets/index-DBbtVzRb.css"></head>'),
  ).toBeNull();
  expect(servedBundle("<head></head>")).toBeNull();
});

test("a load's first beat says the browser it runs in, from which a run's record takes the iOS version", () => {
  const agent =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1";
  expect(new Pulse().heard(beat({ agent }), 0)).toEqual([
    `load l1 index-a.js beat 0 at 0ms: started, 0 counted, in ${agent}`,
  ]);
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

test("an element watched is told again where it settles once it moves, its verdict the same", () => {
  const pulse = new Pulse(true);
  pulse.heard(beat({}), 0);
  const watched = { name: ".attention-list li:last-child", watched: true, focused: false };
  const at = (n: number, top: number) =>
    pulse.heard(
      beat({
        beat: n,
        ms: n * 250,
        placed: placed({ ...watched, box: { top, bottom: top + 48 } }),
      }),
      n * 250,
    );
  expect(at(1, 575)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: watch ".attention-list li:last-child" in view, keyboard down: its box 575–623, shown 0–800',
  ]);
  expect(at(2, 575)).toEqual([]);
  // Moved 12px and still in view: told once it holds still for a beat, not on each beat it moves.
  expect(at(3, 581)).toEqual([]);
  expect(at(4, 587)).toEqual([]);
  expect(at(5, 587)).toEqual([
    'load l1 index-a.js beat 5 at 1250ms: watch ".attention-list li:last-child" moved: its box 587–635, was 575–623',
  ]);
  expect(at(6, 587)).toEqual([]);
});

test("an element watched says where its scroller and the page are scrolled, so a move is read as the list's or the page's", () => {
  const pulse = new Pulse(true);
  pulse.heard(beat({}), 0);
  const watched = { name: ".attention-section", watched: true, focused: false };
  const at = (n: number, top: number, scroller: number | null, page: number) =>
    pulse.heard(
      beat({
        beat: n,
        ms: n * 250,
        placed: placed({
          ...watched,
          box: { top, bottom: top + 70 },
          scrolled: { scroller, page },
        }),
      }),
      n * 250,
    );
  expect(at(1, 117, 49, 0)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: watch ".attention-section" in view, keyboard down: its box 117–187, shown 0–800; its scroller at 49; the page at 0',
  ]);
  // The list scrolled to its top: the box moves with the scroller, the page stays.
  expect(at(2, 166, 0, 0)).toEqual([]);
  expect(at(3, 166, 0, 0)).toEqual([
    'load l1 index-a.js beat 3 at 750ms: watch ".attention-section" moved: its box 166–236, was 117–187; its scroller at 0, was 49; the page at 0',
  ]);
  // The page itself scrolled, and the element in no scroller of its own.
  expect(at(4, 146, null, 20)).toEqual([]);
  expect(at(5, 146, null, 20)).toEqual([
    'load l1 index-a.js beat 5 at 1250ms: watch ".attention-section" moved: its box 146–216, was 166–236; in no scroller; the page at 20, was 0',
  ]);
  // Put into a scroller again: that it had none is said, as the move may come from it.
  expect(at(6, 126, 0, 20)).toEqual([]);
  expect(at(7, 126, 0, 20)).toEqual([
    'load l1 index-a.js beat 7 at 1750ms: watch ".attention-section" moved: its box 126–196, was 146–216; its scroller at 0, was in none; the page at 20',
  ]);
});

test("a page's own line, posted to the loop's log, is told on one line and cut short", () => {
  expect(toldFromPage("RED: due 117 -> 166\n  scrollTop=0")).toBe(
    "RED: due 117 -> 166 scrollTop=0",
  );
  const long = "x".repeat(LOG_LINE_MAX + 10);
  expect(toldFromPage(long)).toBe(`${"x".repeat(LOG_LINE_MAX)}…`);
  // What would steer the terminal is dropped, and the cut never halves a character.
  expect(toldFromPage("GREEN\u001b[2J done\u0007")).toBe("GREEN[2J done");
  const emoji = `${"x".repeat(LOG_LINE_MAX - 1)}🟢🟢`;
  expect(toldFromPage(emoji)).toBe(`${"x".repeat(LOG_LINE_MAX - 1)}🟢…`);
});

test("an element watched whose box was never told says where it stands, never what it was", () => {
  const pulse = new Pulse(true);
  pulse.heard(beat({}), 0);
  const unmeasured = placed({ name: ".row", watched: true, focused: false, shown: null });
  expect(pulse.heard(beat({ beat: 1, ms: 250, placed: unmeasured }), 250)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: watch ".row" not measured: no visual viewport',
  ]);
  expect(pulse.heard(beat({ beat: 2, ms: 500, placed: unmeasured }), 500)).toEqual([
    'load l1 index-a.js beat 2 at 500ms: watch ".row" stands: its box 500–544',
  ]);
  expect(pulse.heard(beat({ beat: 3, ms: 750, placed: unmeasured }), 750)).toEqual([]);
});

test("a focused field moving under the same verdict is not told again, as the keyboard moves it", () => {
  const pulse = new Pulse();
  pulse.heard(beat({}), 0);
  pulse.heard(beat({ beat: 1, ms: 250, placed: placed({}) }), 250);
  const moved = placed({ box: { top: 300, bottom: 344 } });
  expect(pulse.heard(beat({ beat: 2, ms: 500, placed: moved }), 500)).toEqual([]);
  expect(pulse.heard(beat({ beat: 3, ms: 750, placed: moved }), 750)).toEqual([]);
});

test("with no visual viewport to read, a field is said not measured rather than in view", () => {
  const pulse = new Pulse();
  pulse.heard(beat({}), 0);
  expect(pulse.heard(beat({ beat: 1, ms: 250, placed: placed({ shown: null }) }), 250)).toEqual([
    'load l1 index-a.js beat 1 at 250ms: focus "New Task for this Entry" not measured: no visual viewport',
  ]);
});
