import { type Attention as AttentionView, type CameUp, dayIn, type Task } from "@praxis/domain";
import type { LucideIcon } from "lucide-solid";
import Calendar from "lucide-solid/icons/calendar";
import Clock from "lucide-solid/icons/clock";
import Folder from "lucide-solid/icons/folder";
import Hand from "lucide-solid/icons/hand";
import List from "lucide-solid/icons/list";
import Sparkles from "lucide-solid/icons/sparkles";
import UserRound from "lucide-solid/icons/user-round";
import {
  createComputed,
  createEffect,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { WeeksAhead } from "./Ahead.tsx";
import { type CameUpSaid, ProjectRow, TaskRow } from "./AttentionRows.tsx";
import { followAttentionView, keyedBy } from "./attention-read.ts";
import { todayIn } from "./days.tsx";
import { PeerBody } from "./design/Peer.tsx";
import { SectionTitle } from "./design/SectionTitle.tsx";
import { HeldChangeItem, heldAnchor, useHeldChanges } from "./HeldChanges.tsx";
import { Inspector, type Page, refusal, type Said } from "./Inspector.tsx";
import { StandingNotices } from "./Notices.tsx";
import { type NotPutIn, onNotPutIn, putTasksIn } from "./next-task.ts";
import { contextCopy, readingCopy } from "./offline-copy.ts";
import { type Opened, openKey, rowOf } from "./open-key.ts";
import { shortDay } from "./short-day.ts";
import { type Finish, finishedSaid, madeNextOccurrence, reopenedSaid } from "./TaskItem.tsx";
import { unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { RefusedWrites, refusedIn } from "./Unsent.tsx";
import { beingSent, discardUnsent, onSent, unsentFinishOf } from "./unsent.ts";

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
  /** Give the Journal's composer the caret, its column shown first. */
  toJournalComposer: () => void;
  /**
   * Hands over the way back to the list, every page over it closed, for the Attention tab tapped
   * while it is shown (section 8.1).
   */
  giveToList: (toList: () => void) => void;
  /**
   * Hands over the way to open a Task's or a Project's page, as a Run's fold leads to a Project's
   * (section 8.5) and a Task's title in the Journal to its Task's (section 8.4).
   */
  giveToPage: (toPage: (record: Opened) => void) => void;
  /** Open an Entry in the Journal, its column shown first. */
  toJournalEntry: (id: string) => void;
}) {
  const contextId = useContextId();
  const callTool = useCallTool();
  const heldChanges = useHeldChanges();
  // A Task finished Unsent leaves Attention at once, before the server has heard (section 8.8).
  const { view, answered, problem, setProblem, read } = followAttentionView({
    tool: "view_attention",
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
  // The weeks ahead, opened from the Due section and shown under it (section 8.3).
  const [aheadOpen, setAheadOpen] = createSignal(false);
  // What the last change made from a page said, once what it changed has left Attention, and how
  // to undo it where it can be: a Project moved (section 3.9), a Task or Project at an end or in
  // the Trash, a Task left waiting.
  const [said, setSaid] = createSignal<Said | null>(null);
  // The pages open over the column, the first opened from a row; none while it is shut.
  const [pages, setPages] = createSignal<Page[]>([]);
  // The row the panel was opened from, and its record, which the focus goes back to.
  let openedFrom: { key: string; record: Opened } | null = null;
  let list: HTMLDivElement | undefined;
  // The line that says what a change did, over the list.
  let line: HTMLParagraphElement | undefined;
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
    const height = line.offsetHeight;
    // Room to scroll by the line's height, however short the list, as tall as the column is now.
    list.style.minHeight = height > 0 ? `${scroller.clientHeight}px` : "";
    const grown = height - room;
    if (grown === 0) return;
    room = height;
    scroller.style.setProperty("--said-room", `${height}px`);
    scroller.scrollTop += grown;
    markWithinRoom();
  }
  // Scrolled no further than the room, nothing of the list is above what is shown for a read to
  // move, and the list is kept from scroll anchoring: there, the line said with the list at its
  // top, Safari on iOS took back the scroll that pays for the room as a read took away a row below
  // it, and every row moved (#343). Scrolled further, as from 10px down, it did not, and anchoring
  // keeps the rows shown still as a read takes away one above them. A pixel spare, as iOS may stop
  // a scroll between two.
  function markWithinRoom() {
    if (!scroller) return;
    scroller.toggleAttribute("data-within-room", scroller.scrollTop < room + 1);
  }
  createEffect(on(said, makeRoom));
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

  // Where a read put the focus once it took away the row the focus was on: the person did not put
  // it there, so a change they make meanwhile takes it from there as from a focus lost.
  let refocused: Element | null = null;
  /** The focus is not where the person put it: lost with what it was on, or put by a read. */
  function focusLost() {
    const at = document.activeElement;
    return at === document.body || at === list || (at !== null && at === refocused);
  }

  // The row an undo brought back and its own read did not draw, as when a later read, the live
  // channel's, overtook it: the next read gives it the focus if it draws it, unless the person has
  // put the focus somewhere since. A row that read does not draw either, as a Task in a Project or
  // Deferred is not listed, is not waited for any longer.
  let comingBack: string | null = null;

  // What a page shut gives the focus to once the first read since is drawn (closed()), and none
  // once that read is drawn, another page opened or an undo pressed. A read that failed draws
  // nothing to wait for: a later one, minutes on, would scroll a list the person has moved in.
  let afterShut: (() => void) | null = null;
  createEffect(
    on(
      problem,
      (shown) => {
        if (shown !== null) afterShut = null;
      },
      { defer: true },
    ),
  );

  /**
   * A read that takes away the row the focus is on, as a change made elsewhere does, gives the
   * focus to that row drawn afresh, or to its record's row in another section, else to the row now
   * in its place, else to the one before it, else to Attention's heading (WCAG 2.4.3). Nothing is
   * said, since the change was not the person's. The rows are taken as they stood before the read
   * is drawn, run ahead of the screen's own effects, and the focus moved once it is drawn.
   */
  createComputed(
    on(
      answered,
      () => {
        // Run before the hand-over below, which then finds the focus where the person would have
        // it, and leaves it there.
        const shut = afterShut;
        afterShut = null;
        if (shut !== null) queueMicrotask(shut);
        const back = comingBack;
        if (back !== null) {
          queueMicrotask(() => {
            if (comingBack !== back) return;
            comingBack = null;
            const row = list && rowOf(list, back);
            // Scrolled to, as the undo that brought it back has it.
            if (row && focusLost()) row.focus({ preventScroll: false });
          });
        }
        const at = document.activeElement;
        const row = at && list?.contains(at) ? at.closest(".attention-row") : null;
        const opens = row?.querySelector<HTMLElement>("[data-open-key]");
        const from = opens?.dataset.openKey;
        if (!list || !row || from === undefined) return;
        const record = opens?.dataset.record;
        const keys = [...list.querySelectorAll<HTMLElement>(".attention-row [data-open-key]")].map(
          (open) => open.dataset.openKey,
        );
        const index = keys.indexOf(from);
        queueMicrotask(() => {
          if (row.isConnected || !focusLost()) return;
          const shown = (key: string | undefined) =>
            list?.querySelector<HTMLElement>(`[data-open-key="${key}"]`) ?? undefined;
          const to =
            (list && rowOf(list, from, record)) ??
            keys
              .slice(index + 1)
              .map(shown)
              .find(Boolean) ??
            keys.slice(0, index).reverse().map(shown).find(Boolean) ??
            columnHeading();
          // It takes the place of the row the focus was on, which was in view, so the list stays
          // put: scrolled clear of the said line, the rows under it would move.
          to?.focus({ preventScroll: true });
          refocused = to ?? null;
          // Once the focus leaves it, the focus put back there is the person's own.
          to?.addEventListener(
            "focusout",
            () => {
              if (refocused === to) refocused = null;
            },
            { once: true },
          );
        });
      },
      { defer: true },
    ),
  );

  /** The heading of the column Attention is shown in. */
  function columnHeading() {
    const heading = list?.closest("[aria-labelledby]")?.getAttribute("aria-labelledby");
    return heading ? (document.getElementById(heading) ?? undefined) : undefined;
  }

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
    afterShut = null;
    if (pages().length === 0) openedFrom = { key, record: page };
    setPages([page]);
  }
  // Opened from a Run's fold or the Journal, a page is opened as from its row, wherever that row is.
  props.giveToPage((record) => open(record, openKey(record)));

  /**
   * The page shut: the focus goes back to the row it was opened from, or to what the status line
   * offers when that row has left. It is given again once a change made on the page is read,
   * since the read can move the row, or take it away, with the focus on it.
   */
  function closed() {
    const from = openedFrom;
    openedFrom = null;
    const rowNow = () => (from && list ? rowOf(list, from.key, openKey(from.record)) : null);
    // The line's button and the list take the row's place, so the list keeps the scroll, as when
    // a read takes away the row the focus is on.
    const inPlace = () =>
      (line?.querySelector<HTMLElement>("button") ?? list)?.focus({ preventScroll: true });
    // Until the change made on the page is read, the row stays where it stood, even under a line
    // that change has just said: scrolled clear of it, every row would move, and the read may take
    // the row away.
    queueMicrotask(() => {
      const row = rowNow();
      if (row) row.focus({ preventScroll: true });
      else inPlace();
    });
    // Once it is read, the row is scrolled to if it is still there, as the change may have moved
    // it out of view or under the line, whether the read drew it afresh or kept its element and
    // the focus on it. Only where the focus is still on the row, or lost with it: the person may
    // have moved on. The first read drawn is the one waited for: the page's own, or the live
    // channel's that overtook it, either sent after the change.
    afterShut = () => {
      const row = rowNow();
      if (row && (document.activeElement === row || focusLost())) {
        row.focus({ preventScroll: true });
        row.scrollIntoView({ block: "nearest" });
      } else if (!row && focusLost()) inPlace();
    };
    void read();
  }

  /**
   * What a finish from a row says: Finished, with Reopen, or for a Task with a Recurrence whose
   * finish has reached the server, the next Occurrence's Due Date, since reopening the one
   * finished would leave two open (section 3.5). A finish still Unsent is undone by Reopen.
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
        run: async (call) => {
          const unsent = unsentFinishOf(task.id);
          if (unsent === null) return refusal(call("reopen_task", { id: task.id }));
          if (beingSent() === unsent.id) {
            return "Its finish is on its way to Praxis: Reopen it once it is in.";
          }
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
    // A control that left with the focus on it leaves the focus on the page: a control gone while
    // the focus is elsewhere says nothing of whether the person moved on.
    if (document.activeElement === control || focusLost()) queueMicrotask(focusSaid);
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
      const focused = line?.contains(document.activeElement) ?? false;
      sayFinish({ ...shown.finish, finished: sent.task });
      if (focused) queueMicrotask(focusSaid);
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
   * try that puts some leaves the line naming the rest, unless another change is said meanwhile.
   */
  function notPutInSaid(left: NotPutIn): Said {
    const titles = left.tasks.map((task) => `“${task.title}”`);
    const named =
      titles.length === 1
        ? titles[0]
        : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
    const shown: Said = {
      text: `${named} ${titles.length === 1 ? "was" : "were"} made but not put in ${left.project.name}.`,
      undo: {
        label: "Try again",
        run: async (call) => {
          const still = await putTasksIn(call, left.project.id, left.tasks);
          if (still.tasks.length === 0) return null;
          if (still.tasks.length < left.tasks.length && said() === shown) {
            setSaid(notPutInSaid({ ...left, tasks: still.tasks }));
          }
          return still.problem;
        },
      },
    };
    return shown;
  }

  /** The line's way back has the focus, or the line where it has none, and the list stays put. */
  function focusSaid() {
    (line?.querySelector<HTMLElement>("button") ?? line)?.focus({ preventScroll: true });
  }

  async function undo(shown: Said) {
    if (!shown.undo) return;
    // The undo gives the focus where its own read draws what it brought back.
    afterShut = null;
    try {
      const refused = await shown.undo.run(callTool);
      if (refused !== null) {
        setProblem(refused);
        // A try that did part of it says the rest on a new line, and the pressed button went with
        // the old one: the new line takes the focus it had.
        if (document.activeElement === document.body) queueMicrotask(focusSaid);
        return;
      }
      // Only what it undid goes from the status line, said undone where it is a Reopen: a change
      // said meanwhile stays said.
      if (said() === shown) setSaid(shown.undone === undefined ? null : { text: shown.undone });
      await read();
      // The line had the focus, and it is gone: the row it brought back has it, or the column
      // until a later read draws the row. The row is scrolled to, as it may come back out of view
      // or under the line, as from a page or the weeks ahead; in view, nothing moves. The list is
      // never what the eye was on, so it keeps the scroll: scrolled to its top, the row's focus
      // after would scroll back only as far as the row is in view, the rows lower than they were.
      if (!focusLost()) return;
      const row = shown.returnsTo && list && rowOf(list, shown.returnsTo);
      if (row) row.focus({ preventScroll: false });
      else list?.focus({ preventScroll: true });
      comingBack = row ? null : (shown.returnsTo ?? null);
    } catch (error) {
      setProblem(unreachableMessage(error));
    }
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
      onTask={() => void read()}
      onFinished={finishedFromRow}
      onProblem={setProblem}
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
        <p
          ref={line}
          class="attention-said"
          role="status"
          tabIndex={-1}
          data-said={said() ? "" : undefined}
        >
          <Show when={said()} keyed>
            {(shown) => (
              <>
                {shown.text}
                <Show when={shown.undo}>
                  {(how) => (
                    <>
                      {" "}
                      <button type="button" class="quiet" onClick={() => void undo(shown)}>
                        {how().label}
                      </button>
                    </>
                  )}
                </Show>
              </>
            )}
          </Show>
        </p>
      </div>
      <PeerBody
        class="attention-body"
        ref={(element) => {
          scroller = element;
        }}
      >
        <div ref={list} class="attention-list" tabIndex={-1}>
          {/* What this Device sent and the server did not accept comes first (section 8.3). */}
          <RefusedWrites context={contextId} />
          {/* Standing Notices sit above the sections of the view, and are not counted (section 8.3). */}
          <StandingNotices />
          <Show when={problem()}>
            {(message) => (
              <p class="problem" role="alert">
                {message()}
              </p>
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
              // Nothing at all to act on is said once, for the whole column, and Due says nothing.
              const nothingOpen = () =>
                heldChanges.all().length === 0 &&
                refusedIn(contextId).length === 0 &&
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
                        type="button"
                        class="quiet"
                        aria-expanded={aheadOpen()}
                        aria-controls="weeks-ahead"
                        onClick={() => setAheadOpen((open) => !open)}
                      >
                        <Calendar size={16} aria-hidden="true" />
                        The weeks ahead
                      </button>
                    }
                    after={
                      <Show when={aheadOpen()}>
                        <WeeksAhead
                          id="weeks-ahead"
                          timeZone={props.timeZone}
                          onFinished={finishedFromRow}
                          onOpenProject={(project, key) =>
                            open({ kind: "project", id: project.id, held: project }, key)
                          }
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
            timeZone={props.timeZone}
            projectName={(id) =>
              view()?.projects.find((item) => item.project.id === id)?.project.name
            }
            viewRead={answered}
            onChanged={() => void read()}
            onSaid={setSaid}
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
