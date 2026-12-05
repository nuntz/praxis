import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { filledIn, seedOf } from "./screenshot";

test("a seed's input is filled in against the capture day, in UTC, and the records made before it", () => {
  const made = new Map([
    ["Kitchen renovation", "p-1"],
    ["Sam the plumber", "s-1"],
  ]);
  const input = {
    words: "Plumber came. $ stays in words that do not start with it",
    made_at: "$at:-2 09:12",
    due_date: "$day:+3",
    defer_date: "$day:-6",
    project_id: "$made:Kitchen renovation",
    links: [{ to: { kind: "person", id: "$made:Sam the plumber" } }],
  };
  expect(filledIn(input, "2026-12-05", made)).toEqual({
    words: "Plumber came. $ stays in words that do not start with it",
    made_at: "2026-12-03T09:12:00.000Z",
    due_date: "2026-12-08",
    defer_date: "2026-11-29",
    project_id: "p-1",
    links: [{ to: { kind: "person", id: "s-1" } }],
  });
  // Today is +0, and a year's end is crossed as any other day.
  expect(filledIn({ d: "$day:+0", e: "$day:+27" }, "2026-12-05", made)).toEqual({
    d: "2026-12-05",
    e: "2027-01-01",
  });

  // An anchor is the span of the call's own words that the text after $span: first matches.
  const words = "Called Sam. Sam comes Thursday for the tap.";
  expect(
    filledIn<unknown>(
      { words, links: [{ to: { kind: "new_person", name: "Sam" }, anchor: "$span:Sam comes" }] },
      "2026-12-05",
      made,
    ),
  ).toEqual({
    words,
    links: [{ to: { kind: "new_person", name: "Sam" }, anchor: { start: 12, end: 21 } }],
  });
  expect(() => filledIn({ words, anchor: "$span:Alex" }, "2026-12-05", made)).toThrow(
    'the words hold no "Alex"',
  );

  expect(() => filledIn({ id: "$made:Bathroom" }, "2026-12-05", made)).toThrow(
    'no call before it made "Bathroom"',
  );
  expect(() => filledIn({ due_date: "$day:3" }, "2026-12-05", made)).toThrow(
    '"$day:3" is none of $day:±N, $at:±N HH:MM, $made:<name> or $span:<text>',
  );
  // A time of day past 23:59 is refused, rather than rolled into the next day.
  expect(() => filledIn({ made_at: "$at:-1 24:10" }, "2026-12-05", made)).toThrow(
    '"$at:-1 24:10" is none of $day:±N, $at:±N HH:MM, $made:<name> or $span:<text>',
  );
  expect(() => filledIn({ made_at: "$at:-1 09:60" }, "2026-12-05", made)).toThrow(
    '"$at:-1 09:60" is none of $day:±N, $at:±N HH:MM, $made:<name> or $span:<text>',
  );
  expect(() => filledIn({ made_at: "$at:-1 9:12" }, "2026-12-05", made)).toThrow(
    '"$at:-1 9:12" is none of $day:±N, $at:±N HH:MM, $made:<name> or $span:<text>',
  );
});

test("a seed holds the Context's name, its calls and its Conversation, and anything else is refused, saying what it needs", () => {
  const seed = {
    context: "Home",
    journal: "Errands",
    calls: [{ tool: "record_entry", input: { words: "Errands", made_at: "$at:-2 09:12" } }],
    conversation: [
      { person: "What is due this week?", agent: "The dentist, on Thursday." },
      {
        person: "Remind me to buy tiles",
        call: { tool: "record_entry", input: { words: "Buy tiles" } },
        agent: "Recorded.",
      },
    ],
  };
  expect(seedOf(JSON.stringify(seed)) as unknown).toEqual(seed);

  const needs =
    'a seed is { "context": its name, "journal": how the Entry the Journal shows starts, "calls": a list of { "tool", "input" }, "conversation": a list of one { "person", "agent", and optionally "call" } or more }';
  expect(() => seedOf("not JSON")).toThrow(needs);
  expect(() => seedOf(JSON.stringify({ ...seed, conversation: [] }))).toThrow(needs);
  expect(() => seedOf(JSON.stringify({ ...seed, context: "" }))).toThrow(needs);
  expect(() => seedOf(JSON.stringify({ ...seed, journal: undefined }))).toThrow(needs);
  expect(() => seedOf(JSON.stringify({ ...seed, calls: [{ tool: "Record", input: {} }] }))).toThrow(
    needs,
  );
  expect(() => seedOf(JSON.stringify({ ...seed, conversation: [{ person: "Hello" }] }))).toThrow(
    needs,
  );
  expect(() =>
    seedOf(
      JSON.stringify({ ...seed, conversation: [{ person: "Hi", agent: "Hello", call: "x" }] }),
    ),
  ).toThrow(needs);
});

test("the screenshots' own seed is a seed, and each of its calls fills in", () => {
  const seed = seedOf(readFileSync(join(import.meta.dir, "screenshot/seed.json"), "utf8"));
  // Every name made earlier stands for an id here: the Deployment gives the real ones.
  const made = new Map(
    seed.calls.flatMap(
      ({ input }) =>
        JSON.stringify(input)
          .match(/"\$made:[^"]+"/g)
          ?.map((name) => [name.slice('"$made:'.length, -1), "id"] as const) ?? [],
    ),
  );
  for (const call of seed.calls) {
    expect(JSON.stringify(filledIn(call.input, "2026-12-05", made))).not.toContain('"$');
  }
});
