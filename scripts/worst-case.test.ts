import { describe, expect, test } from "bun:test";
import {
  pasted,
  STATES,
  type StateShown,
  SWITCH,
  switchScript,
  WORDS,
  withSwitch,
} from "./worst-case.ts";

const states: StateShown[] = STATES.map((state, at) => ({ ...state, id: `context-${at}` }));

/** The switch run as the page runs it, before the screen's script: what it stored, and drew. */
function runSwitch(search: string) {
  const stored = new Map<string, string>();
  const drawn: unknown[] = [];
  const run = new Function(
    "location",
    "localStorage",
    "document",
    "addEventListener",
    switchScript(states),
  );
  run(
    { search },
    { setItem: (key: string, value: string) => stored.set(key, value) },
    { body: null },
    (event: string, then: () => void) => drawn.push([event, then]),
  );
  return { stored, drawn };
}

describe("the worst-case data", () => {
  test("names every address and email on example.com, so none is anyone's", () => {
    const all = Object.values(WORDS).join("\n");
    const hosts = [
      ...[...all.matchAll(/https?:\/\/([^/\s)]+)/g)].map((found) => found[1]),
      ...[...all.matchAll(/@([\w.-]+\.\w+)/g)].map((found) => found[1]),
    ];
    expect(hosts.length).toBeGreaterThanOrEqual(5);
    for (const host of hosts) expect(host).toMatch(/(^|\.)example\.com$/);
  });

  test("pastes an Entry of 2,000 characters", () => {
    expect(pasted()).toHaveLength(2000);
  });

  test("adds the switch to the page, ahead of the screen's own script", () => {
    const page = '<html><head><script type="module" src="/assets/index.js"></script></head></html>';
    expect(withSwitch(page)).toBe(
      `<html><head><script type="module" src="/assets/index.js"></script><script src="${SWITCH}"></script></head></html>`,
    );
    expect(withSwitch("no head")).toBe("no head");
  });

  test("opens the screen on the Context the address names, before the screen reads it", () => {
    expect(runSwitch("?data=worst").stored).toEqual(new Map([["praxis.context", "context-1"]]));
    expect(runSwitch("?data=thousand").stored).toEqual(new Map([["praxis.context", "context-4"]]));
  });

  test("leaves the Context last shown as it is when the address names no state", () => {
    expect(runSwitch("").stored.size).toBe(0);
    expect(runSwitch("?data=nothing").stored.size).toBe(0);
  });

  test("draws its select once the page is there", () => {
    expect(runSwitch("?data=one").drawn).toEqual([["DOMContentLoaded", expect.any(Function)]]);
  });
});
