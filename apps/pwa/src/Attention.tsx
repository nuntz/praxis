import {
  type Attention as AttentionView,
  type CameUp,
  dayIn,
  type Task,
  type ToolResult,
} from "@praxis/domain";
import type { LucideIcon } from "lucide-solid";
import Calendar from "lucide-solid/icons/calendar";
import Clock from "lucide-solid/icons/clock";
import Folder from "lucide-solid/icons/folder";
import Hand from "lucide-solid/icons/hand";
import List from "lucide-solid/icons/list";
import Sparkles from "lucide-solid/icons/sparkles";
import UserRound from "lucide-solid/icons/user-round";
import { createEffect, createSignal, For, type JSX, on, onCleanup, onMount, Show } from "solid-js";
import { WeeksAhead } from "./Ahead.tsx";
import { type CameUpSaid, followText, ProjectRow, TaskRow } from "./AttentionRows.tsx";
import { createArrowList } from "./arrow-list.ts";
import { followAttentionView, keyedBy } from "./attention-read.ts";
import { todayIn } from "./days.tsx";
import { FoldChevron } from "./design/Fold.tsx";
import { PeerBody } from "./design/Peer.tsx";
import { SectionTitle } from "./design/SectionTitle.tsx";
import { createFocusKeeper } from "./focus-keeper.ts";
import { HeldChangeItem, heldAnchor, useHeldChanges } from "./HeldChanges.tsx";
import { goneSaid, Inspector, type Page, refusal } from "./Inspector.tsx";
import { LateRefusalsSaid } from "./LateRefusals.tsx";
import { type LateRefusal, lateRefusalsIn } from "./late-refusals.ts";
import type { NotMade } from "./late-words.ts";
import { type Current, latestRead } from "./latest-read.ts";
import type { LineAction, Said } from "./line-said.ts";
import { anyStandingNotice, StandingNotices } from "./Notices.tsx";
import { type Aim, type NotPutIn, onNotPutIn, putTasksIn } from "./next-task.ts";
import { contextCopy, readingCopy } from "./offline-copy.ts";
import { type Opened, openKey } from "./open-key.ts";
import { createPageChanges, type Landed } from "./page-changes.ts";
import { keepInStep } from "./place.ts";
import { ReadFailed } from "./ReadFailed.tsx";
import { holdPlace, takeLanded } from "./reload-place.ts";
import { shortDay } from "./short-day.ts";
import {
  anotherOnItsWay,
  FINISH_ON_ITS_WAY,
  type Finish,
  finishedSaid,
  finishOut,
  madeNextOccurrence,
  reopenedSaid,
  type SendAgain,
} from "./TaskItem.tsx";
import { Unreachable, unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { RefusedWrites, refusedIn } from "./Unsent.tsx";
import { beingSent, discardUnsent, onSent, unsentFinishOf } from "./unsent.ts";
import { type WhereNow, whereNow } from "./where-now.ts";

/**
 * What the Attention column holds: the standing Notices, the Held Changes left for the
 * person's tap, then the sections of `view_attention`, in their order (section 8.3). It has no
 * composer. A Task is finished from its row, and a Task or Project opened from its row onto its
 * page, over the column, where everything it has is changed.
 * Its sections are derived on the server from the whole Context, so any change to a Task, a
 * Project or the Context's settings is answered by reading the view again.
 */
export function Attention(props: {
  timeZone: string;
  /** The Due section's count, each time the view is read. */
  onDueCount: (count: number) => void;
  /** Aim the Journal's composer at a Project and give it the caret, its column shown first. */
  toJournalComposer: (aim: Aim) => void;
  /**
   * Hands over the way back to the list, every page over it closed, for the Attention tab tapped
   * while it is shown (section 8.1).
   */
  giveToList: (toList: () => void) => void;
  /**
   * Hands over the way to open a Task's or a Project's page, as a Run's fold leads to either
   * (section 8.5) and a Task's title in the Journal to its Task's (section 8.4).
   */
  giveToPage: (toPage: (record: Opened) => void) => void;
  /** Open an Entry in the Journal, its column shown first. */
  toJournalEntry: (id: string) => void;
  /**
   * Hands over the way into the rows' Tab stop (section 8.3): the focus to the stop, for Down from
   * the column's heading or the side panel's Attention tab.
   */
  giveToRows: (rows: AttentionRowsWay) => void;
}) {
  const contextId = useContextId();
  const callTool = useCallTool();
  const heldChanges = useHeldChanges();
  // A Task finished Unsent leaves Attention at once, before the server has heard (section 8.8).
  const { view, answered, problem, failures, read } = followAttentionView({
    tool: "view_attention",
    failedSaid: "Attention could not be read.",
    without: withoutUnsentFinishes,
    keyed: (shown) => ({
      ...shown,
      due: shown.due.map((item) =>
        keyedBy(item, item.kind === "task" ? `task-${item.task.id}` : `project-${item.project.id}`),
      ),
      newly_actionable: shown.newly_actionable.map((item) => keyedBy(item, item.task.id)),
      projects: shown.projects.map((item) => keyedBy(item, item.project.id)),
    }),
    // With no network, Attention is shown as the Offline Copy last fetched it (section 8.8).
    offline: () => contextCopy(contextId)?.attention ?? null,
    onShown: (offline) => readingCopy(contextId, offline),
  });
  createEffect(() => {
    const shown = view();
    if (shown) props.onDueCount(shown.due.length);
  });
  // Whether an open Project has no open Task, as the server flags it among the Projects, where
  // every open Project is: Due and the weeks ahead list one without its flag (section 8.3).
  const flagged = (projectId: string) =>
    view()?.projects.find((item) => item.project.id === projectId)?.no_open_task ?? false;
  // The weeks ahead, opened from the Due section and shown under it (section 8.3), and how to read
  // them again while they are.
  const [aheadOpen, setAheadOpen] = createSignal(false);
  let readAhead: (() => Promise<void>) | null = null;
  // The toggle that opens them, which their end's Hide gives the focus to as it shuts them.
  let aheadToggle: HTMLButtonElement | undefined;
  /**
   * The person made a change from the column, sent from a row, accepted or kept Unsent: from its
   * line, a row of either list or a page over it. What a change from it was refused is said no more (section 8.3).
   */
  function changedHere() {
    if (refusalSaid !== null && said() === refusalSaid) setSaid(null);
    refusalSaid = null;
  }
  /** A finish from a row of either list is a change made here, sent or kept Unsent. */
  function finishedHere(finish: Finish, control: HTMLElement) {
    changedHere();
    finishedFromRow(finish, control);
  }
  // What the last change made from a page said, once what it changed has left Attention, and how
  // to undo it where it can be: a Project moved (section 3.9), a Task or Project at an end or in
  // the Trash, a Task left waiting.
  const [said, setSaid] = createSignal<Said | null>(null);
  // What a change from the column was refused, while the line says it: until the person's next
  // change from the column, or another said in its place (section 8.3).
  let refusalSaid: Said | null = null;

  /**
   * A change from the column refused: said on the line in place of what it said, with Try again,
   * which sends it again. Once that is in, the line says what it undid (`after.undone`), or nothing,
   * and a focus lost with the line's Try again goes to the row it brings back (`after.returnsTo`),
   * as an undo's does; a finish sent again says its own, the focus on its Reopen.
   */
  function sayRefused(
    message: string,
    again: LineAction | undefined,
    after: { returnsTo?: string | undefined; undone?: string | undefined },
  ) {
    const shown: Said = { text: message };
    if (again !== undefined) shown.undo = { label: "Try again", run: again };
    if (after.returnsTo !== undefined) shown.returnsTo = after.returnsTo;
    if (after.undone !== undefined) shown.undone = after.undone;
    refusalSaid = shown;
    setSaid(shown);
  }

  // What the line said as each row's change was sent, by the row's key, until its answer.
  const lineAtSend = new Map<string, Said | null>();

  /** A change sent from a row of either list: the person's next change from the column. */
  function rowSending(key: string) {
    late.end();
    changedHere();
    lineAtSend.set(key, said());
  }

  /**
   * A change from a row of either list refused: said on the line, the focus left on the row's
   * control, or on the line where it had it. A change said since it was sent stays said, its way
   * back with it, and the row shows the Task as it stands.
   */
  function rowRefused(message: string, again: SendAgain | undefined, key: string) {
    const sentUnder = lineAtSend.get(key);
    lineAtSend.delete(key);
    if (sentUnder !== undefined && said() !== sentUnder) return;
    focusKeeper.replaceLine(() => sayRefused(message, again, { returnsTo: key }));
  }
  // The pages open over the column, the first opened from a row; none while it is shut.
  const [pages, setPages] = createSignal<Page[]>([]);
  // The changes made from them whose answer is out, each holding only its own record's pages.
  const pageChanges = createPageChanges();
  // What was refused once its page was no longer shown, kept by Context and not by the column, so
  // what came after a switch of Context, or before a new time zone, is said here still. Said on the
  // page open, which covers the line, or on the line with none. Placeholder for #659: on coming back
  // to its Context one is said here, and not read out by the screen's own region.
  const late = lateRefusalsIn(contextId);
  let gone = false;
  onCleanup(() => {
    gone = true;
  });
  const saidOnLine = () => pages().length === 0;
  let list: HTMLDivElement | undefined;
  // The line that says what a change did, over the list.
  let line: HTMLDivElement | undefined;
  // Every focus move in the list and the line is the keeper's: the column says what happened. The
  // weeks ahead are drawn in the list and read on their own, so they give it their read as they
  // open (`followAhead`).
  const focusKeeper = createFocusKeeper({
    list: () => list,
    line: () => line,
    read: answered,
    failures,
  });
  // The rows of the sections, Due to Loose, are one Tab stop, moved along by the arrows; the weeks
  // ahead's rows, and what sits above the sections, keep their own (section 8.3).
  const rows = createArrowList({
    rows: (within) => [
      ...within.querySelectorAll<HTMLElement>(
        ":scope .attention-section > .task-list > .attention-row",
      ),
    ],
    parts: (row) => [...row.querySelectorAll<HTMLElement>("input, button")],
    home: (row) =>
      row.querySelector<HTMLElement>("button.attention-row-open") ??
      row.querySelector<HTMLElement>("input"),
  });
  props.giveToRows({ focusStop: rows.focusStop });
  createEffect(() => {
    const covered = pages().length > 0;
    if (list) list.inert = covered;
    if (line) line.inert = covered;
  });

  // What scrolls under the line. While the line says something, the list has as much room above
  // its first section as the line is tall, and is scrolled down by as much at once, so no row moves
  // as the line shows, changes or goes, and what it covers at the list's top is reached by
  // scrolling up (section 8.3). Measured as the line's words change, and again as the line or the
  // column changes size: rewrapped, the phone turned, or drawn again after a phone showed another
  // tab while the line changed. One read of the line's height and one write a measure, and
  // what it writes changes neither size observed: no loop.
  let scroller: HTMLDivElement | undefined;
  let room = 0;
  function makeRoom() {
    if (!line || !scroller || !list) return;
    // Not drawn, as on a phone while another tab is shown: what it reads is no height of the line.
    if (scroller.getClientRects().length === 0) return;
    // The line's greatest height is a share of the column's (styles.css), which it is not laid out by.
    const column = line.closest<HTMLElement>(".peer")?.clientHeight ?? 0;
    line.style.setProperty("--column-height", `${column}px`);
    const height = line.offsetHeight;
    // Room to scroll by the line's height, however short the list, as tall as the column is now.
    list.style.minHeight = height > 0 ? `${scroller.clientHeight}px` : "";
    const grown = height - room;
    if (grown === 0) return;
    room = height;
    // Read before the room changes: a smaller one can leave the list too short to stay scrolled as
    // far, and the browser's cut would be taken off twice.
    const from = scroller.scrollTop;
    scroller.style.setProperty("--said-room", `${height}px`);
    scroller.scrollTop = from + grown;
    markWithinRoom();
  }
  // Scrolled no further than the room, nothing of the list is above what is shown for a read to
  // move, and the list is kept from scroll anchoring: there, the line said with the list at its
  // top, Safari on iOS took back the scroll that pays for the room as a read took away a row below
  // it, and every row moved. Scrolled further, as from 10px down, it did not, and anchoring
  // keeps the rows shown still as a read takes away one above them. A pixel spare, as iOS may stop
  // a scroll between two.
  function markWithinRoom() {
    if (!scroller) return;
    scroller.toggleAttribute("data-within-room", scroller.scrollTop < room + 1);
  }
  createEffect(on([said, late.standing, saidOnLine], makeRoom));
  onMount(() => {
    if (!line || !scroller) return;
    // Border boxes: the room is the scroller's padding, so making it changes no size observed.
    // Shown again, or changed in size, the list may be at another place with no scroll heard.
    const resized = new ResizeObserver(() => {
      makeRoom();
      markWithinRoom();
    });
    resized.observe(line, { box: "border-box" });
    resized.observe(scroller, { box: "border-box" });
    scroller.addEventListener("scroll", markWithinRoom, { passive: true });
    markWithinRoom();
    onCleanup(() => {
      resized.disconnect();
      scroller?.removeEventListener("scroll", markWithinRoom);
    });
  });

  /** Why and when a Task came up, said first on its row: "today" on the day itself. */
  function cameUpSaid(came: CameUp): CameUpSaid {
    const today = todayIn(props.timeZone);
    const on =
      came.because === "defer_date_came" ? came.on : dayIn(Date.parse(came.at), props.timeZone);
    const why =
      came.because === "defer_date_came"
        ? "Defer Date came"
        : came.because === "taken_back"
          ? "Taken back"
          : "Wait ended";
    return [why, on === today ? "today" : shortDay(on, today)];
  }

  // What the status line says stays until another change replaces it, so its Reopen or Restore
  // can still be reached after a row is opened.
  function open(page: Page & Opened, key: string) {
    focusKeeper.opened(key, openKey(page));
    setPages([page]);
  }
  // Opened from a Run's fold or the Journal, a page is opened as from its row, wherever that row is.
  props.giveToPage((record) => open(record, openKey(record)));

  // The pages open as the screen reloaded into a Release are open again (section 8.8), each read
  // first, so one whose record is gone meanwhile is skipped and says nothing. A Task's or a
  // Project's page is kept; a choice made from one, as of a Recurrence, is not.
  holdPlace(() => ({
    pages: pages().flatMap((page) =>
      page.kind === "task" || page.kind === "project" ? [{ kind: page.kind, id: page.id }] : [],
    ),
  }));
  const pagesBack = latestRead(async (current, landed: Opened[]) => {
    const read = await Promise.all(landed.map((page) => readBack(current, page)));
    const back = read.filter((page) => page !== null);
    const [first] = back;
    // Opened meanwhile by the person, the pages they opened stay.
    if (!current() || !first || pages().length > 0) return keepInStep();
    focusKeeper.opened(openKey(first), openKey(first));
    setPages(back);
  });
  onMount(() => {
    const landed = takeLanded("pages", contextId);
    if (landed !== null) void pagesBack.read(landed);
  });

  /**
   * A page as it opens again, its record read, or with no network as the Offline Copy holds it;
   * null if gone, once the read is overtaken, or where the read failed any other way.
   */
  async function readBack(current: Current, page: Opened): Promise<(Page & Opened) | null> {
    const copy = () => contextCopy(contextId);
    if (page.kind === "task") {
      const held = await readOrCopied(
        current,
        () => callTool("get_task", { id: page.id }),
        () => copy()?.tasks.find((task) => task.id === page.id),
      );
      return held ? { ...page, kind: "task", held } : null;
    }
    const held = await readOrCopied(
      current,
      () => callTool("get_project", { id: page.id }),
      () => copy()?.projects.find((project) => project.id === page.id),
    );
    return held ? { ...page, kind: "project", held } : null;
  }

  /**
   * The page shut: the focus goes back to the row it was opened from, or to what the status line
   * offers when that row has left, and again once a change made on the page is read, since the read
   * can move the row, or take it away, with the focus on it; not the page's to hand on (`handsOn`),
   * it stays where it is. Each view shown reads again, the weeks ahead too, since the wait counts
   * their reads from here, whether or not the page changed anything.
   */
  function closed(handsOn: boolean) {
    focusKeeper.shut(handsOn);
    void read();
    void readAhead?.();
  }

  /**
   * What a finish from a row says: Finished, with Reopen, or for a Task with a Recurrence whose
   * finish has reached the server, the next Occurrence's Due Date and the day it is Deferred until,
   * since reopening the one finished would leave two open (section 3.5). A finish still Unsent is
   * undone by Reopen.
   */
  function finishSaid(finish: Finish): Said {
    const { task } = finish;
    const text = finishedSaid(finish, props.timeZone);
    if (madeNextOccurrence(finish)) return { text };
    return {
      text,
      returnsTo: openKey({ kind: "task", id: task.id }),
      undone: reopenedSaid(task.title),
      undo: {
        label: "Reopen",
        run: async (call, sending) => {
          const unsent = unsentFinishOf(task.id);
          if (unsent === null) return refusal(call("reopen_task", { id: task.id }));
          if (beingSent() === unsent.id) {
            return FINISH_ON_ITS_WAY;
          }
          sending();
          discardUnsent(unsent.id);
          return null;
        },
      },
    };
  }

  /**
   * A Task finished from its row, here or in the weeks ahead, is said at the top, and the focus
   * goes to the line's Reopen, or to the line where it has none, unless the person has moved on
   * from the round control meanwhile.
   */
  function finishedFromRow(finish: Finish, control: HTMLElement) {
    sayFinish(finish);
    focusKeeper.finished(control);
  }

  // The finish the status line says, so that one sent later can say what it became.
  let saidFinish: { said: Said; finish: Finish } | null = null;
  function sayFinish(finish: Finish) {
    const shown = finishSaid(finish);
    saidFinish = { said: shown, finish };
    setSaid(shown);
  }

  // A recurring Task's finish, said while Unsent, has made its next Occurrence once it is in: the
  // line says so in place of Reopen, and keeps the focus it had.
  onCleanup(
    onSent((sent) => {
      const shown = saidFinish;
      if (sent.kind !== "finish" || sent.context !== contextId || shown === null) return;
      if (said() !== shown.said || shown.finish.task.id !== sent.task.id) return;
      if (shown.finish.task.recurrence === null) return;
      const { task: finished, changed } = sent;
      focusKeeper.replaceLine(() => sayFinish({ ...shown.finish, finished, changed }));
    }),
  );

  // Tasks an Entry aimed at a Project made and could not put in it are said, as a change made from
  // a page is, with Try again. Nothing is undone: they stay made, where they are (section 8.3).
  onCleanup(
    onNotPutIn((left) => {
      if (left.context === contextId) setSaid(notPutInSaid(left));
    }),
  );

  /**
   * What Tasks made but not put in their Project say, and how to try again to put them there. A
   * try refused is said in its place, naming those still not put in, and its Try again tries them.
   */
  function notPutInSaid(left: NotPutIn): Said {
    // Those still not put in, as each try leaves them.
    let tasks = left.tasks;
    return {
      text: notPutInWords(tasks, left.project.name),
      undo: {
        label: "Try again",
        run: async (call) => {
          const still = await putTasksIn(call, left.project.id, tasks);
          tasks = still.tasks;
          if (tasks.length === 0) return null;
          return `${notPutInWords(tasks, left.project.name)} ${still.problem}`;
        },
      },
    };
  }

  // The line whose undo, or Try again, is on its way: a press on it meanwhile sends nothing more.
  let undoOut: Said | null = null;

  async function undo(shown: Said) {
    if (!hasUndo(shown) || undoOut === shown) return;
    undoOut = shown;
    try {
      await undoing(shown);
    } finally {
      if (undoOut === shown) undoOut = null;
    }
  }

  async function undoing(shown: Said & { undo: { run: LineAction } }) {
    try {
      // The person's next change once it is sent, by its first call: one that has to wait for
      // another answer sends nothing, and leaves the late refusals said.
      let isSent = false;
      const sending = () => {
        if (!isSent) late.end();
        isSent = true;
      };
      const call = ((...asked: Parameters<typeof callTool>) => {
        sending();
        return callTool(...asked);
      }) as typeof callTool;
      const refused = await shown.undo.run(call, sending);
      if (refused !== null) {
        undoRefused(refused, shown);
        return;
      }
      // Its change is in: each view shown reads it, counted from here, since a read of it can land
      // before the undo's own, and a read sent before it, as of the change it undoes, counts not.
      focusKeeper.undoing();
      // Only what it undid goes from the status line, said undone where it is a Reopen: a change
      // said meanwhile stays said.
      if (said() === shown) setSaid(shown.undone === undefined ? null : { text: shown.undone });
      // The weeks ahead's read is not waited for: the row Attention's draws takes the focus at once,
      // and one only theirs draws takes it as their read lands.
      changedHere();
      void readAhead?.();
      await read();
      // The row it brought back takes the focus the line had, or the list until a read draws it.
      focusKeeper.undone(shown.returnsTo ?? null);
    } catch (error) {
      undoRefused(unreachableMessage(error), shown);
    }
  }

  /**
   * An undo, or a try again, refused: said on the line in place of it, its Try again sending the
   * same again, and the line takes the focus its pressed button had. A change said meanwhile stays
   * said, its way back with it.
   */
  function undoRefused(message: string, shown: Said & { undo: { run: LineAction } }) {
    if (said() !== shown) return;
    sayRefused(message, shown.undo.run, shown);
    // A recurring finish's Reopen refused while the finish is on its way is still that finish's
    // line: once it is in, it says the next Occurrence, with no Try again to reopen it.
    if (saidFinish?.said === shown) saidFinish = { ...saidFinish, said: refusalSaid ?? shown };
    focusKeeper.refused();
  }

  // Said by an answer that comes once the person has gone back, the line may have the focus.
  const say = (shown: Said) => focusKeeper.replaceLine(() => setSaid(shown));

  /** A change made from a page is in, sent as first or again. */
  function landed(of: Opened, done: Landed) {
    if (done.shows) pageChanges.panel()?.place(done.shows);
    if (done.says) say(done.says);
    if (done.leaves) pageChanges.panel()?.leave(of);
  }

  /**
   * Send again a change refused late: once in, the line says what the change says, and its refusal
   * goes, and no other. It waits on nothing but another change that holds the record's pages, or a
   * round control's own to the same Task.
   */
  async function tryAgain(refusal: LateRefusal) {
    // Overtaken as it was pressed, by what was typed anew on its record's page.
    if (refusal.out() || late.overtaken(refusal.change)) return;
    const { sent, holds, send } = refusal.change;
    const { of } = sent;
    const byRoundControl =
      (sent.tool === "finish_task" || sent.tool === "reopen_task") && finishOut(of.id);
    if (pageChanges.holds(of) || byRoundControl) {
      return late.notYet(refusal, anotherOnItsWay(of.kind === "task" ? "Task" : "Project"));
    }
    const release = holds ? pageChanges.hold(of) : undefined;
    late.setOut(refusal, true);
    try {
      const answer = await send(callTool).finally(release);
      if ("notMade" in answer) return await refusedAgain(refusal, answer.notMade);
      late.goes(refusal);
      landed(of, answer.landed);
      void read();
      void readAhead?.();
    } finally {
      late.setOut(refusal, false);
    }
  }

  /**
   * A Try again refused. One whose first try had no answer, and now finds what it names gone, may be
   * of a change that was made, as a Delete is: with its record gone, the line says where it went.
   */
  async function refusedAgain(refusal: LateRefusal, why: NotMade) {
    const { of, named } = refusal.change.sent;
    if (refusal.mayBeMade() && why.kind === "refused" && why.code === "not_found") {
      const where = await whereWent(of);
      const trashed = typeof where === "object" && where.in === "trash";
      if (trashed || where === "neither") {
        if (!gone) {
          late.goes(refusal);
          say(goneSaid(of, named, trashed));
          return;
        }
        // The column gone meanwhile, as after a switch of Context, its line can say nothing: the
        // refusal, said still, stays as it was, and its Try again, pressed on coming back, says
        // where it went. Ended meanwhile, it is said again, as any refused since.
        if (late.standing().includes(refusal)) return;
      }
    }
    late.refusedAgain(refusal, why);
  }

  /**
   * Where a record not found is now: a read of its own for each Try again, which stays busy until
   * it is answered, so no other overtakes it.
   */
  async function whereWent(of: Opened): Promise<WhereNow> {
    let where: WhereNow = "unknown";
    await latestRead(async (current) => {
      where = await whereNow(current, callTool, of);
    }).read();
    return where;
  }

  const taskRow = (task: Task, place?: CameUpSaid) => (
    <TaskRow
      task={task}
      timeZone={props.timeZone}
      place={place}
      openKey={openKey({ kind: "task", id: task.id })}
      // Why it came up goes with it to its page, which says it among its marks (section 8.3).
      onOpen={() =>
        open(
          { kind: "task", id: task.id, held: task, cameUp: place },
          openKey({ kind: "task", id: task.id }),
        )
      }
      onTask={() => {
        changedHere();
        void read();
      }}
      onFinished={finishedHere}
      onProblem={(message, { again }) =>
        rowRefused(message, again, openKey({ kind: "task", id: task.id }))
      }
      onSending={() => rowSending(openKey({ kind: "task", id: task.id }))}
    />
  );

  return (
    <>
      {/*
       * What a change said, at the column's top over its list, so in view wherever the list is
       * scrolled. The line is always there, so that its words are announced as they change; it
       * takes no room, empty at rest, and is drawn over the list's top while it says something, so
       * what it says never moves the rows (section 8.3). It is drawn afresh for each change, so the
       * same words said again are announced again.
       */}
      <div class="attention-said-place">
        <div
          ref={line}
          class="attention-said"
          role="status"
          // Each thing it says is announced by itself, as it comes, and not what stands beside it.
          aria-atomic="false"
          tabIndex={-1}
          data-said={said() || (saidOnLine() && late.standing().length > 0) ? "" : undefined}
        >
          <Show when={said()} keyed>
            {(shown) => (
              <p class="attention-said-words" aria-atomic="true">
                {shown.text}
                <Show when={shown.undo}>
                  {(how) => (
                    <>
                      {" "}
                      <button type="button" class="text-act" onClick={() => void undo(shown)}>
                        {how().label}
                      </button>
                    </>
                  )}
                </Show>
              </p>
            )}
          </Show>
          {/* Under it, each with a Try again of its own. */}
          <LateRefusalsSaid
            late={late}
            on="line"
            covered={!saidOnLine()}
            onTryAgain={(refusal) => void tryAgain(refusal)}
            onFocusLost={(refusal, gone) => {
              if (gone) focusKeeper.refusalGone(openKey(refusal.change.sent.of));
              else focusKeeper.refused();
            }}
          />
        </div>
      </div>
      <span class="text-measure attention-rows-measure" aria-hidden="true" ref={followText} />
      <PeerBody
        class="attention-body"
        ref={(element) => {
          scroller = element;
        }}
      >
        <div
          ref={(element) => {
            list = element;
            rows.within(element);
          }}
          class="attention-list"
          tabIndex={-1}
        >
          {/* What this Device sent and the server did not accept comes first (section 8.3). */}
          <RefusedWrites context={contextId} />
          {/* Standing Notices sit above the sections of the view, and are not counted (section 8.3). */}
          <StandingNotices />
          {/* A read that failed, which is not the person's change, so leaves the line as it is. */}
          <Show when={problem()}>
            {(message) => (
              <ReadFailed
                message={message()}
                failures={failures()}
                read={read}
                focusAfter={() => list}
              />
            )}
          </Show>
          <Section id="held-changes" title="Held Changes" icon={Hand} items={heldChanges.shown()}>
            {(held) => (
              <li>
                <HeldChangeItem
                  held={held}
                  timeZone={props.timeZone}
                  anchor={heldAnchor(held.id)}
                />
              </li>
            )}
          </Section>
          <Show when={view()}>
            {(shown) => {
              // Nothing from any of Attention's four sources, no standing Notice among them, is
              // said once for the whole column, and Due then says nothing (section 8.3).
              const nothingOpen = () =>
                heldChanges.all().length === 0 &&
                refusedIn(contextId).length === 0 &&
                !anyStandingNotice() &&
                Object.values(shown()).every((items) => items.length === 0);
              return (
                <>
                  <Section
                    id="due"
                    title="Due"
                    icon={Clock}
                    items={shown().due}
                    count={shown().due.length > 0 ? shown().due.length : undefined}
                    shownEmpty
                    empty={
                      <Show when={!nothingOpen()}>
                        <p class="peer-note">Nothing due today.</p>
                      </Show>
                    }
                    aside={
                      <button
                        ref={aheadToggle}
                        type="button"
                        class="fold-words weeks-ahead-toggle"
                        aria-expanded={aheadOpen()}
                        aria-controls="weeks-ahead"
                        onClick={() => setAheadOpen((open) => !open)}
                      >
                        <Calendar size={16} aria-hidden="true" />
                        The weeks ahead
                        <FoldChevron />
                      </button>
                    }
                    after={
                      <Show when={aheadOpen()}>
                        <WeeksAhead
                          id="weeks-ahead"
                          timeZone={props.timeZone}
                          onFinished={finishedHere}
                          onChange={changedHere}
                          onRefused={rowRefused}
                          onSending={rowSending}
                          list={() => list}
                          followRead={(answered, failures, readAgain) => {
                            focusKeeper.followAhead(answered, failures);
                            readAhead = readAgain;
                            // Called in their setup, so this runs as they are no longer shown.
                            onCleanup(() => {
                              readAhead = null;
                            });
                          }}
                          flagged={flagged}
                          onOpenProject={(project, key) =>
                            open({ kind: "project", id: project.id, held: project }, key)
                          }
                          onHide={() => {
                            // Given before they go, so the focus is never left on nothing, and
                            // scrolled to, since what was under them now starts at the toggle.
                            aheadToggle?.focus({ preventScroll: false });
                            setAheadOpen(false);
                          }}
                        />
                      </Show>
                    }
                  >
                    {(item) =>
                      item.kind === "task" ? (
                        taskRow(item.task)
                      ) : (
                        <ProjectRow
                          project={item.project}
                          timeZone={props.timeZone}
                          dueListed
                          noOpenTask={flagged(item.project.id)}
                          openKey={openKey({ kind: "project", id: item.project.id }, "due")}
                          onOpen={() =>
                            open(
                              { kind: "project", id: item.project.id, held: item.project },
                              openKey({ kind: "project", id: item.project.id }, "due"),
                            )
                          }
                        />
                      )
                    }
                  </Section>
                  <Section
                    id="newly-actionable"
                    title="Newly actionable"
                    icon={Sparkles}
                    items={shown().newly_actionable}
                  >
                    {(item) => taskRow(item.task, cameUpSaid(item.came_up))}
                  </Section>
                  <Section
                    id="delegated"
                    title="Delegated"
                    icon={UserRound}
                    items={shown().delegated}
                  >
                    {(task) => taskRow(task)}
                  </Section>
                  <Section id="projects" title="Projects" icon={Folder} items={shown().projects}>
                    {(item) => (
                      <ProjectRow
                        project={item.project}
                        timeZone={props.timeZone}
                        actionable={item.actionable_tasks}
                        noOpenTask={item.no_open_task}
                        openKey={openKey({ kind: "project", id: item.project.id })}
                        onOpen={() =>
                          open(
                            { kind: "project", id: item.project.id, held: item.project },
                            openKey({ kind: "project", id: item.project.id }),
                          )
                        }
                      />
                    )}
                  </Section>
                  <Section id="loose" title="Loose" icon={List} items={shown().loose}>
                    {(task) => taskRow(task)}
                  </Section>
                  <Show when={nothingOpen()}>
                    <p class="attention-empty">Nothing is open to act on.</p>
                  </Show>
                </>
              );
            }}
          </Show>
        </div>
        <Show when={pages().length > 0}>
          <Inspector
            pages={pages()}
            setPages={setPages}
            changes={pageChanges}
            late={late}
            onTryAgain={(refusal) => void tryAgain(refusal)}
            onLanded={landed}
            timeZone={props.timeZone}
            projectName={(id) =>
              view()?.projects.find((item) => item.project.id === id)?.project.name
            }
            viewRead={answered}
            onChanged={() => {
              changedHere();
              void read();
            }}
            onSending={() => {
              late.end();
              const sentUnder = refusalSaid;
              return () => {
                if (refusalSaid === sentUnder) changedHere();
                void read();
              };
            }}
            onKept={changedHere}
            onSaid={say}
            onClosed={closed}
            toJournalComposer={props.toJournalComposer}
            giveToList={props.giveToList}
            toJournalEntry={props.toJournalEntry}
          />
        </Show>
      </PeerBody>
    </>
  );
}

/** What Tasks made but not put in their Project say: "“<title>” was made but not put in <Project>." */
function notPutInWords(tasks: NotPutIn["tasks"], project: string): string {
  const titles = tasks.map((task) => `“${task.title}”`);
  const named =
    titles.length === 1
      ? titles[0]
      : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
  return `${named} ${titles.length === 1 ? "was" : "were"} made but not put in ${project}.`;
}

/** A line said with a way back, or a way to try again. */
function hasUndo(shown: Said): shown is Said & { undo: NonNullable<Said["undo"]> } {
  return shown.undo !== undefined;
}

/** The ways into Attention's rows from outside the column, as its heading is. */
export type AttentionRowsWay = {
  /** Gives the rows' Tab stop the focus; whether there was a row to take it. */
  focusStop: () => boolean;
};

/** Attention as read, without the Tasks finished Unsent on this Device. */
function withoutUnsentFinishes(
  view: AttentionView,
  finishedUnsent: (task: Task) => boolean,
): AttentionView {
  const stillShown = (task: Task) => !finishedUnsent(task);
  return {
    ...view,
    due: view.due.filter((item) => item.kind !== "task" || stillShown(item.task)),
    newly_actionable: view.newly_actionable.filter((item) => stillShown(item.task)),
    delegated: view.delegated.filter(stillShown),
    projects: view.projects.map((item) => ({
      ...item,
      project: { ...item.project, tasks: item.project.tasks.filter(stillShown) },
    })),
    loose: view.loose.filter(stillShown),
  };
}

/**
 * One of Attention's sections, in the order given, shown only when it holds something unless it
 * is `shownEmpty`, as Due is for the weeks ahead it opens.
 */
function Section<T>(props: {
  id: string;
  title: string;
  /** Beside its title, as every heading of Attention carries one (section 8.11). */
  icon: LucideIcon;
  items: T[];
  /** Said after its title, as Due's is, so the count on a tab or a button is found here too. */
  count?: number | undefined;
  shownEmpty?: boolean;
  /** Under its title while it holds nothing, where it is `shownEmpty`. */
  empty?: JSX.Element;
  /** Beside its title. */
  aside?: JSX.Element;
  /** Under its list. */
  after?: JSX.Element;
  children: (item: T) => JSX.Element;
}) {
  return (
    <Show when={props.shownEmpty || props.items.length > 0}>
      <section class="attention-section" aria-labelledby={`attention-${props.id}`}>
        <div class="attention-section-head">
          <SectionTitle
            id={`attention-${props.id}`}
            title={props.title}
            icon={props.icon}
            count={props.count}
          />
          {props.aside}
        </div>
        <Show when={props.items.length > 0} fallback={props.empty}>
          <ul class="task-list">
            <For each={props.items}>{(item) => props.children(item)}</For>
          </ul>
        </Show>
        {props.after}
      </section>
    </Show>
  );
}

/**
 * A record read, or with no network as the Offline Copy holds it: none where it is gone, once the
 * read is overtaken, or where the read failed any other way, as an answer no tool gave.
 */
async function readOrCopied<T>(
  current: Current,
  read: () => Promise<ToolResult<T>>,
  copied: () => T | undefined,
): Promise<T | undefined> {
  try {
    const result = await read();
    return result.ok && current() ? result.value : undefined;
  } catch (error) {
    return error instanceof Unreachable ? copied() : undefined;
  }
}
