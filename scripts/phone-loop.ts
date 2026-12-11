import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { ContextListing } from "@praxis/domain";
import type { ServerWebSocket } from "bun";

/**
 * A build of Praxis served to a real phone, with a heartbeat that says whether its screen drew and
 * whether it froze (docs/phone-pages.md). It builds a commit, or the checkout as it is, runs it
 * behind the stand-in for Access as `bun run dev` does, and puts a proxy in front on a port the
 * phone reaches. The proxy answers the reads given to it with the test's own records, made up for
 * it and never copied from production (docs/phone-pages.md), so the screen draws full, and adds a
 * script to the page that reports every 250 ms how many of the counted elements are drawn. A page
 * that stops reporting while shown has frozen. Each beat also says whether the field with the caret,
 * or the element `--watch` names, is in view above the on-screen keyboard or covered by it.
 *
 *   bun scripts/phone-loop.ts [--commit REV] [--patch FILE] [--replay DIR] [--seed FILE]
 *     [--port 8787] [--count SELECTOR] [--watch SELECTOR] [--scripted] [--store DIR]
 *
 * `--seed` writes made-up records into the loop's own store as it makes its first Context, so a
 * change made on the phone shows: `--replay` answers each read of a list's first page from its
 * file, the reads after a change too, so what the change did never shows.
 *
 * `--scripted` runs the journeys' Worker (apps/worker/test/journey-worker.ts): the Agent on its
 * scripted model, which answers "Say: <words>" with those words, and needs no key. Without it the
 * Agent and Calls need the person's keys in apps/worker/.dev.vars (docs/phone-pages.md).
 *
 * One run serves one build: to bisect, stop it and run it again on the next commit.
 */

/** Where the page fetches the heartbeat from, and sends each beat to. */
export const HEARTBEAT = "/__phone-loop/alive";

/**
 * Where a page posts a line of its own, such as a probe's verdict from a `--patch` that drives
 * the screen itself (docs/phone-pages.md), told among the loop's lines.
 */
export const LOG = "/__phone-loop/log";

/** The longest line a page posts that is told whole. */
export const LOG_LINE_MAX = 500;

/** A page's own line as told: on one line, and cut short past LOG_LINE_MAX. */
export function toldFromPage(text: string): string {
  // What would steer the terminal, such as an escape, is dropped; the cut is by character.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it drops.
  const plain = text.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  const line = [...plain.trim()];
  return line.length > LOG_LINE_MAX ? `${line.slice(0, LOG_LINE_MAX).join("")}…` : line.join("");
}

/** How long a shown page may go without a beat before it counts as frozen. */
export const FROZEN_AFTER_MS = 2000;

/**
 * The heartbeat, a script of the page's own origin so the screen's CSP lets it run. Each load
 * names itself, beats at once and every 250 ms, and says when it is hidden or left, since a phone
 * stops a hidden page's timers and a page closed sends nothing more.
 */
export function heartbeatScript(counted: string, watched: string | null = null): string {
  return `(() => {
  const load = Math.random().toString(36).slice(2, 8);
  const started = Date.now();
  let beat = 0;
  const watched = ${JSON.stringify(watched)};
  // The element watched, or else the field with the caret, and what of the page is shown above
  // the keyboard, both measured against the layout viewport, which iOS does not shrink for its
  // keyboard. iOS scrolls the page under the keyboard and gives the visual viewport's offsetTop
  // from the page's top, not the scrolled layout viewport's, so it is taken as pageTop less scrollY.
  const placed = () => {
    const active = document.activeElement;
    const typing = active && active.matches("input, textarea, select, [contenteditable]") ? active : null;
    const field = watched ? document.querySelector(watched) : typing;
    if (!field) return undefined;
    const box = field.getBoundingClientRect();
    const view = window.visualViewport;
    const shownTop = view ? view.pageTop - window.scrollY : 0;
    // The nearest scroller round it, overflowing or not, so a move is read as its or the page's.
    // The body and the root scroll as the page, which scrollY tells.
    let scroller = field.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (scroller === document.body || scroller === document.documentElement) scroller = null;
    return {
      name: watched ?? (field.getAttribute("aria-label") || field.labels?.[0]?.textContent?.trim() || field.id || field.tagName),
      watched: Boolean(watched),
      focused: field.contains(active),
      box: { top: Math.round(box.top), bottom: Math.round(box.bottom) },
      // With no visual viewport to read, nothing is said of what is shown.
      shown: view ? { top: Math.round(shownTop), bottom: Math.round(shownTop + view.height) } : null,
      layoutHeight: document.documentElement.clientHeight,
      scrolled: { scroller: scroller ? Math.round(scroller.scrollTop) : null, page: Math.round(window.scrollY) },
    };
  };
  const send = (state) => {
    const build = [...document.scripts]
      .map((script) => script.src)
      .find((src) => src.includes("/assets/index-"))
      ?.split("/")
      .pop();
    const rows = document.querySelectorAll(${JSON.stringify(counted)}).length;
    // Each beat names the browser, so a load whose first beat is lost still says it.
    const agent = navigator.userAgent;
    navigator.sendBeacon("${HEARTBEAT}", JSON.stringify({ load, beat, ms: Date.now() - started, rows, build, state, agent, placed: placed() }));
    beat += 1;
  };
  send("shown");
  setInterval(() => send(document.hidden ? "hidden" : "shown"), 250);
  document.addEventListener("visibilitychange", () => send(document.hidden ? "hidden" : "shown"));
  addEventListener("pagehide", () => send("left"));
})();
`;
}

