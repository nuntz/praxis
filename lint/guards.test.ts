import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { conversationTools, tools } from "@praxis/domain";

// The guards that hold rules of the spec are Biome config. These tests lint known-bad files laid
// out at the paths those rules cover, with the repo's own biome.json, so a config change that
// turns a guard off (a migration, a path that no longer matches) goes red here.

const repo = join(import.meta.dir, "..");

const fixtures: Record<string, string> = {
  // The domain package imports nothing from Cloudflare or Bun.
  "packages/domain/src/imports.ts": [
    'import { DurableObject } from "cloudflare:workers";',
    'import { $ } from "bun";',
    "export const used = [DurableObject, $];",
  ].join("\n"),
  // No domain or tool code reads the real clock.
  "packages/domain/src/clock.ts": "export const now = Date.now();",
  "apps/worker/src/tools/clock.ts": [
    "export const a = Date.now();",
    "export const b = new Date();",
    "export const c = new Date;",
    "export const d = Date();",
    "export const e = performance.now();",
  ].join("\n"),
  "apps/worker/src/index.ts": "export const now = Date.now();",
  // The Worker reads the clock in this one file, and an instant held as a number is no read.
  "apps/worker/src/arrival.ts": "export const now = Date.now();",
  "apps/worker/src/instant.ts": "export const iso = new Date(0).toISOString();",
  // A seam test reaches a Context only through the harness, so the oracle sees every call.
  "apps/worker/test/around-the-oracle.test.ts": [
    'import { runInDurableObject } from "cloudflare:test";',
    'import { env } from "cloudflare:workers";',
    "export const used = [runInDurableObject, env];",
  ].join("\n"),
  "apps/worker/test/nested/around-the-oracle.test.ts": 'export { env } from "cloudflare:workers";',
  // The harness itself, and the two tests of the Worker's HTTP path, the screen's and MCP's, may.
  "apps/worker/test/oracle.ts": 'export { runInDurableObject } from "cloudflare:test";',
  "apps/worker/test/endpoint.test.ts": 'export { exports } from "cloudflare:workers";',
  "apps/worker/test/mcp.test.ts": 'export { env } from "cloudflare:workers";',
  // A journey finds a control by its exact label, since every journey shares one Deployment.
  "e2e/inexact.spec.ts": [
    "declare const form: { getByLabel(label: string, options?: { exact: boolean }): unknown };",
    'export const loose = form.getByLabel("Name");',
    'export const exact = form.getByLabel("Name", { exact: true });',
  ].join("\n"),
  // An effect follows a signal or a memo, so it runs when the value changes, not on every read.
  // A time on the screen is shown in the zone it names, the Context's or the Device's.
  "apps/pwa/src/zones.ts": [
    "declare const zone: string;",
    "declare const at: Date;",
    "export const unnamed = [",
    '  new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }),',
    "  new Intl.DateTimeFormat(undefined),",
    "  new Intl.DateTimeFormat(),",
    '  at.toLocaleDateString(undefined, { month: "short" }),',
    "  at.toLocaleTimeString(),",
    "];",
    "export const named = [",
    '  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: zone }),',
    "  new Intl.DateTimeFormat(undefined, {",
    '    timeStyle: "short",',
    "    timeZone: zone,",
    "  }),",
    "  at.toLocaleTimeString(undefined, { timeZone: zone }),",
    "  (3).toLocaleString(),",
    "];",
  ].join("\n"),
  "apps/pwa/src/on-computed.ts": [
    "declare function on<T>(deps: () => T, fn: (value: T) => void): unknown;",
    "declare const spend: () => { notice: string } | null;",
    "declare const props: { contexts: string[] };",
    "declare const currentId: () => string;",
    "export const computed = [",
    '  on(() => spend()?.notice === "cap_reached", () => {}),',
    "  on(() => !spend(), () => {}),",
    "  on(() => (spend() ? 1 : 0), () => {}),",
    "  on(() => spend() && props.contexts, () => {}),",
    "];",
    "export const followed = [on(currentId, () => {}), on(() => props.contexts, () => {})];",
  ].join("\n"),
  // A field is set from an effect while it is left alone, never bound to its record's value,
  // which writes the record over what is typed each time it is read again.
  "apps/pwa/src/bound.tsx": [
    "declare const props: { name: string; task: Record<string, string | null> };",
    "declare const at: string;",
    "declare function Field(field: { value: string }): unknown;",
    "declare function shown(name: string): string;",
    "export const bound = [",
    '  <input type="text" value={props.name} />,',
    "  <textarea value={props.name} />,",
    '  <input type="date" value={props.task[at] ?? ""} />,',
    "];",
    "export const unbound = [",
    "  <Field value={props.name} />,",
    "  <select value={props.name} />,",
    "  <input readOnly value={shown(props.name)} />,",
    "];",
  ].join("\n"),
  // Each focus Attention hands on states whether it scrolls: a scroll padding for the said line
  // scrolls to a control under it, moving the list the eye is on.
  "apps/pwa/src/Attention.tsx": [
    "declare const row: HTMLElement;",
    "declare const list: HTMLElement | undefined;",
    "declare const rows: HTMLElement[];",
    "export function unstated() {",
    "  row.focus();",
    "  list?.focus();",
    "  rows[0]?.focus();",
    "}",
    "export function stated() {",
    "  row.focus({ preventScroll: true });",
    "  list?.focus({ preventScroll: false });",
    "}",
  ].join("\n"),
  // As does each its focus keeper moves.
  // It carries out each move it decides, or drops it on purpose.
  "apps/pwa/src/focus-keeper.ts": [
    "declare const to: HTMLElement | null;",
    "declare function happen(happened: string): HTMLElement | null;",
    "declare function later(move: HTMLElement | null): void;",
    "export function carryOut(move?: HTMLElement | null) {",
    "  to?.focus();",
    "  to?.focus({ preventScroll: true });",
    '  happen("failed");',
    '  void happen("opened");',
    '  carryOut(happen("shut"));',
    '  later(happen("refused"));',
    "  return move;",
    "}",
  ].join("\n"),
  // Elsewhere a focus may leave it to the browser.
  "apps/pwa/src/Elsewhere.tsx": ["declare const row: HTMLElement;", "row.focus();"].join("\n"),
  // The Worker makes or names an object only in routing.ts, in the Deployment's jurisdiction.
  "apps/worker/src/made-elsewhere.ts": [
    "declare const env: Env;",
    "export const made = env.DEPLOYMENT.newUniqueId();",
    'export const named = env.DEPLOYMENT.idFromName("deployment");',
    'export const found = env.DEPLOYMENT.idFromString("0123");',
  ].join("\n"),
  "apps/worker/src/routing.ts": [
    "declare const env: Env;",
    'export const named = env.DEPLOYMENT.idFromName("deployment");',
  ].join("\n"),
  // A day's first instant is dayStart(), which alone may ask for its midnight: summer time can
  // skip midnight, so the instant asked for falls on the day before.
  "apps/worker/src/day-bounds.ts": [
    "declare function instantAt(day: string, time: string, zone: string): number;",
    'export const from = instantAt("2026-09-06", "00:00", "America/Santiago");',
    'export const brief = instantAt("2026-09-06", "07:00", "America/Santiago");',
  ].join("\n"),
  "packages/domain/src/day-start.ts": [
    "declare function instantAt(day: string, time: string, zone: string): number;",
    "export function dayStart(day: string, zone: string): number {",
    '  return instantAt(day, "00:00", zone);',
    "}",
    'export const elsewhere = instantAt("2026-09-06", "00:00", "UTC");',
  ].join("\n"),
  // A control is kept in view outside a column's scrolling body, never pinned over it: what
  // scrolls under it fails the accessibility check's target size.
  "apps/pwa/src/pinned.css": [
    ".a { position: sticky; top: 0; }",
    ".b { position: fixed; }",
    ".c { position: relative; }",
  ].join("\n"),
  // A test asserts what a call gives back: one that only did not throw may have skipped its input.
  "packages/domain/test/unthrown.test.ts": [
    'import { expect } from "bun:test";',
    "declare function render(words: string): string[];",
    'expect(() => render("> deep")).not.toThrow();',
    'expect(() => render("> deep")).not.toThrow(RangeError);',
    'expect(() => render("")).toThrow("no words");',
    'expect(render("> deep")).toContain("deep");',
  ].join("\n"),
  // A journey reads a value off the page or fails as missing, with no stand-in for it.
  "e2e/stood-in.spec.ts": [
    "declare const time: { getAttribute(name: string): Promise<string | null> };",
    "declare const box: { textContent(): Promise<string | null>; boundingBox(): Promise<{ x: number } | null> };",
    'export const at = (await time.getAttribute("datetime")) ?? "";',
    'export const words = (await box.textContent()) || "";',
    "export const x = ((await box.boundingBox()) ?? { x: 0 }).x;",
    "declare const page: { viewportSize(): { width: number; height: number } | null };",
    "export const { height } = page.viewportSize() ?? { width: 1280, height: 800 };",
    'export const read = await time.getAttribute("datetime");',
    'export const label = read ?? "unread";',
  ].join("\n"),
  // A journey routes a few calls with routeOnce(), never with Playwright's times, written any way;
  // a route with other options, routeOnce() given a count, and times elsewhere are no such route.
  "e2e/routed.spec.ts": [
    "type Routes = { route(address: RegExp, take: () => void, options?: { times?: number; abort?: boolean }): Promise<void> };",
    "declare const page: Routes;",
    "declare const context: Routes;",
    "declare function routeOnce(page: Routes, address: RegExp, take: () => void, calls?: number): Promise<void>;",
    "declare function fetchSome(address: RegExp, take: () => void, options: { times: number }): void;",
    "await page.route(/finish/, () => {}, { times: 1 });",
    "await page.route(/finish/, () => {}, {",
    "  times: 2,",
    "});",
    "await context.route(/finish/, () => {}, { abort: true, times: 1 });",
    "await page.route(/finish/, () => {});",
    "await page.route(/finish/, () => {}, { abort: true });",
    "await routeOnce(page, /finish/, () => {}, 2);",
    "fetchSome(/finish/, () => {}, { times: 1 });",
  ].join("\n"),
  "e2e/unthrown.spec.ts": [
    'import { expect } from "@playwright/test";',
    "export const shown = expect(Promise.resolve()).resolves.not.toThrow();",
  ].join("\n"),
  // What the screen stores for a later load goes through stored.ts alone.
  "apps/pwa/src/stores-elsewhere.ts": [
    'export const kept = localStorage.getItem("praxis.other");',
    'export const opened = indexedDB.open("praxis");',
  ].join("\n"),
  "apps/pwa/src/stored.ts": 'export const kept = localStorage.getItem("praxis.unsent");',
  // Every read the screen makes drops an answer a later read or a change overtook: it is made in
  // latestRead()'s callback, latestReadEach()'s or followedRead()'s, or in a helper given
  // the `current` of the read it runs in, with no stand-in for it.
  "apps/pwa/src/reads.ts": [
    "type Current = () => boolean;",
    "declare function callTool(tool: string, input: object): Promise<unknown>;",
    "declare function latestRead(read: (current: Current) => Promise<unknown>): unknown;",
    "declare function latestReadEach(read: (current: Current, id: string) => Promise<unknown>): unknown;",
    "declare function followedRead(options: { read: () => Promise<unknown> }): unknown;",
    "export const outside = [",
    '  callTool("list_entries", {}),',
    '  callTool("get_entry", { id: "a" }),',
    '  callTool("list_messages", {}),',
    "];",
    "export async function page(cursor: string) {",
    '  return await callTool("list_entry_versions", { cursor });',
    "}",
    "export async function stoodIn(id: string, current: Current = () => true) {",
    '  return current() && (await callTool("get_task", { id }));',
    "}",
    'export const written = callTool("edit_entry", { id: "a" });',
    "export const inside = [",
    '  latestRead(async () => callTool("list_entries", {})),',
    '  latestReadEach(async (_current, id) => callTool("get_task", { id })),',
    '  followedRead({ read: () => callTool("view_ahead", {}) }),',
    "];",
    "export function Picker(props: { offer: (current: Current) => unknown }) {",
    '  return [props, callTool("list_persons", {})];',
    "}",
    "export function Switcher(props: { current: string }) {",
    '  return [props, callTool("get_settings", {})];',
    "}",
    "export async function helper(current: Current, id: string) {",
    '  const listed = await callTool("list_trash", {});',
    "  return current() ? [listed, id] : null;",
    "}",
  ].join("\n"),
  // No read on the screen is ordered by a counter of its own, however the counter is bumped: a
  // change once wrote `sends += 1; const mine = sends`, which the guard let through.
  "apps/pwa/src/counted.ts": [
    "let sends = 0;",
    "let reads = 0;",
    "let other = 0;",
    "export function preIncremented() {",
    "  const mine = ++sends;",
    "  return mine;",
    "}",
    "export function addedTo() {",
    "  reads += 1;",
    "  const mine = reads;",
    "  return mine;",
    "}",
    "export function addedToElsewhere() {",
    "  reads += 1;",
    "  const mine = other;",
    "  return mine;",
    "}",
    "export function readOnly() {",
    "  const mine = sends;",
    "  return mine;",
    "}",
    "export function reset() {",
    "  other = 0;",
    "}",
  ].join("\n"),
  // The Deployment object's side reaches a Context's object only through context-reach.ts, which
  // keeps a lost answer a value and every answer its own: never by the CONTEXT binding however it
  // is read, nor by what routing.ts makes or types a Context's object with, nor by a stub's type.
  "apps/worker/src/reaches-around.ts": [
    'import { newContextObject, type ContextStub } from "./routing.ts";',
    'import * as routing from "./routing.ts";',
    'import type { ContextObject } from "./index.ts";',
    "declare const env: Env;",
    'export const named = env.CONTEXT.get(env.CONTEXT.idFromString("a"));',
    'export const computed = env["CONTEXT"];',
    "const { CONTEXT } = env;",
    "const { CONTEXT: namespace } = env;",
    "export const made = [newContextObject, routing.reachContext, CONTEXT, namespace];",
    "export type Held = ContextStub | DurableObjectStub<ContextObject>;",
    "export const quoted = env['CONTEXT'];",
    "export const templated = env[`CONTEXT`];",
  ].join("\n"),
  // Through the module, and with names that only look like the binding or routing's makers.
  "apps/worker/src/reaches-through.ts": [
    'import { contextReach, LOST, type ReachedContext } from "./context-reach.ts";',
    'import { deploymentOf } from "./routing.ts";',
    'import { CONTEXT_LADDER } from "./steps/index.ts";',
    "type Env = { CONTEXTS: number; context: number };",
    "declare const env: Env;",
    "declare const BACKGROUND_CONTEXT: number;",
    "export async function asked(object: ReachedContext) {",
    "  return (await object.canTakeMove()) === LOST;",
    "}",
    "export const unlike = [env.CONTEXTS, env.context, CONTEXT_LADDER, BACKGROUND_CONTEXT];",
    'export const keyed = [env["CONTEXTS"], env["context"], env["MY_CONTEXT"], env[`CONTEXT_A`]];',
    'export const words = ["CONTEXT", "newContextObject", contextReach, deploymentOf];',
    "export type Held = DurableObjectStub<OtherObject>;",
    "declare class OtherObject {}",
  ].join("\n"),
  // The module itself, and the Worker's routing of a request, which forwards it whole.
  "apps/worker/src/context-reach.ts": [
    "declare const env: Env;",
    'export const named = env.CONTEXT.get(env.CONTEXT.idFromString("a"));',
  ].join("\n"),
  "apps/worker/src/worker.ts": [
    "declare const env: Env;",
    'export const named = env.CONTEXT.get(env.CONTEXT.idFromString("a"));',
  ].join("\n"),
  // The screen takes a state, a flag or a view from a read, and imports no other rule to work it
  // out: from the domain or its subpaths, types and the listed names alone, imported by name.
  "apps/pwa/src/derives.ts": [
    'import { dayIn, type Project, projectTasksCounted, attention as listed } from "@praxis/domain";',
    'import type { Task } from "@praxis/domain";',
    'import * as everything from "@praxis/domain";',
    'import { renderMarkdown, parseMarkdown } from "@praxis/domain/markdown";',
    'import { elsewhere } from "@praxis/domainish";',
    'export { projectTasksCounted as counted } from "@praxis/domain";',
    'export * from "@praxis/domain/markdown";',
    'export const later = () => import("@praxis/domain");',
    "export const used = [dayIn, projectTasksCounted, listed, everything, renderMarkdown, parseMarkdown, elsewhere] as unknown as [Project, Task];",
  ].join("\n"),
  // The recommended rules are on.
  "apps/pwa/src/recommended.ts": "export function f(a: number) {\n  debugger;\n  return a;\n}",
};

