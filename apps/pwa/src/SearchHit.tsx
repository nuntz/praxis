import type { Excerpt, ProjectState, SearchHit, Task } from "@praxis/domain";
import { For, Index, type JSX, Show } from "solid-js";
import { authorName } from "./authors.ts";
import { recordAnchor } from "./Journal.tsx";
import { createFinishing, DueMark, finishedSaid, reopenedSaid, TaskMarks } from "./TaskItem.tsx";

/** What each kind of record a search finds is called. */
const KIND: Record<SearchHit["kind"], string> = {
  entry: "Entry",
  task: "Task",
  project: "Project",
  person: "Person",
};

/** What a Project or a Person found says a tap on it leads to, first in its line. */
const TAP_LEADS_TO: Record<NarrowsTo["kind"], string> = {
  project: "Everything in it",
  person: "Everything about them",
};

/** What a Project found says of where it stands. */
const PROJECT_STATE: Record<ProjectState["is"], string> = {
  open: "Open",
  finished: "Finished",
  dropped: "Dropped",
};

/** Where a record found is shown in the Journal: the Entry to read it on, and its anchor there. */
export type JournalPlace = { entry: string; anchor: string };

/** A Project or a Person found, which the search can be narrowed to. */
export type NarrowsTo = Extract<SearchHit, { kind: "project" | "person" }>;

/** What a record found does once tapped, and what it is shown with. */
export type HitActions = {
  /** The Context's time zone, in which a Task's and a Project's marks tell their days. */
  timeZone: string;
  /** When a record found was made, as the Journal's days say it, in the Context's zone. */
  formatTime: (at: string) => string;
  /** Bring an Entry, or a Task on the Entry it hangs off, into view in the Journal. */
  onShow: (place: JournalPlace) => void;
  /** Narrow the search to a Project or a Person found. */
  onNarrowTo: (hit: NarrowsTo) => void;
  /**
   * A Task's round control was pressed: where the answer to its write goes, placed only while no
   * read since shows the Task as it now is.
   */
  answering: () => (task: Task) => void;
  /** A Task was finished or reopened from its round control: said out of sight, as these words. */
  onSaid: (words: string) => void;
  onProblem: (message: string) => void;
};

/** The rows of the records found inside `within`, in the order the list shows them. */
export function hitRows(within: Element | undefined): Element[] {
  return [...(within?.querySelectorAll(".search-hit") ?? [])];
}

/**
 * What opens a record found, in its row: an Entry's link, a Task's title, a Project's or a
 * Person's button. A Task's round control, before its title, finishes it rather than opening it.
 */
export function hitOpener(row: Element): HTMLElement | null {
  return row.querySelector<HTMLElement>(":is(a, button).search-hit-body, .search-task-link");
}

/**
 * One record found, its excerpt and when it was made in the order shown: an Entry's time over
 * its words, a Task's and a Project's under its title, after its kind for a screen reader. Its
 * name is its kind, its time and its excerpt, and every word it shows, a Project's and a
 * Person's what a tap on it does too. An Entry is a link that brings it into view in the Journal;
 * a Person narrows the search to them, so a Person, who has no place of their own on the screen,
 * leads to everything about them, and says so under their name in place of a time.
 */
export function Hit(props: { hit: SearchHit; actions: HitActions }) {
  const hit = props.hit;
  if (hit.kind === "task") return <TaskFound hit={hit} actions={props.actions} />;
  if (hit.kind === "project") return <ProjectFound hit={hit} actions={props.actions} />;
  if (hit.kind === "person") return <Narrowing hit={hit} actions={props.actions} />;
  const kind = <span class="visually-hidden">{KIND[hit.kind]}, </span>;
  const place = { entry: hit.id, anchor: recordAnchor("entry", hit.id) };
  return (
    <li class="search-hit search-entry" data-testid="search-hit">
      <a
        class="search-hit-body"
        href={`#${place.anchor}`}
        onClick={(event) => {
          event.preventDefault();
          props.actions.onShow(place);
        }}
      >
        {kind}
        <Made hit={hit} actions={props.actions} />
        <ExcerptShown excerpt={hit.excerpt} directionFrom={hit.summary} />
      </a>
    </li>
  );
}