/**
 * The screen's bundle in a built page, named as the heartbeat names a load's: the file name of its
 * `/assets/index-` script. Null for a page with none.
 */
export function servedBundle(html: string): string | null {
  return html.match(/src="[^"]*\/assets\/(index-[^"/]*)"/)?.[1] ?? null;
}

/** The page with the heartbeat added, run before the screen's own script. */
export function withHeartbeat(html: string): string {
  if (!html.includes("</head>")) return html;
  return html.replace("</head>", `<script src="${HEARTBEAT}.js"></script></head>`);
}

/**
 * The answer a read is given in place of the Deployment's, or null to pass it on: a Context's
 * tool given in `replays`, each time it is asked as the screen first asks it, with no input, the
 * reads after a change too. A later page of a list, asked with a cursor, is the local
 * Deployment's own.
 */
export function replayed(
  method: string,
  pathname: string,
  input: string,
  replays: ReadonlyMap<string, string>,
): string | null {
  if (method !== "POST") return null;
  const tool = /^\/api\/contexts\/[^/]+\/tools\/([a-z_]+)$/.exec(pathname)?.[1];
  if (!tool || !replays.has(tool)) return null;
  const asked = input.trim() === "" ? {} : JSON.parse(input);
  return Object.keys(asked).length === 0 ? (replays.get(tool) ?? null) : null;
}

/** One beat, as the heartbeat sends it. */
export interface Beat {
  load: string;
  beat: number;
  ms: number;
  rows: number;
  build: string;
  state: "shown" | "hidden" | "left";
  /** The browser's user agent, told on a load's first line: in Safari, its `Version/` is the iOS's. */
  agent?: string;
  /**
   * Where the field with the caret is, or the element `--watch` names, if there is one, against
   * what is shown above the on-screen keyboard.
   */
  placed?: Placed;
}

/** A span down the layout viewport, in CSS pixels from its top. */
export interface Span {
  top: number;
  bottom: number;
}

/** An element measured against what is shown above the keyboard. */
export interface Placed {
  /** The field's label, or the selector `--watch` names. */
  name: string;
  /** Measured as `--watch` names it, focused or not, rather than as the field with the caret. */
  watched: boolean;
  focused: boolean;
  box: Span;
  /** What is shown, or null on a browser with no visual viewport to read it from. */
  shown: Span | null;
  /** The layout viewport's height, which the keyboard does not shrink on iOS. */
  layoutHeight: number;
  /** How far the element's nearest scroller and the page are scrolled, if the heartbeat read it. */
  scrolled?: Scrolled;
}

/** How far the nearest scroller round an element is scrolled, or null in none, and the page. */
export interface Scrolled {
  scroller: number | null;
  page: number;
}

/** Where an element watched was last told: its box, and how far it was scrolled. */
type Told = { box: Span; scrolled: Scrolled | undefined };

/** How far an element is scrolled, after where it was, as a move's line ends. */
function scrolledTold(now: Scrolled | undefined, was: Scrolled | undefined): string {
  if (!now) return "";
  const at = (value: number, before: number | null | undefined) => {
    if (before === undefined || before === value) return `at ${value}`;
    return before === null ? `at ${value}, was in none` : `at ${value}, was ${before}`;
  };
  const scroller =
    now.scroller === null ? "in no scroller" : `its scroller ${at(now.scroller, was?.scroller)}`;
  return `; ${scroller}; the page ${at(now.page, was?.page)}`;
}

function sameSpan(one: Span, other: Span | null | undefined): boolean {
  return (
    other !== null && other !== undefined && one.top === other.top && one.bottom === other.bottom
  );
}

/** How much less than the layout viewport is shown once an on-screen keyboard is up. */
const KEYBOARD_AT_LEAST_PX = 120;

/**
 * What a beat says of where its element is: none, or whether all of its box is in what is shown.
 * A box under the keyboard, or scrolled above what is shown, is covered.
 */
function placedTold(placed: Beat["placed"], watching: boolean): string {
  if (!placed) return watching ? "nothing watched found" : "no field focused";
  const what = `${placed.watched ? "watch" : "focus"} ${JSON.stringify(placed.name)}${placed.watched && placed.focused ? " (focused)" : ""}`;
  const { box, shown } = placed;
  if (!shown) return `${what} not measured: no visual viewport`;
  const covered = box.top < shown.top || box.bottom > shown.bottom;
  const keyboard = placed.layoutHeight - (shown.bottom - shown.top) >= KEYBOARD_AT_LEAST_PX;
  return `${what} ${covered ? "COVERED" : "in view"}, keyboard ${keyboard ? "up" : "down"}`;
}

/**
 * The heartbeats of every load, told as lines a person or an agent reads: a load's first beat, each
 * change in what it counts, and its verdict once it stops: left, hidden, or frozen while shown.
 */
export class Pulse {
  private loads = new Map<
    string,
    { last: Beat; heardAt: number; told: boolean; placedTold: string; baseline: Told | null }
  >();

  /**
   * Whether the loop watches an element by `--watch`, so a beat with none says it was not found,
   * and the bundle the loop serves, so a load of any other is told as an older build: a tab
   * reopened, or a page the service worker kept, runs the last build against this one's Worker.
   */
  constructor(
    private readonly watching = false,
    private readonly served: string | null = null,
  ) {}

  /** The lines a beat heard at `now` tells. */
  heard(beat: Beat, now: number): string[] {
    const known = this.loads.get(beat.load);
    const told = placedTold(beat.placed, this.watching);
    const { lines, baseline } = known
      ? this.toldSince(known, beat, told)
      : {
          lines: [
            `${this.at(beat)}: started, ${beat.rows} counted${beat.agent ? `, in ${beat.agent}` : ""}${this.older(beat.build) ? `; not the build served, ${this.served}: reload the page` : ""}`,
          ],
          baseline: null,
        };
    this.loads.set(beat.load, {
      last: beat,
      heardAt: now,
      told: false,
      placedTold: told,
      baseline,
    });
    return lines;
  }

  private at(beat: Beat) {
    return `${this.named(beat.load, beat.build)} beat ${beat.beat} at ${beat.ms}ms`;
  }

  /** A load and its bundle, marked on each of its lines when it is not the one served. */
  private named(load: string, build: string) {
    return `load ${load} ${build}${this.older(build) ? " (older build)" : ""}`;
  }

  /** Whether a load's bundle is not the one served. A bundle not named tells nothing. */
  private older(build: string) {
    return this.served !== null && Boolean(build) && build !== this.served;
  }

  /**
   * What a beat tells after the one before it, and where a later move is told from: the last
   * place told, or null while none has been.
   */
  private toldSince(
    known: { last: Beat; placedTold: string; baseline: Told | null },
    beat: Beat,
    told: string,
  ): { lines: string[]; baseline: Told | null } {
    const at = this.at(beat);
    if (beat.state === "left") {
      return { lines: [`${at}: left, ${beat.rows} counted`], baseline: known.baseline };
    }
    const lines: string[] = [];
    if (known.last.rows !== beat.rows) lines.push(`${at}: ${beat.rows} counted`);
    const box = beat.placed?.box ?? null;
    const scrolled = beat.placed?.scrolled;
    // A field's verdict is told as it changes, with the measures it was made from.
    if (known.placedTold !== told) {
      const shown = beat.placed?.shown;
      const measured = box !== null && shown !== null && shown !== undefined;
      const measures = measured
        ? `: its box ${box.top}–${box.bottom}, shown ${shown.top}–${shown.bottom}${scrolledTold(scrolled, undefined)}`
        : "";
      lines.push(`${at}: ${told}${measures}`);
      return { lines, baseline: measured ? { box, scrolled } : null };
    }
    // An element watched is told again where it settles, held still for a beat, once it has moved
    // under the same verdict, so that whether a change moved it is read from the loop: a row that
    // should stand still as a line shows, say. A focused field is not, as the keyboard moves it.
    const settled = box !== null && sameSpan(box, known.last.placed?.box);
    if (!beat.placed?.watched || !settled || sameSpan(box, known.baseline?.box)) {
      return { lines, baseline: known.baseline };
    }
    const name = JSON.stringify(beat.placed.name);
    const was = known.baseline;
    lines.push(
      was
        ? `${at}: watch ${name} moved: its box ${box.top}–${box.bottom}, was ${was.box.top}–${was.box.bottom}${scrolledTold(scrolled, was.scrolled)}`
        : `${at}: watch ${name} stands: its box ${box.top}–${box.bottom}${scrolledTold(scrolled, undefined)}`,
    );
    return { lines, baseline: { box, scrolled } };
  }

  /**
   * The verdicts due at `now`: each load shown and silent past FROZEN_AFTER_MS, once. A page
   * closed without its `pagehide` beat reaching here falls silent too, so the verdict says both;
   * a freeze shows as silence soon after the page drew, while the person still looks at it.
   */
  verdicts(now: number): string[] {
    const due: string[] = [];
    for (const [load, heard] of this.loads) {
      const { last } = heard;
      if (heard.told || last.state !== "shown" || now - heard.heardAt < FROZEN_AFTER_MS) continue;
      heard.told = true;
      due.push(
        `${this.named(load, last.build)} FROZEN, or closed unsaid: silent after beat ${last.beat} at ${last.ms}ms, ${last.rows} counted`,
      );
    }
    return due;
  }
}

/** What a run serves, and where. */
interface Options {
  /** The commit to build, or null for the checkout as it is. */
  commit: string | null;
  patch: string | null;
  replays: Map<string, string>;
  /** Where the phone reaches the proxy, on loopback. */
  port: number;
  /** Where the stand-in for Access listens; the Worker takes the next port up. */
  workerPort: number;
  counted: string;
  /** The element whose place above the keyboard is told, focused or not; else the focused field. */
  watched: string | null;
  /** The local Deployment's storage, kept from run to run so each build reads the same. */
  store: string;
  /** The seed's calls and the file they came from, or null for none. */
  seed: { file: string; calls: SeedCall[] } | null;
  /** The journeys' Worker, its Agent on a scripted model. */
  scripted: boolean;
}

const repo = resolve(import.meta.dir, "..");

function run(command: string, args: string[], cwd: string) {
  const done = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} failed in ${cwd}`);
}

/**
 * The full id of the commit `rev` names in the checkout at `repo`. Named there, before the loop's
 * own worktree checks it out, since `HEAD` or a branch read in that worktree is its own: read
 * there, `--commit HEAD` once built the worktree's last commit, a week old, not the branch tested.
 */
export function commitIn(rev: string, repo: string): string {
  const named = spawnSync(
    "git",
    ["rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`],
    { cwd: repo, encoding: "utf8" },
  );
  if (named.status !== 0) throw new Error(`--commit ${rev} names no commit in ${repo}`);
  return named.stdout.trim();
}

