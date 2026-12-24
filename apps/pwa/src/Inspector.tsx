import type {
  Day,
  NewRecurrence,
  Project,
  Task,
  TaskDates,
  ToolError,
  ToolInput,
  ToolName,
  ToolOutput,
  ToolResult,
  WaitTarget,
} from "@praxis/domain";
import { waitedOnName } from "@praxis/domain";
import { imageLoadingIn } from "@praxis/domain/markdown";
import type { LucideIcon } from "lucide-solid";
import ArrowRightLeft from "lucide-solid/icons/arrow-right-left";
import Ban from "lucide-solid/icons/ban";
import Calendar from "lucide-solid/icons/calendar";
import Check from "lucide-solid/icons/check";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import ChevronRight from "lucide-solid/icons/chevron-right";
import Clock from "lucide-solid/icons/clock";
import Folder from "lucide-solid/icons/folder";
import FolderMinus from "lucide-solid/icons/folder-minus";
import FolderPlus from "lucide-solid/icons/folder-plus";
import Hourglass from "lucide-solid/icons/hourglass";
import ListPlus from "lucide-solid/icons/list-plus";
import Repeat from "lucide-solid/icons/repeat";
import RotateCcw from "lucide-solid/icons/rotate-ccw";
import Trash from "lucide-solid/icons/trash";
import Undo from "lucide-solid/icons/undo-2";
import UserRound from "lucide-solid/icons/user-round";
import X from "lucide-solid/icons/x";
import {
  createEffect,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js";
import { Dynamic } from "solid-js/web";
import { type CameUpSaid, cameUpWords, TaskRow } from "./AttentionRows.tsx";
import { showCut } from "./cut.ts";
import { todayIn } from "./days.tsx";
import { createScrolledAway } from "./design/Peer.tsx";
import { type FollowedAnswer, followedRead } from "./followed-read.ts";
import { focusIn, focusInOrLost } from "./hand-focus.ts";
import { inTrash } from "./in-trash.ts";
import { recordAnchor } from "./Journal.tsx";
import { type Current, latestRead } from "./latest-read.ts";
import { MoveRecord } from "./Move.tsx";
import type { Aim } from "./next-task.ts";
import { online } from "./online.ts";
import { type Opened, openKey } from "./open-key.ts";
import {
  ChoicePicker,
  type Offered,
  personsOffered,
  referencesOffered,
  waitTargetsOffered,
} from "./Pickers.tsx";
import type { PageChanges } from "./page-changes.ts";
import { followPages } from "./place.ts";
import {
  nextOccurrenceWords,
  recurrencesOffered,
  recurrenceWords,
  sameRule,
} from "./recurrence-words.ts";
import { SettlingField } from "./SettlingField.tsx";
import { createFinishing, Marks, projectMarks, TaskMarks } from "./TaskItem.tsx";
import { type CallTool, unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { Words } from "./Words.tsx";

/**
 * A Task's or a Project's page, opened from its row in Attention over the whole column (section
 * 8.3): everything it has, each changed from here, and its ends. A choice opens as a page of its
 * own on top; back returns to the page under it. The column is left as it was underneath.
 */

/** One page of the panel: a Task's or a Project's own, or a choice made for the one under it. */
export type Page =
  /** `cameUp` is why a Newly actionable Task came up, as its row says it, when opened from there. */
  | { kind: "task"; id: string; held?: Task; cameUp?: CameUpSaid | undefined }
  | { kind: "project"; id: string; held?: Project }
  | { kind: "recurrence" | "delegate" | "wait" | "place"; task: string }
  | { kind: "move"; project: string };

/** The Task or Project a page is of, or is a choice for. */
function recordOf(page: Page): Opened {
  if (page.kind === "task" || page.kind === "project") return { kind: page.kind, id: page.id };
  if (page.kind === "move") return { kind: "project", id: page.project };
  return { kind: "task", id: page.task };
}

/** The Task and the Project the pages show, each as last read or as a write's answer gave it. */
type Held = { task: Task | null; project: Project | null };

/** What a change said in Attention's status line, and how to undo it, where it can be. */
export type Said = {
  text: string;
  /**
   * Undoes the change, or tries again what it could not do: null once that is done, or why it was
   * refused.
   */
  undo?: { label: string; run: (callTool: CallTool) => Promise<string | null> };
  /** The row an undo brings back, by its `data-open-key`, which the focus then goes to. */
  returnsTo?: string;
  /** What the line says once the undo is done: a Reopen is said, until another change. */
  undone?: string;
};

const CHOICE_TITLES = {
  recurrence: "Recurrence",
  delegate: "Delegated to",
  wait: "Waits on",
  place: "Project",
  move: "Move to another Context",
} as const;

export function Inspector(props: {
  pages: Page[];
  setPages: (pages: Page[]) => void;
  /** The changes made from the pages whose answer is out, kept by the column. */
  changes: PageChanges;
  timeZone: string;
  /** An open Project's name, as Attention's view holds it. */
  projectName: (id: string) => string | undefined;
  /** Attention's view as last read: the page is read again each time it is, to show the same. */
  viewRead: () => unknown;
  /** A change was made and is in: Attention reads its view again. */
  onChanged: () => void;
  /**
   * A change is sent; what this gives is called once it is in, as `onChanged` is. What was refused
   * on Attention's line since it was sent is said still: the person's next change ends it, not one
   * made before it.
   */
  onSending: () => () => void;
  /** A finish was kept Unsent on this Device: nothing is read, as Attention leaves it out itself. */
  onKept: () => void;
  onSaid: (said: Said) => void;
  /**
   * The panel closed: the focus goes back to the row it was opened from where `handsOn`, the person
   * having gone back or the focus having been the page's, and else stays where it is.
   */
  onClosed: (handsOn: boolean) => void;
  /** Aim the Journal's composer at a Project and give it the caret, its column shown first. */
  toJournalComposer: (aim: Aim) => void;
  /**
   * Hands over the way back to the list, every page closed, for the Attention tab's tap. It does
   * nothing once the pages are closed, and the panel hands over a no-op when it is disposed, so it
   * is safe to call after the panel has gone.
   */
  giveToList: (toList: () => void) => void;
  /** Open an Entry in the Journal, its column shown first. */
  toJournalEntry: (id: string) => void;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  // A page pushed comes in from the side; one returned to by back is simply there.
  const [pushed, setPushed] = createSignal(true);
  let panel: HTMLDivElement | undefined;

  const top = () => props.pages[props.pages.length - 1];
  /** The Task or Project the page on top is of, or is a choice for. */
  const subject = (): Opened | null => {
    const page = top();
    return page ? recordOf(page) : null;
  };
  /**
   * Whether a change that holds the page on top is on its way: one made from a page of the same
   * record, this one or one open before it. Another record's holds nothing here (section 8.3).
   */
  const sending = () => {
    const of = subject();
    return of !== null && props.changes.holds(of);
  };
  /**
   * The Task and the Project the pages show, each as last read or as a write's answer gave it, read
   * through `followedRead()`. Attention's view moves the page, not the live channel: it is read as
   * a page opens, as the page shown changes and whenever Attention's view is read, so a change made
   * here or elsewhere moves both. What the page was refused, a write's or a choice's, is said until
   * the person's next change from the pages or another page shown, a read landing or failing
   * meanwhile; a read's failure until a read is shown, or the page shown is of another record
   * (section 8.3).
   */
  const records: FollowedAnswer<Held> = followedRead({
    async read(current) {
      const of = untrack(subject);
      if (!of) return asHeld();
      if (of.kind === "task") {
        const result = await callTool("get_task", { id: of.id });
        if (!result.ok) return await unread(of, result, current);
        return { ok: true, value: { ...untrack(held), task: result.value } };
      }
      const result = await callTool("get_project", { id: of.id });
      if (!result.ok) return await unread(of, result, current);
      return { ok: true, value: { ...untrack(held), project: result.value } };
    },
    followsLive: false,
    // With no network the page shows the record as Attention holds it, from the Offline Copy
    // where there is one, and says nothing until a write needs the network (section 8.8).
    offline: () => {
      const of = subject();
      const shown = of?.kind === "task" ? shownTask() : shownProject();
      return shown === null ? null : held();
    },
  });
  const held = () => records.answered() ?? { task: null, project: null };
  const task = () => held().task;
  const project = () => held().project;
  // The records the pages were opened with, as their rows held them, until read afresh: the first
  // page's, or each page's, as a reload into a Release opens them again (section 8.8).
  records.amend(() => ({
    task: props.pages.findLast((page) => page.kind === "task")?.held ?? null,
    project: props.pages.findLast((page) => page.kind === "project")?.held ?? null,
  }));
  /** A read's answer that leaves what the pages show as it is, and says nothing. */
  const asHeld = (): ToolResult<Held> => ({ ok: true, value: untrack(held) });

  const shownTask = () => {
    const shown = task();
    return subject()?.kind === "task" && shown?.id === subject()?.id ? shown : null;
  };
  const shownProject = () => {
    const shown = project();
    return subject()?.kind === "project" && shown?.id === subject()?.id ? shown : null;
  };

  /**
   * The page's read was refused. A record gone elsewhere has its page close and say where it went:
   * deleted, it is in the Trash, with Restore, as a delete made from it says; else it is no longer
   * in this Context, as when it moved with its Entry or by itself to another. Not while a change that
   * holds the record's pages is out, whose own answer says what became of it. Gone, the page says
   * nothing of it.
   */
  async function unread(
    of: Opened,
    failed: { ok: false; error: ToolError },
    current: Current,
  ): Promise<ToolResult<Held>> {
    if (!current()) return failed;
    const named = of.kind === "task" ? shownTask()?.title : shownProject()?.name;
    if (failed.error.code !== "not_found" || named === undefined) return failed;
    if (props.changes.holds(of)) return asHeld();
    const trashed = await inTrash(current, callTool, of.id);
    if (!current() || props.changes.holds(of)) return asHeld();
    // The Trash could not be read: where the record went is not known, so the page says what its
    // read was told and stays, rather than say it left the Context with no Restore.
    if (trashed === null) return failed;
    props.onSaid(goneSaid(of, named, trashed));
    leave(of);
    return asHeld();
  }

  // Read again as the page shown is of another record, saying no more what the reads of the one
  // before met, and whenever Attention's view is read: the module reads it as the pages open.
  createEffect(
    on(
      () => JSON.stringify(subject()),
      () => {
        if (subject()) void records.readAnother();
      },
      { defer: true },
    ),
  );
  createEffect(
    on(
      props.viewRead,
      () => {
        if (subject()) void records.read();
      },
      { defer: true },
    ),
  );
  // What one was refused ends once another page is the one shown, the panel's pages sharing one
  // line: a page opened over it, Back, a page left as its record went elsewhere, or the pages
  // Attention opens. A refusal that comes once its page is gone, as a date sent as Back left its
  // field, is said on the page then shown, so it is heard (section 8.3).
  createEffect(on(top, () => records.endRefusal(), { defer: true }));

  /** A Task or a Project shown as a write's answer or its row gave it, a read still out sent again. */
  function hold(record: { task: Task } | { project: Project }) {
    records.amend((shown) => ({ task: null, project: null, ...shown, ...record }));
  }

  /**
   * The person made a change from the pages, accepted or kept Unsent: what one was refused is said
   * no more (section 8.3), and the view under them is told.
   */
  function changedHere() {
    records.endRefusal();
    props.onChanged();
  }
  function keptHere() {
    records.endRefusal();
    props.onKept();
  }

  // While a change is out, the pages of its record stay as they were when it was sent: nothing on
  // them goes back or opens, and no other that holds them starts. A page of another record, opened
  // meanwhile from outside, takes their place and works as any page does.
  function push(page: Page) {
    if (sending()) return;
    if (page.kind === "task" && page.held) hold({ task: page.held });
    if (page.kind === "project" && page.held) hold({ project: page.held });
    setPushed(true);
    props.setPages([...props.pages, page]);
    queueMicrotask(focusPage);
  }

  /**
   * Whether the focus is the page's to hand on as it closes with nobody going back, its record gone
   * elsewhere or a change made from it in: it is in the page, or on nothing with the person last in
   * the page. Anywhere else it stays, and what is typed next goes where the person is (section 8.3).
   * Asked before the pages change, since a focus in a page that has gone is on nothing.
   */
  function holdsFocus() {
    return focusIn(panel) || (lastHere && focusInOrLost(null));
  }

  /** The person goes back, by Back, Escape or the browser's history: the focus goes back too. */
  function back() {
    if (!sending()) closeTop(true);
  }

  /**
   * Send what was chosen on the choice's page on top: its answer closes that page and no other, one
   * opened since having taken its place, its own Task's opened again too.
   */
  async function choose(send: () => Promise<Task | null>): Promise<Task | null> {
    const choice = top();
    const written = await send();
    if (written && top() === choice) closeTop(holdsFocus());
    return written;
  }

  function closeTop(handsOn: boolean) {
    if (props.pages.length === 0) return;
    const left = top();
    const rest = props.pages.slice(0, -1);
    setPushed(false);
    props.setPages(rest);
    if (rest.length === 0) return props.onClosed(handsOn);
    if (!handsOn) return;
    // The focus goes back to what opened the page left: a Task's row on its Project's page, the
    // line that opened a choice, or else the page's start. Its scroll is left to the browser, as
    // focusPage's is, and for the same reason: the said line's scroll padding cannot reach it.
    queueMicrotask(() => {
      const opener =
        left?.kind === "task" || left?.kind === "project"
          ? `[data-open-key="${openKey(left)}"]`
          : `[data-page="${left?.kind}"]`;
      (
        panel?.querySelector<HTMLElement>(`.inspector-page ${opener}`) ??
        panel?.querySelector<HTMLElement>(".inspector-back")
      )?.focus();
    });
  }

  /**
   * Back to the list, every page closed at once, as Back does from the first: the focus goes to the
   * row it was opened from. Not while the page shown is held, as Back is not.
   */
  props.giveToList(() => {
    if (sending() || props.pages.length === 0) return;
    setPushed(false);
    props.setPages([]);
    props.onClosed(true);
  });
  // A switch of Context or time zone disposes the panel with its pages still open: the tab's tap
  // must not then close the pages of an Attention that has gone.
  onCleanup(() => props.giveToList(() => {}));

  // Each page is an entry in the browser's history, so going back through it, by the browser's
  // Back or an iPhone's edge swipe, closes the top page as its Back does, and a page closed any
  // other way, the panel disposed with them too, takes the browser back over its entry (section
  // 8.3). While the page shown is held the pages stay, as Back does nothing then.
  const tellPagesOpen = followPages((to) => {
    if (sending()) return false;
    for (let over = props.pages.length - to; over > 0; over--) back();
    return true;
  });
  createEffect(() => tellPagesOpen(props.pages.length));
  onCleanup(() => tellPagesOpen(0));

  /**
   * Leave every page of what has left Attention, with any choice open over it, for the page it was
   * opened from, or the list when it was the first. With none of its pages open, nothing closes and
   * the focus stays: the person opened another record's page in its place, or went back from that.
   */
  function leave(of: Opened) {
    const left = openKey(of);
    const at = props.pages.findIndex((page) => openKey(recordOf(page)) === left);
    if (at !== -1) closeTo(props.pages.slice(0, at));
  }

  /**
   * The page of the Project made from a Task takes the place of its Task's, if that is the one
   * shown, opened again since or not: whether it did.
   */
  function turnInto(from: Opened, made: Project): boolean {
    const shown = top();
    if (shown?.kind !== "task" || shown.id !== from.id) return false;
    const handsOn = holdsFocus();
    setPushed(true);
    props.setPages([...props.pages.slice(0, -1), { kind: "project", id: made.id }]);
    hold({ project: made });
    if (handsOn) queueMicrotask(focusPage);
    return true;
  }

  // What the answer to a change does, it does in the panel shown as it comes, which is this one
  // until it is disposed: the pages it was sent from may have gone, and its record's opened again.
  props.changes.shows({
    place: (record) => ("task" in record ? placeTask(record.task) : placeProject(record.project)),
    leave,
    turnInto,
    refused: records.setProblem,
  });

  /**
   * A Project moved to another Context from its page is said, and its pages close. The person can go
   * back while the move is out, so its answer can come once they are gone: a page opened since, of
   * another record, stays.
   */
  function projectMoved(id: string, said: string) {
    props.onSaid({ text: said });
    const shown = props.pages.some((page) => page.kind === "project" && page.id === id);
    if (shown) closeTo([]);
  }

  /**
   * The pages over `rest` close with nobody going back. A read or a move of this panel's answered
   * once it has gone closes nothing: a page opened since is another panel's, whose own read tells
   * what became of its record, and a focus on nothing is no longer this one's. The answer
   * to a Delete, a Drop or a Finish closes through the panel then shown (`changes.panel()`).
   */
  function closeTo(rest: Page[]) {
    if (gone) return;
    const handsOn = holdsFocus();
    setPushed(false);
    props.setPages(rest);
    if (rest.length === 0) props.onClosed(handsOn);
    else if (handsOn) queueMicrotask(focusPage);
  }

  function focusPage() {
    // The page's own field first, then the header's Back: one query for all three would find the
    // first in the page's order, which is the header's.
    const first =
      panel?.querySelector<HTMLElement>(
        ".inspector-page .choice-field, .inspector-page button.inspector-choice",
      ) ?? panel?.querySelector<HTMLElement>(".inspector-back");
    // Opened again while a change of its record is on its way, its Back is turned off and takes no
    // focus: the page itself has it, until it leaves, so what is refused then finds the person here.
    if (first?.matches(":disabled") && panel) {
      panel.tabIndex = -1;
      panel.addEventListener("blur", () => panel?.removeAttribute("tabindex"), { once: true });
      panel.focus();
      return;
    }
    // Its scroll is left to the browser, though each focus in Attention.tsx states its own
    // (lint/focus-scroll-stated.grit, which does not take this file in). The panel is drawn inside
    // the list's scroller but placed against the column (`.inspector` is absolute in
    // `.peer.attention`), so it is not in what that scroller scrolls, and the said line's scroll
    // padding cannot move the list. A focus here moves at most the page's own scroller, padded
    // only for the focus outline. Anything that made the list's scroller the panel's containing
    // block, as a `position` or a `transform` on it would, would move the list too: each focus
    // here would then state its scroll.
    first?.focus();
  }

  /**
   * A write from the panel, for the record `of`: its answer, or null once its problem is shown. One
   * whose answer moves the page (`holds`) holds that record's pages while it is out, those opened
   * again meanwhile too, so nothing on them goes back, opens or is sent, and no other page. One
   * that only changes what the page shows, a title or a date, holds nothing: it is sent as its
   * field is left, and the press that left it must land as it was meant.
   */
  async function write<N extends ToolName>(
    of: Opened,
    tool: N,
    input: ToolInput<N>,
    { holds = true } = {},
  ): Promise<ToolOutput[N] | null> {
    // Only a write that holds the page waits on another: a title or a date changed meanwhile is
    // sent all the same, never dropped.
    if (holds && props.changes.holds(of)) return null;
    const release = holds ? props.changes.hold(of) : undefined;
    const isIn = props.onSending();
    records.endRefusal();
    try {
      // A Context tool's input and output are its own, whatever the caller also reaches.
      const call = callTool as unknown as (
        tool: N,
        input: ToolInput<N>,
      ) => Promise<ToolResult<ToolOutput[N]>>;
      const result = await call(tool, input);
      if (!result.ok) {
        refused(result.error.message);
        return null;
      }
      isIn();
      return result.value;
    } catch (error) {
      refused(unreachableMessage(error));
      return null;
    } finally {
      release?.();
    }
  }

  /**
   * What a change was refused, said on the page shown as its answer comes, so it is heard. That may
   * be another record's by then, or none, and then it is said nowhere: #657 settles where a late
   * refusal is said and how it names its record.
   */
  function refused(message: string) {
    props.changes.panel()?.refused(message);
  }

  /** A Task as an answer gave it, shown only while its own page is the one shown. */
  function placeTask(answered: Task) {
    const of = subject();
    if (of?.kind === "task" && of.id === answered.id) hold({ task: answered });
  }

  function placeProject(answered: Project) {
    const of = subject();
    if (of?.kind === "project" && of.id === answered.id) hold({ project: answered });
  }

  async function writeTask<N extends ToolName>(
    tool: N,
    input: ToolInput<N> & { id: string },
    options?: { holds: boolean },
  ): Promise<Task | null> {
    const of: Opened = { kind: "task", id: input.id };
    const answer = (await write(of, tool, input, options)) as { record: Task } | null;
    if (answer) props.changes.panel()?.place({ task: answer.record });
    return answer?.record ?? null;
  }

  async function writeProject<N extends ToolName>(
    tool: N,
    input: ToolInput<N> & { id: string },
    options?: { holds: boolean },
  ): Promise<Project | null> {
    const of: Opened = { kind: "project", id: input.id };
    const answer = (await write(of, tool, input, options)) as { record: Project } | null;
    if (answer) props.changes.panel()?.place({ project: answer.record });
    return answer?.record ?? null;
  }

  // Each Task's actions.

  /** A title or name as typed, sent unless it is empty or what the record has already. */
  async function rename(typed: string, kind: "task" | "project") {
    const now = typed.replace(/\s+/g, " ").trim();
    const id = subject()?.id;
    const was = kind === "task" ? shownTask()?.title : shownProject()?.name;
    if (!id || now === "" || now === was) return;
    if (kind === "task") await writeTask("rename_task", { id, title: now }, { holds: false });
    else await writeProject("rename_project", { id, name: now }, { holds: false });
  }

  /** A day for the Task whose page it was picked on, which may no longer be the one shown. */
  async function setDate(id: string, field: keyof TaskDates, day: string) {
    await writeTask("set_task_dates", { id, [field]: day === "" ? null : day }, { holds: false });
  }

  async function setRecurrence(rule: NewRecurrence | null) {
    const shown = shownTask();
    if (!shown) return;
    await choose(() =>
      rule === null
        ? writeTask("remove_recurrence", { id: shown.id })
        : writeTask("set_recurrence", { id: shown.id, recurrence: rule }),
    );
  }

  async function delegate(personId: string | null) {
    const shown = shownTask();
    if (!shown) return;
    await choose(() =>
      personId === null
        ? writeTask("take_back_task", { id: shown.id })
        : writeTask("delegate_task", { id: shown.id, person_id: personId }),
    );
  }

  async function waitOn(on: WaitTarget, name: string) {
    const shown = shownTask();
    if (!shown) return;
    const written = await choose(() => writeTask("wait_on", { id: shown.id, on }));
    if (!written) return;
    // A Task left Waiting and not due leaves Attention until the wait ends (section 8.3).
    const due = written.due_date !== null && written.due_date <= todayIn(props.timeZone);
    if (written.state.is === "open" && written.state.waiting && !due) {
      props.onSaid({
        text: `“${written.title}” waits on “${name}”, and leaves Attention until that ends.`,
      });
    }
  }

  async function stopWaiting(on: WaitTarget) {
    const shown = shownTask();
    if (!shown) return;
    await writeTask("stop_waiting", { id: shown.id, on }, { holds: false });
  }

  /** The Projects a Task can be put in: never one it waits on, which move_task refuses. */
  async function placesOffered(current: Current, task: Task, typed: string): Promise<Offered> {
    const offered = await referencesOffered(current, callTool, contextId, typed, "projects");
    if (!("choices" in offered)) return offered;
    const waitedOn = new Set(
      (openState(task)?.waiting ?? [])
        .filter(({ on }) => on.kind === "project")
        .map(({ on }) => on.id),
    );
    const choices = offered.choices.filter(
      ({ to }) => to.kind !== "project" || !waitedOn.has(to.id),
    );
    return { ...offered, choices };
  }

  async function place(projectId: string | null) {
    const shown = shownTask();
    if (!shown) return;
    await choose(() => writeTask("move_task", { id: shown.id, project_id: projectId }));
  }

  async function makeProject() {
    const shown = shownTask();
    if (!shown) return;
    const from: Opened = { kind: "task", id: shown.id };
    const written = await write(from, "make_project_from_task", { id: from.id });
    if (!written) return;
    const made = written.record;
    // Its page opening shows what was made; with none opened, over a page the person opened since or
    // the list they went back to, the line says it. No tool undoes it, so it offers no way back.
    if (props.changes.panel()?.turnInto(from, made)) return;
    props.onSaid({ text: `“${made.name}” is now a Project.` });
  }

  async function dropTask() {
    const shown = shownTask();
    if (!shown) return;
    const written = await writeTask("drop_task", { id: shown.id });
    if (!written) return;
    props.onSaid({
      text: `Dropped “${written.title}”.`,
      undone: `Reopened “${written.title}”.`,
      returnsTo: openKey({ kind: "task", id: written.id }),
      undo: { label: "Reopen", run: (call) => refusal(call("reopen_task", { id: written.id })) },
    });
    props.changes.panel()?.leave({ kind: "task", id: shown.id });
  }

  async function deleteTask() {
    const shown = shownTask();
    if (!shown) return;
    const of: Opened = { kind: "task", id: shown.id };
    const written = await write(of, "delete_task", { id: of.id });
    if (!written) return;
    props.onSaid(goneSaid(of, shown.title, true));
    props.changes.panel()?.leave(of);
  }

  /** A finished or dropped Task opened again: it is open, and its page stays. */
  async function reopenTask() {
    const shown = shownTask();
    if (!shown) return;
    await writeTask("reopen_task", { id: shown.id }, { holds: false });
  }

  // Each Project's.

  async function setProjectDue(id: string, day: string) {
    await writeProject(
      "set_project_due_date",
      { id, due_date: day === "" ? null : day },
      { holds: false },
    );
  }

  async function endProject(end: "finish_project" | "drop_project") {
    const shown = shownProject();
    if (!shown) return;
    const open = openTasks(shown);
    const written = await writeProject(end, { id: shown.id });
    if (!written) return;
    // Reopening a Project leaves the Tasks dropped with it dropped (section 3.6): Reopen says so,
    // the Project named once, so the line keeps to its two lines on a 320px phone.
    const [were, stay] = open === 1 ? ["Task was", "stays"] : ["Tasks were", "stay"];
    const dropped =
      open === 0 ? "" : ` Its ${open} open ${were} dropped, and ${stay} dropped if it is reopened.`;
    props.onSaid({
      text: `${end === "finish_project" ? "Finished" : "Dropped"} ${written.name}.${dropped}`,
      undone: `Reopened ${written.name}.`,
      undo: { label: "Reopen", run: (call) => refusal(call("reopen_project", { id: written.id })) },
    });
    props.changes.panel()?.leave({ kind: "project", id: shown.id });
  }

  /** A finished or dropped Project declared open again; its Tasks dropped with it stay so. */
  async function reopenProject() {
    const shown = shownProject();
    if (!shown) return;
    await writeProject("reopen_project", { id: shown.id }, { holds: false });
  }

  async function deleteProject() {
    const shown = shownProject();
    if (!shown) return;
    const of: Opened = { kind: "project", id: shown.id };
    const written = await write(of, "delete_project", { id: of.id });
    if (!written) return;
    props.onSaid(goneSaid(of, shown.name, true));
    props.changes.panel()?.leave(of);
  }

  const onKeyDown = (event: KeyboardEvent) => {
    // A field that took the Escape for itself, as a title putting back what was typed, keeps it.
    if (event.key !== "Escape" || event.defaultPrevented) return;
    // While the page is held it stays, as Back does nothing then: the Escape is spent on it, so
    // nothing beside it, as the search, takes it instead.
    event.preventDefault();
    event.stopPropagation();
    back();
  };

  onMount(focusPage);
  // A control that answered a change can leave the page with it, and the focus with it: Escape
  // from nowhere still goes back.
  // Escape from nowhere goes back only when the panel is where the person was last, not after a
  // press elsewhere on the screen; and only then is a focus on nothing the page's as it closes.
  let lastHere = true;
  // The panel disposed, its pages closed: what it sent can still be answered (`closeTo`).
  let gone = false;
  const where = (event: Event) => {
    lastHere = event.target instanceof Node && !!panel?.contains(event.target);
  };
  const strayEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || !lastHere) return;
    if (document.activeElement === document.body) onKeyDown(event);
  };
  document.addEventListener("keydown", strayEscape);
  document.addEventListener("pointerdown", where, true);
  document.addEventListener("focusin", where, true);
  onCleanup(() => {
    gone = true;
    document.removeEventListener("keydown", strayEscape);
    document.removeEventListener("pointerdown", where, true);
    document.removeEventListener("focusin", where, true);
  });

  const backName = () => {
    const under = props.pages[props.pages.length - 2];
    if (!under) return "Attention";
    if (under.kind === "task") return task()?.id === under.id ? (task()?.title ?? "Task") : "Task";
    if (under.kind === "project")
      return project()?.id === under.id ? (project()?.name ?? "Project") : "Project";
    return "Back";
  };

  return (
    <div
      ref={panel}
      class="inspector"
      role="dialog"
      aria-label={shownTask()?.title ?? shownProject()?.name ?? "Attention"}
      onKeyDown={onKeyDown}
    >
      <header class="inspector-head">
        <button
          type="button"
          class="inspector-back"
          aria-label={`Back to ${backName()}`}
          disabled={sending()}
          onClick={back}
        >
          <ChevronLeft size={20} aria-hidden="true" />
          <span>{backName()}</span>
        </button>
        <Show when={top() && top()?.kind !== "task" && top()?.kind !== "project"}>
          <h3 class="inspector-head-title">
            {CHOICE_TITLES[top()?.kind as keyof typeof CHOICE_TITLES]}
          </h3>
        </Show>
      </header>
      <Show when={top()} keyed>
        {(page) => (
          <PageBody entering={untrack(pushed)}>
            <Show when={records.problem()}>
              {(message) => (
                <p class="problem" role="alert">
                  {message()}
                </p>
              )}
            </Show>
            <Show when={page.kind === "task" && shownTask()}>
              {(shown) => (
                <TaskPage
                  task={shown()}
                  cameUp={page.kind === "task" ? page.cameUp : undefined}
                  timeZone={props.timeZone}
                  projectName={props.projectName}
                  sending={sending()}
                  onRename={(typed) => rename(typed, "task")}
                  onDate={setDate}
                  onPush={(kind) => push({ kind, task: shown().id })}
                  onMakeProject={() => void makeProject()}
                  onDrop={() => void dropTask()}
                  onReopen={() => void reopenTask()}
                  onDelete={() => void deleteTask()}
                  onOpenEntry={props.toJournalEntry}
                  onTask={(changedTask) => {
                    placeTask(changedTask);
                    changedHere();
                  }}
                  onKept={keptHere}
                  onProblem={records.setProblem}
                />
              )}
            </Show>
            <Show when={page.kind === "project" && shownProject()}>
              {(shown) => (
                <ProjectPage
                  project={shown()}
                  timeZone={props.timeZone}
                  sending={sending()}
                  onRename={(typed) => rename(typed, "project")}
                  onDue={setProjectDue}
                  onMove={() => push({ kind: "move", project: shown().id })}
                  onOpenTask={(opened) => push({ kind: "task", id: opened.id, held: opened })}
                  onWriteNextTask={() => {
                    // The page stays as it is: the next Task is written in the Journal.
                    const { id, name } = shown();
                    props.toJournalComposer({ context: contextId, project: { id, name } });
                  }}
                  onEnd={(end) => void endProject(end)}
                  onReopen={() => void reopenProject()}
                  onDelete={() => void deleteProject()}
                  onChanged={changedHere}
                  onKept={keptHere}
                  onProblem={records.setProblem}
                />
              )}
            </Show>
            <Show when={page.kind === "recurrence" && shownTask()}>
              {(shown) => (
                <RecurrencePage
                  task={shown()}
                  sending={sending()}
                  onDate={(id, day) => setDate(id, "due_date", day)}
                  onChoose={(rule) => void setRecurrence(rule)}
                />
              )}
            </Show>
            <Show when={page.kind === "delegate" && shownTask()}>
              {(shown) => (
                <>
                  <Show when={shown().state.is === "open" && openState(shown())?.delegated}>
                    {(delegated) => (
                      <ChoiceButton icon={Undo} onClick={() => void delegate(null)}>
                        Take back from {delegated().to.name}
                      </ChoiceButton>
                    )}
                  </Show>
                  <ChoicePicker
                    label="Persons"
                    fieldLabel="Find a Person"
                    placeholder="Find a Person"
                    none="No Person has that name."
                    offer={(current, typed) =>
                      personsOffered(current, callTool, contextId, typed, props.timeZone)
                    }
                    onPick={(choice) =>
                      void delegate(choice.to.kind === "person" ? choice.to.id : null)
                    }
                  />
                </>
              )}
            </Show>
            <Show when={page.kind === "wait" && shownTask()}>
              {(shown) => (
                <>
                  <For each={openState(shown())?.waiting ?? []}>
                    {({ on }) => (
                      <ChoiceButton
                        icon={X}
                        onClick={() => void stopWaiting({ kind: on.kind, id: on.id })}
                      >
                        Stop waiting on {waitedOnName(on)}
                      </ChoiceButton>
                    )}
                  </For>
                  <ChoicePicker
                    label="Tasks and Projects"
                    fieldLabel="Find a Task or Project to wait on"
                    placeholder="Find a Task or Project to wait on"
                    none="No open Task or Project has that name."
                    offer={(current, typed) =>
                      waitTargetsOffered(current, callTool, shown(), typed)
                    }
                    onPick={(choice) => {
                      const to = choice.to;
                      if (to.kind === "task" || to.kind === "project") {
                        void waitOn({ kind: to.kind, id: to.id }, choice.name);
                      }
                    }}
                  />
                </>
              )}
            </Show>
            <Show when={page.kind === "place" && shownTask()}>
              {(shown) => (
                <>
                  <Show when={shown().project}>
                    <ChoiceButton icon={FolderMinus} onClick={() => void place(null)}>
                      Take it out of its Project
                    </ChoiceButton>
                  </Show>
                  <ChoicePicker
                    label="Projects"
                    fieldLabel="Find a Project"
                    placeholder="Find a Project"
                    none="No Project has that name."
                    offer={(current, typed) => placesOffered(current, shown(), typed)}
                    onPick={(choice) => {
                      if (choice.to.kind === "project") void place(choice.to.id);
                    }}
                  />
                </>
              )}
            </Show>
            <Show when={page.kind === "move" && shownProject()}>
              {(shown) => (
                <MoveRecord
                  record={{ kind: "project", id: shown().id }}
                  onMoved={(said) => page.kind === "move" && projectMoved(page.project, said)}
                  onClose={back}
                />
              )}
            </Show>
          </PageBody>
        )}
      </Show>
    </div>
  );
}

/**
 * What a Task or a Project gone from its page says, `named` by its title or name: deleted from its
 * page or elsewhere while it was shown, it is in the Trash, with Restore; gone any other way, as
 * moved to another Context, it is no longer in this one, with nothing to undo here.
 */
function goneSaid(of: Opened, named: string, trashed: boolean): Said {
  const shown = of.kind === "task" ? `“${named}”` : named;
  if (!trashed) return { text: `${shown} is no longer in this Context.` };
  return {
    text:
      of.kind === "task"
        ? `${shown} is in the Trash.`
        : `${shown} is in the Trash. Its Tasks stay, in no Project.`,
    undo: { label: "Restore", run: (call) => refusal(call("restore", { id: of.id })) },
  };
}

/** A write sent from the status line: null once it is made, or why it was refused. */
export async function refusal(
  answer: Promise<{ ok: boolean; error?: { message: string } }>,
): Promise<string | null> {
  const result = await answer;
  return result.ok ? null : (result.error?.message ?? "Praxis refused it.");
}

/**
 * What a page holds, scrolling under its header as a column's body does: cut there with the
 * column's edge once scrolled away from its top, and none at the top. Each page pushed or gone back
 * to is a body of its own, so it starts at its top with no edge.
 */
function PageBody(props: { entering: boolean; children: JSX.Element }) {
  const [scrolled, watch] = createScrolledAway();
  return (
    <div
      ref={watch}
      class="inspector-page"
      classList={{ entering: props.entering }}
      data-scrolled={scrolled() ? "" : undefined}
    >
      {props.children}
    </div>
  );
}

function openState(task: Task) {
  return task.state.is === "open" ? task.state : null;
}

function openTasks(project: Project): number {
  return project.tasks.filter((task) => task.state.is === "open").length;
}

/**
 * The title, or a Project's name, changed where it is shown: on leaving it or on Enter; Escape
 * puts it back, and only an Escape with nothing to put back goes back. What is typed is the
 * person's until then: a fresh read of the record shows its title only in a field nothing has been
 * typed in, so a read landing mid-word never takes it back.
 */
function TitleField(props: {
  value: string;
  label: string;
  onCommit: (title: string) => Promise<void>;
}) {
  // The field, and whether it was typed in since its words were put in it.
  let field!: HTMLTextAreaElement;
  let typed = false;
  // Words put in the field, not typed: the focus stays where it is. The field is as tall as its
  // words by its style, at any width and text size.
  const show = (words: string) => {
    if (field.value === words) return;
    field.value = words;
  };
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (!typed) show(value);
      },
      { defer: true },
    ),
  );
  async function commit() {
    if (!typed) return;
    typed = false;
    await props.onCommit(field.value);
    // Kept or refused, the field shows the title as it now is, unless typed in again meanwhile.
    if (!typed) show(props.value);
  }
  return (
    <textarea
      ref={(element) => {
        field = element;
        element.value = untrack(() => props.value);
      }}
      class="inspector-title"
      rows={1}
      aria-label={props.label}
      onInput={() => {
        typed = true;
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          typed = false;
          // What was typed is put back, and this Escape goes no further: the next one goes back.
          if (event.currentTarget.value === props.value) return;
          event.preventDefault();
          show(props.value);
        }
      }}
      onBlur={() => void commit()}
    />
  );
}

