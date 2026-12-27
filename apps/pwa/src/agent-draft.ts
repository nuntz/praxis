import { type Anchor, followEdit, type PersonMessage, type ToolError } from "@praxis/domain";
import { batch, createSignal, onCleanup, untrack } from "solid-js";
import { keptByContext } from "./by-context.ts";
import type { LateSaid } from "./late-refusals.ts";
import { readNotices } from "./Notices.tsx";
import { online } from "./online.ts";
import { keptIn } from "./reload-loses.ts";
import { readSpend } from "./Spend.tsx";
import { contextTools, unreachableMessage } from "./tools.ts";

/**
 * What the person typed to the Agent in each Context and has not sent, the Message on its way, and
 * what is said of one not sent (sections 8.2 and 8.5). Kept here, by Context, and not by the
 * Conversation's column: a Message is written for the Context it goes to, and can be answered once
 * the column it was sent from has gone, by a switch of Context. It is held in memory only, never
 * stored, and never sent by itself (section 8.8).
 */

/** The Conversation's column now drawn for the Context, for what a Message's answer does there. */
export type ConversationDrawn = {
  /** The person's Message carrying this key, where it is among those shown. */
  messageWith: (key: string) => PersonMessage | undefined;
  /** A Message is accepted: with `again`, a repeat of one that may have been made before. */
  accepted: (message: PersonMessage, again: boolean) => void;
  /**
   * The Message left with no answer is among those shown, and so was made. With `quietly`, found as
   * the person comes back, it is not said to be at work on; `callSince` is whether a Call was
   * started since it was sent, whose Notice is not this Message's to take.
   */
  found: (message: PersonMessage, how: { quietly: boolean; callSince: boolean }) => void;
  /** Read the newest page again, for a Message that may be in it. */
  readNewest: () => void;
  /** Words leave the draft, by `take`: a caret in it stays by what it was typing. */
  cuts: (cut: Anchor, take: () => void) => void;
  /** The problem line's other problem, of a read, a Try again or a Call, goes. */
  endProblem: () => void;
  /** How to take back that problem as it is now, which leaves one set since be. */
  takesProblemBack: () => () => void;
};

/** A Message not sent, the same object for as long as it is said. */
type NotSent = {
  /** With no answer it may have been made, until the Conversation, once read, holds it. */
  maybe: boolean;
  why: string;
};

/** A Message sent from the composer that has no answer, on its way or its call failed. */
type Unanswered = {
  /** The key it was sent with, which it carries once made. */
  key: string;
  /** The words sent: only these, sent again, are the same Message. */
  words: string;
  /**
   * Where the words sent stand in the draft, followed through what is typed meanwhile, so that once
   * it is accepted only they leave the draft: null once the person typed into them.
   */
  span: Anchor | null;
  /** Take off the line what it held as this was sent, or since its call failed, its problem. */
  takeProblemBack: () => void;
  callSince: boolean;
};

/** A Context's words to the Agent, the same for each column drawn for it. */
export const agentDraftIn = keptByContext(createAgentDraft);