/** The checkout to build: the repo as it is, or a worktree of its own at the commit, patched. */
function checkoutFor(options: Options): string {
  if (!options.commit) return repo;
  const at = join(tmpdir(), `praxis-phone-loop-${basename(repo)}`);
  // A worktree whose folder, or only its .git, went with the temporary folder's clearing is
  // still registered, and git would refuse to add it again; a folder left with no .git is taken
  // away whole, as it is the loop's own.
  if (existsSync(at) && !existsSync(join(at, ".git"))) rmSync(at, { recursive: true, force: true });
  run("git", ["worktree", "prune"], repo);
  if (!existsSync(at)) run("git", ["worktree", "add", "--detach", at, options.commit], repo);
  checkOut(at, options.commit, options.patch);
  run("bun", ["install"], at);
  return at;
}

/** Check out the loop's own worktree at `at` at `commit`, with `patch` applied if given. */
export function checkOut(at: string, commit: string, patch: string | null) {
  // What an earlier run patched is put back first, so each build is its commit and its patch only:
  // its changes to tracked files, and the files it added too, which no reset or checkout takes
  // away and the next apply would refuse to add again. Ignored files, the install and the build,
  // stay.
  run("git", ["reset", "--quiet", "--hard"], at);
  run("git", ["clean", "--quiet", "--force", "-d"], at);
  run("git", ["checkout", "--quiet", "--detach", commit], at);
  if (patch) run("git", ["apply", resolve(patch)], at);
}