/** A line that opens a choice, saying what is chosen now, with what follows from it under that. */
function ChoiceLine(props: {
  icon: LucideIcon;
  label: string;
  value: string;
  /** What follows from what is chosen, in clauses, each kept whole where the line wraps. */
  clauses?: string[];
  page: string;
  onClick: () => void;
}) {
  return (
    <button type="button" class="inspector-line" data-page={props.page} onClick={props.onClick}>
      <Dynamic component={props.icon} size={18} aria-hidden="true" />
      <span class="inspector-line-words">
        <span class="inspector-line-label">{props.label}</span>
        {/* Heard apart from what follows it by the marks' comma, which is not drawn. */}
        <span class="inspector-line-value" classList={{ told: !!props.clauses?.length }}>
          {props.value}
        </span>
        <Show when={props.clauses?.length}>
          <span class="inspector-line-sub">
            <For each={props.clauses}>
              {(clause) => (
                <>
                  <span class="inspector-line-clause">{clause}</span>{" "}
                </>
              )}
            </For>
          </span>
        </Show>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

/** A line that does what it says, with what follows from it under its name. */
function ActionLine(props: {
  icon: LucideIcon;
  label: string;
  sub?: string | undefined;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" class="inspector-line" disabled={props.disabled} onClick={props.onClick}>
      <Dynamic component={props.icon} size={18} aria-hidden="true" />
      <span class="inspector-line-label">
        {props.label}
        <Show when={props.sub}>{(sub) => <span class="inspector-line-sub">{sub()}</span>}</Show>
      </span>
    </button>
  );
}

/**
 * A day on its own line, sent once it settles (`SettlingField`), for the record whose page draws
 * it: that may be sent as the page goes, when the panel shows another.
 */
function DateLine(props: {
  icon: LucideIcon;
  label: string;
  /** The id of the record the day is for. */
  record: string;
  value: Day | null;
  overdue?: boolean;
  onSettle: (record: string, day: string) => Promise<unknown>;
}) {
  // Taken as the line is drawn: it stays the record's however late the day is sent.
  const record = props.record;
  return (
    <label class="inspector-line inspector-date">
      <Dynamic component={props.icon} size={18} aria-hidden="true" />
      <span class="inspector-line-label">{props.label}</span>
      <SettlingField
        type="date"
        value={props.value}
        overdue={props.overdue}
        onSettle={(day) => props.onSettle(record, day)}
      />
    </label>
  );
}

function ChoiceButton(props: {
  icon: LucideIcon;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      class="inspector-choice"
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Dynamic component={props.icon} size={16} aria-hidden="true" />
      <span>{props.children}</span>
      <Show when={props.pressed}>
        <Check size={16} aria-hidden="true" class="inspector-choice-check" />
      </Show>
    </button>
  );
}

function TaskPage(props: {
  task: Task;
  /** Why it came up, as its Newly actionable row says, when it was opened from that row. */
  cameUp: CameUpSaid | undefined;
  timeZone: string;
  projectName: (id: string) => string | undefined;
  sending: boolean;
  onRename: (typed: string) => Promise<void>;
  onDate: (id: string, field: keyof TaskDates, day: string) => Promise<void>;
  onPush: (kind: "recurrence" | "delegate" | "wait" | "place") => void;
  onMakeProject: () => void;
  onDrop: () => void;
  onReopen: () => void;
  onDelete: () => void;
  /** Open its Entry in the Journal; the page stays as it is. */
  onOpenEntry: (id: string) => void;
  onTask: (task: Task) => void;
  /** Its finish kept Unsent on this Device: what a finish sent gives `onTask` instead. */
  onKept: () => void;
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  const finishing = createFinishing({
    task: () => props.task,
    onTask: props.onTask,
    onFinished: (finish) => {
      if (finish.finished === null) props.onKept();
    },
    onProblem: props.onProblem,
  });
  const open = () => openState(props.task);
  // The Entry it came from, which says what there is to say about it (section 3.3), read as the
  // page opens and again as the Task's Origin Entry changes, not on the live channel. A read that
  // fails, as with no network, is said nowhere: the page shows the Task without its Entry.
  const originRead = followedRead({
    read: () => callTool("get_entry", { id: props.task.origin_entry }),
    followsLive: false,
  });
  const origin = originRead.answered;
  // A Project Attention does not list, being at an end, is named by reading it.
  const [closedProject, setClosedProject] = createSignal<{ id: string; name: string } | null>(null);
  const { read: readProject } = latestRead(async (current, id: string) => {
    try {
      const result = await callTool("get_project", { id });
      if (current() && result.ok) setClosedProject({ id, name: result.value.name });
    } catch {
      // With no network it is named as a Project, not by its name.
    }
  });
  createEffect(() => {
    const id = props.task.project;
    if (id !== null && props.projectName(id) === undefined) void readProject(id);
  });
  const projectNamed = (id: string) =>
    props.projectName(id) ?? (closedProject()?.id === id ? closedProject()?.name : undefined);
  createEffect(
    on(
      () => props.task.origin_entry,
      () => void originRead.read(),
      { defer: true },
    ),
  );

  const waitsOn = () => {
    const waiting = open()?.waiting ?? [];
    if (waiting.length === 0) return "Nothing";
    if (waiting.length === 1) return waitedOnName((waiting[0] as (typeof waiting)[number]).on);
    return `${waiting.length} Tasks and Projects`;
  };

  return (
    <>
      {/* Under Attention's h2, for a screen reader: the title is drawn as the field it changes in. */}
      <h3 class="visually-hidden">{props.task.title}</h3>
      <div class="inspector-title-row">
        <label class="inspector-control">
          <input
            type="checkbox"
            aria-label={props.task.title}
            {...finishing.control}
            onChange={(event) => void finishing.toggle(event.currentTarget)}
          />
        </label>
        <TitleField value={props.task.title} label="Title" onCommit={props.onRename} />
      </div>
      <p class="inspector-marks">
        <TaskMarks
          task={props.task}
          timeZone={props.timeZone}
          // A row says Finished by its round control alone; its page says it in words.
          marks={[
            ...(props.task.state.is === "finished" ? ["Finished"] : []),
            ...(props.task.state.is === "open" && props.cameUp ? [cameUpWords(props.cameUp)] : []),
          ]}
        />
      </p>
      <Show when={props.task.state.is === "open"}>
        <div class="inspector-group">
          <DateLine
            icon={Calendar}
            label="Due Date"
            record={props.task.id}
            value={props.task.due_date}
            overdue={open()?.overdue != null}
            onSettle={(id, day) => props.onDate(id, "due_date", day)}
          />
          <DateLine
            icon={Clock}
            label="Defer Date"
            record={props.task.id}
            value={props.task.defer_date}
            onSettle={(id, day) => props.onDate(id, "defer_date", day)}
          />
          <ChoiceLine
            icon={Repeat}
            label="Recurrence"
            value={props.task.recurrence ? recurrenceWords(props.task.recurrence) : "None"}
            // What follows an Unsent finish is the server's to say, once it is in (ADR 0020).
            clauses={
              finishing.shownFinished()
                ? []
                : nextOccurrenceWords(props.task, todayIn(props.timeZone))
            }
            page="recurrence"
            onClick={() => props.onPush("recurrence")}
          />
        </div>
        <div class="inspector-group">
          <ChoiceLine
            icon={UserRound}
            label="Delegated to"
            value={open()?.delegated?.to.name ?? "Nobody"}
            page="delegate"
            onClick={() => props.onPush("delegate")}
          />
          <ChoiceLine
            icon={Hourglass}
            label="Waits on"
            value={waitsOn()}
            page="wait"
            onClick={() => props.onPush("wait")}
          />
          <ChoiceLine
            icon={Folder}
            label="Project"
            value={
              props.task.project === null
                ? "None"
                : (projectNamed(props.task.project) ?? "A Project")
            }
            page="place"
            onClick={() => props.onPush("place")}
          />
        </div>
        <div class="inspector-group">
          <ActionLine
            icon={FolderPlus}
            label="Turn into a Project"
            sub="The Task becomes its first"
            disabled={props.sending}
            onClick={props.onMakeProject}
          />
        </div>
        <div class="inspector-group">
          <ActionLine
            icon={Ban}
            label="Drop"
            sub="Not doing it. It stays on its Entry."
            disabled={props.sending}
            onClick={props.onDrop}
          />
          <ActionLine
            icon={Trash}
            label="Delete"
            sub="To the Trash for 30 days"
            disabled={props.sending}
            onClick={props.onDelete}
          />
        </div>
      </Show>
      {/* At an end, it is reopened or deleted from here: the round control does not reopen a
          Dropped one (section 3.4). */}
      <Show when={props.task.state.is !== "open"}>
        <div class="inspector-group">
          <ActionLine
            icon={RotateCcw}
            label="Reopen"
            sub="Open again, to be done"
            disabled={props.sending}
            onClick={props.onReopen}
          />
          <ActionLine
            icon={Trash}
            label="Delete"
            sub="To the Trash for 30 days"
            disabled={props.sending}
            onClick={props.onDelete}
          />
        </div>
      </Show>
      <Show when={origin()}>
        {(entry) => (
          <figure class="inspector-origin">
            <figcaption>
              <a
                class="inspector-origin-link"
                href={`#${recordAnchor("entry", entry().id)}`}
                onClick={(event) => {
                  event.preventDefault();
                  props.onOpenEntry(entry().id);
                }}
              >
                From its Entry
              </a>
            </figcaption>
            {/*
             * Its first lines, about eight, cut where more lies beyond with a line saying so; a
             * screen reader reads them whole, as it reads a cut table's cells (section 8.3).
             */}
            <div
              class="inspector-origin-words"
              data-testid="origin-words"
              ref={(box) => showCut(box, { axis: "block" })}
            >
              <Words words={entry().words} images={imageLoadingIn(entry())} />
            </div>
          </figure>
        )}
      </Show>
    </>
  );
}

function ProjectPage(props: {
  project: Project;
  timeZone: string;
  sending: boolean;
  onRename: (typed: string) => Promise<void>;
  onDue: (id: string, day: string) => Promise<void>;
  onMove: () => void;
  onOpenTask: (task: Task) => void;
  /** Aim the Journal's composer at the Project for its next Task, and give it the caret. */
  onWriteNextTask: () => void;
  onEnd: (end: "finish_project" | "drop_project") => void;
  onReopen: () => void;
  onDelete: () => void;
  onChanged: () => void;
  /** A finish of one of its Tasks kept Unsent on this Device. */
  onKept: () => void;
  onProblem: (message: string) => void;
}) {
  const overdue = () => props.project.state.is === "open" && props.project.state.overdue !== null;
  const open = () => openTasks(props.project);
  const drops = () =>
    open() === 0 ? undefined : `Drops its ${open()} open ${open() === 1 ? "Task" : "Tasks"}`;
  const marks = () =>
    projectMarks(props.project, props.timeZone, {
      kind: true,
      state: "ended",
      due: true,
      noOpenTask: open() === 0,
    });
  return (
    <>
      {/* Under Attention's h2 and over "Its Tasks": the name is drawn as the field it changes in. */}
      <h3 class="visually-hidden">{props.project.name}</h3>
      <div class="inspector-title-row">
        <span class="inspector-control">
          <Folder size={20} aria-hidden="true" />
        </span>
        <TitleField value={props.project.name} label="Name" onCommit={props.onRename} />
      </div>
      {/* Drawn apart by their gap and heard apart by a comma, as a Task's page's marks are. */}
      <p class="inspector-marks">
        <Marks marks={marks()} />
      </p>
      <div class="inspector-group">
        <DateLine
          icon={Calendar}
          label="Due Date"
          record={props.project.id}
          value={props.project.due_date}
          overdue={overdue()}
          onSettle={props.onDue}
        />
        <ChoiceLine
          icon={ArrowRightLeft}
          label="Move to another Context"
          value=""
          page="move"
          onClick={props.onMove}
        />
      </div>
      <h4 class="inspector-group-title">Its Tasks</h4>
      <Show when={props.project.tasks.length > 0} fallback={<p class="peer-note">No Tasks yet.</p>}>
        <ul class="task-list inspector-group" aria-label={`Tasks in ${props.project.name}`}>
          {/* By id, so a read of the Project keeps each row's element, and the focus on it. */}
          <For each={props.project.tasks.map((task) => task.id)}>
            {(id) => (
              <Show when={props.project.tasks.find((task) => task.id === id)}>
                {(task) => (
                  <TaskRow
                    task={task()}
                    timeZone={props.timeZone}
                    openKey={openKey({ kind: "task", id })}
                    onOpen={() => props.onOpenTask(task())}
                    onTask={() => props.onChanged()}
                    // Kept Unsent, a finish is a change made too; one sent gives `onTask`.
                    onFinished={(finish) => {
                      if (finish.finished === null) props.onKept();
                    }}
                    onProblem={props.onProblem}
                  />
                )}
              </Show>
            )}
          </For>
        </ul>
      </Show>
      {/* A Task is made only with an Entry, so its next is written in the Journal (section 8.3).
          Its Tasks are put in the Project once it is recorded, which needs the network. */}
      <Show when={props.project.state.is === "open" && open() === 0}>
        <Show
          when={online()}
          fallback={<p class="peer-note">Writing its next Task needs the network.</p>}
        >
          <div class="inspector-group">
            <ActionLine
              icon={ListPlus}
              label="Write its next Task"
              sub="In the Journal, as an Entry"
              disabled={props.sending}
              onClick={props.onWriteNextTask}
            />
          </div>
        </Show>
      </Show>
      <div class="inspector-group">
        <Show
          when={props.project.state.is === "open"}
          fallback={
            <ActionLine
              icon={RotateCcw}
              label="Reopen"
              sub="Its Tasks dropped with it stay dropped"
              disabled={props.sending}
              onClick={props.onReopen}
            />
          }
        >
          <ActionLine
            icon={Check}
            label="Finish"
            sub={drops()}
            disabled={props.sending}
            onClick={() => props.onEnd("finish_project")}
          />
          <ActionLine
            icon={Ban}
            label="Drop"
            sub={drops()}
            disabled={props.sending}
            onClick={() => props.onEnd("drop_project")}
          />
        </Show>
        <ActionLine
          icon={Trash}
          label="Delete"
          sub="Its Tasks stay, in no Project"
          disabled={props.sending}
          onClick={props.onDelete}
        />
      </div>
    </>
  );
}

/** The Recurrences offered for a Task, each read from its Due Date, which it needs first. */
function RecurrencePage(props: {
  task: Task;
  sending: boolean;
  onDate: (id: string, day: string) => Promise<void>;
  onChoose: (rule: NewRecurrence | null) => void;
}) {
  const held = () => props.task.recurrence;
  return (
    <Show
      when={props.task.due_date}
      fallback={
        <>
          <p class="inspector-note">A Recurrence counts from a Due Date: give it one first.</p>
          <div class="inspector-group">
            <DateLine
              icon={Calendar}
              label="Due Date"
              record={props.task.id}
              value={null}
              onSettle={props.onDate}
            />
          </div>
        </>
      }
    >
      {(due) => (
        <fieldset class="inspector-choices">
          <legend class="visually-hidden">Recurrence</legend>
          <ChoiceButton
            icon={X}
            pressed={held() === null}
            disabled={props.sending}
            onClick={() => props.onChoose(null)}
          >
            No Recurrence
          </ChoiceButton>
          <Show
            when={(() => {
              const rule = held();
              return rule &&
                !recurrencesOffered(due()).some((offered) => sameRule(rule, offered, due()))
                ? rule
                : null;
            })()}
          >
            {(own) => (
              <ChoiceButton icon={Repeat} pressed onClick={() => undefined}>
                {recurrenceWords(own())}
              </ChoiceButton>
            )}
          </Show>
          <For each={recurrencesOffered(due())}>
            {(rule) => (
              <ChoiceButton
                icon={Repeat}
                pressed={(() => {
                  const own = held();
                  return own !== null && sameRule(own, rule, due());
                })()}
                disabled={props.sending}
                onClick={() => props.onChoose(rule)}
              >
                {recurrenceWords(rule, due())}
              </ChoiceButton>
            )}
          </For>
        </fieldset>
      )}
    </Show>
  );
}