/** When a record found was made, and by whom when that is not the person. */
function Made(props: { hit: SearchHit; actions: HitActions }) {
  return (
    <span class="search-made">
      <time datetime={props.hit.at}>{props.actions.formatTime(props.hit.at)}</time>
      <Show when={authorShown(props.hit)}>{(author) => ` · ${author()}`}</Show>
    </span>
  );
}

/**
 * A Task found: its round control, the Task row's, which finishes it or reopens a finished one as
 * Attention's does (section 8.3), each said in Attention's words once it holds, and beside it a
 * link that brings it into view in the Journal, named by its kind, its title, its time and its
 * marks. Its title alone never finishes it.
 */
function TaskFound(props: { hit: Extract<SearchHit, { kind: "task" }>; actions: HitActions }) {
  const hit = props.hit;
  // Where the answer to the write the round control sent goes, given as it is pressed.
  let answered = (_task: Task) => {};
  // Whether the write the round control last sent was refused or never reached the server.
  let failed = false;
  const finishing = createFinishing({
    task: () => ({
      id: hit.id,
      title: hit.summary,
      state: hit.state,
      recurrence: hit.recurrence,
      due_date: hit.due_date,
    }),
    onTask: (task) => answered(task),
    onProblem: (message) => {
      failed = true;
      props.actions.onProblem(message);
    },
  });
  const place = { entry: hit.origin_entry, anchor: recordAnchor("task", hit.id) };
  return (
    <li
      class="search-hit search-task"
      classList={{ closed: finishing.closed(), finished: finishing.shownFinished() }}
      data-testid="search-hit"
    >
      <div class="search-hit-body">
        <button
          type="button"
          class="search-tick"
          aria-label={`${finishing.shownFinished() ? "Reopen" : "Finish"} “${hit.summary}”`}
          // Only said to be disabled while its answer is awaited, so it keeps the focus.
          aria-disabled={finishing.sending()}
          disabled={finishing.dropped()}
          onClick={() => {
            if (finishing.sending()) return;
            answered = props.actions.answering();
            const finish = !finishing.shownFinished();
            const title = hit.summary;
            failed = false;
            void finishing.setFinished(finish).then((finished) => {
              // A write refused says its problem instead, and leaves the Task as it was. A reopen
              // made is said even when a list read since overtook its answer and the row is yet to
              // show it open.
              if (finished) props.actions.onSaid(finishedSaid(finished, props.actions.timeZone));
              else if (!finish && !failed) props.actions.onSaid(reopenedSaid(title));
            });
          }}
        >
          <span class="search-tick-circle" />
        </button>
        <a
          class="search-task-link"
          href={`#${place.anchor}`}
          onClick={(event) => {
            event.preventDefault();
            props.actions.onShow(place);
          }}
        >
          <span class="visually-hidden">{KIND.task}, </span>
          <ExcerptShown excerpt={hit.excerpt} directionFrom={hit.summary} />
          <span class="search-hit-meta">
            <Made hit={hit} actions={props.actions} />
            <TaskMarks
              task={hit}
              timeZone={props.actions.timeZone}
              marks={hit.state.is === "finished" ? ["Finished"] : []}
            />
          </span>
        </a>
      </div>
    </li>
  );
}

/**
 * A Project or a Person found: a button that narrows the search to it, its name over a line that
 * says first what a tap leads to, then `children`, what more the line holds.
 */
function Narrowing(props: { hit: NarrowsTo; actions: HitActions; children?: JSX.Element }) {
  const hit = props.hit;
  return (
    <li class={`search-hit search-${hit.kind}`} data-testid="search-hit">
      <button type="button" class="search-hit-body" onClick={() => props.actions.onNarrowTo(hit)}>
        <span class="visually-hidden">{KIND[hit.kind]}, </span>
        <ExcerptShown excerpt={hit.excerpt} directionFrom={hit.summary} />
        <span class="search-hit-meta">
          <span>{TAP_LEADS_TO[hit.kind]}</span>
          {props.children}
        </span>
      </button>
    </li>
  );
}