/** Wait until something answers at `url`, as a Worker just started does once it is up. */
export async function answered(url: string, within: number) {
  const until = Date.now() + within;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(500);
  }
  throw new Error(`${url} did not answer within ${within / 1000}s`);
}

/** One call of a seed: a Context's tool and its input. */
export interface SeedCall {
  tool: string;
  input: Record<string, unknown>;
}

/** Whether a value is one call of a seed: a tool's name, and an object for its input. */
export function isSeedCall(call: unknown): call is SeedCall {
  return (
    typeof call === "object" &&
    call !== null &&
    typeof (call as SeedCall).tool === "string" &&
    /^[a-z_]+$/.test((call as SeedCall).tool) &&
    typeof (call as SeedCall).input === "object" &&
    (call as SeedCall).input !== null &&
    !Array.isArray((call as SeedCall).input)
  );
}

/** The calls a seed file holds, or an error saying what one holds. */
export function seedCalls(text: string): SeedCall[] {
  let calls: unknown;
  try {
    calls = JSON.parse(text);
  } catch {
    calls = null;
  }
  if (!Array.isArray(calls) || !calls.every(isSeedCall)) {
    throw new Error('a seed is a JSON list of { "tool": a Context\'s tool, "input": its input }');
  }
  return calls;
}

/** POST a tool call to the local Deployment, and its answer's value, throwing if it is refused. */
export async function ask(url: string, input: unknown) {
  const answered = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const text = await answered.text();
  let answer: { ok: boolean; value: unknown };
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Error(`${url} answered ${answered.status}, not JSON: ${text.slice(0, 200)}`);
  }
  if (!answer.ok) throw new Error(`${url} refused: ${text}`);
  return answer.value;
}

