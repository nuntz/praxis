import {
  hasWords,
  narrowsSearch,
  type SearchHit,
  type Task,
  type ToolResult,
  type WordsOnly,
  wordsOnlySaying,
} from "@praxis/domain";
import ArrowLeft from "lucide-solid/icons/arrow-left";
import SearchIcon from "lucide-solid/icons/search";
import X from "lucide-solid/icons/x";
import {
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { createArrowList, plainKey } from "./arrow-list.ts";
import { followInputMethod, leaveField, onBoxKey } from "./composer-keys.ts";
import { todayIn } from "./days.tsx";
import { Said } from "./design/Said.tsx";
import { fieldUnderTitle } from "./field-under-title.ts";
import { followedRead, type PageFrom, type ReadFailure } from "./followed-read.ts";
import { focusIn, focusInOrLost, handFocus } from "./hand-focus.ts";
import { spendKey } from "./held-key.ts";
import { screenKey } from "./keys.tsx";
import { useLive } from "./live-context.ts";
import { onPhone, pointerHovers } from "./media.ts";
import {
  chipsSaid,
  everythingSaid,
  foundSaid,
  lifted,
  type Narrowing,
  NOT_NARROWED,
  narrowingInputs,
} from "./narrowing.ts";
import { online } from "./online.ts";
import { suspendSearch } from "./place.ts";
import { afterPress } from "./press.ts";
import { ReadFailed } from "./ReadFailed.tsx";
import { SearchChips } from "./SearchChips.tsx";
import { SearchGroups } from "./SearchGroups.tsx";
import {
  type HitActions,
  hitOpener,
  hitRows,
  type JournalPlace,
  type NarrowsTo,
} from "./SearchHit.tsx";
import { CapLink } from "./SettingsLink.tsx";
import { scrollerOf } from "./scroller-of.ts";
import { useCallTool } from "./tools.ts";
import { askOnPause } from "./typing-pause.ts";

/** Search runs on the server, over the whole Journal, so it needs the network (section 8.8). */
const SEARCH_NEEDS_NETWORK = "Search needs the network.";

/** A search Praxis answered with no tool's answer, said with Try again (section 8.4). */
const SEARCH_NOT_DONE = "The search could not be done.";

/** How long a search asked waits for its answer before the status says it is searching. */
const SEARCHING_AFTER = 300;

/**
 * Search in the Journal column (sections 8.4 and 9.4): one field, the chips under it that narrow
 * it, and while the field holds words, what `search` finds in place of the Entries, from words and
 * from meaning, and a line saying so when it is from words alone. Any chip set with no words lists
 * everything it holds, newest first, a time chip alone too, and a Project or a Person found
 * narrows the search to it. What is found is grouped by kind (SearchGroups.tsx), each hit saying
 * when it was made as the Journal's days do, and by whom when not by the person (SearchHit.tsx).
 *
 * It says what to do and gets out of the way: the field's clear button clears the words alone,
 * Escape ends the search, chips and all, and on a desktop `/` reaches the field, the field showing
 * each key where it is of use. Opening an Entry or a Task found suspends it, kept as it was, which
 * Back brings back, as does a press on its field on a desktop or its button on a phone.
 * Empty and focused, the field says what it searches; Nothing found names the words and offers to
 * lift each chip set. Offline, the field and chips are shown but cannot be used, and say why.
 *
 * The field and what is found are shown apart: the field above the column's scrolling body, so
 * nothing scrolls under it, and what is found inside it, where the Entries are.
 */
export function createSearch(props: {
  /**
   * The Context's time zone: the time chip's days are reckoned in it, and a Task's and a
   * Project's marks tell their days in it.
   */
  timeZone: string;
  /** The Context's name, which the empty field says it searches. */
  contextName: string | undefined;
  /**
   * When a record found was made: its day as the Journal reckons it, and its time, in the
   * Context's zone.
   */
  formatTime: (at: string) => string;
  /** Bring a record into view in the Journal: the Entry it is, or that a Task hangs off. */
  onShowInJournal: (entry: string, anchor: string) => void;
  /**
   * Lead into the Journal's column from elsewhere on the screen, as `/` does: at once, or, an
   * Entry's page open over it, once that has closed.
   */
  followIn: (lead: () => void) => void;
  /**
   * A suspended search is brought back, which the person asked for last: what waited to lead into
   * the Journal is dropped, or it would take the focus from the search, or end it.
   */
  onBroughtBack: () => void;
}) {
  const callTool = useCallTool();
  const live = useLive();
  const [words, setWords] = createSignal("");
  const [narrowing, setNarrowing] = createSignal<Narrowing>(NOT_NARROWED);
  // What is asked: the words and the narrowing together, a new one on each change to either.
  const query = createMemo((): Query => ({ words: words(), narrowing: narrowing() }));
  // In a store, each hit kept by its id as the list is read again, so a row shown stays the same
  // row, its round control keeping the focus, and only what changed in it is drawn again.
  const [found, setFound] = createStore<{ hits: SearchHit[] | null }>({ hits: null });
  const hits = () => found.hits;
  const setHits = (hits: SearchHit[] | null) =>
    setFound("hits", hits === null ? null : reconcile(hits, { key: "id" }));
  // What a Task found's round control last did, said out of sight as Attention says it, the same
  // words again too; a new search says nothing of it.
  const [said, setSaid] = createSignal<{ text: string } | null>(null);
  createEffect(on(query, () => setSaid(null), { defer: true }));
  // Whether the person entered the search: its field focused, or on a phone its button tapped. On a
  // phone it is then a screen of its own until it ends; wider, its chips show until the person
  // leaves it having asked nothing (section 8.4).
  const [entered, setEntered] = createSignal(false);
  // The search suspended by opening an Entry or a Task it found, kept as it was until it is brought
  // back or ended (section 8.4).
  const [suspended, setSuspended] = createSignal<Suspended | null>(null);
  // Whether Close in meaning was unfolded, for these words: new words fold it again.
  const [meaningUnfolded, setMeaningUnfolded] = createSignal(false);
  // Counts each list read from its first page, so a list shown says whether it was read after a
  // Task's round control was pressed (`About`'s `nth`).
  let readsSent = 0;
  // What a round control's write answered, placed over each list shown that was read before it was
  // pressed, as an earlier page joins the list read before, until a list read since shows the Task
  // as it now is.
  const placed = new Map<string, { task: Task; readsAtPress: number }>();
  // Where the caret was in the field as the focus last left it, by Down or any other way, so Up from
  // the first hit puts it back there.
  let caretLeft: Caret | null = null;
  // Every group's hits are one Tab stop, in their order on the screen, Close in meaning's fold among
  // them where it shows and a folded group's hits passed over (section 8.4).
  const hitList = createArrowList({
    rows: (within) =>
      [...within.querySelectorAll<HTMLElement>(".search-hit, .search-fold")].filter(
        (row) => !row.closest(".search-hits[hidden]"),
      ),
    parts: (row) =>
      row.matches(".search-fold") ? [row] : [...row.querySelectorAll<HTMLElement>("a, button")],
    home: (row) => (row.matches(".search-fold") ? row : hitOpener(row)),
    beforeFirst() {
      if (!field) return false;
      field.focus({ preventScroll: false });
      if (caretLeft) field.setSelectionRange(...caretLeft);
      return true;
    },
  });

  /**
   * The `search` tool's input for what is asked, the time chip's days from today there. With no
   * words, it asks for everything the chips set hold.
   */
  const inputOf = (asked: Query) => ({
    ...(hasWords(asked) ? { words: asked.words } : {}),
    ...narrowingInputs(asked.narrowing, todayIn(props.timeZone)),
  });

  // What the reads ask: the words and chips last sent, null while nothing is. It changes only as a
  // read anew is sent, which overtakes every read before it, so a read shown was asked with it.
  let reading: Query | null = null;

  /**
   * What is found, read as the module keeps a paged view's read (CODING_STANDARDS.md, Reads and
   * changes): each change to the words or the chips reads anew from the first page, what was found
   * before shown dimmed until it comes, and only the answer to the latest is shown. Read again for
   * a change the live channel brings, the list reads as many pages as it shows, so a page "Show more
   * found" brought stays. Each page says what it was asked with and, the first, why it is from words
   * alone, if it is. Asking nothing, it reads nothing, and a read out is dropped.
   */
  const listed = followedRead({
    async page(cursor: string | null): Promise<ToolResult<PageFrom<SearchHit, string, About>>> {
      const asked = reading;
      if (asked === null) return { ok: true, value: { items: [], next_cursor: null } };
      if (cursor === null) readsSent += 1;
      const nth = readsSent;
      const result = await callTool("search", {
        ...inputOf(asked),
        ...(cursor === null ? {} : { cursor }),
      });
      if (!result.ok) return result;
      const { items, next_cursor, words_only } = result.value;
      const about = { asked, wordsOnly: words_only, nth };
      return { ok: true, value: { items, next_cursor, about } };
    },
    // What is found follows what changes, as the Journal does: a record deleted leaves the list, a
    // Task finished anywhere says so. Suspended, it is read again only once it is back.
    followsNow: () => reading !== null && !suspended(),
    unreachedSaid: SEARCH_NEEDS_NETWORK,
    unansweredSaid: SEARCH_NOT_DONE,
    onShown() {
      settled();
      // A list shown since is no answer to Show more's page that failed, whose button asks it anew.
      moreFailed = null;
      // Show more's page is in the list now shown, read alone or with the list afresh: whether its
      // button held the focus, and the hits drawn before, are taken before the list is drawn.
      const pressed = moreAsked;
      moreAsked = null;
      if (pressed) {
        // Try again asking it held the focus, which goes as its line does.
        const held = pressed.pressed || focusIn(pressed.button);
        const before = new Set(hitRows(foundElement));
        queueMicrotask(() => focusBrought(pressed.button, held, before));
      }
    },
    onFailed(failure) {
      // Show more's page failed with it is asked again with the search that failed, and stays so
      // while the list, read again for a change that came meanwhile, fails too.
      moreFailed = moreAsked ?? moreFailed;
      moreAsked = null;
      // Failed for want of the network, it is asked again once the network is back; Praxis
      // answering with no tool's answer, its Try again asks it; refused, nothing asks it again.
      stopWaiting();
      if (reading !== null) setFailed({ asked: reading, how: failure });
    },
  });
  // What the hits shown answer, which a newer search still out has not yet replaced.
  const answered = () => listed.about()?.asked ?? null;
  const wordsOnly = () => listed.about()?.wordsOnly ?? null;
  // Each list read is placed in the store by id. Found for what is newly asked, the hits' Tab stop
  // is the first.
  let shownAsked: Query | null = null;
  createComputed(
    on(
      listed.answered,
      (read) => {
        const about = listed.about();
        const asked = about?.asked ?? null;
        setHits(read === null || asked === null ? null : read);
        for (const [id, answer] of placed) {
          if ((about?.nth ?? Infinity) > answer.readsAtPress) placed.delete(id);
          else patchTask(answer.task);
        }
        if (asked !== null && asked !== shownAsked) hitList.toFirst();
        shownAsked = asked;
      },
      { defer: true },
    ),
  );

  // A search that failed: what is shown is not its answer. Failed for want of the network, it is
  // asked again once the network is back, as far as it was to read; failed otherwise, by its Try
  // again. Its answer takes the problem away.
  //
  // How it failed is kept here as well as in `listed.failure()`, each for its own while: that one
  // says how the problem line says it, and is gone once a hit's refused change is said over it or
  // the person's change ends the line; this one says what the search asked met, which keeps a
  // refused search not busy and an unreachable one asked again once the network is back, a hit's
  // refusal said over it or not, until a search is answered or asked again.
  const [failed, setFailed] = createSignal<Failed | null>(null);
  function askFailedAgain() {
    const failure = failed();
    // Suspended, its hits are kept as last read: it is read again once it is back.
    if (
      failure === null ||
      failure.how !== "unreachable" ||
      failure.asked !== query() ||
      suspended()
    ) {
      return;
    }
    // Out again, not failed: the network's return and the live channel's both say so, and only the
    // first asks.
    readFailedAgain();
  }
  /**
   * The search failed asked again, as far as it was to read, with Show more's page if it failed
   * with it: out again, not failed. That page brought, the focus goes to its first hit as Show
   * more's press hands it on: from the Try again `pressed`, or from Show more's button.
   */
  function readFailedAgain(pressed = false): Promise<void> {
    setFailed(null);
    sent();
    const more = moreFailed;
    moreFailed = null;
    if (more === null) return listed.read();
    moreAsked = { button: more.button, pressed };
    return listed.readEarlier();
  }
  createEffect(
    on(
      online,
      (now) => {
        if (now) askFailedAgain();
      },
      { defer: true },
    ),
  );
  // The browser may not have said it was offline: the live channel open again says it is back.
  onCleanup(live.listen({ rejoined: askFailedAgain }));

  /**
   * Read again as it comes back from being suspended: anew, for words typed as a hit was opened,
   * which the pause they waited on never asked (`suspend`).
   */
  async function refind(): Promise<void> {
    if (suspended()) return;
    if (reading !== (asking() ? query() : null)) return askAgain();
    if (reading !== null) await listed.read();
  }

  // Any chip set asks with no words, the time chip too, for everything it holds, newest first, as
  // the tool takes it (section 8.4).
  const asking = () => {
    const input = inputOf(query());
    return hasWords(input) || narrowsSearch(input);
  };
  // Whether it asks and is not suspended, so what it found is shown, and Escape ends it.
  const askingShown = () => asking() && !suspended();
  // On a phone the search is a screen of its own from the moment its field is entered, in place of
  // the Journal's Entries before it asks anything; wider, the Entries stay until it asks. Suspended,
  // the Journal shows the hit opened.
  const shown = () => askingShown() || (onPhone() && entered());
  // Whether the search is in use, so its chips show: entered, or asking, and not suspended.
  const inUse = () => entered() || askingShown();
  // Whether a newer search than the one shown is asked, waiting on a pause in typing or out.
  const out = () => asking() && answered() !== query();
  // Whether what is asked has had no answer for a while, so the status says it is searching.
  const [slow, setSlow] = createSignal(false);
  let slowly: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(slowly));
  /** A search sent: unanswered for a while, the status says it is searching, as it goes on saying. */
  function sent() {
    if (slow()) return;
    clearTimeout(slowly);
    slowly = setTimeout(() => setSlow(true), SEARCHING_AFTER);
  }
  /** What is asked is answered, or asks nothing: nothing is out, and nothing failed. */
  function settled() {
    stopWaiting();
    setFailed(null);
  }
  function stopWaiting() {
    clearTimeout(slowly);
    setSlow(false);
  }
  const searchingSaid = () => slow() && out();
  // Whether what is shown is not the answer to what is asked, which failed, so nothing counts it.
  const newerFailed = () => out() && failed()?.asked === query();
  // Whether what is shown is said to be busy: while a newer search is out, unless it was refused, so
  // nothing is out or will be asked again, and what is shown stays dimmed but is not busy.
  const busy = () => out() && !(newerFailed() && failed()?.how === "refused");
  // The words and chips of what is shown, which the count and Nothing found say.
  const shownWords = () => answered()?.words ?? words();
  const shownNarrowing = () => answered()?.narrowing ?? narrowing();

  // The words are asked once typing pauses (section 8.4); a chip, the clear button and Escape act at
  // once, dropping words still waiting.
  const pause = askOnPause();
  onCleanup(pause.cancel);

  /** Words typed in the field: asked once typing pauses, or cleared at once when nothing is asked. */
  function typed(value: string) {
    setWords(value);
    setMeaningUnfolded(false);
    if (asking()) pause.later(askAgain);
    else pause.now(askAgain);
  }

  function ask(value: string) {
    setWords(value);
    setMeaningUnfolded(false);
    pause.now(askAgain);
  }

  function narrow(narrowed: Narrowing) {
    setNarrowing(narrowed);
    pause.now(askAgain);
  }

  /**
   * Ask what the field and the chips now hold, from the first page: a new query, so what a change
   * from a hit was refused is said no more (section 8.4). Asking nothing, nothing is shown, and a
   * read still out answers for words no longer asked, so it is dropped.
   */
  function askAgain(): Promise<void> {
    // What Praxis could not do, or the tool refused, goes with the person's change, the newer search
    // out in its place; for want of the network, it stays until a read is shown. Each ends its own,
    // whatever is said over it, so neither order matters.
    listed.endRefusal();
    listed.endFailure();
    // Show more's press ends, and its page that failed is owed no more: the list it would join goes.
    moreAsked = null;
    moreFailed = null;
    if (!asking()) {
      reading = null;
      settled();
      return listed.readAnew();
    }
    reading = query();
    sent();
    return listed.readAnew({ keepShown: true });
  }

  /**
   * The next page, joined to its kinds' groups. Whether the button stays for a page after it or the
   * last one takes it away, the focus it held as the page came goes to the first hit it brought, in
   * the list's order, and the next Tab goes on from there, never from a button the page pushed below
   * the view. Asked while a change's read is out, it is read with the list, which hands the focus on
   * as it comes; a change that comes while it is out is read after it, the focus on that hit still;
   * a search asked meanwhile drops it: the list it would join is gone.
   */
  let moreAsked: { button: HTMLElement; pressed: boolean } | null = null;
  // Show more's page asked as a read failed, owed to the Try again or the network's return.
  let moreFailed: { button: HTMLElement } | null = null;
  function showMore(button: HTMLElement) {
    moreAsked = { button, pressed: false };
    void listed.readEarlier();
  }

  /**
   * The list with Show more's page is drawn: the focus its button held, `held`, goes to the first
   * hit not drawn `before`, whether the button stays or goes.
   */
  function focusBrought(button: HTMLElement, held: boolean, before: Set<Element>) {
    if (!held || !focusInOrLost(button)) return;
    const rows = hitRows(foundElement);
    const shownRows = rows.filter((row) => row.checkVisibility());
    const brought = shownRows.find((row) => !before.has(row));
    const broughtAny = rows.some((row) => !before.has(row));
    // Bringing none while more remain, the button stays, the focus on it.
    if (!broughtAny && listed.more()) return;
    const last = shownRows.at(-1);
    // Bringing only Entries folded under Close in meaning, the fold that holds them has it; and
    // bringing none, as when what was left was deleted meanwhile, the last hit shown.
    const to = brought
      ? hitOpener(brought)
      : broughtAny
        ? foundElement?.querySelector<HTMLElement>(".search-fold")
        : last && hitOpener(last);
    if (!to) return;
    // In the button's place, as at the end of the last group, it is in view and nothing moves;
    // in an earlier group it may be out of view, and is scrolled to, no further than it takes.
    to.focus({ preventScroll: true });
    if (!inView(to)) to.scrollIntoView({ block: "nearest" });
  }

  /**
   * The search ends, words and chips both, and the Journal is as it was left: by Escape, by back on
   * a phone, by going to the composer from elsewhere there, and by opening an Entry from elsewhere
   * on the screen, a suspended search too.
   */
  function end() {
    unsuspend();
    setEntered(false);
    setWords("");
    setNarrowing(NOT_NARROWED);
    setMeaningUnfolded(false);
    pause.now(askAgain);
  }

  /**
   * Suspend the search as it is, `opened` shown in the Journal: its words, its chips, its hits as
   * last read and where its list was scrolled are kept, and Back brings it back.
   */
  function suspend(opened: string, scrolled: number) {
    // Words still waiting on a pause are asked as it comes back, with the list it left.
    pause.cancel();
    setEntered(false);
    setSuspended({ opened, scrolled, leaveHistory: suspendSearch(() => bringBack(false)) });
  }

  /** The search is no longer suspended, nor in the browser's history, as it ends or comes back. */
  function unsuspend(): Suspended | null {
    const was = suspended();
    if (!was) return null;
    setSuspended(null);
    was.leaveHistory();
    return was;
  }

  /**
   * Bring back the search suspended, its list where it was scrolled, and read it again, so a change
   * made meanwhile shows. The focus goes to the hit that was opened, or, if it is no longer found,
   * to the list's status; reached by the keyboard, the field keeps the caret.
   */
  function bringBack(caret: boolean) {
    const was = unsuspend();
    if (!was) return;
    props.onBroughtBack();
    setEntered(true);
    const scroller = scrollerOf(foundElement);
    if (scroller) scroller.scrollTop = was.scrolled;
    if (caret) return void refind();
    const opener = () =>
      foundElement?.querySelector<HTMLElement>(`a[href="#${CSS.escape(was.opened)}"]`);
    (opener() ?? statusElement)?.focus({ preventScroll: true });
    // Read again without it, the hit's going loses the focus it held: handed to the status while
    // the search is still back, neither suspended again nor ended.
    void refind().then(() => {
      if (suspended() || !asking() || opener() || !focusInOrLost(undefined)) return;
      statusElement?.focus({ preventScroll: true });
    });
  }

  /**
   * A Task found, where it stands as a write from its round control left it: a copy, since the
   * store takes what it is given as its own, and the next list read reconciles into it, so the
   * answer kept to place again (`placed`) would hold what that list said in its place.
   */
  function patchTask(task: Task) {
    const at = found.hits?.findIndex((hit) => hit.kind === "task" && hit.id === task.id) ?? -1;
    if (at === -1) return;
    const { due_date, defer_date, recurrence, state } = structuredClone(task);
    setFound("hits", at, { due_date, defer_date, recurrence, state });
  }

  /** What a hit does once tapped, and what it is shown with. */
  const actions: HitActions = {
    get timeZone() {
      return props.timeZone;
    },
    formatTime: (at) => props.formatTime(at),
    onShow(place: JournalPlace) {
      const scrolled = scrollerOf(foundElement)?.scrollTop ?? 0;
      props.onShowInJournal(place.entry, place.anchor);
      suspend(place.anchor, scrolled);
    },
    /**
     * Narrow the search to a Project found, a closed one too, or a Person found, in place of the
     * words: the chip of its kind is set to it. The hit leaves the list, so the focus it held goes
     * to that chip.
     */
    onNarrowTo(hit: NarrowsTo) {
      handFocus(
        foundElement,
        () => {
          setNarrowing({ ...narrowing(), [hit.kind]: { id: hit.id, name: hit.summary } });
          ask("");
        },
        chipButtons[hit.kind],
      );
    },
    // The live channel may bring the Task, newer, before the write's answer: a list read since the
    // write was sent shows it as it now is, so the answer is placed only while none was (as
    // `placeAnswered` in Conversation.tsx does).
    answering() {
      const readsAtPress = readsSent;
      return (task) => {
        if ((listed.about()?.nth ?? Infinity) > readsAtPress) return;
        placed.set(task.id, { task, readsAtPress });
        patchTask(task);
        // A list read since the press and not shown yet may be from before the write, as one read
        // for a change made elsewhere: shown, it would take back what the write did, so it is read
        // again (CODING_STANDARDS.md, Reads and changes).
        if (reading !== null && readsSent > readsAtPress) void listed.read();
      };
    },
    // Said once a change from a hit is made, accepted or kept Unsent: the person's next change from
    // Search, so what one was refused is said no more (section 8.4).
    onSaid(text) {
      listed.endRefusal();
      setSaid({ text });
    },
    // Said until the person's next change from Search or a new query, whatever reads land
    // meanwhile.
    onProblem: listed.setProblem,
  };

  /**
   * Escape ends the search, unless something in it, as a chip's picker, took it first. The chips
   * fold away with it, so the focus they held goes to the field. On a phone the field goes with
   * its screen, so the focus goes to the button that opens it, wherever it was. Wider than a
   * phone, with nothing asked, Escape leaves the field or a chip for the search's box instead
   * (section 8.4). It says whether it ended a search that asked something, so a hit that ends it,
   * and goes with it, can hand the focus on.
   */
  function endOnEscape(event: KeyboardEvent): boolean {
    if (event.key !== "Escape" || event.defaultPrevented) return false;
    if (!onPhone() && !asking()) {
      // An input method's Escape, cancelling what it composed, stays in the field.
      if (event !== composedKey) leaveForBox(event);
      return false;
    }
    if (!inUse() && words() === "") return false;
    event.preventDefault();
    const held = document.activeElement !== field;
    if (held && !onPhone()) field?.focus();
    end();
    if (onPhone()) openButton?.focus();
    return true;
  }

  /**
   * Leave the field or a chip for the search's box, as a composer's Escape leaves its words
   * (section 8.2): spent, so nothing outside the search takes it too. The chips fold with it, and
   * spaces alone in the field go.
   */
  function leaveForBox(event: KeyboardEvent) {
    if (!searchElement) return;
    end();
    // Focusable only while it holds the focus, so a press on the search never lands on it.
    searchElement.tabIndex = -1;
    // An input method's Escape stopped in `endOnEscape`.
    leaveField(event, false, searchElement);
  }

  /** Whether a press or a focus landed in the search: its field and chips, or what is found. */
  const inSearch = (target: EventTarget | null) =>
    target instanceof Node && !!(searchElement?.contains(target) || foundElement?.contains(target));

  // While the search asks, Escape ends it from outside it too, unless something took it first, a
  // field or an open menu has it, the search is out of reach, as under an Entry's page, or
  // suspended, when Escape does in the Journal what it does there.
  // From the page, where a press on words that take no focus, as the count, leaves the focus, it is
  // the search's only when the search is where the person was last, as a record's page's own
  // Escape from nowhere is (Inspector.tsx), and the focus then goes where Escape from the search
  // leaves it; from anywhere else, the focus stays where it is.
  const strayEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !screenKey(event) || !askingShown() || !fieldInReach()) return;
    const at = document.activeElement;
    if (at !== null && at !== document.body) {
      event.preventDefault();
      end();
    } else if (lastInSearch) endOnEscape(event);
  };
  document.addEventListener("keydown", strayEscape);
  onCleanup(() => document.removeEventListener("keydown", strayEscape));

  // Where the person was last, by a press or the focus: in the search or outside it. Wider than a
  // phone, the search is left so, and folds back to its field once it asks nothing; on a phone
  // only its back arrow leaves it.
  let lastInSearch = false;
  const wentTo = (event: Event) => {
    // The box is focusable only while it has the focus: a press or a focus anywhere else ends that,
    // the window's losing the focus and a change of layout aside, which keep it for its return.
    if (event.target !== searchElement) searchElement?.removeAttribute("tabindex");
    lastInSearch = inSearch(event.target);
    if (lastInSearch || onPhone() || !entered() || askingShown()) return;
    afterPress(() => {
      if (!asking() && !inSearch(document.activeElement)) setEntered(false);
    });
  };
  document.addEventListener("pointerdown", wentTo, true);
  document.addEventListener("focusin", wentTo, true);
  onCleanup(() => {
    document.removeEventListener("pointerdown", wentTo, true);
    document.removeEventListener("focusin", wentTo, true);
  });

  /** Whether the field can be reached: drawn, and not under an Entry's page. */
  const fieldInReach = () => !!field?.checkVisibility() && !field.closest("[inert]");

  let field: HTMLInputElement | undefined;
  // The field's input method, and the last keydown in the field that was its own (section 8.2).
  const inputMethod = followInputMethod();
  let composedKey: KeyboardEvent | undefined;
  let foundElement: HTMLElement | undefined;
  // Each chip's button, by the chip, which a Project or a Person found hands the focus on to.
  const chipButtons: Partial<Record<keyof Narrowing, HTMLButtonElement>> = {};
  const [focused, setFocused] = createSignal(false);
  const context = () => props.contextName ?? "this Context";

  // The empty field's line goes as the field loses the focus. Lost to a press, it goes once the
  // press is done, so the Entries moving up under it do not take what was pressed from the pointer.
  let pressing = false;
  const pressed = () => {
    pressing = true;
  };
  const released = () => {
    pressing = false;
    setTimeout(() => setFocused(document.activeElement === field));
  };
  document.addEventListener("pointerdown", pressed, true);
  document.addEventListener("pointerup", released, true);
  document.addEventListener("pointercancel", released, true);
  onCleanup(() => {
    document.removeEventListener("pointerdown", pressed, true);
    document.removeEventListener("pointerup", released, true);
    document.removeEventListener("pointercancel", released, true);
  });
  const blurred = () => {
    if (!pressing) setFocused(false);
  };

  let searchElement: HTMLElement | undefined;
  let openButton: HTMLButtonElement | undefined;
  let statusElement: HTMLDivElement | undefined;
  // Ended as the Journal goes, as by a switch of Context, a suspended search leaves no entry in the
  // browser's history.
  onCleanup(unsuspend);

  /**
   * Enter the search from its button on a phone: its screen shows, with the caret in the field, or
   * the search suspended comes back. Offline it opens all the same, to the field that cannot be used
   * and says why.
   */
  function enter() {
    if (suspended()) return bringBack(false);
    setEntered(true);
    field?.focus();
  }

  // What the button that enters the search on a phone says: that the search is waiting, while one is
  // suspended (section 8.4).
  const openName = () => (suspended() ? "Back to the search" : "Open the search");

  // Wider than a phone, `/` puts the cursor in the field, unless it is typed where it is a `/`, or
  // the field is not drawn, as in Settings. An Entry's page over it closes first, asking if
  // something is at stake. Its repeats are not typed in the field, nor pressed on the question.
  const onSlash = (event: KeyboardEvent) => {
    if (event.key !== "/" || !screenKey(event) || onPhone() || !online()) return;
    if (!field?.checkVisibility()) return;
    spendKey(event);
    props.followIn(() => field?.focus());
  };
  document.addEventListener("keydown", onSlash);
  onCleanup(() => document.removeEventListener("keydown", onSlash));

  // Where the field's keys are drawn: online, wider than a phone, where `/` reaches the field, and
  // where there is hover, by a composer key's test, as a touch screen has no keyboard to press them.
  const keyCapsShown = () => online() && !onPhone() && pointerHovers();

  // What the field is described by: why it cannot be used, or, empty, what it searches.
  const describedBy = () => {
    if (!online()) return "journal-search-offline";
    return words() === "" ? "journal-search-covers" : undefined;
  };

  const Field = () => (
    <>
      {/*
       * On a phone the field waits behind this button beside the Journal's title (section 8.4),
       * named for the search it brings back while one is suspended.
       */}
      <Show when={onPhone() && !shown()}>
        <button
          ref={openButton}
          type="button"
          class="icon-button search-open"
          aria-label={openName()}
          title={openName()}
          onClick={enter}
        >
          <SearchIcon size={20} aria-hidden="true" />
        </button>
      </Show>
      <div class="journal-search" classList={{ shown: shown(), "in-use": inUse() }}>
        {/*
         * The search's box, focused by script alone, for Escape from the field with nothing asked
         * (section 8.4): no Tab stop of its own, and focusable only while it has the focus, so a
         * press on the search while it asks leaves Escape to end it. On it Tab goes back into the
         * field and a second Escape does nothing, as on a composer's box.
         */}
        <search
          ref={searchElement}
          onKeyDown={(event) => {
            // Offline the field cannot take the caret, so Tab is the browser's.
            if (field && !field.disabled) onBoxKey(event, field);
            endOnEscape(event);
          }}
        >
          <div class="search-row" ref={fieldUnderTitle}>
            <Show when={onPhone() && shown()}>
              <button
                type="button"
                class="icon-button search-back"
                aria-label="Back to the Journal"
                onClick={() => {
                  end();
                  // Back on the Journal, the person is where they opened the search from.
                  openButton?.focus();
                }}
              >
                <ArrowLeft size={20} aria-hidden="true" />
              </button>
            </Show>
            <label class="visually-hidden" for="journal-search-words">
              Search this Context
            </label>
            {/* A press anywhere on the pill puts the caret in its input, as on the input itself. */}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the pill is no control of its own: a press on it is a press on its input, which the keyboard and a screen reader reach directly. */}
            <div
              class="search-field"
              onMouseDown={(event) => {
                const pressed = event.target as Element;
                // Pressed anywhere, a suspended search comes back with the focus on the hit opened.
                if (suspended() && field && !field.disabled) {
                  event.preventDefault();
                  return bringBack(false);
                }
                if (pressed === field || pressed.closest("button") || !field || field.disabled) {
                  return;
                }
                event.preventDefault();
                field.focus();
                setEntered(true);
              }}
            >
              <SearchIcon class="search-field-icon" size={18} aria-hidden="true" />
              <input
                ref={field}
                id="journal-search-words"
                type="search"
                // Within a Project, the field does not name it: the chip does, and a long name is cut.
                placeholder={
                  narrowing().project ? "Search within this Project" : `Search ${context()}`
                }
                autocomplete="off"
                // A phone's keyboard says Search under the field, not Return.
                enterkeyhint="search"
                aria-keyshortcuts={onPhone() ? undefined : "/ Escape"}
                aria-describedby={describedBy()}
                disabled={!online()}
                value={words()}
                onInput={(event) => typed(event.currentTarget.value)}
                onFocus={() => {
                  setFocused(true);
                  // Reached by the keyboard, `/` or Tab, a suspended search comes back with the
                  // caret here; a press brought it back before the field could take the focus.
                  if (suspended()) bringBack(true);
                  setEntered(true);
                }}
                // Folded by Escape with the caret kept in it, a press enters it again.
                onClick={() => setEntered(true)}
                // Down goes to the first hit, past the chips, the caret kept as the field is left.
                onCompositionEnd={(event) => inputMethod.ended(event.timeStamp)}
                onKeyDown={(event) => {
                  // Asked of every keydown, as it passes over only the first after a composition.
                  composedKey = inputMethod.owns(event) ? event : undefined;
                  if (event.key !== "ArrowDown" || !plainKey(event) || suspended()) return;
                  if (hitList.focusFirst()) event.preventDefault();
                }}
                onBlur={(event) => {
                  const input = event.currentTarget;
                  caretLeft = [input.selectionStart, input.selectionEnd];
                  blurred();
                }}
              />
              {/*
               * Shown while the field holds words, spaces alone being none, and the search is not
               * suspended, when the field is only a way back to it (section 8.4).
               */}
              <Show when={hasWords({ words: words() }) && !suspended()}>
                <button
                  type="button"
                  class="search-clear"
                  aria-label="Clear the words"
                  title="Clear the words"
                  disabled={!online()}
                  onClick={() => {
                    ask("");
                    field?.focus();
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </Show>
              {/*
               * Drawn as a key, as a composer's is, only where there is hover, so never on a touch
               * screen, however wide (section 8.11); the field's own name says it is reached by `/`.
               */}
              <Show when={!askingShown() && words() === "" && keyCapsShown()}>
                <span class="search-key" aria-hidden="true">
                  /
                </span>
              </Show>
              {/*
               * While it asks, Escape ends it, which nothing else wider than a phone shows: drawn as
               * the `/` is, in its place while the field is empty, after the clear button once it
               * holds words, and named by the field's shortcuts.
               */}
              <Show when={askingShown() && keyCapsShown()}>
                <span class="search-escape-key" aria-hidden="true">
                  Esc
                </span>
              </Show>
            </div>
          </div>
          <SearchChips
            narrowing={narrowing()}
            onNarrow={narrow}
            timeZone={props.timeZone}
            disabled={!online()}
            chipRef={(chip, button) => {
              chipButtons[chip] = button;
            }}
          />
          <p id="journal-search-covers" class="search-note" hidden={!(focused() && words() === "")}>
            Searches the Entries, Tasks, Projects and Persons of {context()}, by their words and by
            what they mean.
          </p>
          <Show when={!online()}>
            <p id="journal-search-offline" class="search-note">
              {SEARCH_NEEDS_NETWORK}
            </p>
          </Show>
        </search>
      </div>
    </>
  );

  // Whether what is shown found nothing, so Nothing found says so and offers to lift each chip:
  // for the search before too while a newer one is out, dimmed and busy as hits are, so nothing
  // moves and an offer never leaves from under the finger.
  const nothingFound = () => hits()?.length === 0;
  // Whether Nothing found is for the search before, a newer one out or failed.
  const nothingBefore = () => nothingFound() && out();
  const chipsKept = () => chipsSaid(shownNarrowing(), todayIn(props.timeZone));
  // Why what is shown is from words alone, said under the count, or under Nothing found's line.
  const wordsOnlyShown = () => (hits() ? wordsOnly() : null);
  // The row in Nothing found where its chips' lines start: after its line, and the line saying why.
  const keptFrom = () => (wordsOnlyShown() ? 3 : 2);

  /** Nothing found's lines: the words named, so a typo shows, and what each chip set keeps out. */
  const NothingLines = () => (
    <>
      <p class="search-nothing-title">
        {hasWords({ words: shownWords() })
          ? ["Nothing found for “", <bdi>{shownWords().trim()}</bdi>, "”"]
          : "Nothing found"}
      </p>
      <For each={chipsKept()}>
        {(said, at) => (
          <p class="search-nothing-kept" style={{ "grid-row": String(keptFrom() + 2 * at()) }}>
            {said.kept}
          </p>
        )}
      </For>
    </>
  );

  /** Why the list is from words alone; at the cap, the line leads to it, as the cap's Notices do. */
  const WordsOnlyLine = (line: { why: WordsOnly }) => (
    <div class="search-words-only">
      <p>{wordsOnlySaying(line.why)}</p>
      <Show when={line.why === "cap_reached"}>
        <CapLink />
      </Show>
    </div>
  );

  /**
   * The status: Searching… while an answer is slow, the count, or Nothing found's lines; nothing
   * while what is asked failed, as the list shown is not its answer and the problem says why. Nothing
   * found for the search before is drawn where it was, outside it, busy, so the status's Searching…
   * is heard; Searching… then sits above it, where it sits over hits. Nothing found's offers to lift
   * each chip follow it, outside it, so a screen reader hears no button's word read into a sentence;
   * each is drawn beside what it lifts, on the row after it (styles.css, `.search-said`).
   */
  const Status = () => (
    // Given the focus as the search comes back, if the hit opened is no longer found.
    <div class="search-status" role="status" tabIndex={-1} ref={statusElement}>
      <Show when={!searchingSaid()} fallback={<p class="search-count">Searching…</p>}>
        <Show when={!newerFailed() && hits()}>
          {(found) => (
            <Show
              when={found().length > 0}
              fallback={
                <Show when={!out()}>
                  <NothingLines />
                </Show>
              }
            >
              <p class="search-count">
                {hasWords({ words: shownWords() })
                  ? foundSaid(
                      found().length,
                      listed.more(),
                      shownNarrowing(),
                      todayIn(props.timeZone),
                    )
                  : everythingSaid(shownNarrowing(), todayIn(props.timeZone))}
              </p>
            </Show>
          )}
        </Show>
      </Show>
    </div>
  );

  /** Each chip set, offered lifted, which reads the list again; busy while Nothing found is. */
  const Offers = () => (
    <For each={chipsKept()}>
      {(said, at) => (
        <button
          type="button"
          class="quiet search-lift"
          aria-busy={nothingBefore() && busy()}
          style={{ "grid-row": String(keptFrom() + 1 + 2 * at()) }}
          onClick={() => {
            narrow(lifted(narrowing(), said.chip));
            field?.focus();
          }}
        >
          {said.offer}
        </button>
      )}
    </For>
  );

  const Found = () => (
    <Show when={asking()}>
      {/* Kept while suspended, hidden, so it comes back as it was. */}
      <section
        ref={(element) => {
          foundElement = element;
          hitList.within(element);
        }}
        class="search-found"
        aria-label="Found"
        hidden={!!suspended()}
        onKeyDown={(event) => {
          // Ended from a hit, which then leaves, the cursor goes back to the field.
          if (endOnEscape(event)) field?.focus();
        }}
      >
        {/* There from the first words, so each count and Nothing found is announced as it comes. */}
        <div
          class="search-said"
          classList={{ "search-nothing": nothingFound(), stale: nothingBefore() }}
          style={{
            "--said-rows": String(nothingFound() ? keptFrom() - 1 + 2 * chipsKept().length : 1),
          }}
        >
          {/* Nothing found for the search before, on the status's rows, busy outside the status. */}
          <Show when={nothingBefore()}>
            <div class="search-nothing-before" aria-busy={busy()}>
              <NothingLines />
            </div>
          </Show>
          <Status />
          <Show when={nothingFound()}>
            {/* Under Nothing found's line, on the row the status leaves empty, above the offers. */}
            <Show when={wordsOnlyShown()}>{(why) => <WordsOnlyLine why={why()} />}</Show>
            <Offers />
          </Show>
        </div>
        <Said words={said()} />
        <Show when={!nothingFound() && wordsOnlyShown()}>
          {(why) => <WordsOnlyLine why={why()} />}
        </Show>
        {/*
         * A search Praxis answered with no tool's answer is asked again by its Try again; one the
         * tool refused, or that failed for want of the network, says why alone.
         */}
        <Show when={listed.problem()}>
          {(message) => (
            <Show
              when={listed.failure() === "unanswered"}
              fallback={
                <p class="problem" role="alert">
                  {message()}
                </p>
              }
            >
              <ReadFailed
                message={message()}
                failures={listed.failures()}
                read={() => readFailedAgain(true)}
                focusAfter={() => statusElement}
              />
            </Show>
          )}
        </Show>
        <Show when={hits()}>
          {(found) => (
            // While a newer search is out, what is shown is for the words before, and says so.
            <div class="search-shown" classList={{ stale: out() }} aria-busy={busy()}>
              <SearchGroups
                hits={found()}
                words={shownWords()}
                wordsOnly={wordsOnly()}
                unfolded={meaningUnfolded()}
                onToggleMeaning={() => setMeaningUnfolded((unfolded) => !unfolded)}
                actions={actions}
              />
              {/*
               * One for the whole list: what it brings joins its kind's group, so none is cut short.
               * Its cursor is the list's shown, so while a newer search is out, or failed, it is
               * not offered: the page it brought would be of the words before, asked with the newer.
               */}
              <Show when={!out() && listed.more()}>
                <button
                  type="button"
                  class="quiet"
                  onClick={(event) => void showMore(event.currentTarget)}
                >
                  Show more found
                </button>
              </Show>
            </div>
          )}
        </Show>
      </section>
    </Show>
  );

  return {
    /**
     * Whether the search is shown, in place of the Entries: while it asks, and on a phone from the
     * moment its field is entered until the search ends.
     */
    shown,
    /** Whether a search is suspended by opening what it found, kept until it is back or ends. */
    suspended: () => suspended() !== null,
    /**
     * End the search, its words and its chips, a suspended one too, as opening an Entry from
     * elsewhere on the screen does, and on a phone going to the composer.
     */
    end,
    /**
     * Search for everything about a Person alone, from elsewhere on the screen, as a Run's fold
     * leads to one, who has no page of their own: the search entered, its Person chip set to them
     * and no other, and the caret in the field.
     */
    narrowToPerson(person: { id: string; name: string }) {
      unsuspend();
      setEntered(true);
      setWords("");
      setMeaningUnfolded(false);
      narrow({ ...NOT_NARROWED, person });
      field?.focus();
    },
    /**
     * What is asked, its words and its chips, a suspended search's too, for a reload into a Release
     * to keep (section 8.8); null while nothing is.
     */
    asked: (): Query | null => (asking() ? query() : null),
    /** Ask again what a reload into a Release kept: the search entered, with its words and chips. */
    askAgainAfterReload(asked: Query) {
      setEntered(true);
      setWords(asked.words);
      narrow(asked.narrowing);
    },
    Field,
    Found,
  };
}

