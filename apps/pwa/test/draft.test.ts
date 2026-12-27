import { describe, expect, test } from "bun:test";
import {
  edited,
  giveBack,
  keepDraft,
  type LeftOff,
  NOTHING_WRITTEN as nothing,
  type Pick,
  type Sent,
  takeDraft,
  takeRefused,
  type Written,
  withPutBack,
} from "../src/draft.ts";

// Where Entries refused come back into the Journal's composer (section 8.2): in the order sent,
// ahead of what was typed since, each pick on its words. A journey cannot time two refusals while
// the composer is shown, the second landing between keystrokes.

/** Words with one Person picked in them, as the composer's picker leaves them. */
function picked(before: string, name: string, after = ""): { words: string; picks: Pick[] } {
  const start = before.length;
  const end = start + name.length + 1;
  return {
    words: `${before}@${name} ${after}`,
    picks: [{ to: { kind: "new_person", name }, anchor: { start, end } }],
  };
}

/** An Entry sent and refused, with its words and picks. */
function sent(shape: { words: string; picks: Pick[] }): Sent {
  return { ...shape, followingUp: null, aim: null };
}

/** Each pick's name, read from the words where it is anchored. */
const names = (written: Written) =>
  written.picks.map((pick) => written.words.slice(pick.anchor.start, pick.anchor.end));

/** What the person types at the end of the composer's words, a character at a time. */
const typed = (written: Written, text: string) =>
  [...text].reduce((was, character) => edited(was, `${was.words}${character}`), written);

/** What the composer shows in a Context as the person comes to it, the Entries refused there put back. */
function comingTo(context: string): Written {
  const { words, picks, putBack } = takeDraft(context);
  return takeRefused(context).reduce(
    (written, refusal) => withPutBack(written, context, refusal.sent),
    {
      words,
      picks,
      putBack,
    },
  );
}

/** Words typed with a Person picked as they are typed, as the composer's picker does. */
function typedPicking(written: Written, before: string, name: string): Written {
  const words = typed(written, before);
  const [pick] = picked(words.words, name).picks;
  return { ...typed(words, `@${name} `), picks: [...words.picks, pick as Pick] };
}

const first = sent(picked("Met ", "Cy"));
const second = sent(picked("Rang ", "Dee", "about the van"));