/** One of the local Deployment's own tools, at the Worker's origin. */
function deploymentTool(origin: string, tool: string) {
  return `${origin}/api/deployment/tools/${tool}`;
}

/** The local Deployment's first Context, made if it has none, so the screen opens on one. */
async function ensureContext(origin: string): Promise<Seedable> {
  const { items } = (await ask(deploymentTool(origin, "list_contexts"), {})) as {
    items: ContextListing[];
  };
  const first = items[0];
  if (first) return { id: first.id, made: false };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { record } = (await ask(deploymentTool(origin, "create_context"), {
    name: "Phone loop",
    time_zone: zone,
    accent: "blue",
  })) as { record: ContextListing };
  return { id: record.id, made: true };
}

/** The Context a seed is written into: its id, and whether this run made it. */
export interface Seedable {
  id: string;
  made: boolean;
}

/**
 * Write a seed's made-up records into the Context the store has just made, one call after
 * another through `call`. A store that held a Context already holds what an earlier run wrote,
 * and is refused: seeded again, the same records would be there twice.
 */
export async function seed(
  context: Seedable,
  calls: SeedCall[],
  call: (tool: string, input: SeedCall["input"]) => Promise<unknown>,
) {
  if (!context.made) {
    throw new Error(
      "not seeded: the store holds a Context already, with what an earlier run wrote; give a new --store",
    );
  }
  for (const { tool, input } of calls) await call(tool, input);
}

/** A live channel passed on: the browser's socket, and one to the Worker behind the proxy. */
export type Piped = {
  upstream: WebSocket;
  waiting: string[];
  browser: ServerWebSocket<Piped> | null;
};