/**
 * Whether `element` is whole within what scrolls it, as the eye sees it: its scroller's own edges,
 * not its `scroll-padding`, which would count a control in view as covered.
 */
function inView(element: Element): boolean {
  const box = element.getBoundingClientRect();
  const port = scrollerOf(element)?.getBoundingClientRect() ?? {
    top: 0,
    bottom: window.innerHeight,
  };
  return (
    box.top >= Math.max(port.top, 0) && box.bottom <= Math.min(port.bottom, window.innerHeight)
  );
}

/** Where the caret is in the field: its start and end, as the field gives them. */
type Caret = [start: number | null, end: number | null];

/** What a search asks: its words, and what its chips narrow it to. */
type Query = { words: string; narrowing: Narrowing };

/**
 * A search suspended: the anchor of the hit opened, where its list was scrolled, and how to take
 * its entry out of the browser's history.
 */
type Suspended = { opened: string; scrolled: number; leaveHistory: () => void };

/** A search that failed: what it asked, and how it failed, which says what asks it again. */
type Failed = { asked: Query; how: ReadFailure };

/**
 * What a list read says of itself: what it was asked with, why it is from words alone, and which
 * read from the first page it was, counted as they are sent.
 */
type About = { asked: Query; wordsOnly: WordsOnly | null; nth: number };