describe("Entries refused, put back into the composer", () => {
  test("one comes back as before: ahead of what was typed since, a blank line between", () => {
    const back = withPutBack(typedPicking(nothing, "Then ", "Eve"), "home", first);
    expect(back.words).toBe("Met @Cy \n\nThen @Eve ");
    expect(names(back)).toEqual(["@Cy", "@Eve"]);
  });

  test("two refused with the composer shown come back in the order sent, ahead of what was typed since", () => {
    let written = typed(nothing, "Then");
    written = withPutBack(written, "home", first);
    written = typed(written, " the van");
    written = withPutBack(written, "home", second);
    expect(written.words).toBe("Met @Cy \n\nRang @Dee about the van\n\nThen the van");
    expect(names(written)).toEqual(["@Cy", "@Dee"]);
  });

  test("into an empty composer, they come back in the order sent", () => {
    const written = withPutBack(withPutBack(nothing, "home", first), "home", second);
    expect(written.words).toBe("Met @Cy \n\nRang @Dee about the van");
    expect(names(written)).toEqual(["@Cy", "@Dee"]);
  });

  test("what was typed since keeps its picks, and words added after the first come after the second", () => {
    let written = withPutBack(nothing, "home", first);
    written = typedPicking(written, "\n\nThen ", "Eve");
    written = withPutBack(written, "home", second);
    expect(written.words).toBe("Met @Cy \n\nRang @Dee about the van\n\nThen @Eve ");
    expect(names(written)).toEqual(["@Cy", "@Dee", "@Eve"]);
  });

  test("an edit within the first Entry's words keeps the second after it", () => {
    let written = withPutBack(nothing, "home", first);
    written = edited(written, `Today ${written.words}`);
    written = withPutBack(written, "home", second);
    expect(written.words).toBe("Today Met @Cy \n\nRang @Dee about the van");
    expect(names(written)).toEqual(["@Cy", "@Dee"]);
  });

  test("words typed on straight after the first are its own, and the second comes after them", () => {
    let written = withPutBack(typed(nothing, "Then"), "home", first);
    written = edited(written, written.words.replace("@Cy \n\n", "@Cy today\n\n"));
    written = withPutBack(written, "home", second);
    expect(written.words).toBe("Met @Cy today\n\nRang @Dee about the van\n\nThen");
    expect(names(written)).toEqual(["@Cy", "@Dee"]);
  });

  test("an edit across where the first ends loses it, and the second goes first, as one alone does", () => {
    let written = withPutBack(typed(nothing, "Then"), "home", first);
    written = edited(written, written.words.replace(" \n\n", "; "));
    written = withPutBack(written, "home", second);
    expect(written.words).toBe("Rang @Dee about the van\n\nMet @Cy; Then");
    expect(names(written)).toEqual(["@Dee", "@Cy"]);
  });

  test("two refused after a switch to another Context come back in the order sent on return to their own", () => {
    // Sent from Home, both refused while the person writes in Work, which they bring back home.
    giveBack({ context: "home", sent: first, problem: "Praxis refused it." });
    giveBack({ context: "home", sent: second, problem: "Praxis refused it." });
    keepDraft({
      context: "work",
      ...typedPicking(nothing, "Then ", "Eve"),
      leftOff: null,
      aim: null,
    });
    const written = comingTo("home");
    expect(written.words).toBe("Met @Cy \n\nRang @Dee about the van\n\nThen @Eve ");
    // The draft's link was to a record of Work, and stayed there.
    expect(names(written)).toEqual(["@Cy", "@Dee"]);
  });

  test("one put back before a switch, the next refused while away comes after it", () => {
    keepDraft({
      context: "home",
      ...withPutBack(typed(nothing, "Then"), "home", first),
      leftOff: null,
      aim: null,
    });
    giveBack({ context: "home", sent: second, problem: "Praxis refused it." });
    const written = comingTo("home");
    expect(written.words).toBe("Met @Cy \n\nRang @Dee about the van\n\nThen");
    expect(names(written)).toEqual(["@Cy", "@Dee"]);
  });

  test("one put back before a trip to another Context and back, the next refused comes after it", () => {
    keepDraft({
      context: "home",
      ...withPutBack(typed(nothing, "Then"), "home", first),
      leftOff: null,
      aim: null,
    });
    const away = comingTo("work");
    keepDraft({ context: "work", ...typed(away, " the van"), leftOff: null, aim: null });
    giveBack({ context: "home", sent: second, problem: "Praxis refused it." });
    const written = comingTo("home");
    expect(written.words).toBe("Met @Cy \n\nRang @Dee about the van\n\nThen the van");
    // The first's link was to a record of Home, and left off on the way through Work.
    expect(names(written)).toEqual(["@Dee"]);
  });

  test("words put back in one Context and brought to another are what was written there, and one refused there goes ahead of them", () => {
    keepDraft({
      context: "home",
      ...withPutBack(typed(nothing, "Then"), "home", first),
      leftOff: null,
      aim: null,
    });
    const away = sent(picked("Paid ", "Fay"));
    giveBack({ context: "work", sent: away, problem: "Praxis refused it." });
    const written = comingTo("work");
    expect(written.words).toBe("Paid @Fay \n\nMet @Cy \n\nThen");
    expect(names(written)).toEqual(["@Fay"]);
  });
});

describe("a draft whose links were left off", () => {
  const linking = () => typedPicking(nothing, "Then ", "Eve");
  const kept = (context: string, written: Written, leftOff: LeftOff | null) =>
    keepDraft({ ...written, context, leftOff, aim: null });

  test("says so in the Context it is brought to, and not where its links were picked", () => {
    kept("home", linking(), null);
    expect(takeDraft("home").leftOff).toBeNull();
    kept("home", linking(), null);
    expect(takeDraft("work").leftOff).not.toBeNull();
  });

  test("says so once: not at a later switch with the same words, there or back", () => {
    kept("home", linking(), null);
    const away = takeDraft("work");
    kept("work", away, away.leftOff);
    const back = takeDraft("home");
    expect(back.leftOff).toBeNull();
    kept("home", back, back.leftOff);
    expect(takeDraft("work").leftOff).toBeNull();
  });

  test("says so still where its Context is drawn afresh, as by a new time zone, as the same thing said", () => {
    kept("home", linking(), null);
    const away = takeDraft("work");
    kept("work", away, away.leftOff);
    expect(takeDraft("work").leftOff).toBe(away.leftOff);
  });

  test("says so again once links picked since are left off too", () => {
    kept("home", linking(), null);
    const away = takeDraft("work");
    kept("work", typedPicking(away, "and ", "Dee"), null);
    expect(takeDraft("home").leftOff).not.toBeNull();
  });
});