type Diagnostic = { category: string; location: { path: string } };

let workspace: string;
let diagnostics: Diagnostic[];

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), "praxis-lint-guards-"));
  cpSync(join(repo, "biome.json"), join(workspace, "biome.json"));
  cpSync(join(repo, "lint"), join(workspace, "lint"), { recursive: true });
  for (const [path, source] of Object.entries(fixtures)) {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), `${source}\n`);
  }
  const biome = Bun.spawnSync(
    [join(repo, "node_modules/.bin/biome"), "lint", "--vcs-enabled=false", "--reporter=json", "."],
    { cwd: workspace },
  );
  diagnostics = JSON.parse(biome.stdout.toString()).diagnostics;
});

afterAll(() => rmSync(workspace, { recursive: true, force: true }));

function rulesAt(path: string): string[] {
  return diagnostics.filter((d) => d.location.path === path).map((d) => d.category);
}

const restrictedImport = "lint/style/noRestrictedImports";
const restrictedGlobal = "lint/style/noRestrictedGlobals";
const clockRead = "plugin";
const inexactLabel = "plugin";
const computedOn = "plugin";
const zoneUnnamed = "plugin";
const outsideJurisdiction = "plugin";
const midnightAsked = "plugin";
const pinned = "plugin";
const unthrown = "plugin";
const stoodIn = "plugin";
const boundField = "plugin";
const unstatedScroll = "plugin";
const unlatestRead = "plugin";
const numberedRead = "plugin";
const reachedAround = "plugin";
const derivedOnScreen = "plugin";
const moveDropped = "plugin";
const routedTimes = "plugin";

