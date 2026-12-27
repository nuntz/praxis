import type {
  AgentMessage,
  Anchor,
  CallEnd,
  ClockFold,
  LiveTools,
  Message,
  MessagesPage,
  PersonMessage,
  RunFailure,
  RunNotice,
  ToolError,
} from "@praxis/domain";
import { followEdit, runTranscriptName } from "@praxis/domain";
import ArrowUp from "lucide-solid/icons/arrow-up";
import MicIcon from "lucide-solid/icons/mic";
import MicOffIcon from "lucide-solid/icons/mic-off";
import PhoneIcon from "lucide-solid/icons/phone";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { DeviceCall } from "./call.ts";
import { followInputMethod, leaveField, onBoxKey } from "./composer-keys.ts";
import { partIntoDays } from "./days.tsx";
import { FoldChevron } from "./design/Fold.tsx";
import { Peer, PeerBody } from "./design/Peer.tsx";
import { download } from "./Export.tsx";
import { followNewest } from "./follow-newest.tsx";
import { growWithWords } from "./grow-with-words.ts";
import { HeldChangeItem, useHeldChanges } from "./HeldChanges.tsx";
import { focusIn, focusInOrLost, handFocus } from "./hand-focus.ts";
import { CONVERSATION_COMPOSER, ComposerKey } from "./keys.tsx";
import { type Current, latestRead } from "./latest-read.ts";
import { useLive } from "./live-context.ts";
import { pointerHovers, sidePanel } from "./media.ts";
import { capWords, readNotices } from "./Notices.tsx";
import { online } from "./online.ts";
import { afterClicks } from "./press.ts";
import { type LinkFollowed, linkFollower } from "./RecordLink.tsx";
import { ToolsUsed, toolsUsed } from "./RunFold.tsx";
import { reloadLoses } from "./reload-loses.ts";
import { holdPlace, takeLanded } from "./reload-place.ts";
import { CapLink } from "./SettingsLink.tsx";
import { CapNotice, readSpend, spend } from "./Spend.tsx";
import { showEarlier } from "./show-earlier.ts";
import { callDeploymentTool, unreachableMessage, useCallTool } from "./tools.ts";
import { spokenWords, Words, WordsBeingWritten } from "./Words.tsx";
import type { RecordShown } from "./where-now.ts";

const moneyFormat = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumSignificantDigits: 2,
});

/**
 * The kinds of the Briefs and Reviews the current Context's Conversation shows that are not yet
 * read, at most one of each: the Agent tab carries its dot for them, and names them (section 8.5).
 */
const [unread, setUnread] = createSignal<ClockFold["kind"][]>([]);

export { unread as unreadBriefs };

/**
 * Whether the current Context's Conversation shows its composer, which offline, at the cap and in a
 * Call it does not: the skip link to it shows only while it does (section 8.11).
 */
const [composerShown, setComposerShown] = createSignal(false);

export { composerShown as conversationComposerShown };

/**
 * Whether a Call goes on on this Device in the current Context: the Agent tab carries its mark,
 * Settings' top bar says so, and the Context switcher says switching ends it (section 8.5).
 */
const [callGoing, setCallGoing] = createSignal(false);

export { callGoing as conversationCallGoing };

/**
 * What the Conversation says out of sight (section 8.11), each time once: through one region the
 * screen keeps at its own level, outside the Conversation's column, so it is heard while the column
 * is hidden behind a phone's tab or the side panel's. The same words said again,
 * as a second Message's "Agent working", are said again.
 */
const [said, setSaid] = createSignal<{ text: string } | null>(null);

export { said as conversationSaid };

/** Say these words through the screen's one region, once, as the Conversation says anything. */
const say = (text: string) => setSaid({ text });

/**
 * A problem shown on a line that is no live region of its own, and said through the screen's one
 * region as it comes (section 8.11), as the Conversation's other words are. Offline the line is
 * hidden with all of the Conversation but its Notice on the network, which says what it would: the
 * problem is said once its line shows again, should it still be the problem then.
 */
function problemLine() {
  const [problem, changeProblem] = createSignal<string | null>(null);
  // Counts each time the line was set, so what is taken back is what it held then, and not another
  // call's problem since in the same words.
  let sets = 0;
  const setProblem = (words: string | null) => {
    sets += 1;
    changeProblem(words);
  };
  // Shown while its line was hidden, and not said.
  let unsaid: string | null = null;
  createEffect(
    on(
      () => (online() ? problem() : null),
      (shown) => {
        if (problem() !== unsaid) unsaid = null;
        if (shown === null || shown !== unsaid) return;
        unsaid = null;
        say(shown);
      },
      { defer: true },
    ),
  );
  return {
    problem,
    /** Show it, or none, and say nothing: as a Call's voice says its own. */
    setProblem,
    /** Show it, and say it as it comes, or once its line shows again. */
    showProblem(words: string) {
      setProblem(words);
      unsaid = online() ? null : words;
      if (unsaid === null) say(words);
    },
    /** How to take back what the line holds now, which leaves it be once it was set again. */
    takesProblemBack(): () => void {
      const now = sets;
      return () => {
        if (sets === now) setProblem(null);
      };
    },
  };
}

/**
 * The Conversation with the Agent in the current Context (section 8.5): every Message, scrollable
 * to the start, and the composer that sends one. The Agent's answer is shown as it is written, and
 * a Run's calls fold under the Message it left. Without the model's key there is no Agent, and the
 * Conversation says so in place of its composer; at the spend cap, the cap's Notice and a way to
 * the cap in settings take the composer's place, and without a network a Notice saying so. A
 * person's Message whose Run failed keeps a Notice under it, and the newest a way to try again.
 * With the voice key and an Agent a Call starts from the Call button in the header, shown but not
 * pressable offline or at the cap, saying why. On this Device while a Call goes on the header is
 * a status bar with the time so far, and the composer gives way to Mute and End (section 6). With
 * the side panel, its tabs keep the head line, and the Call button or the bar takes a line of its
 * own under them.
 */