/** What a proxy's server does with a live channel's socket: passes each way what is sent. */
export const passedOn: Bun.WebSocketHandler<Piped> = {
  open(browser) {
    browser.data.browser = browser;
    for (const message of browser.data.waiting.splice(0)) browser.send(message);
  },
  message(browser, message) {
    browser.data.upstream.send(message);
  },
  close(browser) {
    browser.data.upstream.close();
  },
};

const BunWebSocket = WebSocket as unknown as new (
  url: string,
  options: Bun.WebSocketOptions,
) => WebSocket;

/** The proxy the phone reaches: replays, the heartbeat, and the rest passed to the stand-in. */
function serveProxy(options: Options, served: string) {
  const upstreamHost = `localhost:${options.workerPort}`;
  const pulse = new Pulse(options.watched !== null, served);
  const tell = (lines: string[]) => {
    for (const line of lines) console.log(`[phone] ${line}`);
  };
  setInterval(() => tell(pulse.verdicts(Date.now())), 500);

  Bun.serve<Piped>({
    hostname: "127.0.0.1",
    port: options.port,
    websocket: passedOn,
    async fetch(request, server) {
      const url = new URL(request.url);
      if (url.pathname === `${HEARTBEAT}.js`) {
        return new Response(heartbeatScript(options.counted, options.watched), {
          headers: { "content-type": "text/javascript", "cache-control": "no-store" },
        });
      }
      if (url.pathname === HEARTBEAT) {
        tell(pulse.heard(JSON.parse(await request.text()) as Beat, Date.now()));
        return new Response(null, { status: 204 });
      }
      if (url.pathname === LOG && request.method === "POST") {
        tell([`said: ${toldFromPage(await request.text())}`]);
        return new Response(null, { status: 204 });
      }
      const input = request.method === "POST" ? await request.text() : "";
      const replay = replayed(request.method, url.pathname, input, options.replays);
      if (replay !== null) {
        return new Response(replay, { headers: { "content-type": "application/json" } });
      }
      const body = request.method === "POST" ? input : null;
      return passedOnTo(upstreamHost, { request, url, server, body }, withHeartbeat);
    },
  });
}

/**
 * A request passed on to the stand-in at `upstreamHost` as the browser made it, its body as read
 * already, the live channel too, and a page answered with `added` to it. A page is never answered
 * 304 from the browser's cache, which would come without what is added.
 */
export async function passedOnTo(
  upstreamHost: string,
  asked: {
    request: Request;
    url: URL;
    server: Bun.Server<Piped>;
    body: string | ArrayBuffer | null;
  },
  added: (page: string) => string,
): Promise<Response | undefined> {
  const { request, url, server, body } = asked;
  // The stand-in answers its own host names only.
  const headers = new Headers(request.headers);
  headers.set("host", upstreamHost);
  if (request.headers.get("upgrade") === "websocket") {
    return pipeLive(request, url, upstreamHost, server);
  }
  if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/assets/")) {
    headers.delete("if-none-match");
    headers.delete("if-modified-since");
  }
  const answer = await fetch(`http://${upstreamHost}${url.pathname}${url.search}`, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
  });
  // fetch has decoded the body, so its encoding and length no longer hold.
  const back = new Headers(answer.headers);
  back.delete("content-encoding");
  back.delete("content-length");
  if (back.get("content-type")?.includes("text/html")) {
    return new Response(added(await answer.text()), { status: answer.status, headers: back });
  }
  return new Response(answer.body, { status: answer.status, headers: back });
}

/**
 * The live channel passed on to the stand-in at `upstreamHost`, with the browser's cookies, which
 * carry its sign-in.
 */
export async function pipeLive(
  request: Request,
  url: URL,
  upstreamHost: string,
  server: Bun.Server<Piped>,
) {
  const upstream = new BunWebSocket(`ws://${upstreamHost}${url.pathname}${url.search}`, {
    headers: { cookie: request.headers.get("cookie") ?? "" },
  });
  const piped: Piped = { upstream, waiting: [], browser: null };
  upstream.addEventListener("message", (event) => {
    if (piped.browser) piped.browser.send(String(event.data));
    else piped.waiting.push(String(event.data));
  });
  upstream.addEventListener("close", () => piped.browser?.close());
  const opened = await new Promise<boolean>((done) => {
    upstream.addEventListener("open", () => done(true), { once: true });
    upstream.addEventListener("error", () => done(false), { once: true });
  });
  if (!opened) return new Response("The Worker opened no live channel.", { status: 502 });
  if (server.upgrade(request, { data: piped })) return undefined;
  upstream.close();
  return new Response("Not a WebSocket.", { status: 400 });
}