function createAgentDraft(context: string) {
  const callTool = contextTools(context);
  const [draft, setDraft] = createSignal("");
  const [sending, setSending] = createSignal(false);
  const [column, setColumn] = createSignal<ConversationDrawn | null>(null);
  // Whether the Conversation was read, or could not be, since its column was drawn: until then a
  // Message left with no answer may be found there, so nothing is said of it.
  const [read, setRead] = createSignal(false);
  // The last Message sent, until it has its answer: kept past a call that failed with none, since
  // the Message may have been made all the same.
  let unanswered: Unanswered | null = null;
  // How many times the Conversation was cleared, so a send knows whether it was while it was out.
  let clears = 0;
  let seenNow: (() => boolean) | null = null;

  const [notSent, setNotSent] = createSignal<NotSent | null>(null);
  // It came, or is said still, since a switch of Context: it is said by name, and what of it is
  // still to be heard is read out beside what the Conversation says.
  const [late, setLate] = createSignal(false);
  // It came with the Agent tab not shown, nor shown since.
  const [unseen, setUnseen] = createSignal(false);
  const [unsaid, setUnsaid] = createSignal(false);
  // What the region read out, the same object for as long as it is said.
  const [readOut, setReadOut] = createSignal<LateSaid | null>(null);

  /** What is said now: with no answer, once the Conversation is read. */
  const standing = () => {
    const now = notSent();
    return now && (!now.maybe || read()) ? now : null;
  };
  /** The same while its line shows: with no network the Conversation shows none. */
  const lineShown = () => (online() ? standing() : null);
  const byName = ({ maybe, why }: NotSent): LateSaid => ({
    what: maybe ? "Your Message may not have been sent." : "Your Message was not sent.",
    why,
  });

  /** Say that the Message was not sent, or may not have been, in the place of what was said. */
  function says(now: NotSent) {
    batch(() => {
      column()?.endProblem();
      setNotSent(now);
      setLate(column() === null);
      setUnseen(!(seenNow?.() && lineShown()));
      setUnsaid(true);
      setReadOut(null);
    });
  }

  /** What the problem line says goes, of a Message or of anything else. */
  function endProblem() {
    batch(() => {
      column()?.endProblem();
      setNotSent(null);
    });
  }

  /** How to take back what the line says now, which leaves what is said since be. */
  function takesProblemBack(): () => void {
    const said = notSent();
    const takeOther = column()?.takesProblemBack();
    return () => {
      if (said !== null && notSent() === said) setNotSent(null);
      takeOther?.();
    };
  }

  /** Take the words of a Message accepted out of the draft. */
  function takeOut(span: Anchor) {
    const { words, cut } = withoutSent(draft(), span);
    const take = () => setDraft(words);
    const drawn = column();
    if (drawn) drawn.cuts(cut, take);
    else take();
  }

  /**
   * Look among the Messages shown for the one sent and left with no answer, by its key: whether it
   * is there, and so was made. It then counts as accepted, its words and its problem gone. Come by
   * itself and not by a press, it moves neither the focus nor the column. One still on its way is
   * left to its call, which answers or looks for it itself.
   */
  function find(): boolean {
    const drawn = column();
    if (unanswered === null || sending() || drawn === null) return false;
    const { key, span, takeProblemBack, callSince } = unanswered;
    const made = drawn.messageWith(key);
    if (made === undefined) return false;
    unanswered = null;
    if (span) takeOut(span);
    takeProblemBack();
    drawn.found(made, { quietly: !read(), callSince });
    return true;
  }

  /**
   * Send the draft as a Message. It stays editable while on its way, and keeps what is typed. Left
   * with no answer before, and sent again unchanged, it goes under the same key, so it is made once.
   */
  async function send() {
    const words = draft();
    if (sending() || words.trim() === "") return;
    const again = unanswered?.words === words ? unanswered : null;
    const sent: Unanswered = {
      key: again?.key ?? crypto.randomUUID(),
      words,
      span: { start: 0, end: words.length },
      takeProblemBack: takesProblemBack(),
      callSince: false,
    };
    const clearsBefore = clears;
    unanswered = sent;
    setSending(true);
    try {
      let result = await callTool("send_message", { words, key: sent.key });
      if (!result.ok && again) {
        // It may be the first send's refusal, remembered, as for a cap raised since: that one made
        // no Message, so the words are sent once more, as a new one.
        sent.key = crypto.randomUUID();
        result = await callTool("send_message", { words, key: sent.key });
      }
      if (result.ok && clears !== clearsBefore) {
        // Cleared while it was out: the Message may have gone with the rest or come after, so it is
        // not placed from the answer but looked for, as one left with none, among those brought
        // since, then in the newest page. That read is not waited for: the words can be sent again
        // meanwhile.
        sent.takeProblemBack();
        setSending(false);
        if (!find()) column()?.readNewest();
        return;
      }
      unanswered = null;
      if (!result.ok) {
        // Refused at the cap, the cap's Notice alone says so, and the draft waits whole for the
        // composer's return as the cap is raised.
        if (readSpendAndNoticesIfRefusedAtCap(result.error)) endProblem();
        else says({ maybe: false, why: result.error.message });
        return;
      }
      if (sent.span) takeOut(sent.span);
      endProblem();
      column()?.accepted(result.value.message, again !== null);
    } catch (error) {
      // No longer on its way, so that it is looked for: the live channel may have brought the
      // Message before its call failed.
      setSending(false);
      if (!find()) {
        says({ maybe: true, why: unreachableMessage(error) });
        sent.takeProblemBack = takesProblemBack();
      }
    } finally {
      setSending(false);
    }
  }

  return {
    draft,
    /** Whether it holds words a reload would lose, or the Context deleted. */
    holdsWords: () => draft().trim() !== "",
    sending,
    send,
    /**
     * The draft changed by the person: the words sent and not answered follow the edit, and typed
     * into and put back as they were, they are the words sent again.
     */
    type(after: string) {
      if (unanswered?.words === after) unanswered.span = { start: 0, end: after.length };
      else if (unanswered?.span) {
        unanswered.span = followEdit(draft(), after, [unanswered.span])[0] ?? null;
      }
      setDraft(after);
    },
    /** What the problem line says of a Message not sent, or null. */
    line() {
      const now = standing();
      if (now === null || !late()) return now?.why ?? null;
      const { what, why } = byName(now);
      return `${what} ${why}`;
    },
    /**
     * Whether a read that fails leaves the line to a Message not sent: one said since a switch, or
     * waiting on that read. Coming back reads the Conversation, which would else take it at once.
     */
    holdsLine: () => notSent() !== null && (late() || standing() === null),
    endProblem,
    /**
     * What is to be said by its reason alone, as it comes in the column drawn, once its line shows:
     * the same object until it is `heard`.
     */
    toSay: () => (late() || !unsaid() ? null : lineShown()),
    heard: () => setUnsaid(false),
    /**
     * Called as the Context is shown, until disposed: whether one coming now is seen, the
     * Conversation being in view.
     */
    seenWhile(conversationShown: () => boolean) {
      seenNow = conversationShown;
      onCleanup(() => {
        if (seenNow === conversationShown) seenNow = null;
      });
    },
    /** The Conversation is in view: what its line says is seen. */
    seen() {
      if (lineShown()) setUnseen(false);
    },
    /** What the Agent tab's name says of a Message not sent and not seen, or nothing. */
    unseen() {
      const now = unseen() ? standing() : null;
      if (now === null) return "";
      return now.maybe ? ", Message may not have been sent" : ", Message not sent";
    },
    /** What came unheard before the person came back, for the region to read out once. */
    late: {
      standing() {
        const said = readOut();
        return said && notSent() ? [{ says: () => said }] : [];
      },
      takeUnsaid(): LateSaid[] {
        const now = column() && late() && unsaid() ? lineShown() : null;
        if (now === null) return [];
        const said = byName(now);
        batch(() => {
          setUnsaid(false);
          setReadOut(said);
        });
        return [said];
      },
    },
    isDrawn: () => column() !== null,
    /**
     * Called in the Conversation's setup: its column is the one drawn until it is disposed. What it
     * gives does nothing after.
     */
    shows(drawn: ConversationDrawn) {
      setColumn(drawn);
      const isShown = () => untrack(column) === drawn;
      onCleanup(() => {
        if (!isShown()) return;
        batch(() => {
          setColumn(null);
          setRead(false);
          setLate(true);
          setReadOut(null);
        });
      });
      return {
        /** Look for the Message left with no answer among those shown. */
        find: () => void (isShown() && untrack(find)),
        /**
         * The newest page was read, or could not be with the network there: a Message left with no
         * answer and not found in it is said now.
         */
        read() {
          if (isShown() && online()) setRead(true);
        },
        /**
         * The Conversation was cleared. A Message left with no answer went too, if it was made, and
         * its key with it: its words are a draft like any other. One still on its way may come
         * after the Clear.
         */
        cleared() {
          clears += 1;
          if (sending()) return;
          unanswered?.takeProblemBack();
          unanswered = null;
        },
        /** A Call is started, which ends what the line said. */
        callStarts() {
          if (unanswered) unanswered.callSince = true;
          endProblem();
        },
      };
    },
  };
}

/** What a reload would lose of the words to the Agent, in the Context named where one is. */
export const draftLoss = (context: string | null) => `Your words to the Agent${keptIn(context)}`;

/**
 * Whether a call was refused for the spend cap. If so the spend and the Notices are read, so the
 * cap's Notice takes the composer's place and shows in Attention at once, and it alone says so:
 * the refusal's own words go in no problem line (section 8.5).
 */
export function readSpendAndNoticesIfRefusedAtCap(error: ToolError): boolean {
  if (!error.in_the_way?.some((thing) => thing.kind === "spend_cap")) return false;
  void readSpend();
  void readNotices();
  return true;
}

/**
 * The draft once a Message sent from it is accepted: the words sent taken out, wherever the person
 * typed meanwhile, with the space that parted them from what was typed before or after them.
 */
function withoutSent(draft: string, sent: Anchor): { words: string; cut: Anchor } {
  const before = draft.slice(0, sent.start);
  const after = draft.slice(sent.end);
  const cut =
    before.trim() === ""
      ? { start: 0, end: draft.length - after.trimStart().length }
      : after.trim() === ""
        ? { start: before.trimEnd().length, end: draft.length }
        : sent;
  return { words: draft.slice(0, cut.start) + draft.slice(cut.end), cut };
}