describe("the lint guards", () => {
  test("the domain package cannot import Cloudflare or Bun", () => {
    expect(rulesAt("packages/domain/src/imports.ts")).toEqual([restrictedImport, restrictedImport]);
  });

  test("domain code cannot read the real clock", () => {
    expect(rulesAt("packages/domain/src/clock.ts")).toEqual([clockRead]);
  });

  test("tool code cannot read the real clock, in any of its forms", () => {
    expect(rulesAt("apps/worker/src/tools/clock.ts")).toEqual(Array(5).fill(clockRead));
  });

  test("the Worker's entry cannot read it either", () => {
    expect(rulesAt("apps/worker/src/index.ts")).toEqual([clockRead]);
  });

  test("the Worker reads it only in arrival.ts, and an instant from a number is no read", () => {
    expect(rulesAt("apps/worker/src/arrival.ts")).toEqual([]);
    expect(rulesAt("apps/worker/src/instant.ts")).toEqual([]);
  });

  test("a seam test cannot reach a Context object or its tables except through the harness", () => {
    expect(rulesAt("apps/worker/test/around-the-oracle.test.ts")).toEqual([
      restrictedImport,
      restrictedImport,
    ]);
    expect(rulesAt("apps/worker/test/nested/around-the-oracle.test.ts")).toEqual([
      restrictedImport,
    ]);
  });

  test("the harness and the Worker's HTTP tests can", () => {
    expect(rulesAt("apps/worker/test/oracle.ts")).toEqual([]);
    expect(rulesAt("apps/worker/test/endpoint.test.ts")).toEqual([]);
    expect(rulesAt("apps/worker/test/mcp.test.ts")).toEqual([]);
  });

  test("a journey cannot find a control by a label it only contains", () => {
    expect(rulesAt("e2e/inexact.spec.ts")).toEqual([inexactLabel]);
  });

  test("an effect cannot follow a value computed in on(), only a signal or a memo", () => {
    expect(rulesAt("apps/pwa/src/on-computed.ts")).toEqual(Array(4).fill(computedOn));
  });

  test("a time on the screen cannot be shown without naming its zone", () => {
    expect(rulesAt("apps/pwa/src/zones.ts")).toEqual(Array(5).fill(zoneUnnamed));
  });

  test("a field on the screen cannot be bound to its record's value, only a component's", () => {
    expect(rulesAt("apps/pwa/src/bound.tsx")).toEqual(Array(3).fill(boundField));
  });

  test("a focus Attention or its focus keeper hands on cannot leave its scroll unstated, though one elsewhere can", () => {
    expect(rulesAt("apps/pwa/src/Attention.tsx")).toEqual(Array(3).fill(unstatedScroll));
    expect(rulesAt("apps/pwa/src/focus-keeper.ts")).toEqual([unstatedScroll, moveDropped]);
    expect(rulesAt("apps/pwa/src/Elsewhere.tsx")).toEqual([]);
  });

  test("a move the focus keeper decides cannot be dropped but on purpose", () => {
    const dropped = diagnostics.filter(
      (d) =>
        d.location.path === "apps/pwa/src/focus-keeper.ts" &&
        JSON.stringify(d).includes("Carry out the move happen() decides"),
    );
    expect(dropped).toHaveLength(1);
  });

  test("a read on the screen cannot be made outside latestRead(), nor given a stand-in current, nor one a type names", () => {
    expect(rulesAt("apps/pwa/src/reads.ts")).toEqual(Array(7).fill(unlatestRead));
  });

  test("a read on the screen cannot be ordered by a counter of its own, as `const mine = ++count` or `count += 1; const mine = count`", () => {
    expect(rulesAt("apps/pwa/src/counted.ts")).toEqual([numberedRead, numberedRead]);
  });

  test("the screen cannot import a rule from the domain to work out what a read gives, only types and the listed helpers", () => {
    expect(rulesAt("apps/pwa/src/derives.ts")).toEqual(Array(7).fill(derivedOnScreen));
  });

  test("the names the screen may import from the domain at run time are those it imports, so none stays listed once unused", () => {
    const listed = [
      ...readFileSync(join(repo, "lint/server-derives.grit"), "utf8").matchAll(/^\s+r"(\w+)",?$/gm),
    ].map(([, name]) => name);
    const imported = [...new Bun.Glob("apps/pwa/src/**/*.{ts,tsx}").scanSync(repo)]
      .flatMap((path) => [
        ...readFileSync(join(repo, path), "utf8").matchAll(
          /import\s*\{([^}]*)\}\s*from\s*"@praxis\/domain(?:\/[\w-]+)?"/g,
        ),
      ])
      .flatMap(([, names]) => (names ?? "").split(","))
      .map((name) => name.trim().split(/\s+as\s+/)[0] ?? "")
      .filter((name) => name !== "" && !name.startsWith("type "));
    expect(listed.toSorted()).toEqual([...new Set(imported)].toSorted());
  });

  test("the read guard names every read tool the screen can call in a Context, and no other", () => {
    const named = [
      ...readFileSync(join(repo, "lint/latest-read.grit"), "utf8").matchAll(/`"(\w+)"`/g),
    ].map(([, name]) => name);
    const reads = Object.entries({ ...tools, ...conversationTools })
      .filter(([, tool]) => tool.kind === "read")
      .map(([name]) => name);
    expect(named.toSorted()).toEqual(reads.toSorted());
  });

  test("the Worker makes or names an object only in routing.ts, which finds it in the jurisdiction", () => {
    expect(rulesAt("apps/worker/src/made-elsewhere.ts")).toEqual([
      outsideJurisdiction,
      outsideJurisdiction,
    ]);
    expect(rulesAt("apps/worker/src/routing.ts")).toEqual([]);
  });

  test("a day's first instant comes from dayStart(), never from asking for its midnight", () => {
    expect(rulesAt("apps/worker/src/day-bounds.ts")).toEqual([midnightAsked]);
    expect(rulesAt("packages/domain/src/day-start.ts")).toEqual([midnightAsked]);
  });

  test("the screen pins no control over what scrolls", () => {
    expect(rulesAt("apps/pwa/src/pinned.css")).toEqual([pinned, pinned]);
  });

  test("a journey cannot stand a value in for one it could not read off the page", () => {
    expect(rulesAt("e2e/stood-in.spec.ts")).toEqual([stoodIn, stoodIn, stoodIn, stoodIn]);
  });

  test("a journey cannot route a few calls with Playwright's times, only with routeOnce()", () => {
    expect(rulesAt("e2e/routed.spec.ts")).toEqual([routedTimes, routedTimes, routedTimes]);
  });

  test("a test cannot rest on a call not throwing, in a seam or domain test or a journey", () => {
    expect(rulesAt("packages/domain/test/unthrown.test.ts")).toEqual([unthrown, unthrown]);
    expect(rulesAt("e2e/unthrown.spec.ts")).toEqual([unthrown]);
  });

  test("the Worker reaches a Context's object only through context-reach.ts, however the binding, routing's makers or a stub's type are spelled", () => {
    // Biome's own rule asks for env.CONTEXT in place of a quoted key, which the guard holds too.
    expect(
      rulesAt("apps/worker/src/reaches-around.ts").filter((rule) => rule === reachedAround),
    ).toEqual(Array(14).fill(reachedAround));
  });

  test("going through the module, or names that only look like those, reaches nothing around it", () => {
    expect(
      rulesAt("apps/worker/src/reaches-through.ts").filter((rule) => rule === reachedAround),
    ).toEqual([]);
  });

  test("the module itself and the Worker's routing of a request reach a Context's object", () => {
    expect(rulesAt("apps/worker/src/context-reach.ts")).toEqual([]);
    expect(rulesAt("apps/worker/src/worker.ts")).toEqual([]);
  });

  test("the screen touches the browser's storage only in stored.ts", () => {
    expect(rulesAt("apps/pwa/src/stores-elsewhere.ts")).toEqual([
      restrictedGlobal,
      restrictedGlobal,
    ]);
    expect(rulesAt("apps/pwa/src/stored.ts")).toEqual([]);
  });

  test("the recommended rules are on", () => {
    expect(rulesAt("apps/pwa/src/recommended.ts")).toContain("lint/suspicious/noDebugger");
  });
});