/** Each `<tool>.json` in the folder, as that tool's answer. */
function replaysIn(folder: string | undefined): Map<string, string> {
  if (!folder) return new Map();
  return new Map(
    readdirSync(folder)
      .filter((file) => file.endsWith(".json"))
      .map((file) => [file.slice(0, -".json".length), readFileSync(join(folder, file), "utf8")]),
  );
}

/**
 * A run's options, from its arguments, run from the checkout at `at`. A `--commit` is named there
 * by `commitIn`, before anything is built.
 */
export function optionsFrom(args: string[], at: string = repo): Options {
  const { values } = parseArgs({
    args,
    options: {
      commit: { type: "string" },
      patch: { type: "string" },
      replay: { type: "string" },
      seed: { type: "string" },
      port: { type: "string", default: "8787" },
      "worker-port": { type: "string", default: "8830" },
      count: { type: "string", default: ".attention-list li" },
      watch: { type: "string" },
      scripted: { type: "boolean", default: false },
      store: { type: "string", default: join(at, ".wrangler/phone-loop") },
    },
  });
  if (values.patch && !values.commit) throw new Error("--patch is applied to a --commit");
  return {
    commit: values.commit ? commitIn(values.commit, at) : null,
    patch: values.patch ?? null,
    replays: replaysIn(values.replay),
    port: Number(values.port),
    workerPort: Number(values["worker-port"]),
    counted: values.count,
    watched: values.watch ?? null,
    store: resolve(values.store),
    // Read before the build, so a seed that is no seed stops the run before it starts.
    seed: values.seed
      ? { file: values.seed, calls: seedCalls(readFileSync(values.seed, "utf8")) }
      : null,
    scripted: values.scripted,
  };
}

if (import.meta.main) {
  const options = optionsFrom(process.argv.slice(2));
  const checkout = checkoutFor(options);
  run("bun", ["run", "build"], join(checkout, "apps/pwa"));
  // A build whose page names no bundle is a failure, never a build no load can be older than.
  const page = join(checkout, "apps/pwa/dist/index.html");
  const served = servedBundle(readFileSync(page, "utf8"));
  if (served === null) throw new Error(`${page} names no /assets/index- script to serve`);
  mkdirSync(options.store, { recursive: true });
  const worker: ChildProcess = spawn(
    "bun",
    [
      "scripts/access-stand-in.ts",
      "--port",
      String(options.workerPort),
      "--persist-to",
      options.store,
      ...(options.scripted ? ["test/journey-worker.ts"] : []),
    ],
    { cwd: join(checkout, "apps/worker"), stdio: ["ignore", "ignore", "inherit"] },
  );
  const stop = () => {
    worker.kill();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const origin = `http://localhost:${options.workerPort}`;
  await answered(`${origin}/`, 120_000);
  const context = await ensureContext(origin);
  if (options.seed) {
    const { file, calls } = options.seed;
    try {
      await seed(context, calls, (tool, input) =>
        ask(`${origin}/api/contexts/${context.id}/tools/${tool}`, input),
      );
    } catch (error) {
      console.error(`[phone] ${(error as Error).message}`);
      worker.kill();
      process.exit(1);
    }
    console.log(`[phone] seeded ${calls.length} calls from ${file}`);
  }
  serveProxy(options, served);
  const built = spawnSync("git", ["log", "--oneline", "-1"], { cwd: checkout }).stdout.toString();
  const what = options.commit ? built.trim() : `the checkout as it is, on ${built.trim()}`;
  console.log(`[phone] serving ${what}${options.patch ? ", patched" : ""}, bundle ${served}`);
  console.log(
    `[phone] on 127.0.0.1:${options.port}, replaying ${[...options.replays.keys()].join(", ") || "nothing"}; counting ${options.counted}`,
  );
}
