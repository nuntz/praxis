import {
  type Change,
  dayIn,
  type Effect,
  type Entry,
  type EntryNamed,
  type Link,
  summarizeWords,
  type Task,
  type ToolResult,
  type Written,
} from "@praxis/domain";
import { imageLoadingIn } from "@praxis/domain/markdown";
import ArrowRightLeft from "lucide-solid/icons/arrow-right-left";
import CornerDownRight from "lucide-solid/icons/corner-down-right";
import ListPlus from "lucide-solid/icons/list-plus";
import Pencil from "lucide-solid/icons/pencil";
import Pin from "lucide-solid/icons/pin";
import Trash from "lucide-solid/icons/trash";
import X from "lucide-solid/icons/x";
import {
  createComputed,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { authorName } from "./authors.ts";
import { Composer } from "./Composer.tsx";
import { DayCaption, dayAndTimeIn, markDayAndTimeIn, markDayIn } from "./days.tsx";
import { FoldChevron } from "./design/Fold.tsx";
import { PeerBody } from "./design/Peer.tsx";
import { Said } from "./design/Said.tsx";
import { EntryActions } from "./EntryActions.tsx";
import { EntryPage, type GoOn, type Restored } from "./EntryPage.tsx";
import { stepAlongEntries } from "./entry-steps.ts";
import { followNewest } from "./follow-newest.tsx";
import { heldAnchor, useHeldChanges } from "./HeldChanges.tsx";
import { focusIn, focusInOrLost, handFocus } from "./hand-focus.ts";
import { inTrash } from "./in-trash.ts";
import { JournalRefusals } from "./JournalRefusals.tsx";
import {
  type EntrySaid,
  type JournalChangeOut,
  journalLineIn,
  type PutBack,
  type SaysHere,
  type Told,
} from "./journal-line.ts";
import { entryPageIn, type Gone, type PageStart } from "./kept-page.ts";
import { JOURNAL_COMPOSER } from "./keys.tsx";
import type { SaidAlone } from "./late-refusals.ts";
import { type Changed, type ChangeSent, madeOrNot, type NotMade } from "./late-words.ts";
import { type Current, latestRead, latestReadEach, readAlone } from "./latest-read.ts";
import { copyLink, inTheirPlace, linkName, linkToolInput, sameLink } from "./links.ts";
import { useLive } from "./live-context.ts";
import { type ConfirmedMove, type MoveOut, MoveRecord, moveInput } from "./Move.tsx";
import { onPhone } from "./media.ts";
import { type Aim, aimComposer } from "./next-task.ts";
import { contextCopy, noteOpened, readFromCopy, readingCopy } from "./offline-copy.ts";
import { online } from "./online.ts";
import { holdPlace, takeLanded } from "./reload-place.ts";
import { createSearch } from "./Search.tsx";
import { showEarlier } from "./show-earlier.ts";
import type { UnsentEntry } from "./stored.ts";
import { TaskItem } from "./TaskItem.tsx";
import { Unanswered, Unreachable, unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { UnsentEntryItem, unsentEntriesIn } from "./Unsent.tsx";
import { onSent } from "./unsent.ts";
import { Versions } from "./Versions.tsx";
import { Words } from "./Words.tsx";
import { isInContext, type RecordShown } from "./where-now.ts";

/** Where a record shown in the Journal is, for a link to it from elsewhere on the screen. */
export function recordAnchor(kind: "entry" | "task", id: string): string {
  return `${kind}-${id}`;
}

/**
 * The Journal: Entries in time order, and the composer that records one with no model turn. Each
 * Entry's time is shown in the Context's time zone, so the Journal's days agree with today. What
 * its column holds; the column itself is the screen's, so it stays while a new zone is read.
 */
export function Journal(props: {
  timeZone: string;
  contextName: string | undefined;
  /** Bring a Held Change into view in Attention, by its anchor there. */
  onShowHeldChange: (anchor: string) => void;
  /** Open a Task's page in Attention, from its title under its Entry, the Journal left as it is. */
  onOpenTask: (id: string) => void;
  /** Show a record where it is now, from its name in what was refused late. */
  onShowRecord: (where: RecordShown) => void;
  /**
   * Hands over the way to bring an Entry into view, by its id, for one opened from elsewhere on the
   * screen.
   */
  giveToEntry: (toEntry: (id: string) => void) => void;
  /**
   * Hands over the way to search for a Person, who has no place of their own on the screen, as a
   * Run's fold leads there (section 8.5).
   */
  giveToPerson: (toPerson: (person: { id: string; name: string }) => void) => void;
  /**
   * Hands over the way to the composer from elsewhere on the screen, which gives it the caret,
   * aimed at a Project for its next Task if one is given.
   */
  giveToComposer: (toComposer: (aim: Aim | null) => void) => void;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  const live = useLive();
  // An instant's time of day alone, as the Context's zone tells it, under a day's caption.
  const timeOfDay = new Intl.DateTimeFormat(undefined, {
    timeStyle: "short",
    timeZone: props.timeZone,
  });
  // An Entry's page's header, and each of its Versions: its day as a Task's mark says it, then its
  // time.
  const pageWhen = markDayAndTimeIn(props.timeZone);
  // Oldest first, as shown. `list_entries` gives newest first, a page at a time. A store, so a
  // record that changes is patched in place and what is open on it stays open.
  const [entries, setEntries] = createStore<Entry[]>([]);
  const [earlierCursor, setEarlierCursor] = createSignal<string | null>(null);
  // What the problem line says, each saying its own, so the read that set it is told by it and
  // never by its words, which a later failure may share (CODING_STANDARDS.md, Reads and changes).
  // One said of a change refused is late from when the column goes, unless it is gone by then.
  const [problem, setProblemSaid] = createSignal<Problem | null>(null);
  const setProblem = (text: string | null, alone: SaidAlone | null = null) => {
    untrack(problem)?.alone?.ended();
    const said = text === null ? null : { text, alone };
    setProblemSaid(said);
    return said;
  };
  // What the screen last told the person under the Journal, until another change replaces it: what
  // a move did, once its Entry has left the Journal (section 3.9), an Entry in the Trash, with
  // Restore, a link removed from an Entry, with Put back, or what an Entry kept Unsent left off
  // (section 8.8). It is its Context's, and what was refused late with it (section 8.4).
  const contextLine = journalLineIn(contextId);
  const { told } = contextLine;
  const drawnColumn = contextLine.shows();
  /** Say why a change was not made on the problem line, by its reason alone. */
  const saysHere: SaysHere = (why, alone) => void setProblem(why.message, alone);
  const sending = () => drawnColumn.sends(saysHere);
  // Said before this column was drawn, the line is no news: it becomes a status only once the
  // Journal is first read, since Put back can come with that, and the whole line would be read out.
  const [lineIsStatus, setLineIsStatus] = createSignal(contextLine.shown() === null);
  // The status line, always in the page so a screen reader announces each change of its words.
  let line!: HTMLParagraphElement;
  // What the screen did that it shows but does not say in words, an Entry recorded or restored,
  // said out of sight beside the lines it shows. Each is said afresh, the same words too.
  const [heard, setHeard] = createSignal<{ text: string } | null>(null);
  // The Entry the composer's next Entry is a Follow-up to, if the person chose one.
  const [followingUp, setFollowingUp] = createSignal<EntryNamed | null>(null);
  // Whether the Entries shown are the Offline Copy's, as no network let them be read.
  const [fromCopy, setFromCopy] = createSignal(false);
  // Whether an earlier page was last asked with no network, so the note says older Entries need it
  // while that holds, as the Offline Copy's does (section 8.8).
  const [earlierUnreached, setEarlierUnreached] = createSignal(false);
  // What an earlier page's refusal or failure put on the problem line, gone once one is read.
  let earlierProblem: Problem | null = null;
  // Whether the newest page has been read from Praxis, so a Journal with nothing in it can say so,
  // and one not yet read does not.
  const [newestRead, setNewestRead] = createSignal(false);
  // Settles once the Journal's first read has, so a record shown from elsewhere before it, as a
  // Run's fold leads to one while the Journal is still being read, is looked for among what it read.
  // Once it has, a record is brought at once, in the same turn as what asked, as a search hit's is.
  let firstReadDone: () => void = () => {};
  let firstRead: Promise<void> | null = new Promise<void>((done) => {
    firstReadDone = () => {
      firstRead = null;
      done();
    };
  });
  // The Entry's page shown, held by its Context and not by its Entry's row, so a row that goes, as
  // its Entry is deleted or moved elsewhere or the Journal is read afresh, never takes the page and
  // its unsaved words with it, nor does a switch of Context (section 8.4).
  const kept = entryPageIn(contextId);
  // None once this column has gone: a read of its own landing after changes nothing on the page,
  // which the column drawn since reads for itself.
  let columnGone = false;
  onCleanup(() => {
    columnGone = true;
  });
  const entryPage = () => (columnGone ? null : kept.page());
  // An Entry's page opened, or closed, draws what was refused late on it, or under the line again.
  createComputed(on(entryPage, () => contextLine.late.drawnElsewhere(), { defer: true }));
  // The page's Entry among those the Journal shows, while it is.
  const pageEntryShown = createMemo(() => {
    const page = entryPage();
    return page ? entries.find((shown) => shown.id === page.id) : undefined;
  });
  // What the page shows: its Entry as the Journal shows it, else as last read.
  const pageEntry = () => pageEntryShown() ?? entryPage()?.entry();

  /**
   * The Tasks on the page's copy of its Entry changed by `change`, while the Journal no longer shows
   * that Entry and `of` holds for it: a Task finished or added from the page is shown there too.
   */
  function changeCopyTasks(of: (entry: Entry) => boolean, change: (tasks: Task[]) => Task[]) {
    const page = entryPage();
    if (!page || pageEntryShown() || !of(page.entry())) return;
    page.setEntry((copy) => ({ ...copy, tasks: change(copy.tasks) }));
  }

  /** The Entries shown changed by `change`: the page's Entry, should it go, is copied first. */
  function changeEntries(change: (shown: Entry[]) => Entry[]) {
    const shown = pageEntryShown();
    if (shown) entryPage()?.setEntry(structuredClone(unwrap(shown)));
    setEntries(change);
  }

  /**
   * The page being read, while it is. Its answer is from before what the screen showed or took
   * off meanwhile, so each of those steps is done again over it once it lands.
   */
  let pageOut: PageOut | null = null;

  /**
   * A page read lands, or ends with none: what showed or went while it was out is done again over
   * what the Journal shows now, in order. One a later read overtook has nothing to do.
   */
  function pageLanded(out: PageOut) {
    if (pageOut !== out) return;
    pageOut = null;
    for (const step of out.meanwhile) step();
  }

  /**
   * Read the newest page, or with a cursor the one before the earliest shown: one read, so the last
   * asked wins. A change heard while it is out does not have it read again, as a burst of them
   * would keep it from ever showing: its records are placed by id, and what the changes showed
   * or took off meanwhile, which is newer, is done again over them (CODING_STANDARDS.md, Reads and
   * changes).
   */
  const pages = latestRead(async (current, cursor?: string) => {
    const out: PageOut = { newest: cursor === undefined, meanwhile: [], heard: [] };
    pageOut = out;
    try {
      const result = await callTool("list_entries", cursor === undefined ? {} : { cursor });
      if (!current()) return;
      if (cursor !== undefined) earlierAnswered();
      if (!result.ok) return pageFailed(cursor, result.error.message);
      // An Entry already shown is shown once. An earlier page goes above, keeping what is in view
      // where it was.
      const show = () => {
        setEntries((shown) => {
          const page = result.value.items.filter((read) => !shown.some((e) => e.id === read.id));
          return [...page.toReversed(), ...shown];
        });
        setEarlierCursor(result.value.next_cursor);
        // Here as the page was read; what went since is taken off again as it lands.
        notDropped(result.value.items.flatMap(({ id, tasks }) => [id, ...tasks.map((t) => t.id)]));
        pageLanded(out);
      };
      if (cursor === undefined) {
        show();
        setNewestRead(true);
        setReadingAfresh(false);
      } else column.keepPlace(show);
      void readReferringIn(new Set(result.value.items.map((entry) => entry.id)), out.heard);
    } catch (error) {
      if (!current()) return;
      if (cursor !== undefined) {
        earlierAnswered();
        // Praxis reached with no tool's answer is no want of the network: its problem line says so.
        if (!(error instanceof Unreachable) || error instanceof Unanswered) {
          return pageFailed(cursor, unreachableMessage(error));
        }
        // Older Entries need the network: said in the note, never as a problem (section 8.8;
        // DESIGN.md, Warn), and to a screen reader as what the press came to.
        setEarlierUnreached(true);
        return setHeard({ text: OLDER_NEED_NETWORK });
      }
      // With no network the Journal is the Offline Copy's, as last fetched (section 8.8): the
      // last 30 days and the older Entries this Device opened. Older ones need the network.
      const held = error instanceof Unreachable && contextCopy(contextId);
      if (!held) return setProblem(unreachableMessage(error));
      changeEntries(() => held.entries.toReversed());
      setReadingAfresh(false);
      setEarlierCursor(null);
      setFromCopy(true);
      readingCopy(contextId, true);
    } finally {
      // Not read, what the changes did meanwhile is done over what the Journal shows now.
      pageLanded(out);
    }
  });

  /**
   * An earlier page asked has its answer, or none: what the last one asked said, that older Entries
   * need the network or its problem, is no longer so, unless something since replaced that problem.
   */
  function earlierAnswered() {
    setEarlierUnreached(false);
    if (earlierProblem !== null && problem() === earlierProblem) setProblem(null);
    earlierProblem = null;
  }

  /** A page refused or failed, said on the problem line; an earlier page's, until one is read. */
  function pageFailed(cursor: string | undefined, message: string) {
    const said = setProblem(message);
    if (cursor !== undefined) earlierProblem = said;
  }

  // Shown from the copy, the Journal is read again once the network is back; and older Entries no
  // longer need it, so the note that said they did goes (section 8.8).
  onMount(() => {
    const onOnline = () => {
      setEarlierUnreached(false);
      if (fromCopy()) void readAfresh();
    };
    window.addEventListener("online", onOnline);
    onCleanup(() => window.removeEventListener("online", onOnline));
  });

  // Read once the live channel is open, so a change made meanwhile is either read or brought.
  onMount(async () => {
    await live.ready;
    const first = pages.read();
    void readKeptPage();
    await first;
    firstReadDone();
    requestAnimationFrame(() => setLineIsStatus(true));
  });

  // The page is drawn in the column's own element, once that is in the screen.
  const [inScreen, setInScreen] = createSignal(false);
  onMount(() => setInScreen(true));

  // A page kept through a switch of Context or a new time zone has its Entry read by itself, since
  // the first page read may not hold it: what it says waits for that.
  const keptPage = entryPage();
  async function readKeptPage() {
    // Left again meanwhile, the page is for the next column to read.
    const stillHere = () => entryPage() === keptPage;
    if (keptPage === null || !stillHere()) return;
    await readEntry(keptPage.id).catch(() => undefined);
    if (stillHere()) keptPage.readSinceDrawn();
  }

  // The Entry's page open as the screen reloaded into a Release is open again (section 8.8), its
  // Entry read first, so one gone meanwhile is skipped and says nothing. With no network, it opens
  // on the Entry as the Journal shows it from the Offline Copy, if it does; a read that fails any
  // other way, as with an answer no tool gave, skips it too. So does a link followed into the Journal
  // meanwhile, which the page would cover. The column drawn again meanwhile in a new time zone,
  // it opens over that one; the Context left meanwhile, it does not open (`kept.open`).
  let linkFollowed = false;
  const pageBack = latestRead(async (current, id: string) => {
    if (firstRead) await firstRead;
    let entry: Entry | undefined;
    try {
      const read = await callTool("get_entry", { id });
      // Opened meanwhile by the person, the page they opened stays.
      if (!current() || !read.ok || kept.page() || linkFollowed) return;
      entry = read.value;
    } catch (error) {
      if (!(error instanceof Unreachable)) return;
      if (!current() || kept.page() || linkFollowed) return;
      const shown = entries.find((shown) => shown.id === id);
      if (!shown) return;
      entry = structuredClone(unwrap(shown));
    }
    kept.open(entry, "words", null);
  });
  onMount(() => {
    const landed = takeLanded("entry", contextId);
    if (landed !== null) void pageBack.read(landed);
  });
  onCleanup(
    live.listen({
      // Awaited, as the channel holds what comes after a change until the Journal shows it.
      changed: async (change) => {
        await patch(change.effects, isBeforeRestore(change));
        if (change.tool === "restore") restoreHeard(change.effects);
      },
      // What the log no longer holds, the channel never brings.
      readAfresh: () => {
        restoresUnheard.clear();
        return readAfresh();
      },
    }),
  );
  // An Unsent write accepted is shown as the server keeps it, as its Unsent copy leaves.
  onCleanup(
    onSent((sent) => {
      if (sent.context !== contextId) return;
      setProblem(null);
      // Read as it now is: the live channel may have brought something newer than the answer.
      if (sent.kind === "finish") void readTask(sent.task.id);
      else void refreshAround(sent.entry.id);
    }),
  );

  /**
   * The Entries shown with the Unsent ones on this Device, each where it will go by the
   * time it was made (section 8.8). Each keeps its identity, so what is open on it stays open.
   */
  const withUnsent = createMemo((): (Entry | UnsentEntry)[] => {
    const unsentHere = unsentEntriesIn(contextId);
    const shown: (Entry | UnsentEntry)[] = [];
    let next = 0;
    for (const entry of entries) {
      while (next < unsentHere.length && (unsentHere[next] as UnsentEntry).made_at < entry.at) {
        shown.push(unsentHere[next] as UnsentEntry);
        next++;
      }
      shown.push(entry);
    }
    return [...shown, ...unsentHere.slice(next)];
  });

  /**
   * How many restores of an Entry this screen asked for that the live channel has yet to bring: a
   * delete it brings meanwhile is from before them.
   */
  const restoresUnheard = new Map<string, number>();

  /** Whether a change is from before a restore this screen asked for. */
  const isBeforeRestore = (change: Change) =>
    change.effects.some(({ id }) => restoresUnheard.has(id));

  /** A restore the live channel brought, or that was refused or got no answer, is waited for no longer. */
  function restoreHeard(effects: { id: string }[]) {
    for (const { id } of effects) {
      const unheard = restoresUnheard.get(id) ?? 0;
      if (unheard > 1) restoresUnheard.set(id, unheard - 1);
      else restoresUnheard.delete(id);
    }
  }

  /**
   * Show what a change did. A record it says was deleted is taken off at once, with no read of it,
   * so many deleted together go together; only an Entry whose page is open is read then, for the
   * page to say where it went. Any other its Effects name is read as it now is. So is one deleted
   * by a change from before the person restored it here (`beforeRestore`), heard after: taken off,
   * its row would come back without the focus it has.
   */
  async function patch(effects: Effect[], beforeRestore = false) {
    // The column drawn since hears of it by its own live channel.
    if (columnGone) return;
    pageOut?.heard.push(...effects);
    const goes = (effect: Effect) => effect.what === "deleted" && !beforeRestore;
    // All of them before anything is read, so none waits on a read another's going asks for.
    for (const effect of effects) if (goes(effect)) dropRecord(effect);
    for (const effect of effects) {
      const toRead = !goes(effect) || entryPage()?.id === effect.id;
      if (toRead && effect.kind === "entry") await readEntry(effect.id);
      if (toRead && effect.kind === "task") await readTask(effect.id);
      if (effect.what === "changed") renameLinksTo(effect);
      await readReferring(effect);
    }
  }

  /**
   * Read again what is shown, of the Entries `among` holds, that refers to the record an Effect is
   * about: an Entry a Follow-up ties to it, one linking to it once it was sent to the Trash or back,
   * which shows it deleted or not, and an open Task waiting on it or Delegated to it.
   */
  async function readReferring(effect: Effect, among: Among = everyEntry) {
    if (effect.kind === "entry") await refreshFollowUps(effect.id, among);
    if (effect.what !== "changed") await refreshEntriesLinking(effect.id, among);
    await refreshTasksNaming(effect.id, among);
  }

  // Whether no read afresh has placed its Entries, the newest page or the Offline Copy's, since one
  // began and took away those the Journal showed: set as one begins, and ended only by the read
  // still asked as it places them, so a read overtaken or failed leaves it set, though the Journal
  // may show an Entry read on its own meanwhile.
  const [readingAfresh, setReadingAfresh] = createSignal(false);
  // The Entries and Tasks taken away as gone from the Context, until a read or a write of one shows
  // it again: an Entry's copy on a page open no longer holds its words for the screen, and a write's answer
  // from before one went does not bring it back.
  const [dropped, setDropped] = createSignal<ReadonlySet<string>>(new Set());

  /** Whether an Entry a write returned was taken away since, or still holds a Task that was. */
  const holdsDropped = (entry: Entry) =>
    [entry, ...entry.tasks].some((record) => dropped().has(record.id));

  /** These records are shown, so are no longer taken away. */
  function notDropped(ids: string[]) {
    if (!ids.some((id) => dropped().has(id))) return;
    setDropped((taken) => new Set([...taken].filter((id) => !ids.includes(id))));
  }

  /** Some changes are gone from the log, so the Journal is read again from its newest page. */
  async function readAfresh() {
    const wasFromCopy = fromCopy();
    setReadingAfresh(true);
    changeEntries(() => []);
    setEarlierCursor(null);
    setFromCopy(false);
    setEarlierUnreached(false);
    setNewestRead(false);
    await pages.read();
    // Read from Praxis again, the Journal is no longer the copy's.
    if (wasFromCopy && !fromCopy()) readingCopy(contextId, false);
    // An Entry's page whose Entry is not shown now is told what became of it.
    const page = entryPage();
    if (page && !fromCopy() && !pageEntryShown()) await readEntry(page.id);
  }

  /**
   * Show an Entry as it now is, and each Entry shown with it as a Follow-up or as the one it
   * follows up, which names it by its summary and lists it among its Follow-ups.
   */
  async function refreshAround(id: string) {
    await readEntry(id);
    await refreshFollowUps(id);
  }

  /**
   * Read again each Entry shown, of those `among` holds, that a Follow-up ties to this one: one
   * following it up, or the one it follows up.
   */
  async function refreshFollowUps(id: string, among: Among = everyEntry) {
    const entry = entries.find((shown) => shown.id === id);
    const related = new Set(
      entries
        .filter(
          (shown) =>
            shown.follow_up_to?.id === id || shown.follow_ups.some((each) => each.id === id),
        )
        .map((shown) => shown.id),
    );
    if (entry?.follow_up_to) related.add(entry.follow_up_to.id);
    related.delete(id);
    for (const each of related) {
      const shown = entries.find((placed) => placed.id === each);
      if (shown && among(shown)) await readEntry(each);
    }
  }

  /**
   * Read again what a page brought that refers to a record a change named while it was out
   * (`readReferring`): the change's own reads (`patch`) read only what was shown then, and the page
   * answers from before the change.
   */
  async function readReferringIn(brought: ReadonlySet<string>, effects: Effect[]) {
    for (const effect of effects) await readReferring(effect, (entry) => brought.has(entry.id));
  }

  /**
   * Show an Entry as it now is: in place, in time order, or gone if it is. Its page, if open, is
   * given it as it is, or told where it went. The last read of an Entry wins, as two changes to it
   * in quick succession read it twice.
   */
  const readEntry = latestReadEach(async (current, id) => {
    const toldAsSent = told();
    const result = await callTool("get_entry", { id });
    if (!current()) return;
    if (!result.ok) {
      if (result.error.code === "not_found") {
        dropEntry(id);
        if (entryPage()?.id === id && !entryPage()?.gone()) await learnWhereGone(current, id);
      }
      return;
    }
    showEntry(result.value);
    // Back from the Trash, however it came back, it is no longer said to be there. This column gone,
    // what the line says since is of a delete this read may be from before.
    const said = columnGone ? toldAsSent : told();
    if (said?.restores?.id === id) contextLine.gives(said, null);
    if (entryPage()?.id === id) entryPage()?.setGone(null);
  });

  /**
   * The page's Entry is gone from the Context: to the Trash, or another way, as moved. Back and
   * shown again while the Trash is read, as it is once restored, it is gone no longer.
   */
  async function learnWhereGone(current: Current, id: string) {
    const trashed = await inTrash(current, callTool, id);
    if (!current() || pageEntryShown()) return;
    const gone: Gone = trashed === null ? "unknown" : trashed ? "deleted" : "moved";
    if (entryPage()?.id === id) entryPage()?.setGone(gone);
  }

  /**
   * Shut the Entry's page. The focus it held goes back to the button that opened it: the action in
   * the toolbar, or the one button of a touch screen's menu, else, that button drawn afresh, to its
   * Entry. Its row gone, as its Entry went elsewhere, it goes to the Entry now in its place, else
   * the one before it, else the composer. Its Entry there and not among those read, as after a
   * switch of Context or a reload into a Release, it is brought into view first. Closed for a link,
   * the page goes on to it once the column under it is in reach, and what the link leads to takes
   * the focus. Closed by itself, it hands on a focus it held and never takes one that is nowhere.
   */
  function closePage(goOn: GoOn | null, byItself = false) {
    const page = entryPage();
    if (!page) return;
    const at = page.entry().at;
    const older = !pageEntryShown() && page.gone() === null;
    const drawn = document.querySelector("#journal .entry-page");
    const held = byItself ? focusIn(drawn) : focusInOrLost(drawn);
    kept.close(page);
    const focusBack = (options?: FocusOptions) => {
      if (page.opener?.isConnected) return page.opener.focus(options);
      const item = document.getElementById(recordAnchor("entry", page.id));
      if (item) return item.focus(options);
      const after = entries.findIndex((shown) => shown.at > at);
      const inPlace = after === -1 ? entries.at(-1) : entries[after];
      (inPlace
        ? document.getElementById(recordAnchor("entry", inPlace.id))
        : document.getElementById(JOURNAL_COMPOSER)
      )?.focus(options);
    };
    queueMicrotask(async () => {
      if (!goOn) {
        if (!held) return;
        const anchor = recordAnchor("entry", page.id);
        if (older && (await bringIntoView(page.id, anchor, { ifLost: true }))) return;
        // The person having moved on while earlier Entries were read, it takes no focus.
        if (!older || focusInOrLost(null)) focusBack();
        return;
      }
      goOn.asPageCloses?.();
      onceShown(() => {
        // A focus the page took with it is kept in the Journal, should the link lead to nothing
        // now, as to an Entry deleted since.
        if (focusInOrLost(null)) focusBack({ preventScroll: true });
        goOn.lead();
      });
    });
  }

  // Drops the link that waits for the column to be shown, if one does.
  let dropWaiting: (() => void) | undefined;
  onCleanup(() => dropWaiting?.());

  /**
   * Go on to what a link leads to once the column is shown: now, or, the person having left it by
   * another tab or for Settings before the page closed, as while a Save was out, when they come
   * back, since nothing in a hidden column takes the focus or is scrolled to. Come back by another
   * way in, as by the composer's key, they asked for that since, and it drops this one
   * (`followIntoJournal`). So does a suspended search brought back meanwhile, by the browser's
   * history, whether or not the column is shown yet.
   */
  function onceShown(lead: () => void) {
    if (body.checkVisibility()) return lead();
    const observer = new ResizeObserver(() => {
      if (!body.checkVisibility()) return;
      observer.disconnect();
      lead();
    });
    observer.observe(body);
    dropWaiting = () => observer.disconnect();
  }

  // The way to close the page open for a link, handed over by each page as it opens.
  let closePageFor: ((goOn: GoOn) => void) | undefined;

  /**
   * Go on to what a link followed from elsewhere on the screen leads to: at once, or, with an
   * Entry's page open over the column, once it closes, which it may ask about first (section 8.4).
   * Each way in from elsewhere goes through here, the ways to the composer and `/` too, so none
   * leads under the page.
   */
  function followIntoJournal(goOn: GoOn) {
    linkFollowed = true;
    // Followed since, this one takes the place of one that waits.
    dropWaiting?.();
    if (entryPage() && closePageFor) return closePageFor(goOn);
    goOn.asPageCloses?.();
    goOn.lead();
  }

  /**
   * Go to the composer from elsewhere on the screen, by `r`, the skip link, a Project's next Task,
   * a share or the shortcut: aimed at the Project if one is given, then `giveCaret`. A search on a
   * phone's own screen, which has no composer, ends as by its back arrow; one suspended, or shown
   * with the composer below it, stays (section 8.4).
   */
  function toComposer(
    aim: Aim | null,
    giveCaret = () => document.getElementById(JOURNAL_COMPOSER)?.focus(),
  ) {
    followIntoJournal({
      asPageCloses() {
        if (aim) aimComposer(aim);
      },
      lead() {
        if (onPhone() && searching()) search.end();
        giveCaret();
      },
    });
  }

  /**
   * How many times each Entry has been shown or dropped. A link write's answer, read on the server
   * before a change the screen has shown since, would put back the older Entry: one that counts a
   * change since the write began is read again rather than shown.
   */
  const placings = new Map<string, number>();
  const placed = (id: string) => placings.get(id) ?? 0;
  const place = (id: string) => placings.set(id, placed(id) + 1);

  /**
   * Show an Entry as a read or a write gave it, now and over a page being read: in place, or in
   * time order. Its page, if open, has it too, though it is not shown, as an Entry older than those
   * read is not.
   */
  function showEntry(entry: Entry) {
    place(entry.id);
    pageOut?.meanwhile.push(() => showEntry(entry));
    notDropped([entry.id, ...entry.tasks.map((task) => task.id)]);
    if (entryPage()?.id === entry.id) entryPage()?.setEntry(entry);
    const at = entries.findIndex((shown) => shown.id === entry.id);
    // Patched in place, so what is open on it stays open.
    if (at !== -1) return setEntries(at, reconcile(entry, { key: "id" }));
    // With the newest page still to come, it shows once that page does, if it falls within it.
    if (pageOut?.newest) return;
    const oldest = entries[0];
    // Earlier than the earliest shown, with earlier ones still to load: it shows when they do.
    if (earlierCursor() !== null && oldest && entry.at < oldest.at) return;
    const after = entries.findIndex((shown) => shown.at > entry.at);
    setEntries((shown) => shown.toSpliced(after === -1 ? shown.length : after, 0, entry));
  }

  /**
   * Show an Entry as a write of the screen's own returned it. One gone since, or with a Task gone
   * since, as the live channel told before the answer came, is read as it now is, so the answer
   * never brings either back.
   */
  function showWritten(entry: Entry) {
    setProblem(null);
    if (holdsDropped(entry)) return void readEntry(entry.id).catch(() => undefined);
    // A read of it still out, as a page kept through a switch of Context has, answers from before
    // the write, and would take it back: it is sent again.
    readEntry.changed(entry.id);
    showEntry(entry);
  }

  /**
   * Bring a record into view: an Entry, or a Task on the Entry it hangs off, once the Journal is
   * first read, then reading earlier pages until that Entry is shown. Gives false where that
   * finds none, as with one gone meanwhile or earlier pages out of reach. Another asked for
   * meanwhile takes its place, and the focus with it. As a page shuts (`ifLost`), it takes the
   * focus only where the person has not moved on meanwhile.
   */
  async function bringIntoView(entry: string, anchor: string, { ifLost = false } = {}) {
    let found = true;
    await bringing.read(entry, anchor, ifLost, () => {
      found = false;
    });
    return found;
  }
  // One at a time, the last asked for: nothing waits between it and a record already shown.
  const bringing = latestRead(
    async (current, entry: string, anchor: string, ifLost: boolean, notFound: () => void) => {
      if (firstRead) await firstRead;
      while (current() && !entries.some((shown) => shown.id === entry)) {
        const cursor = earlierCursor();
        if (cursor === null) return notFound();
        await pages.read(cursor);
        // A page refused or not reached leaves the cursor where it was: the problem is shown.
        if (earlierCursor() === cursor) return current() ? notFound() : undefined;
      }
      if (!current()) return;
      // Opened here, an older Entry stays in the Offline Copy, readable with no network.
      const opened = entries.find((shown) => shown.id === entry);
      if (opened) noteOpened(contextId, structuredClone(unwrap(opened)));
      // Held to its newest, the column would scroll back there as the Entries show again.
      column.letGo();
      requestAnimationFrame(() => {
        const shown = document.getElementById(anchor);
        shown?.scrollIntoView({ block: "center" });
        if (!ifLost || focusInOrLost(null)) shown?.focus({ preventScroll: true });
      });
    },
  );

  /**
   * Show a Task as it now is, on the Entry it hangs off, or gone from it if it is. The last read of
   * a Task wins, as two changes to it in quick succession read it twice.
   */
  const readTask = latestReadEach(async (current, id) => {
    const result = await callTool("get_task", { id });
    if (!current()) return;
    if (result.ok) {
      setProblem(null);
      return placeTask(result.value);
    }
    if (result.error.code === "not_found") dropTask(id);
  });

  /**
   * A record a change says was deleted is no longer shown. A read still out that holds it, its own
   * or, of a Task, its Entry's, answers from before the delete and would bring it back: it is sent
   * again.
   */
  function dropRecord({ kind, id }: Effect) {
    if (kind === "entry") {
      readEntry.changed(id);
      dropEntry(id);
    }
    if (kind === "task") {
      readTask.changed(id);
      const origin = entries.find((entry) => entry.tasks.some((task) => task.id === id));
      if (origin) readEntry.changed(origin.id);
      dropTask(id);
    }
  }

  /** An Entry gone from the Context is no longer shown, now nor over a page being read. */
  function dropEntry(id: string) {
    place(id);
    pageOut?.meanwhile.push(() => dropEntry(id));
    setDropped((taken) => new Set(taken).add(id));
    changeEntries((shown) => shown.filter((e) => e.id !== id));
  }

  /** A Task gone is taken off the Entry it hung off, now and over a page being read. */
  function dropTask(id: string) {
    pageOut?.meanwhile.push(() => dropTask(id));
    setDropped((taken) => new Set(taken).add(id));
    const hangsOff = (entry: Entry) => entry.tasks.some((task) => task.id === id);
    const without = (tasks: Task[]) => tasks.filter((task) => task.id !== id);
    setEntries(hangsOff, "tasks", without);
    changeCopyTasks(hangsOff, without);
  }

  /**
   * A record's summary is what a link to it shows: a Task's title, a Project's or Person's name.
   * Renamed, its links show the new one, now and over a page being read.
   */
  function renameLinksTo(effect: Effect) {
    pageOut?.meanwhile.push(() => renameLinksTo(effect));
    setEntries(
      (entry) => entry.links.some((link) => link.to.id === effect.id),
      "links",
      (link) => link.to.id === effect.id,
      "to",
      "summary",
      effect.summary,
    );
  }

  /** Read again each Entry shown, of those `among` holds, that links to this record. */
  async function refreshEntriesLinking(id: string, among: Among = everyEntry) {
    const linking = entries.filter(
      (entry) => among(entry) && entry.links.some((link) => link.to.id === id),
    );
    for (const entry of linking) await readEntry(entry.id);
  }

  /**
   * Read again each Task shown, on the Entries `among` holds, that names this record, waiting on
   * it or Delegated to it.
   */
  async function refreshTasksNaming(id: string, among: Among = everyEntry) {
    const naming = entries
      .filter(among)
      .flatMap((entry) => entry.tasks)
      .filter((task) => {
        if (task.id === id || task.state.is !== "open") return false;
        const { waiting, delegated } = task.state;
        return delegated?.to.id === id || (waiting ?? []).some(({ on }) => on.id === id);
      });
    for (const task of naming) await readTask(task.id);
  }

  /**
   * Show a Task as a write returned it, on the Entry it hangs off: in its place, or after the
   * others when a rule made it, as a Recurrence makes the next Occurrence on the same Entry. One
   * gone since is read as it now is, as `showWritten` has it.
   */
  function showTask(task: Task) {
    // A read of it still out, a change's, answers from before the write, and would take back what
    // it did, as a finish's tick: it is sent again. So is one of its Entry, which holds it.
    readTask.changed(task.id);
    readEntry.changed(task.origin_entry);
    setProblem(null);
    if (dropped().has(task.id)) return void readTask(task.id).catch(() => undefined);
    placeTask(task);
  }

  /** A Task on the Entry it hangs off, now and over a page being read, as `showTask` places it. */
  function placeTask(task: Task) {
    pageOut?.meanwhile.push(() => placeTask(task));
    notDropped([task.id]);
    const onEntry = (entry: Entry) => entry.id === task.origin_entry;
    const shown = entries.find(onEntry)?.tasks.some((each) => each.id === task.id);
    // Patched in place, so what is open on it stays open.
    if (shown) setEntries(onEntry, "tasks", (each) => each.id === task.id, task);
    else setEntries(onEntry, "tasks", (tasks) => [...tasks, task]);
    changeCopyTasks(onEntry, (tasks) =>
      tasks.some((each) => each.id === task.id)
        ? tasks.map((each) => (each.id === task.id ? task : each))
        : [...tasks, task],
    );
  }

  /**
   * Whether the line may take the focus from an Entry going, on it or lost with it: never once this
   * column has gone, when another Context is shown, or the person is back.
   */
  const focusOf = (entry: string) =>
    !columnGone && focusInOrLost(document.getElementById(recordAnchor("entry", entry)));

  /**
   * An Entry deleted from its actions is said with Restore, which takes the focus from the Entry
   * gone, unless the person has moved on meanwhile. Its row gone before the answer came
   * (`rowGone`), with the Entry not known to be gone, it was restored elsewhere already, or the
   * Journal read afresh: it is read, and one the read shows is not said to be in the Trash. Nor is
   * one said over a change answered since, whose Restore may have the focus.
   */
  async function deleted(entry: Entry, out: JournalChangeOut, effects: Effect[], rowGone: boolean) {
    setProblem(null);
    if (rowGone && !dropped().has(entry.id)) {
      const placedBefore = placed(entry.id);
      await readEntry(entry.id).catch(() => undefined);
      if (placed(entry.id) !== placedBefore && !dropped().has(entry.id)) return;
    }
    // On the line's Restore, an earlier Delete's, it goes with that one's words.
    const focused = focusOf(entry.id) || (!columnGone && focusIn(line));
    const named = summarizeWords(entry.words);
    const said = out.says({
      text: `“${named}” is in the Trash.`,
      restores: { id: entry.id, named },
    });
    if (said && focused) queueMicrotask(() => line.querySelector<HTMLElement>("button")?.focus());
    // A read of what refers to it that fails, as with the network just lost, leaves that as shown:
    // the live channel brings the same change, and it is read again then.
    void patch(effects).catch(() => undefined);
  }

  /**
   * An Entry moved from its Move form is said on the status line, which takes the focus from the
   * Entry going, unless the person has moved on meanwhile.
   */
  function moved(entry: Entry, out: JournalChangeOut, said: string) {
    setProblem(null);
    const focused = focusOf(entry.id);
    out.says({ text: said });
    if (focused) line.focus();
  }

  /**
   * A link removed from an Entry under it is said on the status line, with Put back, which is undo
   * and not a question (PRODUCT.md, principle 3). It puts back a link to a record in the Trash too,
   * dormant as it was.
   */
  function linkRemoved(gone: Link, entry: Entry, out: JournalChangeOut) {
    out.says({
      text: `Removed ${linkName(gone)} from the Entry.`,
      putsBack: { entry: entry.id, link: gone, words: entry.words },
    });
  }

  /**
   * What the status line's Put back puts back, while the screen holds the Entry's words and they
   * are those its link was removed from (section 8.4): among the Entries the Journal shows, or,
   * while no read afresh since has placed its Entries, on the Entry's page open on it, unless the
   * Entry was taken away meanwhile. Changed, on its page or by the Agent, the link's span may hold
   * other words; not held, as once the Entry is deleted or moved, or not among the Entries a read
   * afresh brought, they are not known to be those. Either way Put back goes, and the line only
   * says what was removed. The page's copy may be older than the words now, so Put back sends the
   * text the link spanned, and is refused as stale, and goes, if the words there have changed.
   */
  const putsBack = (shown: Told) => {
    const back = shown.putsBack;
    if (!back) return undefined;
    const page = entryPage();
    const onItsPage =
      readingAfresh() && !dropped().has(back.entry) && page?.id === back.entry && !page.gone();
    const held =
      entries.find((each) => each.id === back.entry) ?? (onItsPage ? pageEntry() : undefined);
    return held?.words === back.words ? back : undefined;
  };

  // The Entries with a write to their links on its way, a remove or a Put back.
  const [writingLinks, setWritingLinks] = createSignal<ReadonlySet<string>>(new Set());
  /**
   * Send a write to an Entry's links, one at a time on each Entry: while it is out the Entry's
   * removes and a Put back for it are disabled, since nothing orders two answers about one Entry's
   * links, which make no Version, and an answer read before the other's could show a link the
   * server no longer has. Accepted, the Entry is shown as answered and the problem line cleared,
   * unless another change said a problem meanwhile; refused or unreached, that is said of what was
   * `sent`, and it gives nothing, why told to `onRefused`, whose work the write waits on before the
   * next may start.
   */
  async function writeLinks(
    { sent, out }: LinkWrite,
    write: () => Promise<ToolResult<Written<Entry>>>,
    onRefused?: (why: NotMade) => Promise<void> | void,
  ): Promise<Written<Entry> | null> {
    const entry = sent.of.id;
    const problemBefore = problem();
    const placedBefore = placed(entry);
    setWritingLinks((all) => new Set(all).add(entry));
    try {
      const answer = await madeOrNot(write());
      if ("notMade" in answer) {
        out.refused(sent, answer.notMade);
        await onRefused?.(answer.notMade);
        return null;
      }
      const { made } = answer;
      out.isIn();
      if (problem() === problemBefore) setProblem(null);
      if (placed(entry) !== placedBefore || holdsDropped(made.record)) {
        // Shown or dropped since the write began, as the live channel heard a change: the answer
        // may be from before it, so the Entry is read again rather than put back as it was. The
        // read is awaited inside the write, so no other link write on the Entry starts while it is
        // out, and, overtaken, until the read that overtook it lands: the remove's focus is handed
        // on over the Entry as it now is, not one still showing the link it took off. One that
        // fails leaves what is shown, and the next change heard mends it.
        await readEntry(entry).catch(() => undefined);
        return made;
      }
      // A read of the Entry still out, the live channel's or a Put back's, answers from before the
      // write, and would bring back a link it took off: it is sent again.
      readEntry.changed(entry);
      showEntry(made.record);
      return made;
    } finally {
      setWritingLinks((all) => new Set([...all].filter((each) => each !== entry)));
    }
  }

  /**
   * Put back the link a remove took off, at its anchor, so the Entry reads as before. Once it is
   * back the line that said it went empties, unless another change is said meanwhile, and the
   * focus Put back held goes to the remove of the link it brought back. Refused, it stays on Put
   * back, or goes to the Entry once Put back has gone from the line, as a stale refusal takes it.
   */
  async function putBack(button: HTMLButtonElement, shown: Told, back: PutBack) {
    const answered = contextLine.undoSent(shown);
    if (answered === null) return;
    const hadFocus = focusIn(button);
    const input = linkToolInput(back.entry, back.link, back.words);
    const sent: LinkWrite["sent"] = {
      of: { kind: "entry", id: back.entry },
      named: summarizeWords(back.words),
      other: { kind: "link", name: linkName(back.link) },
      tool: "add_link",
      input,
    };
    const answer = await writeLinks(
      { sent, out: sending() },
      () => callTool("add_link", input),
      // Stale, the words at its span have changed: Put back goes, the line only saying what was
      // removed, and the Entry is read again, so the screen shows the words as they are now. The
      // read is awaited inside the write, so no other link write on the Entry starts while it is
      // out. A read that fails leaves the words shown, and the problem line on the refusal, which
      // is what the person can mend: the focus still goes on to the Entry.
      async (why) => {
        if (why.kind !== "refused" || why.code !== "stale") return;
        contextLine.gives(shown, { text: shown.text });
        await readEntry(back.entry).catch(() => undefined);
      },
    ).finally(answered);
    if (columnGone) {
      if (answer) contextLine.gives(shown, null);
      return;
    }
    if (!answer) {
      if (!hadFocus || !focusInOrLost(button)) return;
      // Gone from the line, as another change was said or a stale refusal took it, it leaves the
      // focus to the Entry.
      if (button.isConnected) button.focus({ preventScroll: true });
      else
        document.getElementById(recordAnchor("entry", back.entry))?.focus({ preventScroll: true });
      return;
    }
    contextLine.gives(shown, null);
    const row = document.getElementById(recordAnchor("entry", back.entry));
    if (!row || !hadFocus || !focusInOrLost(button)) return;
    focusLinkRemove(
      row,
      inTheirPlace(answer.record.links).findIndex((each) => sameLink(each, back.link)),
    );
  }

  const [restoring, setRestoring] = createSignal(false);
  /**
   * Bring an Entry back from the Trash, with what went with it, and show what that changed, from
   * the status line or from its page. Asked for again while one is on its way, it asks nothing
   * more. With no network it is refused as any write but recording an Entry is (section 8.8).
   * Refused as not in the Trash, one found back in the Context already, as restored elsewhere, is as
   * was wanted.
   */
  async function restoreEntry({ id, named }: EntrySaid, saysHere: SaysHere): Promise<Restored> {
    if (restoring()) return { back: false };
    setRestoring(true);
    const out = drawnColumn.sends(saysHere);
    const change: ChangeSent<Changed> = {
      of: { kind: "entry", id },
      named,
      tool: "restore",
      input: { id },
    };
    // Counted before it is sent, as the live channel may bring it before its answer.
    restoresUnheard.set(id, (restoresUnheard.get(id) ?? 0) + 1);
    let restored = false;
    try {
      const answer = await madeOrNot(callTool("restore", { id }));
      if ("notMade" in answer) {
        const { notMade: why } = answer;
        const already =
          why.kind === "refused" &&
          why.code === "not_found" &&
          (await readAlone((current) => isInContext(current, callTool, { kind: "entry", id })));
        if (!already) {
          out.refused(change, why);
          return { back: false };
        }
        // Nothing was made, so what was refused stays said, but for an earlier Restore of it.
        if (problem()?.alone?.isOf(change)) setProblem(null);
        contextLine.late.soAlready(change);
        if (!columnGone) await readEntry(id).catch(() => undefined);
        return { back: true, already };
      }
      restored = true;
      out.isIn();
      // Back, from the status line or from its page, an earlier problem is no longer the news.
      setProblem(null);
      await patch(answer.made.effects);
      return { back: true, already: false };
    } finally {
      if (!restored) restoreHeard([{ id }]);
      setRestoring(false);
    }
  }

  /**
   * Restore an Entry the status line says is in the Trash. Once it is back, the line that said it
   * went empties, unless another change is said meanwhile, and the focus Restore had goes to the
   * Entry.
   */
  async function restoreTold(button: HTMLButtonElement, shown: Told, entry: EntrySaid) {
    const answered = contextLine.undoSent(shown);
    if (answered === null) return;
    const restored = await restoreEntry(entry, saysHere).finally(answered);
    if (!restored.back) return;
    contextLine.gives(shown, null);
    if (!restored.already) setHeard({ text: "Restored." });
    if (!columnGone && focusInOrLost(button)) {
      document.getElementById(recordAnchor("entry", entry.id))?.focus();
    }
  }

  // What a search found is shown in place of the Entries, which stay as they were under it.
  const search = createSearch({
    timeZone: props.timeZone,
    get contextName() {
      return props.contextName;
    },
    formatTime: dayAndTimeIn(props.timeZone),
    onShowInJournal: (entry, anchor) => void bringIntoView(entry, anchor),
    followIn: (lead) => followIntoJournal({ lead }),
    onBroughtBack: () => dropWaiting?.(),
  });
  const searching = search.shown;
  // An Entry opened from elsewhere on the screen is shown as a hit opened is, earlier Entries read
  // until it is shown, but the search ends, a suspended one too: there is nothing to come back to.
  props.giveToEntry((id) =>
    followIntoJournal({
      lead() {
        if (searching() || search.suspended()) search.end();
        void bringIntoView(id, recordAnchor("entry", id));
      },
    }),
  );
  // A Person is shown as their hit found leads: the search narrowed to them alone.
  props.giveToPerson((person) => followIntoJournal({ lead: () => search.narrowToPerson(person) }));
  props.giveToComposer((aim) => toComposer(aim));
  let body!: HTMLDivElement;
  // The Entries open at their newest, beside the composer; what was found keeps its own order.
  const column = followNewest({
    items: withUnsent,
    anchored: () => !searching(),
    arrivalsSaid: (count) =>
      count === 1 ? "1 new Entry." : `${count.toLocaleString()} new Entries.`,
    handOnTo: () => document.getElementById(JOURNAL_COMPOSER),
  });
  // Parted into days in the zone its times are shown in, oldest first, each day's caption a heading
  // over a list of its own, so each list counts its Entries alone. A day is told by its date, so
  // what is shown on it stays as Entries come and go.
  const byDay = createMemo(() =>
    Map.groupBy(withUnsent(), (item) => dayIn(new Date(madeAt(item)).getTime(), props.timeZone)),
  );

  kept.drawnOver({
    // Read from the store itself: the page's Entry outlives the column's memo of it.
    entry(id) {
      const shown = entries.find((each) => each.id === id);
      return shown && structuredClone(unwrap(shown));
    },
    showEntry: showWritten,
    showTask,
    readEntry: (id) => readEntry(id).catch(() => undefined),
  });

  // What the Journal holds of the place, as the screen reloads into a Release (section 8.8): the
  // Entry's page open, where the Entries are scrolled, and the search asked, which that reload
  // asks again.
  holdPlace(() => ({
    entry: entryPage()?.id ?? null,
    journal: column.anchor(),
    search: search.asked(),
  }));
  const searchLanded = takeLanded("search", contextId);
  if (searchLanded) search.askAgainAfterReload(searchLanded);
  // Opened by that reload, the Entries are scrolled where they were, earlier pages read until the
  // Entry at the top is shown, but never more Entries than were shown then.
  onMount(async () => {
    const landed = takeLanded("journal", contextId);
    if (landed === null) return;
    if (firstRead) await firstRead;
    const shown = () => withUnsent().some((item) => item.id === landed.item);
    while (!shown() && withUnsent().length < landed.shown) {
      const cursor = earlierCursor();
      if (cursor === null) break;
      await pages.read(cursor);
      if (earlierCursor() === cursor) break;
    }
    requestAnimationFrame(() => column.toAnchor(landed));
  });
  const days = createMemo(() => [...byDay().keys()]);

  return (
    <>
      <search.Field />
      <PeerBody
        ref={(element) => {
          body = element;
          column.scroller(element);
        }}
      >
        <search.Found />
        <Show when={!searching() && earlierCursor()}>
          {(cursor) => (
            <button
              type="button"
              class="quiet journal-earlier"
              onClick={(event) =>
                void showEarlier({
                  button: event.currentTarget,
                  shown: () => entries,
                  read: () => pages.read(cursor()),
                  itemOf: (id) => document.getElementById(recordAnchor("entry", id)),
                })
              }
            >
              Show earlier Entries
            </button>
          )}
        </Show>
        <Show when={!searching() && (fromCopy() || earlierUnreached())}>
          <p class="peer-note">{OLDER_NEED_NETWORK}</p>
        </Show>
        {/*
         * Read from Praxis and holding nothing, it says so, and what words can hold beyond words,
         * where the first Entry is about to be written; the Offline Copy's may be short of it.
         */}
        <Show when={!searching() && newestRead() && !fromCopy() && withUnsent().length === 0}>
          <div class="peer-empty">
            <p>Nothing recorded in {props.contextName ?? "this Context"} yet.</p>
            <p class="peer-empty-hint">
              Start a line with [] for a Task. Type @ to mention a Person, # to reference a Task or
              Project.
            </p>
          </div>
        </Show>
        <div
          class="entry-days"
          hidden={searching()}
          ref={(element) => {
            column.content(element);
            stepAlongEntries(element, (days) => [
              ...days.querySelectorAll(":scope > .entry-day > .entry-list > .entry"),
            ]);
          }}
        >
          <For each={days()}>
            {(day) => (
              <div class="entry-day">
                {/* Each day's list is named by its caption. */}
                <DayCaption day={day} timeZone={props.timeZone} id={`day-${day}`} />
                <ol class="entry-list" aria-labelledby={`day-${day}`}>
                  <For each={byDay().get(day)}>
                    {(entry) =>
                      isUnsent(entry) ? (
                        <UnsentEntryItem
                          write={entry}
                          formatTime={(at) => timeOfDay.format(new Date(at))}
                          timeZone={props.timeZone}
                        />
                      ) : (
                        <EntryItem
                          entry={entry}
                          formatTime={(at) => timeOfDay.format(new Date(at))}
                          formatWhen={pageWhen}
                          timeZone={props.timeZone}
                          onEntry={showWritten}
                          onOpenPage={(start, opener) =>
                            kept.open(structuredClone(unwrap(entry)), start, opener)
                          }
                          followedUp={followingUp()?.id === entry.id}
                          onFollowUp={(head) => {
                            setFollowingUp({ id: entry.id, summary: summarizeWords(entry.words) });
                            // The composer is in view beside the column, so the column stays where
                            // the person chose the Entry, but for the least that keeps the Entry's
                            // head, marked, in view above the composer as it opens (section 8.4).
                            document
                              .getElementById(JOURNAL_COMPOSER)
                              ?.focus({ preventScroll: true });
                            column.keepAboveFoot(head);
                          }}
                          onTask={showTask}
                          onOpenTask={props.onOpenTask}
                          onShowHeldChange={props.onShowHeldChange}
                          onSending={(says) => drawnColumn.sends(says ?? saysHere)}
                          onDeleted={(out, effects, rowGone) =>
                            void deleted(entry, out, effects, rowGone)
                          }
                          onMoved={(out, said) => moved(entry, out, said)}
                          writingLinks={writingLinks().has(entry.id)}
                          onWriteLinks={writeLinks}
                          onLinkRemoved={linkRemoved}
                          onProblem={setProblem}
                        />
                      )
                    }
                  </For>
                </ol>
              </div>
            )}
          </For>
        </div>
      </PeerBody>
      {/* Drawn over the whole column, outside the list, so no row's going takes it; keyed by the
          page, so one opened on another Entry starts afresh. One kept through a switch of Context
          is drawn once the column under it is in the screen. */}
      <Show when={inScreen() && entryPage()} keyed>
        {(page) => (
          <EntryPage
            page={page}
            entry={pageEntry() ?? page.entry()}
            timeZone={props.timeZone}
            when={pageWhen(page.entry().at)}
            column={body.closest<HTMLElement>(".peer") ?? document.body}
            onTask={showTask}
            onSending={(says) => drawnColumn.sends(says)}
            refusals={() => (
              <JournalRefusals late={contextLine.late} onShowRecord={props.onShowRecord} />
            )}
            onRestore={(says) =>
              restoreEntry({ id: page.id, named: summarizeWords(page.entry().words) }, says)
            }
            restoring={restoring()}
            giveCloseFor={(closeFor) => {
              closePageFor = closeFor;
            }}
            onClose={closePage}
          />
        )}
      </Show>
      <div class="peer-foot">
        <column.JumpToLatest />
        {/* Given the focus once a move it says took the Entry that had it. */}
        <p class="moved" role={lineIsStatus() ? "status" : undefined} ref={line} tabIndex={-1}>
          <Show when={contextLine.shown()}>
            {(said) => (
              <>
                {said().text}
                <Show when={said().restores}>
                  {(entry) => (
                    <>
                      {" "}
                      <button
                        type="button"
                        class="text-act"
                        onClick={(event) => void restoreTold(event.currentTarget, said(), entry())}
                      >
                        Restore
                      </button>
                    </>
                  )}
                </Show>
                <Show when={putsBack(said())}>
                  {(back) => (
                    <>
                      {" "}
                      <button
                        type="button"
                        class="text-act"
                        disabled={writingLinks().has(back().entry) || contextLine.undoOut(said())}
                        onClick={(event) => void putBack(event.currentTarget, said(), back())}
                      >
                        Put back
                      </button>
                    </>
                  )}
                </Show>
              </>
            )}
          </Show>
        </p>
        <JournalRefusals
          late={contextLine.late}
          covered={inScreen() && entryPage() !== null}
          onShowRecord={props.onShowRecord}
        />
        {/* A live region of its own, so the line above stays the Journal's one status line. */}
        <Said words={heard()} />
        <Show when={problem()}>
          {(message) => (
            <p class="problem" role="alert">
              {message().text}
            </p>
          )}
        </Show>
        <Composer
          contextName={props.contextName}
          timeZone={props.timeZone}
          followingUp={followingUp()}
          onStopFollowingUp={() => setFollowingUp(null)}
          onFollowingUpBack={setFollowingUp}
          onSending={sending}
          onUnsent={(leftOff, aimedAt, out) => {
            setProblem(null);
            out.isIn();
            out.tookDraft();
            // Nothing is dropped silently (section 8.8).
            const lost = [
              leftOff ? (contextCopy(contextId) ? LEFT_OFF_WITH_COPY : LEFT_OFF) : null,
              aimedAt ? aimLeftOff(aimedAt.name) : null,
            ].filter((said) => said !== null);
            if (lost.length > 0) out.says({ text: lost.join(" ") });
            // Kept Unsent, it is in the Journal all the same, and the person's own.
            column.toNewest();
          }}
          onRecorded={(entry, out) => {
            out.isIn();
            out.tookDraft();
            setHeard({ text: `Recorded in ${props.contextName ?? "this Context"}.` });
            showWritten(entry);
            column.toNewest();
            if (entry.follow_up_to) void readEntry(entry.follow_up_to.id);
          }}
          leftOff={contextLine.leftOff()}
          onLeftOff={contextLine.sayLeftOff}
          onCaretWanted={(giveCaret) => toComposer(null, giveCaret)}
          onProblem={setProblem}
        />
      </div>
    </>
  );
}

/** What the problem line says: a read's failure, or a change refused, by its reason alone. */
type Problem = { text: string; alone: SaidAlone | null };

/** A write to one Entry's links, as it is named where it is refused, and on its way. */
type LinkWrite = {
  sent: ChangeSent<Extract<Changed, { kind: "entry" }>>;
  out: JournalChangeOut;
};

/**
 * A page of Entries being read: whether it is the newest; each step that showed something
 * or took it off while it was out, to do again over it once it lands, in order; and the Effects of
 * the changes heard meanwhile, to read again what the page brings that refers to their records.
 */
type PageOut = { newest: boolean; meanwhile: (() => void)[]; heard: Effect[] };

/** Which of the Entries shown a read again goes through. */
type Among = (entry: Entry) => boolean;

/** Every Entry shown. */
const everyEntry: Among = () => true;

/**
 * The Journal's note while what it shows reaches back no further for want of the network, from the
 * Offline Copy or from an earlier page asked with none (section 8.8).
 */
const OLDER_NEED_NETWORK = "Older Entries need the network.";

/** Said when an Entry kept Unsent leaves off what it cannot take with no Offline Copy. */
const LEFT_OFF =
  "Kept Unsent with its words and Inline Tasks only: its links and the Entry it followed up need the network, so add them once it is sent.";

/** Said when an Entry kept Unsent leaves off what the Offline Copy does not hold. */
const LEFT_OFF_WITH_COPY =
  "Kept Unsent without what this Device does not hold: a new Person or Project, or a link or Follow-up to a record not in its Offline Copy, needs the network, so add it once it is sent.";

/**
 * Said when an Entry aimed at a Project is kept Unsent: its Tasks are made only once it is sent,
 * and the aim lasted the one Entry, so nothing puts them in the Project.
 */
function aimLeftOff(project: string): string {
  return `Kept Unsent, so the Tasks it makes once sent are not put in ${project}: put them there from their pages.`;
}

/** What Standing means, heard with the mark a Standing Entry always shows. */
const STANDING_MEANS = "given to the Agent at the start of every Run";

/** What Standing means, as the mark's tooltip says it. */
const STANDING = `A Standing Entry is ${STANDING_MEANS}`;

/** Whether what the Journal shows is an Entry still Unsent on this Device. */
function isUnsent(item: Entry | UnsentEntry): item is UnsentEntry {
  return "made_at" in item;
}

/** When what the Journal shows was made: an Entry's time, or an Unsent one's on this Device. */
function madeAt(item: Entry | UnsentEntry): string {
  return isUnsent(item) ? item.made_at : item.at;
}

function EntryItem(props: {
  entry: Entry;
  /** An instant's time of day in the Context's time zone, under the caption of its day. */
  formatTime: (at: string) => string;
  /** An instant as an Entry's page dates it, in the Context's time zone: "28 Nov, 4:00 PM". */
  formatWhen: (at: string) => string;
  /** The Context's time zone. */
  timeZone: string;
  /** The Entry as a change to it returned it. */
  onEntry: (entry: Entry) => void;
  /** The person chose to open the Entry's page, on its words or on adding a Task, from a button. */
  onOpenPage: (start: PageStart, opener: HTMLButtonElement) => void;
  /** The person chose to record a Follow-up to it, its head (its time and marks) given. */
  onFollowUp: (head: HTMLElement) => void;
  /** It is the Entry the composer's next Entry follows up, and is marked so. */
  followedUp: boolean;
  onTask: (task: Task) => void;
  /** Open one of its Tasks' page in Attention, from the Task's title. */
  onOpenTask: (id: string) => void;
  /** Bring a Held Change on it into view in Attention. */
  onShowHeldChange: (anchor: string) => void;
  /** A change to it, or to a Task under it, is sent, which says why it was refused as `saysHere` does. */
  onSending: (saysHere?: SaysHere) => JournalChangeOut;
  /**
   * The Entry went to the Trash, with what went with it: what the delete changed, and whether this
   * row had gone before the answer came.
   */
  onDeleted: (out: JournalChangeOut, effects: Effect[], rowGone: boolean) => void;
  /** The Entry moved to another Context, with its unit, as said. */
  onMoved: (out: JournalChangeOut, said: string) => void;
  /** A write to its links is on its way, so its removes are disabled. */
  writingLinks: boolean;
  /** Send a write to its links, one at a time: its answer, or nothing if it failed, as said. */
  onWriteLinks: (
    of: LinkWrite,
    write: () => Promise<ToolResult<Written<Entry>>>,
  ) => Promise<Written<Entry> | null>;
  /** A link was removed from under it, as it was before it went, and the Entry as it is after. */
  onLinkRemoved: (gone: Link, from: Entry, out: JournalChangeOut) => void;
  /** Its Versions could not be read. */
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  const heldChanges = useHeldChanges();
  // The newest Held Change left on it, which its marker leads to in Attention.
  const held = () => heldChanges.all().find((each) => each.entry.id === props.entry.id);
  const [showingVersions, setShowingVersions] = createSignal(false);
  const [deleting, setDeleting] = createSignal(false);
  const [marking, setMarking] = createSignal(false);
  const [moving, setMoving] = createSignal(false);
  let row!: HTMLLIElement;
  let head!: HTMLDivElement;
  // The button its More menu opens from, or a touch screen's one button, which the Move form gives
  // the focus back to as it closes.
  let more: HTMLButtonElement | undefined;
  // The day an instant falls on in the Context's zone, as a mark gives a day: "28 Nov".
  const dayOf = markDayIn(props.timeZone);

  /** The Entry as a change to it names it, should it be refused. */
  const asSent = () => ({
    of: { kind: "entry" as const, id: props.entry.id },
    named: summarizeWords(props.entry.words),
  });

  /**
   * Mark the Entry standing, so the Agent keeps honouring it, or unmark it. A mark past the
   * ceiling is refused, and the reason shown.
   */
  async function toggleStanding() {
    setMarking(true);
    const tool = props.entry.standing ? "unmark_standing" : "mark_standing";
    const [change, input] = [asSent(), { id: props.entry.id }];
    const out = props.onSending();
    try {
      const answer = await madeOrNot(callTool(tool, input));
      if ("notMade" in answer) return out.refused({ ...change, tool, input }, answer.notMade);
      out.isIn();
      props.onEntry(answer.made.record);
    } finally {
      setMarking(false);
    }
  }

  // Its links in their place in the words, so one put back is where it was.
  const links = createMemo(() => inTheirPlace(props.entry.links));
  /**
   * Remove one link from under the Entry, at its anchor or as the one with none, so only that one
   * goes and the words stay as they are. No asking first: the line says what went, with Put back.
   * The focus the press held goes to the next link's remove, else the one before's, else the
   * Entry; refused, it stays on the remove.
   */
  async function removeLink(link: Link, button: HTMLButtonElement) {
    const hadFocus = focusIn(button);
    const at = links().indexOf(link);
    // As it is now, since the store patches each link in place as the Entry changes.
    const going = copyLink(link);
    const input = linkToolInput(props.entry.id, going);
    const other = { kind: "link" as const, name: linkName(going) };
    const sent: LinkWrite["sent"] = { ...asSent(), other, tool: "remove_link", input };
    const out = props.onSending();
    const answer = await props.onWriteLinks({ sent, out }, () => callTool("remove_link", input));
    // Disabled while it was out, the remove lost the focus it held: it has it back.
    if (!answer) {
      if (!hadFocus || !focusInOrLost(button)) return;
      // Its pill gone meanwhile, as the live channel brought the Entry without it, the focus goes
      // where a remove's would.
      if (button.isConnected) button.focus({ preventScroll: true });
      else focusLinkRemove(row, at);
      return;
    }
    if (answer.effects.length > 0) props.onLinkRemoved(going, answer.record, out);
    if (hadFocus && focusInOrLost(button)) focusLinkRemove(row, at);
  }

  // No asking first: what is deleted is put back from the Trash.
  async function deleteEntry() {
    setDeleting(true);
    const [change, input] = [asSent(), { id: props.entry.id }];
    const out = props.onSending();
    try {
      const answer = await madeOrNot(callTool("delete_entry", input));
      if ("notMade" in answer) {
        return out.refused({ ...change, tool: "delete_entry", input }, answer.notMade);
      }
      out.isIn();
      props.onDeleted(out, answer.made.effects, !row.isConnected);
    } finally {
      setDeleting(false);
    }
  }

  // The move sent last, and why it was not made, while its form says so.
  let moveOut: JournalChangeOut | undefined;
  let formSays: SaidAlone | undefined;
  // The row gone, as its Entry is moved or deleted elsewhere, its form says nothing more. Ended once
  // the column would have gone with it, whose going makes late what the form says still.
  onCleanup(() => queueMicrotask(() => formSays?.ended()));
  /** A move is sent: refused, its form says why by the reason alone, or, that gone, it is late. */
  function moveSent(move: ConfirmedMove): MoveOut {
    const sent: ChangeSent<Changed> = {
      ...asSent(),
      other: { kind: "context", name: move.to.name },
      tool: "move_record",
      input: moveInput(move),
    };
    const out = props.onSending((_, alone) => {
      formSays?.ended();
      formSays = alone;
    });
    moveOut = out;
    return {
      answered: () => {},
      made: out.isIn,
      refusedHere: (why) => out.refused(sent, why),
      refusedSince: (why) => out.refusedLate(sent, why),
    };
  }
  return (
    <li
      ref={row}
      class="entry"
      id={recordAnchor("entry", props.entry.id)}
      data-item={props.entry.id}
      data-testid="entry"
      tabIndex={-1}
      // Named by its time and its day, so a screen reader given the focus here, as Restore and a
      // Follow-up's link give it, does not read all of it and knows which day it is on.
      aria-label={`Entry at ${props.formatTime(props.entry.at)}, ${dayOf(props.entry.at)}`}
    >
      <div ref={head} class="entry-head">
        <time class="entry-time" datetime={props.entry.at}>
          {props.formatTime(props.entry.at)}
        </time>
        <Show when={props.entry.edited}>
          {(edited) => (
            <button
              type="button"
              class="fold-words entry-mark"
              aria-expanded={showingVersions()}
              onClick={() => setShowingVersions((shown) => !shown)}
            >
              {edited().by.kind === "person" ? "Edited" : `Edited by ${authorName(edited().by)}`}
              <FoldChevron />
            </button>
          )}
        </Show>
        <Show when={props.entry.standing}>
          {/* Its meaning is heard with its word, since a touch screen shows no tooltip. */}
          <span class="entry-mark standing-mark" title={STANDING}>
            <Pin size={13} aria-hidden="true" />
            <span>Standing</span>
            <span class="visually-hidden">, {STANDING_MEANS}</span>
          </span>
        </Show>
        {/* Where the person chose it, it says it is the one the composer names. */}
        <Show when={props.followedUp}>
          <span class="entry-mark followed-up-mark">Being followed up</span>
        </Show>
        <Show when={held()}>
          {(left) => (
            <a
              class="entry-mark held-mark"
              href={`#${heldAnchor(left().id)}`}
              onClick={(event) => {
                event.preventDefault();
                props.onShowHeldChange(heldAnchor(left().id));
              }}
            >
              Held Change for your tap
            </a>
          )}
        </Show>
        <EntryActions
          moreRef={(button) => {
            more = button;
          }}
          // Edit, Follow up and Delete each have a key on the Entry's actions (section 8.4).
          frequent={[
            {
              label: "Edit",
              icon: Pencil,
              keys: ["e"],
              onSelect: (from) => props.onOpenPage("words", from),
            },
            {
              label: "Add a Task",
              icon: ListPlus,
              onSelect: (from) => props.onOpenPage("task", from),
            },
            {
              label: "Follow up",
              icon: CornerDownRight,
              keys: ["f"],
              onSelect: () => props.onFollowUp(head),
            },
          ]}
          // Standing is no well-known action, so it is a word behind More, never an icon alone.
          rest={[
            {
              label: props.entry.standing ? "Unmark Standing" : "Mark Standing",
              icon: Pin,
              disabled: marking(),
              onSelect: () => void toggleStanding(),
            },
            // Move and Delete take the Entry away from where it is, so a hairline sets them apart.
            {
              label: "Move",
              icon: ArrowRightLeft,
              apart: true,
              onSelect() {
                formSays?.ended();
                setMoving((shown) => !shown);
              },
            },
            {
              label: "Delete",
              icon: Trash,
              keys: ["Delete", "Backspace"],
              disabled: deleting(),
              onSelect: () => void deleteEntry(),
            },
          ]}
        />
      </div>
      <Show when={moving()}>
        <MoveRecord
          record={{ kind: "entry", id: props.entry.id }}
          onMoved={(said) => moveOut && props.onMoved(moveOut, said)}
          onSending={moveSent}
          onClose={() => {
            formSays?.ended();
            handFocus(row, () => setMoving(false), more);
          }}
        />
      </Show>
      <Show when={props.entry.follow_up_to}>
        {(to) => (
          <Show
            when={!to().deleted}
            fallback={<p class="entry-follows">Continues a deleted Entry</p>}
          >
            <p class="entry-follows">
              Follows up <a href={`#${recordAnchor("entry", to().id)}`}>“{to().summary}”</a>
            </p>
          </Show>
        )}
      </Show>
      <Words
        words={props.entry.words}
        // Read with no network, as from the copy, an image shows its description (section 8.8).
        images={online() && !readFromCopy(contextId) ? imageLoadingIn(props.entry) : "never"}
        testId="words"
      />
      <Show when={showingVersions() && props.entry.edited}>
        <Versions
          entry={props.entry}
          formatWhen={props.formatWhen}
          formatTime={props.formatTime}
          onEntry={props.onEntry}
          onSending={props.onSending}
          onProblem={props.onProblem}
        />
      </Show>
      <Show when={props.entry.links.length > 0}>
        <ul class="link-list" aria-label="Mentions and References">
          <For each={links()}>
            {(link) => (
              <LinkItem
                link={link}
                removing={props.writingLinks}
                onRemove={(button) => void removeLink(link, button)}
              />
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.entry.tasks.length > 0}>
        <ul class="task-list" aria-label="Tasks">
          <For each={props.entry.tasks}>
            {(task) => (
              <TaskItem
                task={task}
                timeZone={props.timeZone}
                anchor={recordAnchor("task", task.id)}
                onOpen={() => props.onOpenTask(task.id)}
                onTask={props.onTask}
                onSending={props.onSending}
              />
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.entry.follow_ups.length > 0}>
        <section class="follow-ups">
          {/* A level under the day's caption, which is the third. */}
          <h4 class="follow-ups-title">Follow-ups</h4>
          <ul aria-label="Follow-ups">
            <For each={props.entry.follow_ups}>
              {(each) => (
                <li>
                  <a href={`#${recordAnchor("entry", each.id)}`}>{each.summary}</a>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    </li>
  );
}

/**
 * A Mention, a tinted pill, or a Reference, an inset pill, kept beside the Entry's words. One to a
 * record in the Trash is dormant, and says it is deleted. Each ends in its remove, an x in the
 * pill's own ink, named for the link (section 8.4).
 */
function LinkItem(props: {
  link: Link;
  /** A write to the Entry's links is on its way, so this remove is disabled. */
  removing: boolean;
  onRemove: (button: HTMLButtonElement) => void;
}) {
  return (
    <li
      class="link removable"
      classList={{
        [props.link.kind]: !props.link.to.deleted,
        deleted: !!props.link.to.deleted,
      }}
    >
      {linkName(props.link)}
      <Show when={props.link.to.deleted}>
        <span class="link-deleted">, deleted</span>
      </Show>
      <button
        type="button"
        class="link-remove"
        aria-label={`Remove ${linkName(props.link)}`}
        title={`Remove ${linkName(props.link)}`}
        disabled={props.removing}
        onClick={(event) => props.onRemove(event.currentTarget)}
      >
        <X class="link-remove-x" size={14} aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * Hand the focus to the remove of an Entry's link at this place under it, else the last one before
 * it, else the Entry, keeping the scroll: it takes the place of what is in view, and the Journal's
 * scroller counts its foot as covered (CODING_STANDARDS.md, The screen).
 */
function focusLinkRemove(row: HTMLElement, at: number) {
  const removes = row.querySelectorAll<HTMLElement>(".link-list button.link-remove");
  (removes[Math.min(at, removes.length - 1)] ?? row).focus({ preventScroll: true });
}
