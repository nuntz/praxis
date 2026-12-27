import { type Anchor, type EntryNamed, followEdit, type NewLink } from "@praxis/domain";
import { createSignal } from "solid-js";
import type { Aim } from "./next-task.ts";

// What the Journal's composer holds for the person beyond its own Context's screen: its draft,
// which goes with the person to another Context, whether it is to take the caret as it next shows,
// as the shortcut and the share sheet open it, and what was shared into it and not yet added to
// its words (section 8.9), and an Entry refused, for its own Context's composer. None of it is
// stored: a draft is lost with the screen, as before.

/** A link picked in the draft, followed through what is typed after it. */
export type Pick = { to: NewLink["to"]; anchor: Anchor };

/**
 * What the composer's words hold: the words, the links picked in them, and where the Entries
 * refused and put back into them end, while that is known, with the Context they were refused in.
 * The next refused there is put back after them, so they come back in the order sent (section
 * 8.2).
 */
export type Written = { words: string; picks: Pick[]; putBack: PutBack | null };

/** Where the Entries put back into the composer end, and the Context they were refused in. */
type PutBack = { context: string; end: number };

/** Nothing written in the composer, as it is once it sends. */
export const NOTHING_WRITTEN: Written = { words: "", picks: [], putBack: null };

/** One switch of Context that left a draft's links off, as the person is told: an object of its own. */
export type LeftOff = { from: string };

/**
 * The composer's draft as it last showed: the Context it was in, what its words hold, the switch
 * that left links of it off, while the person is still told of it there, and the Project its next
 * Entry is aimed at, if one is.
 */
type Draft = Written & { context: string; leftOff: LeftOff | null; aim: Aim | null };

let kept: Draft | null = null;

/** Keep the composer's draft as it stops showing, in the Context it was in. */
export function keepDraft(draft: Draft) {
  kept = draft;
}

/**
 * The draft the composer shows in a Context: the one kept, its words whichever Context they were
 * written in, since the person may change the Context before sending (section 8.9). Its links
 * come only within the Context they were picked in, since each is to a record there and nothing
 * crosses a Context (ADR 0003): `leftOff` says some were left off as it was brought here, or that
 * this Context, drawn afresh, was still saying so. Its aim, at a Project there, ends with the
 * Context too.
 */
export function takeDraft(context: string): Omit<Draft, "context"> {
  const draft = kept;
  kept = null;
  if (!draft) return { ...NOTHING_WRITTEN, leftOff: null, aim: null };
  const { context: _, ...here } = draft;
  if (draft.context === context) return here;
  const leftOff = here.picks.length > 0 ? { from: draft.context } : null;
  return { ...here, picks: [], leftOff, aim: null };
}

/**
 * What the words hold once changed by one edit: each pick, and where the Entries put back end,
 * follows it, and one the edit typed into or across is lost.
 */
export function edited(written: Written, after: string): Written {
  const { putBack } = written;
  const anchors = written.picks.map((pick) => pick.anchor);
  const followed = followEdit(
    written.words,
    after,
    putBack === null ? anchors : [...anchors, { start: putBack.end, end: putBack.end }],
  );
  const end = followed[anchors.length];
  return {
    words: after,
    picks: written.picks.flatMap((pick, i) => {
      const anchor = followed[i];
      return anchor ? [{ ...pick, anchor }] : [];
    }),
    putBack: putBack && end ? { context: putBack.context, end: end.start } : null,
  };
}

/** What stands between two Entries put back, and between them and what was typed since. */
const BLANK_LINE = "\n\n";

/**
 * The words with an Entry refused in a Context put back, each pick kept on its words: after those
 * put back before it from the same Context, or, with none, or their end lost to an edit across it,
 * ahead of everything, a blank line between each. Words typed on straight after those put back are
 * theirs, so it goes after them, at the next blank line or the end of the words.
 */
export function withPutBack(written: Written, context: string, sent: Sent): Written {
  const { words } = written;
  const end = written.putBack?.context === context ? written.putBack.end : 0;
  const blank = words.indexOf(BLANK_LINE, end);
  const at = end === 0 ? 0 : blank === -1 ? words.length : blank;
  const head = at === 0 ? "" : `${words.slice(0, at)}${BLANK_LINE}`;
  // What stood after where it goes, and the same with the blank line it is put back ahead of.
  const after = words.slice(at);
  const rest = at === 0 && after !== "" ? `${BLANK_LINE}${after}` : after;
  const moved = (by: number) => (pick: Pick) => ({
    ...pick,
    anchor: { start: pick.anchor.start + by, end: pick.anchor.end + by },
  });
  const putBackEnd = head.length + sent.words.length;
  // How far what stood after where it goes moves.
  const since = putBackEnd + rest.length - after.length - at;
  return {
    words: `${head}${sent.words}${rest}`,
    picks: [
      ...written.picks.filter((pick) => pick.anchor.start < at),
      ...sent.picks.map(moved(head.length)),
      ...written.picks.filter((pick) => pick.anchor.start >= at).map(moved(since)),
    ],
    putBack: { context, end: putBackEnd },
  };
}

/** An Entry sent from the composer, held until its answer: all that comes back if it is refused. */
export type Sent = {
  words: string;
  picks: Pick[];
  followingUp: EntryNamed | null;
  aim: Aim | null;
};

/** An Entry sent from a Context's composer and refused, with what refused it, to give back. */
type Refused = { context: string; sent: Sent; problem: string };

const [refused, setRefused] = createSignal<readonly Refused[]>([]);

/**
 * Give an Entry refused back to its own Context's composer: to the one shown, at once, or, the
 * Context switched while it was on its way, to the next one shown there, so it is never lost.
 */
export function giveBack(refusal: Refused) {
  setRefused((waiting) => [...waiting, refusal]);
}

/** The Entries refused in a Context and not yet given back, oldest first, which then are. */
export function takeRefused(context: string): Refused[] {
  const waiting = refused();
  const here = waiting.filter((refusal) => refusal.context === context);
  if (here.length > 0) setRefused(waiting.filter((refusal) => refusal.context !== context));
  return here;
}

const [caretWanted, setCaretWanted] = createSignal(false);
const [shared, setShared] = createSignal<string | null>(null);

/**
 * Have the composer take the caret as it next shows, or now if it is shown: once an Entry's page
 * over it has closed, which may ask first, and keep it (section 8.4).
 */
export function wantComposer() {
  setCaretWanted(true);
}

/** Whether the composer is to take the caret: asked for once, it is told once, and then goes for it. */
export function takeCaret(): boolean {
  if (!caretWanted()) return false;
  setCaretWanted(false);
  return true;
}

/**
 * Add what an app shared to the composer's words as it next shows, or now if it is shown, and have
 * it take the caret, as `wantComposer` does.
 */
export function receiveShared(text: string) {
  setShared((waiting) => (waiting === null ? text : `${waiting}\n${text}`));
  wantComposer();
}

/** What was shared and not yet added to the composer's words, which it then is. */
export function takeShared(): string | null {
  const text = shared();
  if (text !== null) setShared(null);
  return text;
}

/**
 * Words with what was shared added: on a line after a draft already there, which it never
 * replaces (section 8.9).
 */
export function withShared(draft: string, text: string): string {
  if (draft === "") return text;
  return draft.endsWith("\n") ? `${draft}${text}` : `${draft}\n${text}`;
}