/**
 * A Project found: under its name, that a tap leads to everything in it, when it was made, as every
 * hit's time reads, then whether it is open or at an end, and while open, its count of actionable
 * Tasks, its Due Date and Attention's flag when it has no open Task.
 */
function ProjectFound(props: {
  hit: Extract<SearchHit, { kind: "project" }>;
  actions: HitActions;
}) {
  const hit = props.hit;
  const open = () => (hit.state.is === "open" ? hit.state : null);
  return (
    // A Project found narrows the search to it, so a closed one, which Attention never opens,
    // leads to everything in it too.
    <Narrowing hit={hit} actions={props.actions}>
      <Made hit={hit} actions={props.actions} />
      <span class="task-mark">{PROJECT_STATE[hit.state.is]}</span>
      <Show when={open()}>
        {(state) => (
          <>
            <span class="task-mark">{hit.actionable_tasks} actionable</span>
            <Show when={hit.due_date}>
              {(due) => (
                <DueMark
                  due={due()}
                  overdue={state().overdue !== null}
                  timeZone={props.actions.timeZone}
                />
              )}
            </Show>
            <Show when={hit.no_open_task}>
              <span class="task-mark flag">Needs a next Task or finishing</span>
            </Show>
          </>
        )}
      </Show>
    </Narrowing>
  );
}

/** Who made a record found, as the screen names them, when it is not the person. */
function authorShown(hit: SearchHit): string | null {
  if (hit.kind !== "entry" && hit.kind !== "task") return null;
  return hit.author.kind === "person" ? null : authorName(hit.author);
}

/** A letter of a script written right to left: Hebrew, Arabic, Syriac, Thaana, N'Ko and the like. */
const RIGHT_TO_LEFT = /[֐-ࣿיִ-﷿ﹰ-﻿\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * The direction of words the person typed, as their first letter sets it: "auto" when they hold
 * none, so what is shown with them finds its own.
 */
function directionOf(words: string): "ltr" | "rtl" | "auto" {
  const first = /\p{L}/u.exec(words)?.[0];
  if (first === undefined) return "auto";
  return RIGHT_TO_LEFT.test(first) ? "rtl" : "ltr";
}

/**
 * An excerpt as typed, with what matched marked: never rendered as Markdown (section 8.4). It
 * takes the direction of the record it is cut from, `directionFrom` being the start of its words or
 * its title or name, since one cut at a name in Arabic inside an English Entry still reads left to
 * right.
 */
function ExcerptShown(props: { excerpt: Excerpt; directionFrom: string }) {
  const parts = () => {
    const { text, matches } = props.excerpt;
    const cut: { text: string; matched: boolean }[] = [];
    let from = 0;
    for (const { start, end } of matches) {
      if (start > from) cut.push({ text: text.slice(from, start), matched: false });
      cut.push({ text: text.slice(start, end), matched: true });
      from = end;
    }
    if (from < text.length) cut.push({ text: text.slice(from), matched: false });
    return cut;
  };
  return (
    // Typed by the person, it takes its record's direction, as an Arabic sentence ends at its left:
    // made anew as its words change, since a browser keeps the direction "auto" first found.
    <For each={[props.excerpt.text]}>
      {() => (
        <span
          class="search-excerpt"
          data-testid="search-excerpt"
          dir={directionOf(props.directionFrom)}
        >
          {/* Each part follows its place as the excerpt changes, from first words to marked words. */}
          <Index each={parts()}>
            {(part) => (
              <Show when={part().matched} fallback={part().text}>
                <mark>{part().text}</mark>
              </Show>
            )}
          </Index>
        </span>
      )}
    </For>
  );
}
