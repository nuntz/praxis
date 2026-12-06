import { describe, expect, test } from "bun:test";
import {
  commitCloses,
  optionsOf,
  placeholdersIn,
  pullRequestFrom,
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
    expect(optionsOf(["--closing", "52"]).closing).toEqual([52]);
    expect(optionsOf(["--closing", "52", "--closing", "62"]).closing).toEqual([52, 62]);
    expect(optionsOf([])).toEqual({ closing: [], message: null });
  });

  test("are refused when not a ticket's number", () => {
    expect(() => optionsOf(["--closing"])).toThrow(/--closing takes a ticket's number/);
    expect(() => optionsOf(["--closing", "#52"])).toThrow(/--closing takes/);
    expect(() => optionsOf(["--clsoing", "52"])).toThrow(/--clsoing/);
  });

  test("include the one a commit's message closes, its file given after --message", () => {
    expect(optionsOf(["--message", ".git/COMMIT_EDITMSG"])).toEqual({
      closing: [],
      message: ".git/COMMIT_EDITMSG",
    });
    expect(() => optionsOf(["--message"])).toThrow(/--message takes the commit message's file/);
    expect(() => optionsOf(["--message", "a", "--message", "b"])).toThrow(/one --message/);
  });
  test("are each one a pull request closes once merged, as gh gives them", () => {
    const view = JSON.stringify({
      title: "A fix",
      body: "",
      closingIssuesReferences: [
        { id: "I_1", number: 321, repository: { name: "praxis" }, url: "https://example.test/321" },
        { id: "I_2", number: 325, repository: { name: "praxis" }, url: "https://example.test/325" },
      ],
    });
    expect(pullRequestFrom(view).closes).toEqual([321, 325]);
    const none = JSON.stringify({ title: "A fix", body: "", closingIssuesReferences: [] });
    expect(pullRequestFrom(none).closes).toEqual([]);
  });
});

describe("the ticket a pull request's title ends in", () => {
  const titled = (title: string, body = "", closes: number[] = []) => ({ title, body, closes });

  test("is left open when the pull request does not close it", () => {
    expect(titleTicketLeftOpen(titled("Keep the list where it was (#325)"))).toBe(325);
    expect(titleTicketLeftOpen(titled("Keep the list where it was (#325)", "", [321]))).toBe(325);
  });

  test("is not when the pull request closes it", () => {
    expect(titleTicketLeftOpen(titled("Keep the list where it was (#325)", "", [325]))).toBeNull();
  });

  test("is not when a body line starts by saying it is only part of it", () => {
    const title = "What the review keeps (#263)";
    expect(titleTicketLeftOpen(titled(title, "A follow-up."))).toBe(263);
    expect(titleTicketLeftOpen(titled(title, "A follow-up.\nPart of #263."))).toBeNull();
    expect(titleTicketLeftOpen(titled(title, "This is not part of #263."))).toBe(263);
    expect(titleTicketLeftOpen(titled(title, "Part of #2630."))).toBe(263);
  });

  test("is none when the title ends in no ticket", () => {
    expect(titleTicketLeftOpen(titled("From #321's retro: a check"))).toBeNull();
    expect(titleTicketLeftOpen(titled("A fix (#325) and more"))).toBeNull();
  });
});

describe("the ticket a commit closes", () => {
  test("is the one its subject ends in, as a pull request's title says it", () => {
    expect(commitCloses("The journeys wait for the link (#342)\n\nWhy it raced.\n")).toBe(342);
    expect(commitCloses("The journeys wait for the link (#342)")).toBe(342);
  });

  test("is none when a body line says the commit is only part of it", () => {
    expect(commitCloses("A first step (#263)\n\nPart of #263: the rest follows.\n")).toBeNull();
  });

  test("is none when the subject ends in no ticket", () => {
    expect(commitCloses("From #321's retro: a check\n\nIt closes (#325)\n")).toBeNull();
    expect(commitCloses("")).toBeNull();
  });

  test("is read as git's cleanup leaves the message: past blank lines and its comment lines", () => {
    expect(commitCloses("\n\nA fix (#342)\n")).toBe(342);
    expect(
      commitCloses("A fix (#342)\n\n# Please enter the commit message\n# Part of #342\n"),
    ).toBe(342);
    expect(commitCloses("# a template's note\nA fix (#342)\n")).toBe(342);
  });

  test("is read through Windows line ends", () => {
    expect(commitCloses("A fix (#342)\r\n\r\nWhy.\r\n")).toBe(342);
    expect(commitCloses("A first step (#263)\r\n\r\nPart of #263\r\n")).toBeNull();
  });
});
