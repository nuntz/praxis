import { type Day, dayIn, type Project, type Task } from "@praxis/domain";
import ChevronRight from "lucide-solid/icons/chevron-right";
import Folder from "lucide-solid/icons/folder";
import Hourglass from "lucide-solid/icons/hourglass";
import Repeat from "lucide-solid/icons/repeat";
import UserRound from "lucide-solid/icons/user-round";
import {
  createEffect,
  createSignal,
  createUniqueId,
  Index,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { todayIn } from "./days.tsx";
import { shortDay } from "./short-day.ts";
import {
  createFinishing,
  DueMark,
  Marks,
  type OnFinished,
  TaskMarks,
  TitleShown,
} from "./TaskItem.tsx";

/**
 * A row of Attention (section 8.3): one line for its title, two when it is long, the one mark that
 * matters most at its end, and the rest as small signs. Every mark is in its description, for a
 * screen reader. The row opens the record's page, where everything it has can be changed, except
 * in the weeks ahead, which draws its Tasks with these rows and opens none of their pages.
 */

/** Why and when a Task came up, as its row says it: "Wait ended" and "24 Nov", or "today". */
export type CameUpSaid = [why: string, when: string];

/**
 * The mark a row leads with, in one part or two, a second line breaking only between them, which
 * state it says, so the signs leave that one out, and how it gives way to the title (roomFor):
 * never, as Overdue, due today, a count and a one-word state, or "whole", shown whole or not at
 * all, as a mark with a day. A Delegated mark's parts are its Person's name and its day, and it
 * gives way by its name alone, cut after a whole word.
 */
type Lead = {
  parts: [string] | [string, string];
  tone?: "overdue" | "today" | "flag";
  says?: "waiting" | "delegated";
  gives?: "whole";
};

/**
 * The mark a Task's row leads with: Overdue, then due today, then why the place shows it, who it
 * is Delegated to, the day it is Deferred until, and its Due Date. Overdue and due today are never
 * left out, since they are what Attention is for.
 */
function taskLead(task: Task, timeZone: string, place: CameUpSaid | undefined): Lead | null {
  const today = todayIn(timeZone);
  const day = (of: Day) => shortDay(of, today);
  const state = task.state;
  if (state.is !== "open") return { parts: [state.is === "finished" ? "Finished" : "Dropped"] };
  const due = task.due_date;
  if (due !== null && state.overdue !== null) {
    return { parts: [`${day(due)},`, "Overdue"], tone: "overdue" };
  }
  if (due === today) return { parts: ["Due", "today"], tone: "today" };
  if (place !== undefined) return { parts: place, gives: "whole" };
  // The Person and the day it was Delegated, as the Delegated section lists it (section 8.3).
  if (state.delegated) {
    const since = day(dayIn(Date.parse(state.delegated.since), timeZone));
    return { parts: [state.delegated.to.name, since], says: "delegated" };
  }
  if (state.deferred) {
    return { parts: ["Deferred until", day(state.deferred.until)], gives: "whole" };
  }
  if (state.waiting) return { parts: ["Waiting"], says: "waiting" };
  if (due !== null) return { parts: ["Due", day(due)], gives: "whole" };
  return null;
}

/**
 * What a mark shows, part by part: a Delegated mark's Person's name as far as its first `kept`
 * words, with an ellipsis where it is cut, and a comma before its day.
 */
function shownParts(lead: Lead, kept: number | undefined): string[] {
  if (lead.says !== "delegated" || lead.parts.length < 2) return lead.parts;
  const [name, day] = lead.parts as [string, string];
  const words = name.split(" ");
  const cut = kept !== undefined && kept < words.length;
  return [`${cut ? `${words.slice(0, kept).join(" ")}…` : name},`, day];
}

/**
 * What the part of a row that opens its page is named, "Open “<title>”": apart from its round
 * control, which keeps the title, so Voice Control and a list of controls tell the two apart. The
 * mark it leads with follows as shown, a Person's name cut as it is, since every word it shows is
 * in its name (WCAG 2.5.3); its marks, the name whole, are its description still.
 */
function openName(title: string, lead: Lead | null, kept: number | undefined): string {
  return lead === null ? `Open “${title}”` : `Open “${title}”, ${shownParts(lead, kept).join(" ")}`;
}

/** A Task in Attention, finished from its round control and opened by the rest of its row. */
export function TaskRow(props: {
  task: Task;
  timeZone: string;
  /** Why the place shows it, said first after Overdue and due today: "Wait ended" "24 Nov". */
  place?: CameUpSaid | undefined;
  /**
   * Its id on the page, so the focus can come back to it: on the part that opens its page, or on
   * its round control in a row with none.
   */
  openKey: string;
  /** Opens its page. A row with none, as the weeks ahead draws a Task, has no chevron either. */
  onOpen?: (() => void) | undefined;
  onTask: (task: Task) => void;
  onFinished?: OnFinished;
  onProblem: (message: string) => void;
}) {
  const marks = createUniqueId();
  const finishing = createFinishing({
    task: () => props.task,
    onTask: props.onTask,
    onFinished: props.onFinished,
    onProblem: props.onProblem,
  });
  const lead = () => taskLead(props.task, props.timeZone, props.place);
  const open = () => (props.task.state.is === "open" ? props.task.state : null);
  // How many words of a Delegated mark's Person's name it shows, all of them when undefined.
  const [kept, keep] = createSignal<number>();
  let body!: HTMLElement;
  makesRoom(
    () => body,
    () => [props.task, props.place],
    keep,
  );
  const shown = () => (
    <>
      <TitleShown title={props.task.title} />
      <span class="attention-row-signs" aria-hidden="true">
        <Show when={props.task.recurrence}>
          <Repeat size={14} />
        </Show>
        <Show when={open()?.waiting && lead()?.says !== "waiting"}>
          <Hourglass size={14} />
        </Show>
        <Show when={open()?.delegated && lead()?.says !== "delegated"}>
          <UserRound size={14} />
        </Show>
      </span>
      {/* A space the flex row draws nothing of, so the row's words read apart: "Fix it Due today". */}{" "}
      <LeadMark lead={lead()} kept={kept()} />
    </>
  );

  return (
    <li class="task attention-row" classList={{ closed: finishing.closed() }}>
      <label class="attention-row-control">
        <input
          type="checkbox"
          aria-label={props.task.title}
          data-open-key={props.onOpen ? undefined : props.openKey}
          aria-describedby={props.onOpen ? undefined : marks}
          checked={finishing.shownFinished()}
          disabled={finishing.sending() || finishing.dropped()}
          onChange={(event) => void finishing.toggle(event.currentTarget)}
        />
      </label>
      <Show
        when={props.onOpen}
        fallback={
          // Its round control is named with the title and described by its marks, so a screen
          // reader is told them once.
          <span ref={body} class="attention-row-open" aria-hidden="true">
            {shown()}
          </span>
        }
      >
        {(onOpen) => (
          <button
            ref={(button) => {
              body = button;
            }}
            type="button"
            class="attention-row-open"
            data-open-key={props.openKey}
            aria-haspopup="dialog"
            aria-label={openName(props.task.title, lead(), kept())}
            aria-describedby={marks}
            onClick={() => onOpen()()}
          >
            {shown()}
            <ChevronRight size={16} aria-hidden="true" class="attention-row-chevron" />
          </button>
        )}
      </Show>
      <span id={marks} class="visually-hidden">
        <TaskMarks
          task={props.task}
          timeZone={props.timeZone}
          marks={props.place ? [props.place.join(" ")] : []}
        />
      </span>
    </li>
  );
}

/**
 * An Occurrence of a Recurrence still to come, in the weeks ahead, as a Task's row there is drawn:
 * it does not exist yet, so there is nothing to finish, open or link to, and it says so.
 */
export function OccurrenceRow(props: { title: string; marks: string[] }) {
  let body!: HTMLElement;
  makesRoom(
    () => body,
    () => [props.title, props.marks],
  );
  return (
    <li class="task attention-row future-occurrence">
      <span class="attention-row-control" />
      <span ref={body} class="attention-row-open">
        <TitleShown title={props.title} />{" "}
        <LeadMark lead={{ parts: ["Not made yet"] }} kept={undefined} />
      </span>
      <span class="visually-hidden">
        <Marks marks={["Not made yet", ...props.marks].map((words) => ({ words }))} />
      </span>
    </li>
  );
}

/** A Project in Attention, opened by its row to show its Tasks and what can be done with it. */
export function ProjectRow(props: {
  project: Project;
  timeZone: string;
  /** Said when it is listed for its Due Date rather than among the Projects. */
  dueListed?: boolean;
  actionable?: number;
  noOpenTask?: boolean;
  openKey: string;
  onOpen: () => void;
}) {
  const marks = createUniqueId();
  const today = () => todayIn(props.timeZone);
  const overdue = () => props.project.state.is === "open" && props.project.state.overdue !== null;
  const lead = (): Lead => {
    const due = props.project.due_date;
    if (due !== null && overdue()) {
      return { parts: [`${shortDay(due, today())},`, "Overdue"], tone: "overdue" };
    }
    if (due === today()) return { parts: ["Due", "today"], tone: "today" };
    if (props.noOpenTask) return { parts: ["Needs a", "next Task"], tone: "flag" };
    if (props.dueListed) return { parts: ["Project"] };
    return { parts: [`${props.actionable ?? 0} actionable`] };
  };
  let button!: HTMLButtonElement;
  makesRoom(
    () => button,
    () => [props.project, props.actionable, props.noOpenTask, props.dueListed],
  );
  return (
    <li class="task attention-row attention-project-row">
      <span class="attention-row-control">
        <Folder size={18} aria-hidden="true" />
      </span>
      <button
        ref={button}
        type="button"
        class="attention-row-open"
        data-open-key={props.openKey}
        aria-haspopup="dialog"
        aria-label={openName(props.project.name, lead(), undefined)}
        aria-describedby={marks}
        onClick={() => props.onOpen()}
      >
        <TitleShown title={props.project.name} />
        {/* As a Task's row has it. */} <LeadMark lead={lead()} kept={undefined} />
        <ChevronRight size={16} aria-hidden="true" class="attention-row-chevron" />
      </button>
      <span id={marks} class="visually-hidden">
        Project
        <Show when={props.actionable !== undefined}>, {props.actionable} actionable</Show>
        <Show when={props.project.due_date}>
          {(due) => (
            <>
              , <DueMark due={due()} overdue={overdue()} timeZone={props.timeZone} />
            </>
          )}
        </Show>
        <Show when={props.noOpenTask}>, Needs a next Task or finishing</Show>
      </span>
    </li>
  );
}

/** A row's mark, each part kept to one line, so a second line breaks only between them. */
function LeadMark(props: { lead: Lead | null; kept: number | undefined }): JSX.Element {
  return (
    <Show when={props.lead}>
      {(lead) => (
        <span
          class="attention-row-lead"
          classList={{
            overdue: lead().tone === "overdue",
            "due-today": lead().tone === "today",
            flag: lead().tone === "flag",
          }}
          data-gives={lead().gives}
          data-person={lead().says === "delegated" ? lead().parts[0] : undefined}
          aria-hidden="true"
        >
          <Index each={shownParts(lead(), props.kept)}>
            {(part, index) => (
              <>
                {index > 0 ? " " : null}
                <span
                  classList={{
                    "attention-row-part": true,
                    "attention-row-name": index === 0 && lead().says === "delegated",
                  }}
                >
                  {part()}
                </span>
              </>
            )}
          </Index>
        </span>
      )}
    </Show>
  );
}

/**
 * Makes room in a row for its title (roomFor) once it is shown, again each time its width
 * changes, and each time what it shows does. A change of its height alone, as its title takes a
 * line more or less, is not looked at again. The row is no size container: iOS Safari locks up for
 * good when a row's marks are laid out again and again inside one (#187). `keep` sets how many
 * words of a Delegated mark's Person's name the row shows.
 */
function makesRoom(
  button: () => HTMLElement,
  shows: () => unknown,
  keep?: (words: number | undefined) => void,
) {
  onMount(() => {
    const row = button();
    if (keep) keepers.set(row, keep);
    widths.observe(row);
    onCleanup(() => {
      widths.unobserve(row);
      seenWidth.delete(row);
    });
  });
  createEffect(on(shows, () => askRoom(button()), { defer: true }));
}

/** The width each row had when room was last made in it. */
const seenWidth = new Map<Element, number>();

/** How each Task's row sets the words of a Delegated mark's Person's name it shows. */
const keepers = new WeakMap<Element, (words: number | undefined) => void>();

/** One observer for every row, so the rows a resize changes are made room in together. */
const widths = new ResizeObserver((seen) => {
  for (const { target, contentRect } of seen) {
    if (seenWidth.get(target) === contentRect.width) continue;
    seenWidth.set(target, contentRect.width);
    askRoom(target as HTMLElement);
  }
});

/** The rows to make room in, together, once what is changing now has changed. */
const asked = new Set<HTMLElement>();

function askRoom(button: HTMLElement) {
  if (asked.size === 0) queueMicrotask(makeRoom);
  asked.add(button);
}

/**
 * Makes room in every row asked, in steps taken by all of them at once: each row's changes for a
 * step are written, then the browser lays the rows out once, and each looks at what it shows for
 * its next. With a thousand rows that is a few layouts, not a few for each row.
 */
function makeRoom() {
  let going = [...asked].map(roomFor);
  asked.clear();
  while (going.length > 0) {
    const writes: (() => void)[] = [];
    going = going.filter((steps) => {
      const step = steps.next();
      if (step.done) return false;
      writes.push(step.value);
      return true;
    });
    for (const write of writes) write();
  }
}

/**
 * A row leaves its title room (section 8.3). The title keeps about 7em (styles.css), and where the
 * marks would take it below that, the signs give way first, since the row's description and its
 * page still say them. Then its mark takes a second line. A Delegated mark, its day then under its
 * Person's name, keeps the day and cuts the name after a whole word, down to the first: as little
 * as keeps the name within 40% of the part of the row that opens it and the title whole in its two
 * lines, and where its first word is more than that, it takes what the title's 7em leaves. A mark
 * shown whole or not at all is left out if its second line is not enough. Overdue, due today, a
 * count and a one-word state are never cut nor left out.
 *
 * Each step yields what it changes, written with every other row's (makeRoom), and looks at the
 * row as laid out after; a row with room as it is is only looked at.
 */
function* roomFor(button: HTMLElement): Generator<() => void, void, void> {
  const title = button.querySelector<HTMLElement>(".task-title");
  const signs = button.querySelector<HTMLElement>(".attention-row-signs");
  const lead = button.querySelector<HTMLElement>(".attention-row-lead");
  // What ends the row: its chevron, or in a row that opens no page its mark, else its signs. One
  // left out ends nowhere, and the signs are left out before the mark.
  const chevron = button.querySelector(".attention-row-chevron") ?? lead ?? signs;
  if (!title || !chevron || !button.isConnected) return;
  const words = lead?.dataset.person?.split(" ");
  const keep = keepers.get(button);
  const name = words && keep ? lead?.querySelector<HTMLElement>(".attention-row-name") : null;

  yield () => {
    if (signs) shown(signs, true);
    if (lead) {
      shown(lead, true);
      if (lead.classList.contains("wraps")) lead.classList.remove("wraps");
    }
    keep?.(undefined);
  };
  const box = button.getBoundingClientRect();
  // A row not shown, as Attention behind another tab, is made room in once it is.
  if (box.width === 0) return;
  const style = getComputedStyle(button);
  const end = box.right - Number.parseFloat(style.paddingRight);
  const content = end - box.left - Number.parseFloat(style.paddingLeft);
  // Nothing runs past the row's end: the title has its 7em and each mark its width.
  const fits = () => chevron.getBoundingClientRect().right <= end + 0.5;
  const titleWhole = () => title.scrollHeight <= title.clientHeight + 1;
  const within = () => !name || name.getBoundingClientRect().width <= content * 0.4 + 0.5;
  if (fits() && (!name || (within() && titleWhole()))) return;

  if (signs && signs.childElementCount > 0 && !fits()) yield () => shown(signs, false);
  if (!lead) return;
  if (name && words && keep) {
    // Its day under its name, before its name is cut.
    if (!(fits() && titleWhole())) yield () => lead.classList.add("wraps");
    for (let count = words.length - 1; count >= 1; count--) {
      if (fits() && within() && titleWhole()) return;
      yield () => keep(count);
    }
    if (!fits()) yield () => shown(lead, false);
    return;
  }
  if (fits()) return;
  yield () => lead.classList.add("wraps");
  if (!fits() && lead.dataset.gives === "whole") yield () => shown(lead, false);
}

/** Shows a part of a row or leaves it out, written only when that changes. */
function shown(part: HTMLElement, shows: boolean) {
  if (part.hidden === shows) part.hidden = !shows;
}
