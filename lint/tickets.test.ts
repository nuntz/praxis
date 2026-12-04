import { describe, expect, test } from "bun:test";
import {
  placeholdersIn,
  ticketsClosedBy,
  ticketsClosing,
  titleTicketLeftOpen,
  waitsOn,
} from "./tickets.ts";

// What counts as a placeholder naming a ticket. Whether the ticket is closed is asked of GitHub,
// in CI, by `bun run check:tickets`, or taken from `--closing` before a ticket is closed.

describe("the ticket placeholders", () => {
  test("are tickets named in line, block and JSX comments", () => {
    const source = [
      "// What the count is made of comes with Attention itself (#49).",
      "const count = () => 0; // until #51",
      "/**",
      " * Stands in for the screen until #12 and #13.",
      " */",
      "{/* shown once #7 lands */}",
    ].join("\n");

    expect(placeholdersIn("f.ts", source).map(({ line, ticket }) => [line, ticket])).toEqual([
      [1, 49],
      [2, 51],
      [4, 12],
      [4, 13],
      [6, 7],
    ]);
  });

  test("are not a hash in code, a colour or an address", () => {
    const source = [
      'const ink = "#1A1D23"; const red = "#000000";',
      "fetch(`https://example.test/issues/#12`);",
      "// a colour such as #FFF0CC, or an anchor like page#3",
    ].join("\n");

    expect(placeholdersIn("f.ts", source)).toEqual([]);
  });
});

describe("what a placeholder can wait on", () => {
  test("is an open ticket alone: a closed one is done, and a merged pull request is history", () => {
    expect(waitsOn("OPEN")).toBe(true);
    expect(waitsOn("CLOSED")).toBe(false);
    expect(waitsOn("MERGED")).toBe(false);
  });
});

describe("the tickets about to be closed", () => {
  test("are each one given after --closing, counted closed whatever GitHub says", () => {
    expect(ticketsClosing(["--closing", "52"])).toEqual([52]);
    expect(ticketsClosing(["--closing", "52", "--closing", "62"])).toEqual([52, 62]);
    expect(ticketsClosing([])).toEqual([]);
  });

  test("are refused when not a ticket's number", () => {
    expect(() => ticketsClosing(["--closing"])).toThrow(/--closing takes a ticket's number/);
    expect(() => ticketsClosing(["--closing", "#52"])).toThrow(/--closing takes/);
    expect(() => ticketsClosing(["--clsoing", "52"])).toThrow(/--clsoing/);
  });
  test("are each one a pull request closes once merged, as gh gives them", () => {
    const view = JSON.stringify({
      closingIssuesReferences: [
        { id: "I_1", number: 321, repository: { name: "praxis" }, url: "https://example.test/321" },
        { id: "I_2", number: 325, repository: { name: "praxis" }, url: "https://example.test/325" },
      ],
    });
    expect(ticketsClosedBy(view)).toEqual([321, 325]);
    expect(ticketsClosedBy(JSON.stringify({ closingIssuesReferences: [] }))).toEqual([]);
  });
});

describe("the ticket a pull request's title ends in", () => {
  test("is left open when the pull request does not close it", () => {
    expect(titleTicketLeftOpen("Keep the list where it was (#325)", "", [])).toBe(325);
    expect(titleTicketLeftOpen("Keep the list where it was (#325)", "", [321])).toBe(325);
  });

  test("is not when the pull request closes it, or says it is only part of it", () => {
    expect(titleTicketLeftOpen("Keep the list where it was (#325)", "", [325])).toBeNull();
    expect(titleTicketLeftOpen("What the review keeps (#263)", "Part of #263.", [])).toBeNull();
  });

  test("is none when the title ends in no ticket", () => {
    expect(titleTicketLeftOpen("From #321's retro: a check", "", [])).toBeNull();
    expect(titleTicketLeftOpen("A fix (#325) and more", "", [])).toBeNull();
  });
});