export function Conversation(props: {
  contextId: string;
  contextName: string | undefined;
  /**
   * The zone the Context's times are shown in, by which the Messages are parted into days: its
   * own, or before its settings are read, the Offline Copy's or the Device's.
   */
  timeZone: string | undefined;
  /** Whether it is in view, and not behind another tab or Settings. */
  shown: boolean;
  /** Show a record a Run changed where it is now, on the main screen or in the Trash. */
  onShowRecord: (shown: RecordShown) => void;
  /**
   * An answer, or a failed Run's Notice, has come, which the Agent tab marks while it is not
   * shown (section 8.5).
   */
  onArrived: () => void;
  /** The Conversation was cleared, so nothing that came before is left to see. */
  onCleared: () => void;
  /** The side panel's tabs, at the header's start from 720px to 1799px (section 8.1). */
  tabs?: JSX.Element;
}) {
  const callTool = useCallTool();
  const live = useLive();
  // Oldest first, as shown. `list_messages` gives newest first, a page at a time.
  const [messages, setMessages] = createStore<Message[]>([]);
  const [earlierCursor, setEarlierCursor] = createSignal<string | null>(null);
  const [agent, setAgent] = createSignal<MessagesPage["agent"] | null>(null);
  // The answer being written in the Run going now, all of it so far.
  const [writing, setWriting] = createSignal<string | null>(null);
  // How many tool calls the Run going now has made, with the person's Message it answers.
  const [toolsSoFar, setToolsSoFar] = createSignal<LiveTools | null>(null);
  const { problem, setProblem, showProblem, takesProblemBack } = problemLine();
  const [voice, setVoice] = createSignal<MessagesPage["voice"]>("no_key");
  // The Call going on this Device in this Context, and while one is being set up.
  const [call, setCall] = createSignal<DeviceCall | null>(null);
  const [calling, setCalling] = createSignal(false);
  const [muted, setMuted] = createSignal(false);
  // Why the last Call ended, when it was not the person's tap: a Notice, never a Message. It is
  // about the last Call, so the next Message sent or the next Call started takes it away.
  const [callEnded, setCallEnded] = createSignal<string | null>(null);
  createEffect(() => setCallGoing(call() !== null));
  onCleanup(() => setCallGoing(false));
  // A reload ends a Call going: the box under the Release button offers to end it first.
  reloadLoses(() =>
    call()
      ? {
          says: "Reloading ends the Call.",
          ends: {
            offer: "Reload once the Call is over, or end it now.",
            end: () => call()?.hangUp() ?? Promise.resolve(),
          },
        }
      : null,
  );
  onCleanup(() => setSaid(null));
  // One link is followed at a time, whichever Run's fold it is in, and none leads anywhere once the
  // person left the Conversation, for another tab, for Settings or for another Context, come back to
  // it or not; nor, with it still in view, once they pressed outside it or gave the focus to
  // anything but a fold, as to a composer, where what they type would go to what the link opened.
  const follow = linkFollower(callTool, { lead: (where) => props.onShowRecord(where), say });
  createEffect(() => {
    if (!props.shown) follow(null);
  });
  onMount(() => {
    const dropOutside = (kept: string) => (event: Event) => {
      if (event.target instanceof Element && !event.target.closest(kept)) follow(null);
    };
    const pressed = dropOutside("#conversation");
    const focused = dropOutside(".run-calls");
    document.addEventListener("pointerdown", pressed);
    document.addEventListener("focusin", focused);
    onCleanup(() => {
      document.removeEventListener("pointerdown", pressed);
      document.removeEventListener("focusin", focused);
    });
  });
  onCleanup(() => follow(null));
  // The answer whose item, once shown, reads it out (section 8.11): an answer to the person's own
  // Message, outside a Call.
  const [toAnnounce, setToAnnounce] = createSignal<string | null>(null);
  function announce(words: string) {
    // Once only, should its item be drawn again.
    setToAnnounce(null);
    say(`The Agent answered: ${words}`);
  }
  // The Call's controls and its button, which take the focus as a Call starts and ends.
  let muteButton: HTMLButtonElement | undefined;
  let callButton: HTMLButtonElement | undefined;
  let callControls: HTMLElement | undefined;
  // The list of Messages, whose items "Show earlier Messages" hands the focus to.
  let messageList: HTMLOListElement | undefined;
  // The Messages open at their newest, beside the composer (section 8.1). With no network none
  // is shown, and the column is back where it was once one is. Jump to latest says how many
  // arrived and hands the focus it held to the composer, as the Journal's does.
  const column = followNewest({
    items: () => messages,
    anchored: online,
    arrivalsSaid: (count) =>
      count === 1 ? "1 new Message." : `${count.toLocaleString()} new Messages.`,
    handOnTo: () => document.getElementById(CONVERSATION_COMPOSER),
    // An answer placed under the Message it answers, above the newest, has arrived too.
    countPlacedAmong: true,
  });
  // The ids of the Agent's Messages that arrived on the live channel, each read from its top once
  // shown, unlike those read with a page, as the Conversation opens at its end (section 8.1).
  const arrivedLive = new Set<string>();
  // Parted into days in the Context's zone, each caption inside the list so the column sees it
  // change size.
  const { DayStart } = partIntoDays(() => props.timeZone);
  /**
   * When the Message at this place was made, for its day: the person's when sent, a Brief's or a
   * Review's when taken. An answer carries no time of its own and falls on the day of what it
   * answers, the Message before it; none is known before the first one that has a time. The place
   * after the last is the answer being written, which falls on the day of the last that has one.
   */
  function madeAt(index: number): string | undefined {
    for (let at = index; at >= 0; at--) {
      const message = messages[at];
      if (message?.from === "person") return message.at;
      if (message?.clock) return message.clock.taken;
    }
    return undefined;
  }

  /**
   * Whether a newest page read again holds an answer, or a failed Run's Notice, not yet shown: come
   * while the live channel was down, as on a phone asleep, it is not brought again. What the page
   * holds from before the first Message shown is only older, as where one has gone since.
   */
  function bringsUnheard(page: Message[]): boolean {
    const shownAs = (message: Message) => messages.find((shown) => shown.id === message.id);
    const from = page.findIndex((message) => shownAs(message) !== undefined);
    return page.slice(Math.max(from, 0)).some((message) => {
      const before = shownAs(message);
      if (message.from === "person") return newNotice(message, before) !== null;
      return message.clock === null && before === undefined;
    });
  }

  // The first page read is the Conversation as it opens: nothing in it has come since.
  let opened = false;
  /**
   * The newest page, read afresh, the last read's answer winning: a burst of changes to Tasks
   * while a Brief is shown reads it several times (CODING_STANDARDS.md, Reads and changes).
   */
  const newest = latestRead(async (current) => {
    // What is shown as the read is sent, told apart from what is placed while it is out.
    const shownBefore = new Set(messages.map((message) => message.id));
    const page = await readPage(current);
    if (page === null) return;
    const read = (message: Message) => page.messages.some((each) => each.id === message.id);
    const wasShown = (message: Message) => shownBefore.has(message.id);
    const unheard = opened && bringsUnheard(page.messages);
    opened = true;
    // Holding none of the Messages shown, the page may be of a Conversation cleared while the
    // channel was down: only what it brings is left to see.
    if (messages.length > 0 && messages.every((message) => wasShown(message) && !read(message))) {
      props.onCleared();
    }
    if (unheard) props.onArrived();
    // Holding none of the Messages shown as it was sent, as one read once more than a page was
    // said elsewhere does, the page is newer than all of them: it replaces them, as a Conversation
    // cleared is read afresh, and the earlier pages read from its cursor bring them back in order,
    // an earlier page read while it was out too. What was placed after them meanwhile, the live
    // channel's or the person's own, and it does not hold, is kept once, after it.
    if (!messages.some((message) => wasShown(message) && read(message))) {
      const from = messages.findIndex(wasShown);
      // What was shown going, the column opens at its newest, as on opening the Conversation, and
      // counts none of the page as arriving below.
      if (from !== -1) column.toNewest();
      const kept = messages
        .slice(Math.max(from, 0))
        .filter((message) => !wasShown(message) && !read(message));
      setMessages(reconcile([...page.messages, ...kept], { key: "id" }));
      setEarlierCursor(page.next_cursor);
      findUnanswered();
      return;
    }
    // Reconciled by id into what is shown, so each Message still there keeps its item: the focus
    // stays in it, and an open fold stays open. Earlier pages shown stay above it, and what the
    // live channel brought meanwhile is kept once, after it.
    const first = messages.findIndex(read);
    const above = messages.slice(0, first).filter((each) => !read(each));
    const after = messages.slice(first).filter((each) => !read(each));
    setMessages(reconcile([...above, ...page.messages, ...after], { key: "id" }));
    // Earlier Messages kept above go on from where they were read to.
    if (above.length === 0) setEarlierCursor(page.next_cursor);
    findUnanswered();
  });
  /**
   * The page before the earliest shown, read from where the Conversation reads on as it is sent,
   * the last asked winning. Cleared meanwhile, the Conversation no longer reads on from there, so
   * the answer is dropped and nothing more is read; a Message gone meanwhile has the page read
   * again, so it does not come back. The newest page read meanwhile may have moved the cursor, as
   * one reaching further back does once a Message is gone: the page is read again from where the
   * Conversation now reads on, so the press is never lost.
   */
  const earlier = latestRead(async (current) => {
    for (let from = earlierCursor(); from !== null; from = earlierCursor()) {
      const asked = from;
      const page = await readPage(() => current() && earlierCursor() === asked, asked);
      if (page !== null) {
        // An earlier page goes above, keeping what is in view where it was, as the button above
        // it goes once there is nothing earlier.
        column.keepPlace(() => {
          setMessages((shown) => [
            ...page.messages.filter((read) => !shown.some((message) => message.id === read.id)),
            ...shown,
          ]);
          setEarlierCursor(page.next_cursor);
        });
        findUnanswered();
        return;
      }
      // Overtaken by a later read or a change, which reads it again itself, or not read, which the
      // problem shows. Else the cursor moved, and the page is read on from where it is now.
      if (!current() || earlierCursor() === asked) return;
    }
  });

  /**
   * A page of Messages, oldest first, with the cursor that reads on from it: the newest, or the
   * one before a cursor. Null once `current` no longer holds, or when it could not be read, which
   * is shown as the problem.
   */
  async function readPage(
    current: Current,
    cursor?: string,
  ): Promise<{ messages: Message[]; next_cursor: string | null } | null> {
    try {
      const result = await callTool("list_messages", cursor === undefined ? {} : { cursor });
      if (!current()) return null;
      // Said once: refused afresh in the same words while they still show, nothing more is said.
      if (!result.ok) {
        if (problem() !== result.error.message) showProblem(result.error.message);
        return null;
      }
      setAgent(result.value.agent);
      setVoice(result.value.voice);
      return { messages: result.value.items.toReversed(), next_cursor: result.value.next_cursor };
    } catch (error) {
      const why = unreachableMessage(error);
      if (current() && problem() !== why) showProblem(why);
      return null;
    }
  }

  /**
   * A Message now whole: in its place by its id, or where a reload would show it. An answer goes
   * under the person's Message it answers, after any answer already there for it, since Messages
   * sent in quick succession wait for their Runs one after another (section 5.2); anything else,
   * or an answer to a Message not shown, goes after the others as the newest. A new Brief or
   * Review replaces one of its kind not yet read (section 5.4).
   */
  function place(message: Message) {
    // What was being written is the answer to the oldest Message waiting: its answer, or its Run
    // failing, ends it. A failure read again, of a Message answered long ago, leaves it be.
    if (message.from === "agent" || (message.notice !== null && waiting()[0]?.id === message.id)) {
      setWriting(null);
    }
    // Its Run's calls are counted no longer once it has an answer or a Notice: a Run trying it
    // again counts its own from the first.
    const settled = message.from === "agent" ? message.answers : message.notice && message.id;
    if (settled && toolsSoFar()?.answers === settled) setToolsSoFar(null);
    // A Run that ended counts what it spent, which may bring the warning or the cap, and may have
    // found the key refused or taken: a failed one's Notice comes on the person's Message.
    if (
      (message.from === "agent" && message.run.ended !== null) ||
      (message.from === "person" && message.notice !== null)
    ) {
      void readSpend();
      void readNotices();
    }
    const at = messages.findIndex((shown) => shown.id === message.id);
    // A failed Run's Notice is said as it comes, once: never as the newest page is read again, and
    // not in a Call, where the voice says it. It has come all the same.
    const notice = newNotice(message, messages[at]);
    if (notice !== null) {
      props.onArrived();
      if (!call()) say(FAILED[notice.failure]);
    }
    if (at !== -1) return setMessages(at, reconcile(message, { key: "id" }));
    // An answer has come, in a Call too; a Brief or a Review is unread until the server says not.
    if (message.from === "agent" && message.clock === null) props.onArrived();
    // Read out once shown, unless a Brief or a Review, or in a Call, where the voice speaks it.
    if (message.from === "agent" && message.clock === null && !call()) setToAnnounce(message.id);
    if (message.from === "agent") arrivedLive.add(message.id);
    const replacing = message.from === "agent" ? message.clock : null;
    const answered = message.from === "agent" ? message.answers : null;
    setMessages((shown) => {
      const kept = shown.filter(
        (placed) =>
          !(
            replacing &&
            placed.from === "agent" &&
            placed.clock?.kind === replacing.kind &&
            !placed.clock.read
          ),
      );
      const after =
        answered === null
          ? -1
          : kept.findLastIndex(
              (placed) =>
                placed.id === answered || (placed.from === "agent" && placed.answers === answered),
            );
      return after === -1 ? [...kept, message] : kept.toSpliced(after + 1, 0, message);
    });
  }

  /**
   * Praxis has shown a Brief or a Review in a focused window: say so, so it is read on every
   * Device. It is shown read here once the server has said so.
   */
  async function shown(message: AgentMessage): Promise<void> {
    try {
      const result = await callTool("note_shown", { message: message.id });
      if (!result.ok) return;
      const at = messages.findIndex((placed) => placed.id === message.id);
      const placed = messages[at];
      if (placed?.from === "agent" && placed.clock) {
        setMessages(at, reconcile({ ...placed, clock: { ...placed.clock, read: true } }));
      }
    } catch (error) {
      // Not shown as a problem: the next time it is in view, it is noted again.
      unreachableMessage(error);
    }
  }

  createEffect(() => {
    const kinds = messages.flatMap((message) =>
      message.from === "agent" && message.clock?.read === false ? [message.clock.kind] : [],
    );
    setUnread((["brief", "review"] as const).filter((kind) => kinds.includes(kind)));
  });
  onCleanup(() => setUnread([]));

  /**
   * The person's Message as a tool answered with it, sent or tried again. The live channel may
   * have brought it already, and newer: a Run can fail before the answer arrives. So it is placed
   * only where it is not shown, or where what is shown is the Run it says it replaced.
   */
  function placeAnswered(message: PersonMessage, replacing?: string) {
    const shown = messages.find((placed) => placed.id === message.id) as PersonMessage | undefined;
    if (shown === undefined || (replacing !== undefined && shown.notice?.run === replacing)) {
      place(message);
    }
  }

  /**
   * The person's Messages the Agent is still at work on, oldest first: each sent, with neither an
   * answer naming it nor a Notice. Runs go one after another (section 5.2), so once a Message has
   * either, every one before it has had its Run, answered or not, and only those after it wait. A
   * Brief or a Review answers none, so it is passed over. The oldest is the one being answered,
   * its answer being written or not.
   */
  const waiting = createMemo(() => {
    const answered = new Set(
      messages.flatMap((message) => (message.from === "agent" ? [message.answers] : [])),
    );
    const settled = messages.findLastIndex(
      (message) =>
        message.from === "person" && (message.notice !== null || answered.has(message.id)),
    );
    return messages.slice(settled + 1).filter((message) => message.from === "person");
  });
  const agentWorking = () => waiting().length > 0;
  /**
   * Where "Agent working" stands: under the oldest Message waiting, where its answer will appear,
   * or once that answer is being written, under the next.
   */
  const workingUnder = () => waiting()[writing() === null ? 0 : 1]?.id;
  /**
   * What "Agent working" says where it stands: how many times the Run answering that Message has
   * used a tool so far, once one call has ended (section 8.5). Each call counts, as a long Run is
   * told from a stuck one by them, so it says tool uses: its fold, once it ends, counts the tools
   * themselves ("1 tool used"), and a call is never named so, since a Call is spoken.
   */
  const workingWords = () => {
    const tools = toolsSoFar();
    if (tools === null || tools.answers !== workingUnder()) return AGENT_WORKING;
    const uses = tools.count === 1 ? "1 tool use" : `${tools.count.toLocaleString()} tool uses`;
    return `${AGENT_WORKING} · ${uses} so far`;
  };
  /** Where the answer being written shows: under the Message it answers, the oldest waiting. */
  const writingUnder = () => (writing() === null ? undefined : waiting()[0]?.id);

  /** The newest of the person's Messages: only its Run can be tried again. */
  const newestOfPerson = createMemo(() =>
    messages.findLast((message) => message.from === "person"),
  );

  /** Try the failed Run under the person's Message again: whether it was. */
  async function retry(message: PersonMessage): Promise<boolean> {
    // Read before the call: the Message is the one shown, which the live channel may change
    // while the call is out, as when the Run tried again fails before its answer arrives.
    const failed = message.notice?.run;
    if (failed === undefined) return false;
    try {
      const result = await callTool("retry_run", { run: failed });
      if (!result.ok) {
        // Refused at the cap, the cap's Notice alone says so.
        if (readSpendAndNoticesIfRefusedAtCap(result.error)) setProblem(null);
        else showProblem(result.error.message);
        return false;
      }
      setProblem(null);
      placeAnswered(result.value.message, failed);
      return true;
    } catch (error) {
      showProblem(unreachableMessage(error));
      return false;
    }
  }

  // The composer's draft, held here and not by the composer, so it comes back as the composer does
  // after the network, a Call or the cap. It is held in memory only, never stored, and never sent
  // by itself (section 8.8).
  const [draft, setDraft] = createSignal("");
  // Held while the composer gives way to a Notice too, so a reload would lose it all the same.
  reloadLoses(() => (draft().trim() !== "" ? "Your words to the Agent" : null));
  const [sending, setSending] = createSignal(false);
  // The last Message sent, until it has its answer: kept past a call that failed with none, since
  // the Message may have been made all the same.
  let unanswered: Unanswered | null = null;
  // How many times the Conversation was cleared, so a send knows whether it was while it was out.
  let clears = 0;

  /**
   * The draft changed by the person: the words sent and not answered follow the edit, and typed
   * into and put back as they were, they are the words sent again.
   */
  function changeDraft(after: string) {
    if (unanswered?.words === after) unanswered.span = { start: 0, end: after.length };
    else if (unanswered?.span) {
      unanswered.span = followEdit(draft(), after, [unanswered.span])[0] ?? null;
    }
    setDraft(after);
  }

  /**
   * Take the words of a Message accepted out of the draft. The composer, if shown and typed in
   * meanwhile, keeps its caret by what it was typing, not at the end the field's new words put it.
   */
  function takeOut(span: Anchor) {
    const { words, cut } = withoutSent(draft(), span);
    const field = document.getElementById(CONVERSATION_COMPOSER);
    const typing = field instanceof HTMLTextAreaElement && field === document.activeElement;
    const [start, end] = typing ? [field.selectionStart, field.selectionEnd] : [0, 0];
    setDraft(words);
    if (typing) field.setSelectionRange(pastCut(start, cut), pastCut(end, cut));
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
        if (!findUnanswered()) void newest.read();
        return;
      }
      unanswered = null;
      if (!result.ok) {
        // Refused at the cap, the cap's Notice alone says so, and the draft waits whole for the
        // composer's return as the cap is raised.
        if (readSpendAndNoticesIfRefusedAtCap(result.error)) setProblem(null);
        else showProblem(result.error.message);
        return;
      }
      if (sent.span) takeOut(sent.span);
      setProblem(null);
      setCallEnded(null);
      const { message } = result.value;
      column.toNewest();
      if (again && !messages.some((shown) => shown.id === message.id)) {
        void showSentBefore(message);
        return;
      }
      placeAnswered(message);
      sayWorkingOn(message.id);
    } catch (error) {
      // No longer on its way, so that it is looked for: the live channel may have brought the
      // Message before its call failed.
      setSending(false);
      if (!findUnanswered()) {
        showProblem(unreachableMessage(error));
        sent.takeProblemBack = takesProblemBack();
      }
    } finally {
      setSending(false);
    }
  }

  /**
   * Show a Message sent before, given again to a repeat and not brought since. It may have been
   * answered meanwhile, and others said after it, so the newest page is read, which holds it in its
   * place, with its answer. That page not read, it goes after the others, as one just sent; but
   * with a later one shown it is not the newest, and a page read later brings it in its place.
   */
  async function showSentBefore(message: PersonMessage) {
    const clearsBefore = clears;
    await newest.read();
    if (clears !== clearsBefore) return;
    const overtaken = messages.some((shown) => shown.from === "person" && shown.at > message.at);
    if (!overtaken) placeAnswered(message);
    sayWorkingOn(message.id);
  }

  /** Say the Agent is at work on a Message sent, unless its answer or its Notice came first. */
  function sayWorkingOn(message: string) {
    if (waiting().some((waits) => waits.id === message)) say(AGENT_WORKING);
  }

  /**
   * Look among the Messages shown for the one sent and left with no answer, by its key: whether it
   * is there, and so was made. It then counts as accepted, its words and its problem gone. Come by
   * itself and not by a press, it moves neither the focus nor the column. One still on its way is
   * left to its call, which answers or looks for it itself.
   */
  function findUnanswered(): boolean {
    if (unanswered === null || sending()) return false;
    const { key, span, takeProblemBack, callSince } = unanswered;
    const made = messages.find((message) => message.from === "person" && message.key === key);
    if (made === undefined) return false;
    unanswered = null;
    if (span) takeOut(span);
    takeProblemBack();
    if (!callSince) setCallEnded(null);
    sayWorkingOn(made.id);
    return true;
  }

  // At the cap the composer gives way to a Notice. Whether the cap is reached is the spend's to say,
  // read for the whole screen.
  const capReached = () => spend()?.notice === "cap_reached";

  /**
   * What the foot of the Conversation shows, in place of the composer or as it: no Agent, no
   * network, the cap reached, or the composer, when a Message can be sent and a Run tried again.
   */
  const foot = (): MessagesPage["agent"] | "offline" | "cap_reached" | "composer" | null => {
    // With no network the Conversation says only that it needs one, read or not (section 8.8).
    if (!online()) return "offline";
    const there = agent();
    if (there !== "available") return there;
    return capReached() ? "cap_reached" : "composer";
  };

  // A Notice that takes the composer's place takes the focus the composer held, and the composer
  // takes it back as it returns, so the next Tab goes on from where the person was (section 8.5):
  // only while the focus is still in the foot, or lost with what held it there.
  let footArea: HTMLDivElement | undefined;
  let footNotice: HTMLElement | undefined;
  let noticeHeldFocus = false;
  const holdNotice = (element: HTMLElement) => {
    footNotice = element;
    // Given the focus from outside too, as a phone's Agent tab gives it when the screen widens.
    element.addEventListener("focus", () => {
      noticeHeldFocus = true;
    });
  };
  createEffect(
    on(
      foot,
      (now, before) => {
        if (noticeHeldFocus && !focusInOrLost(footArea)) noticeHeldFocus = false;
        if (noticeHeldFocus && now !== "composer") {
          // Read out as the focus comes to it, so it is said no more than that.
          footNotice?.focus({ preventScroll: true });
        } else if (noticeHeldFocus && !call()) {
          noticeHeldFocus = false;
          focusComposer();
        } else if (before !== null && before !== undefined) {
          // Come while the person was elsewhere, it is said, once (section 8.11).
          const words = footSaid(now);
          if (words !== null) say(words);
        }
      },
      { defer: true },
    ),
  );
  /**
   * What the network gone or the cap reached is said in, as they take the composer's place; never
   * in a Call, whose end says why it ended, nor after one ended at the cap, which said so.
   */
  function footSaid(now: ReturnType<typeof foot>): string | null {
    if (call() || calling()) return null;
    if (now === "offline") return NO_NETWORK;
    const spent = spend();
    if (now !== "cap_reached" || spent === null) return null;
    if (callEnded() === callEndedWords("cap_reached", null)) return null;
    return capWords({ ...spent, notice: "cap_reached" });
  }

  /**
   * What the Call button in the header shows (section 8.5): nothing without the voice key or an
   * Agent, or while a Call goes on here, whose status bar takes the header's place; why it cannot
   * be pressed offline or at the cap; else that a Call can start.
   */
  const callOffer = (): CallOffer | null => {
    if (call() || voice() !== "available" || agent() !== "available") return null;
    if (!online()) return "offline";
    return capReached() ? "cap_reached" : "ready";
  };
  /** Why the Call button cannot be pressed, shown under it in words. */
  const noCall = () => {
    const offer = callOffer();
    return offer === null || offer === "ready" ? null : NO_CALL[offer];
  };

  /**
   * Start a Call in this Context. What the person says is sent as spoken Messages, each placed as
   * a typed one is, and the Agent's answers are passed back to be spoken.
   */
  async function startCall(): Promise<void> {
    if (calling() || call()) return;
    // A start that gave the Call button the focus, by the keyboard, a click or a tap, hands it to
    // the Call's Mute once its controls show; a Safari tap, which gives it none, leaves it be.
    const held = focusIn(callButton);
    setCalling(true);
    if (unanswered) unanswered.callSince = true;
    setCallEnded(null);
    setProblem(null);
    try {
      const started = await DeviceCall.start(callTool, {
        ask: async (words) => {
          try {
            const result = await callTool("send_message", { words, spoken: true });
            if (!result.ok) {
              // The voice says why under its handover, so the screen's region does not; on the
              // screen, the cap's Notice alone does.
              if (!readSpendAndNoticesIfRefusedAtCap(result.error))
                setProblem(result.error.message);
              return { refused: result.error.message };
            }
            placeAnswered(result.value.message);
            column.toNewest();
            return { message: result.value.message.id };
          } catch (error) {
            const why = unreachableMessage(error);
            setProblem(why);
            return { refused: why };
          }
        },
        failed: (notice) => FAILED[notice.failure],
        ended: ({ ended, reason, record }) => {
          // The focus in the Call's controls, which go, comes back to the Call button.
          const fromControls = callControls?.contains(document.activeElement) ?? false;
          setCall(null);
          setMuted(false);
          if (fromControls) callButton?.focus({ preventScroll: true });
          const why = callEndedWords(record?.ended ?? ended, record?.provider_reason ?? reason);
          setCallEnded(why);
          if (why !== null) say(why);
          // A Call counts toward the month's spend, which may now near or reach the cap.
          void readSpend();
          void readNotices();
        },
        // Its end reported once the network was back: its Notice, while it still shows, says why
        // from its record, which the object may have made meanwhile, and the Call is counted.
        recorded: (record) => {
          if (record.ended !== null && callEnded() !== null && !call() && !calling()) {
            // Said again only when the record tells of another end than this Device saw.
            const why = callEndedWords(record.ended, record.provider_reason);
            if (why !== null && why !== callEnded()) say(why);
            setCallEnded(why);
          }
          void readSpend();
          void readNotices();
        },
      });
      if (started instanceof DeviceCall && switched) {
        // Switched away while it was being set up: it ended with the Context it was started in.
        void started.switchedAway();
      } else if (typeof started === "string") {
        showProblem(started);
      } else if (!(started instanceof DeviceCall)) {
        // Refused at the cap, whose Notice alone says so, or for the voice key, whose standing
        // Notice the Deployment now holds.
        if (!readSpendAndNoticesIfRefusedAtCap(started)) showProblem(started.message);
        void readNotices();
      } else {
        // Read before the Call's controls take the button's place: the focus may have moved on.
        const handOn = held && focusInOrLost(callButton);
        setCall(started);
        if (handOn) muteButton?.focus({ preventScroll: true });
        say(onACall(props.contextName));
      }
    } catch (error) {
      showProblem(unreachableMessage(error));
    } finally {
      setCalling(false);
    }
  }

  // A Call belongs to the Context it was started in: switching away ends it, as the switcher said,
  // and one still being set up is ended once it is.
  let switched = false;
  onCleanup(() => {
    switched = true;
    void call()?.switchedAway();
  });

  // Read once the live channel is open, so a Message added meanwhile is either read or brought.
  // Opened by a reload into a Release, the column is scrolled where it was (section 8.8), earlier
  // pages read until its Message is shown, but never more Messages than were shown then.
  onMount(async () => {
    const landed = takeLanded("conversation", props.contextId);
    await live.ready;
    await newest.read();
    if (landed === null) return;
    const shown = () => messages.some((message) => message.id === landed.item);
    while (!shown() && messages.length < landed.shown && earlierCursor() !== null) {
      const from = earlierCursor();
      await earlier.read();
      if (earlierCursor() === from) break;
    }
    requestAnimationFrame(() => column.toAnchor(landed));
  });
  holdPlace(() => ({ conversation: column.anchor() }));
  onCleanup(
    live.listen({
      answer: setWriting,
      tools: setToolsSoFar,
      message: (message) => {
        place(message);
        findUnanswered();
        call()?.answer(message);
      },
      // Gone, a Message is not brought back by a page read before it went.
      gone: (id) => {
        newest.changed();
        earlier.changed();
        setMessages((shown) => shown.filter((message) => message.id !== id));
      },
      // Cleared, from this Device or another: every Message is gone, and the Conversation starts
      // afresh from the newest page, read again, which holds what was said since.
      cleared: async () => {
        clears += 1;
        // A Message left with no answer went too, if it was made, and its key with it: its words
        // are a draft like any other. One still on its way may come after the Clear.
        if (!sending()) {
          unanswered?.takeProblemBack();
          unanswered = null;
        }
        setMessages([]);
        setEarlierCursor(null);
        setWriting(null);
        setToolsSoFar(null);
        props.onCleared();
        await newest.read();
      },
      // A Brief or Review says how many of the Tasks it names have been finished since: a change to
      // a Task may change that, so the newest page is read again while one is shown.
      changed: async (change) => {
        const briefShown = messages.some((message) => message.from === "agent" && message.clock);
        if (briefShown && change.effects.some((effect) => effect.kind === "task")) {
          await newest.read();
        }
      },
      // What was said while the channel was down is not replayed: the newest page is read. A
      // count of a Run that ended meanwhile goes; one still going is given again as it opens.
      rejoined: async () => {
        setToolsSoFar(null);
        await newest.read();
      },
    }),
  );

  return (
    <Peer
      id="conversation"
      title="Conversation"
      tabs={props.tabs}
      aside={
        <>
          <Show when={callOffer()}>
            {(offer) => (
              <CallButton
                ref={(element) => {
                  callButton = element;
                }}
                contextName={props.contextName}
                offer={offer()}
                starting={calling()}
                onStart={() => void startCall()}
              />
            )}
          </Show>
          {/* With the side panel, the Call's bar takes the line under its tabs. */}
          <Show when={sidePanel() && call()}>
            {(going) => (
              <CallBar
                contextName={props.contextName}
                since={going().since}
                muted={muted()}
                workingWords={agentWorking() ? workingWords() : null}
              />
            )}
          </Show>
        </>
      }
    >
      <Show when={noCall()}>
        {(why) => (
          <p id={CALL_UNAVAILABLE} class="call-unavailable">
            {why()}
          </p>
        )}
      </Show>
      <Show when={!sidePanel() && call()}>
        {(going) => (
          <CallBar
            contextName={props.contextName}
            since={going().since}
            muted={muted()}
            workingWords={agentWorking() ? workingWords() : null}
          />
        )}
      </Show>
      <PeerBody ref={column.scroller} reachedAs="Messages">
        <Show when={online() && earlierCursor()}>
          <button
            type="button"
            class="quiet conversation-earlier"
            onClick={(event) =>
              void showEarlier({
                button: event.currentTarget,
                shown: () => messages,
                read: earlier.read,
                itemOf: (id) =>
                  messageList?.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`),
              })
            }
          >
            Show earlier Messages
          </button>
        </Show>
        {/* Read with an Agent and holding nothing, it says so. With none, the Worker answers no
            Message whatever the Conversation keeps, so it is not known to be empty (section 5.8). */}
        <Show
          when={online() && agent() === "available" && messages.length === 0 && writing() === null}
        >
          <p class="peer-empty">
            Nothing said to the Agent in {props.contextName ?? "this Context"} yet.
          </p>
        </Show>
        {/* With no network nothing of the Conversation is shown, an unread Brief included. */}
        <ol
          class="message-list"
          // biome-ignore lint/a11y/noRedundantRoles: drawn with no numbers, a list is no longer one to Safari and VoiceOver unless it says so.
          role="list"
          aria-label="Messages"
          hidden={!online()}
          ref={(element) => {
            messageList = element;
            column.content(element);
          }}
        >
          <For each={messages}>
            {(message, index) => (
              <>
                <DayStart at={madeAt(index())} before={madeAt(index() - 1)} />
                <Show
                  when={message.from === "agent" ? (message as AgentMessage) : null}
                  fallback={
                    <PersonMessageItem
                      contextId={props.contextId}
                      message={message as PersonMessage}
                      canRetry={message.id === newestOfPerson()?.id && foot() === "composer"}
                      onRetry={retry}
                    />
                  }
                >
                  {(answer) => (
                    <AgentMessageItem
                      contextId={props.contextId}
                      message={answer()}
                      announce={toAnnounce() === answer().id}
                      onAnnounce={announce}
                      timeZone={props.timeZone}
                      onFollow={follow}
                      onShown={shown}
                      onArrived={(element) => {
                        if (arrivedLive.delete(answer().id))
                          column.readFromTop(element, answer().id);
                      }}
                      onFold={column.keepStill}
                    />
                  )}
                </Show>
                {/* Under the Message it answers, on its day, where it will stand once written. */}
                <Show when={writingUnder() === message.id && writing()}>
                  {(words) => <AnswerBeingWritten words={words()} ref={column.readFromTop} />}
                </Show>
                {/* Sent, and nothing of its answer yet: where the answer will appear, the Agent is at work. */}
                <Show when={workingUnder() === message.id}>
                  <AgentWorking words={workingWords()} />
                </Show>
              </>
            )}
          </For>
          {/* Being written with no Message shown waiting for it: after the others, on the last one's day. */}
          <Show when={waiting().length === 0 && writing()}>
            {(words) => (
              <>
                <DayStart at={madeAt(messages.length)} before={madeAt(messages.length - 1)} />
                <AnswerBeingWritten words={words()} ref={column.readFromTop} />
              </>
            )}
          </Show>
        </ol>
      </PeerBody>
      <div
        class="peer-foot"
        ref={(element) => {
          footArea = element;
        }}
      >
        <column.JumpToLatest />
        {/* With no network the notice below says what a call that could not be made would. */}
        {/* Said through the screen's region as it came, so it is no live region of its own. */}
        <Show when={foot() !== "offline" && problem()}>
          {(message) => <p class="problem">{message()}</p>}
        </Show>
        <Show when={foot() === "no_key"}>
          <p class="notice" tabIndex={-1} ref={holdNotice}>
            There is no Agent here: this Deployment's configuration gives no key for its model. The
            Journal works as ever.
          </p>
        </Show>
        <Show when={foot() === "model_has_no_price"}>
          <p class="notice" tabIndex={-1} ref={holdNotice}>
            There is no Agent here: this Deployment's configuration names a model Praxis ships no
            price for. The Journal works as ever.
          </p>
        </Show>
        <Show when={foot() === "unavailable"}>
          <p class="notice" tabIndex={-1} ref={holdNotice}>
            This Conversation cannot be opened under this release of Praxis, so the Agent answers
            nothing here. Nothing in the Journal is touched, and it works as ever. Clearing the
            Conversation in this Context's settings starts it afresh.
          </p>
        </Show>
        <Show when={foot() === "offline"}>
          <p class="notice" tabIndex={-1} ref={holdNotice}>
            {NO_NETWORK}
          </p>
        </Show>
        <Show when={foot() === "cap_reached"}>
          <div class="cap-reached" tabIndex={-1} ref={holdNotice}>
            <CapNotice />
            <CapLink />
          </div>
        </Show>
        <Show when={callEnded()}>{(why) => <p class="notice">{why()}</p>}</Show>
        {/* A Call going keeps its controls at the cap too, so it can always be ended. With no
            network it has ended (section 6). */}
        <Show when={call()}>
          {(going) => (
            <CallControls
              ref={(element) => {
                callControls = element;
              }}
              muteRef={(element) => {
                muteButton = element;
              }}
              contextName={props.contextName}
              muted={muted()}
              onMute={(on) => {
                going().mute(on);
                setMuted(going().muted);
              }}
              onEnd={() => void going().hangUp()}
            />
          )}
        </Show>
        <Show when={foot() === "composer" && !call()}>
          <MessageComposer
            contextName={props.contextName}
            words={draft()}
            sending={sending()}
            onWords={changeDraft}
            onSend={() => void send()}
            onLeave={(heldFocus) => {
              noticeHeldFocus = heldFocus && foot() !== "composer";
            }}
          />
        </Show>
      </div>
    </Peer>
  );
}

/**
 * Why a Call ended, as the Notice in the Conversation's foot says it, or null for the person's own
 * tap or a switch to another Context, whose switcher said so, which need none: as the object's record says, or, when the object could not be reached,
 * as this Device saw it. The provider's reason is its own word for it.
 */
function callEndedWords(ended: CallEnd, reason: string | null): string | null {
  switch (ended) {
    case "hung_up":
    case "switched":
      return null;
    case "lost":
      return "The Call ended: the connection to the voice provider was lost.";
    case "left":
      return "The Call ended when Praxis was left: the tab hidden, the screen locked or the network gone.";
    case "silence":
      return "The Call ended after two minutes in which nothing was said.";
    case "replaced":
      return "The Call ended: another Call was started in this Deployment.";
    case "no_sign_of_life":
      return "The Call ended: Praxis heard nothing from this Device for 45 seconds.";
    case "cap_reached":
      return "The Call ended: this month's spend reached its cap.";
    case "provider_ended":
      break;
  }
  switch (reason) {
    case "expired":
      return "The Call ended: it reached the voice provider's two-hour limit.";
    case "content":
      return "The Call ended: the voice provider's safety filter ended it.";
    default:
      return "The Call ended: the voice provider ended it.";
  }
}

/** What the Call's status bar says it is, and the screen says as it starts. */
function onACall(contextName: string | undefined): string {
  return contextName ? `On a Call in ${contextName}` : "On a Call";
}

/** What the Conversation says in place of its composer with no network (section 8.8). */
const NO_NETWORK =
  "No network: the Conversation needs one. The Agent can be reached again once this Device is back online.";

/** What the Call button offers where it shows: a Call, or why none can start. */
type CallOffer = "ready" | keyof typeof NO_CALL;

/** Why the Call button cannot be pressed, in the words it is described by and shown under it. */
const NO_CALL = {
  offline: "Calls need the network.",
  cap_reached: "No Call can start: this month's spend reached its cap.",
} as const;

/** The id of the words under the Call button saying why it cannot be pressed. */
const CALL_UNAVAILABLE = "call-unavailable";

/**
 * The Call button in the Conversation's header (section 8.5): the phone icon and "Call", on a phone
 * too. Offline or at the cap it is shown but cannot be pressed, and is described by
 * why, in the words shown under it: it stays focusable, so the reason is heard as well as seen.
 * While a Call is set up it is busy, not unavailable: drawn at full strength, named "Starting a
 * Call", and a press does nothing.
 */
function CallButton(props: {
  ref: (element: HTMLButtonElement) => void;
  contextName: string | undefined;
  offer: CallOffer;
  starting: boolean;
  onStart: () => void;
}) {
  const name = () => {
    const what = props.starting ? "Starting a Call" : "Start a Call";
    return props.contextName ? `${what} with the Agent in ${props.contextName}` : what;
  };
  const why = () => (props.offer === "ready" ? null : NO_CALL[props.offer]);
  return (
    <button
      ref={props.ref}
      type="button"
      class="call-button"
      aria-label={name()}
      title={why() ?? name()}
      aria-disabled={why() !== null ? "true" : undefined}
      aria-busy={props.starting ? "true" : undefined}
      aria-describedby={why() === null ? undefined : CALL_UNAVAILABLE}
      onClick={() => {
        if (why() === null && !props.starting) props.onStart();
      }}
    >
      <PhoneIcon size={18} aria-hidden="true" />
      {props.starting ? "Starting…" : "Call"}
    </button>
  );
}

/** A length of time as a clock shows it, in minutes and seconds, and hours once there are any. */
function timeSoFar(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const two = (part: number) => String(part).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = two(Math.floor(seconds / 60) % 60);
  return hours > 0 ? `${hours}:${minutes}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/**
 * The status bar that takes the Conversation's header's place on the Device in a Call (section
 * 8.5): on a Call in this Context, the time so far, counted on this Device's clock, and what holds:
 * the microphone off, then the Agent at work on what was handed over, or with neither, that what
 * is said is kept.
 */
function CallBar(props: {
  contextName: string | undefined;
  since: number;
  muted: boolean;
  /** What "Agent working" says, while the Agent is at work on what was handed over. */
  workingWords: string | null;
}) {
  const [now, setNow] = createSignal(Date.now());
  const tick = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(tick));
  /** Each thing that holds, in turn; only with none, that what is said is kept as Messages. */
  const holds = () => {
    const held = [
      ...(props.muted ? ["Muted"] : []),
      ...(props.workingWords === null ? [] : [props.workingWords]),
    ];
    return held.length > 0 ? held : ["what you say is kept as Messages"];
  };
  return (
    <div class="call-bar">
      <span class="call-dot" aria-hidden="true" />
      <div class="call-bar-words">
        <p class="call-bar-title">{onACall(props.contextName)}</p>
        <p class="call-bar-meta">
          {/* A timer is not read out as it changes, so the second hand says nothing. */}
          <span role="timer">{timeSoFar(now() - props.since)}</span> · {holds().join(" · ")}
        </p>
      </div>
    </div>
  );
}

/**
 * The Call's controls, which the Conversation's composer gives way to on the Device in the Call
 * (section 6): mute, which turns the microphone off while the Call goes on, and End, on solid
 * `warn`, the phone icon turned, each a round button with its words under it. Mute takes the focus
 * when the Call is started from the keyboard.
 */
function CallControls(props: {
  ref: (element: HTMLElement) => void;
  muteRef: (element: HTMLButtonElement) => void;
  contextName: string | undefined;
  muted: boolean;
  onMute: (muted: boolean) => void;
  onEnd: () => void;
}) {
  return (
    <section
      ref={props.ref}
      class="call-controls"
      aria-label={props.contextName ? `Call in ${props.contextName}` : "Call"}
    >
      <button
        ref={props.muteRef}
        type="button"
        class="call-control mute"
        aria-pressed={props.muted}
        onClick={() => props.onMute(!props.muted)}
      >
        {/* Its name stays Mute; the microphone shows on or off, and the Call bar says "Muted". */}
        <span class="call-control-round">
          <Show when={props.muted} fallback={<MicIcon size={24} aria-hidden="true" />}>
            <MicOffIcon size={24} aria-hidden="true" />
          </Show>
        </span>
        Mute
      </button>
      <button type="button" class="call-control end" onClick={() => props.onEnd()}>
        <span class="call-control-round">
          <PhoneIcon size={26} aria-hidden="true" />
        </span>
        End Call
      </button>
    </section>
  );
}

/** Put the focus in the Conversation's composer, with no scroll. */
function focusComposer(): void {
  document.getElementById(CONVERSATION_COMPOSER)?.focus({ preventScroll: true });
}

/**
 * Whether a call was refused for the spend cap. If so the spend and the Notices are read, so the
 * cap's Notice takes the composer's place and shows in Attention at once, and it alone says so:
 * the refusal's own words go in no problem line (section 8.5).
 */
function readSpendAndNoticesIfRefusedAtCap(error: ToolError): boolean {
  if (!error.in_the_way?.some((thing) => thing.kind === "spend_cap")) return false;
  void readSpend();
  void readNotices();
  return true;
}

/** The Notice of a failed Run a Message brings that it did not hold as last shown, or null. */
function newNotice(message: Message, before: Message | undefined): RunNotice | null {
  if (message.from !== "person" || message.notice === null) return null;
  const known = before?.from === "person" && before.notice?.run === message.notice.run;
  return known ? null : message.notice;
}

/** Why a Run failed, as the Notice under the person's Message says it. */
const FAILED: Record<RunFailure, string> = {
  model_unavailable:
    "The model could not be reached, so the Agent did not answer. Your Message is kept.",
  key_refused:
    "The model's provider refused this Deployment's key, so the Agent did not answer. Your Message is kept.",
  request_refused:
    "The model's provider refused Praxis's request, so the Agent did not answer. Your Message is kept.",
  model_declined:
    "The model declined to answer, so the Agent did not answer. Your Message is kept, and rewording it may get an answer.",
};

/**
 * The Agent's answer as it is being written, all of it so far, an image not loaded: its item, as
 * `ref`, is read from its top as it grows (section 8.1).
 */
function AnswerBeingWritten(props: { words: string; ref: (element: HTMLLIElement) => void }) {
  return (
    <li ref={props.ref} class="message from-agent writing" aria-busy="true">
      <span class="message-from">Agent</span>
      <WordsBeingWritten words={props.words} />
    </li>
  );
}

/** What stands where an answer will appear while nothing of it is written yet. */
const AGENT_WORKING = "Agent working";

/**
 * Where an answer will appear while nothing of it is written yet: the Agent is at work, and how
 * many tools it has used so far. The count is drawn, never read out as it changes: "Agent working"
 * is said once, as the Message is sent (section 8.11).
 */
function AgentWorking(props: { words: string }) {
  return (
    <li class="message from-agent agent-working">
      <span class="message-from">Agent</span>
      <p class="agent-working-words">{props.words}</p>
    </li>
  );
}

/**
 * A Message from the person, shown as typed. While its Run has failed, a Notice under it, outside
 * its bubble, says why, which is not a Message, with a way to try again on the newest (section
 * 8.5), and after it a way to save the failed Run's transcript, for debugging.
 */
function PersonMessageItem(props: {
  contextId: string;
  message: PersonMessage;
  canRetry: boolean;
  /** Try its failed Run again: whether it was. */
  onRetry: (message: PersonMessage) => Promise<boolean>;
}) {
  const [retrying, setRetrying] = createSignal(false);
  return (
    <li
      class="message from-person"
      data-item={props.message.id}
      data-testid="message"
      // Focusable by script alone, as "Show earlier Messages" hands it on: no Tab stop of its own.
      tabIndex={-1}
    >
      <div class="message-bubble">
        <span class="message-from">
          You
          {/* Said in a Call, not typed: the mark is the screen's, never part of what was said. */}
          <Show when={props.message.spoken}>
            <span class="message-spoken">
              <MicIcon size={12} aria-hidden="true" />
              Spoken
            </span>
          </Show>
        </span>
        <p class="message-words">{props.message.words}</p>
      </div>
      <Show when={props.message.notice}>
        {(notice) => (
          <div class="run-notice">
            <p class="notice">{FAILED[notice().failure]}</p>
            <Show when={props.canRetry}>
              <button
                type="button"
                class="quiet"
                disabled={retrying()}
                onClick={async (event) => {
                  // Tried again, it takes its Notice away, and the focus it held goes to the
                  // composer (section 8.5).
                  setRetrying(true);
                  try {
                    await handFocus(
                      event.currentTarget,
                      () => props.onRetry(props.message),
                      document.getElementById(CONVERSATION_COMPOSER),
                      { preventScroll: true },
                    );
                  } finally {
                    setRetrying(false);
                  }
                }}
              >
                Try again
              </button>
            </Show>
            <SaveTranscript contextId={props.contextId} run={notice().run} />
          </div>
        )}
      </Show>
    </li>
  );
}

/**
 * Call `then` once the element is shown in a focused window: on the screen, in a window that has
 * the focus and is not hidden. A column or tab not shown is not on the screen.
 */
function whenShown(element: Element, then: () => void): () => void {
  let inView = false;
  let done = false;
  const check = () => {
    if (done || !inView || !document.hasFocus() || document.visibilityState !== "visible") return;
    done = true;
    then();
  };
  const observer = new IntersectionObserver((entries) => {
    inView = entries.some((entry) => entry.isIntersecting);
    check();
  });
  observer.observe(element);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    observer.disconnect();
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}

const CLOCK_NAMED: Record<ClockFold["kind"], string> = { brief: "Brief", review: "Review" };

/**
 * What a Brief or a Review says of itself: when it was taken, and what has been finished since. Its
 * time is the time of day alone, in the Context's zone, as the caption above it says its day there.
 */
function ClockHeading(props: { clock: ClockFold; timeZone: string | undefined }) {
  const finished = () => props.clock.finished_since;
  const taken = () =>
    new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: props.timeZone }).format(
      new Date(props.clock.taken),
    );
  return (
    <p class="clock-taken">
      <strong>{CLOCK_NAMED[props.clock.kind]}</strong>, taken{" "}
      <time datetime={props.clock.taken}>{taken()}</time>
      <Show when={finished() > 0}>
        .{" "}
        {finished() === 1
          ? "A Task it names has been finished since."
          : `${finished()} Tasks it names have been finished since.`}
      </Show>
    </p>
  );
}

/** The most words of an answer read out (section 8.11): a longer one is read as its opening. */
const READ_OUT_WORDS = 40;

/**
 * What a screen reader is told of an answer drawn in `shown`: all of it, with its pauses, when it
 * is short; else its first paragraph, cut at 40 words, and that there is more, so a long answer
 * never queues an hour of speech.
 */
function readOut(shown: Element): string {
  const whole = spokenWords(shown);
  if (whole.split(" ").length <= READ_OUT_WORDS) return whole;
  const first = shown.firstElementChild;
  const opening = (first ? spokenWords(first) : whole).split(" ").slice(0, READ_OUT_WORDS);
  return `${opening.join(" ")} … and more in the Conversation.`;
}

/** A Message from the Agent, shown as an Entry's words are, with its Run's calls folded under it. */
function AgentMessageItem(props: {
  contextId: string;
  message: AgentMessage;
  /** The zone the Context's times are shown in. */
  timeZone: string | undefined;
  /** Follow a link in its Run's fold to where the record is now. */
  onFollow: (link: LinkFollowed) => void;
  /** A Brief or Review not yet read has been shown in a focused window. */
  onShown: (message: AgentMessage) => void;
  /** A new answer, to be read out once shown (section 8.11). */
  announce: boolean;
  onAnnounce: (words: string) => void;
  /** Its item is shown, to be read from its top if it arrived on the live channel (section 8.1). */
  onArrived: (item: HTMLLIElement) => void;
  /** Its fold is about to open or close, which keeps the column where it is. */
  onFold: () => void;
}) {
  const run = () => props.message.run;
  const heldChanges = useHeldChanges();
  // A Held Change the Run left waits here, where the Agent left it, until it is made, cancelled or
  // lapses, and is then said to have gone until the person next acts (section 8.5).
  const leftForTap = () =>
    run()
      .calls.flatMap((call) => call.effects)
      .filter((effect) => effect.kind === "held_change" && effect.what === "made")
      .flatMap((effect) => heldChanges.find(effect.id) ?? []);
  let item!: HTMLLIElement;
  onMount(() => {
    props.onArrived(item);
    // Read out as rendered, so a screen reader hears the words and not their Markdown.
    if (props.announce) {
      const shown = item.querySelector(":scope > .words");
      const words = shown ? readOut(shown) : "";
      if (words) props.onAnnounce(words);
    }
    if (props.message.clock?.read !== false) return;
    onCleanup(whenShown(item, () => props.onShown(props.message)));
  });
  return (
    <li
      ref={item}
      class="message from-agent"
      classList={{ unread: props.message.clock?.read === false }}
      data-item={props.message.id}
      data-testid="message"
      // Focusable by script alone, as "Show earlier Messages" hands it on: no Tab stop of its own.
      tabIndex={-1}
    >
      <span class="message-from">Agent</span>
      <Show when={props.message.clock}>
        {(clock) => <ClockHeading clock={clock()} timeZone={props.timeZone} />}
      </Show>
      <Show when={props.message.words}>
        <Words words={props.message.words} images="never" testId="words" />
      </Show>
      <For each={leftForTap()}>
        {(held) => <HeldChangeItem held={held} timeZone={props.timeZone} />}
      </For>
      {/* Opened, it shows the Run's calls, and once it has ended, what it cost. */}
      <Show when={run().calls.length > 0 || run().cost !== null}>
        <details class="run-calls">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: a summary is the fold's own button; its click, from a pointer, a tap, Return or Space, comes before the fold opens or closes. */}
          <summary class="fold-words" onClick={() => props.onFold()}>
            {toolsUsed(run().calls)}
            <Show when={run().ended === null}> so far</Show>
            <FoldChevron />
          </summary>
          <Show when={run().calls.length > 0}>
            <ToolsUsed calls={run().calls} onFollow={props.onFollow} />
          </Show>
          <Show when={run().cost !== null}>
            <p class="run-cost">Cost {moneyFormat.format(run().cost ?? 0)}</p>
          </Show>
          <Show when={run().ended !== null}>
            <SaveTranscript contextId={props.contextId} run={run().id} />
          </Show>
        </details>
      </Show>
    </li>
  );
}

/**
 * Save one Run as a file, for debugging (section 5.8): what the Agent was given, said and called.
 * It is the only way the Conversation's text leaves Praxis, and only the person's tap saves one.
 */
function SaveTranscript(props: { contextId: string; run: string }) {
  const [saving, setSaving] = createSignal(false);
  const { problem, setProblem, showProblem } = problemLine();

  async function save() {
    setSaving(true);
    try {
      const result = await callDeploymentTool("save_run_transcript", {
        context_id: props.contextId,
        run_id: props.run,
      });
      if (!result.ok) return showProblem(result.error.message);
      setProblem(null);
      download(
        new Blob([JSON.stringify(result.value, null, 2)], { type: "application/json" }),
        runTranscriptName(result.value),
      );
    } catch (error) {
      showProblem(unreachableMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div class="run-transcript">
      <button type="button" class="text-act" disabled={saving()} onClick={() => void save()}>
        {saving() ? "Saving the transcript…" : "Save this Run's transcript"}
      </button>
      {/* Said through the screen's region as it came, so it is no live region of its own. */}
      <Show when={problem()}>{(message) => <p class="problem">{message()}</p>}</Show>
    </div>
  );
}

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
  /** Whether a Call was started since, whose Notice, once it ends, is not this Message's to take. */
  callSince: boolean;
};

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

/** Where a place in the draft is once a stretch of it is cut out: one inside it goes to its start. */
function pastCut(at: number, cut: Anchor): number {
  if (at <= cut.start) return at;
  return at >= cut.end ? at - (cut.end - cut.start) : cut.start;
}

/**
 * The Conversation's composer, which sends a Message to the Agent and nothing else (ADR 0022). Its
 * words are the Conversation's draft, which outlives it.
 */
function MessageComposer(props: {
  contextName: string | undefined;
  words: string;
  /** A Message is on its way: Send is off, and the words can still be changed. */
  sending: boolean;
  onWords: (words: string) => void;
  onSend: () => void;
  /** It goes, given way to a Notice or a Call: whether the focus was in it as it went. */
  onLeave: (heldFocus: boolean) => void;
}) {
  const canSend = () => !props.sending && props.words.trim() !== "";
  // At rest, with nothing written and the focus elsewhere, it folds to one line (section 8.2).
  const [focused, setFocused] = createSignal(false);
  const folded = () => !focused() && props.words === "";
  // The field's name, which its label shortens to "To the Agent in <Context>" on the screen.
  const named = () =>
    props.contextName ? `Message the Agent in ${props.contextName}` : "Message the Agent";
  setComposerShown(true);
  onCleanup(() => setComposerShown(false));
  // Read as it goes, before it is taken off the screen, while the focus is still where it was.
  let form!: HTMLFormElement;
  let field!: HTMLTextAreaElement;
  onCleanup(() => props.onLeave(focusIn(form)));
  const inputMethod = followInputMethod();

  return (
    <div class="composer-area">
      <form
        ref={form}
        class="composer"
        data-folded={folded() ? "" : undefined}
        // Focusable by script alone, for Escape from the field (section 8.2): no Tab stop of its own.
        tabIndex={-1}
        onKeyDown={(event) => onBoxKey(event, field)}
        onFocusIn={() => setFocused(true)}
        onFocusOut={(event) => {
          const form = event.currentTarget;
          afterClicks(() => setFocused(form.contains(document.activeElement)));
        }}
        onSubmit={(event) => {
          event.preventDefault();
          // Send is off while its Message is on its way, which would leave the focus on the page:
          // where the pointer hovers it goes back to the words, ready for the next Message, as
          // Enter keeps it. On a touch screen it does not, so the keyboard closes (section 8.2).
          if (pointerHovers()) field.focus();
          props.onSend();
        }}
      >
        {/* Colour never carries the Context alone: the composer names it, as the Journal's does. */}
        <label for={CONVERSATION_COMPOSER} class="composer-label">
          <span class="composer-label-words">
            {props.contextName ? `To the Agent in ${props.contextName}` : "Message the Agent"}
          </span>
          <ComposerKey shown={folded()} letter="m" />
        </label>
        <div class="composer-row">
          <textarea
            ref={(element) => {
              field = element;
              growWithWords(element, () => props.words);
            }}
            id={CONVERSATION_COMPOSER}
            aria-label={named()}
            rows={2}
            aria-keyshortcuts="m"
            // Where there is hover Enter sends; on a touch screen Return starts a line and Send
            // sends, so a Message typed on a phone can hold several (section 8.1).
            enterkeyhint={pointerHovers() ? "send" : "enter"}
            // biome-ignore lint/plugin: the draft, not a record read again: it changes only as the person types and as a Message sent from it is taken out, the caret kept.
            value={props.words}
            onInput={(event) => props.onWords(event.currentTarget.value)}
            onCompositionEnd={(event) => inputMethod.ended(event.timeStamp)}
            onKeyDown={(event) => {
              // Not an input method's Return, which confirms what is being composed, nor its
              // Escape, which puts away what is being composed. Asked of every keydown, so only the
              // first after a composition is passed over.
              const composed = inputMethod.owns(event);
              if (event.key === "Enter" && !event.shiftKey && !composed && pointerHovers()) {
                event.preventDefault();
                props.onSend();
              } else leaveField(event, composed, form);
            }}
          />
          {/* A well-known action, so its icon stands alone (section 8.11). */}
          <button
            type="submit"
            class="send-button"
            aria-label="Send"
            title="Send"
            disabled={!canSend()}
            data-nothing-to-send={props.words.trim() === "" ? "" : undefined}
          >
            <ArrowUp size={20} aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}
