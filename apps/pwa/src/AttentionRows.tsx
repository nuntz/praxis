import { type AheadDate, dayIn, type Project, type Task } from "@praxis/domain";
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
import { asAnswered } from "./answers.ts";
import { todayIn } from "./days.tsx";
import { openKey } from "./open-key.ts";
import { taskRowKey } from "./row-keys.ts";
import { shortDay } from "./short-day.ts";
import {
  createFinishing,
  dueOn,
  type FinishRefused,
  type Mark,
  type MarkNamed,
  Marks,
  type MarkTone,
  type OnFinished,
  projectMarks,
  TaskMarks,
  TitleShown,
} from "./TaskItem.tsx";

/**
 * A row of Attention (section 8.3): one line for its title, two when it is long, the one mark that
 * matters most at its end, and the rest as small signs. The part of the row that opens the record's
 * page is named with the mark it shows, and described by every other mark, for a screen reader.
 * There, everything it has can be changed, except in the weeks ahead, which draws its Tasks with
 * these rows and opens none of their pages.
 */

/** Why and when a Task came up, as its row says it: "Wait ended" and "24 Nov", or "today". */
export type CameUpSaid = [why: string, when: string];

/** Why and when a Task came up in one mark, as its row's description and its page say it. */
export function cameUpWords(said: CameUpSaid): string {
  return said.join(" ");
}

/**
 * The mark a row leads with, in one part or two, a second line breaking only between them, the
 * mark it says, so the signs and the description leave that one out, and how it gives way to the
 * title (roomFor): never, as Overdue, due today, a count and a one-word state, or "whole", shown
 * whole or not at all, as a mark with a day. A Delegated mark's parts are its Person's name and its
 * day, and it gives way by its name alone, cut after a whole word.
 */
type Lead = {
  parts: [string] | [string, string];
  tone?: MarkTone | undefined;
  says?: MarkNamed | "waiting" | "delegated" | "count" | "project";
  gives?: "whole";
};

/**
 * The mark a Task's row leads with: in the weeks ahead, which of its dates puts it on its day,
 * "Due" or "Deferred until", with no day, since the day's heading gives it, never cut nor left out;
 * elsewhere Overdue, then due today, then why the place shows it, who it is Delegated to, the day
 * it is Deferred until, and its Due Date. Overdue and due today are never left out, since they are
 * what Attention is for.
 */
function taskLead(
  task: Task,
  timeZone: string,
  place: CameUpSaid | undefined,
  listedOn: AheadDate | undefined,
): Lead | null {
  const state = task.state;
  if (state.is !== "open") {
    return state.is === "finished"
      ? { parts: ["Finished"] }
      : { parts: ["Dropped"], says: "dropped" };
  }
  if (listedOn === "due_date") return { parts: ["Due"] };
  if (listedOn === "defer_date") return { parts: ["Deferred", "until"] };
  const due =
    task.due_date === null ? null : dueOn(task.due_date, state.overdue !== null, timeZone);
  if (due?.tone !== undefined) return { ...dueLead(due), says: "due" };
  if (place !== undefined) return { parts: place, says: "came-up", gives: "whole" };
  const day = (of: string) => shortDay(of, todayIn(timeZone));
  // The Person and the day it was Delegated, as the Delegated section lists it (section 8.3).
  if (state.delegated) {
    const since = day(dayIn(Date.parse(state.delegated.since), timeZone));
    return { parts: [state.delegated.to.name, since], says: "delegated" };
  }
  if (state.deferred) {
    return {
      parts: ["Deferred until", day(state.deferred.until)],
      says: "deferred",
      gives: "whole",
    };
  }
  if (state.waiting) return { parts: ["Waiting"], says: "waiting" };
  if (due !== null) return { ...dueLead(due), says: "due", gives: "whole" };
  return null;
}

/** A Due Date as a row's mark: "3 Dec, Overdue", "Due today", or "Due 3 Dec". */
function dueLead({ tone, day }: ReturnType<typeof dueOn>): Lead {
  if (tone === "overdue") return { parts: [`${day},`, "Overdue"], tone };
  return { parts: ["Due", day], tone };
}

/**
 * What a mark shows, part by part: a Delegated mark's Person's name as far as its first `kept`
 * words, with an ellipsis where it is cut, and a comma before its day; with none kept, its day
 * alone, beside the sign that says it is Delegated (LeadMark).
 */
function shownParts(lead: Lead, kept: number | undefined): string[] {
  if (lead.says !== "delegated" || lead.parts.length < 2) return lead.parts;
  const [name, day] = lead.parts as [string, string];
  if (kept === 0) return [day];
  const words = name.split(" ");
  const cut = kept !== undefined && kept < words.length;
  return [`${cut ? `${words.slice(0, kept).join(" ")}…` : name},`, day];
}

/**
 * What the part of a row that opens its page is named, "Open “<title>”": apart from its round
 * control, which keeps the title, so Voice Control and a list of controls tell the two apart. The
 * mark it leads with follows as shown, a Person's name cut as it is, since every word it shows is
 * in its name (WCAG 2.5.3); its description says the rest of its marks, so that one is heard once.
 */
function openName(title: string, lead: Lead | null, kept: number | undefined): string {
  return lead === null ? `Open “${title}”` : `Open “${title}”, ${shownParts(lead, kept).join(" ")}`;
}

/** The mark a row's name says whole, which its description leaves out. */
function namedMark(lead: Lead | null): MarkNamed | undefined {
  const says = lead?.says;
  return says === "due" || says === "came-up" || says === "deferred" || says === "dropped"
    ? says
    : undefined;
}

/**
 * A Task in Attention, finished from its round control and opened by the rest of its row. With the
 * focus on either, `x` does what its round control does, and Enter on its round control opens its
 * page, as the rest of the row does, where it has one (section 8.3).
 */
export function TaskRow(props: {
  task: Task;
  timeZone: string;
  /** Why the place shows it, said first after Overdue and due today: "Wait ended" "24 Nov". */
  place?: CameUpSaid | undefined;
  /** In the weeks ahead, the date it is listed on, which its row and its description lead with. */
  listedOn?: AheadDate | undefined;
  /**
   * Its key on the page (openKey), so the focus can come back to it: on the part that opens its
   * page, or on its round control in a row with none.
   */
  openKey: string;
  /** Opens its page. A row with none, as the weeks ahead draws a Task, has no chevron either. */
  onOpen?: (() => void) | undefined;
  /** Its finish or Reopen is answered, for a page: Attention's lists read again on any answer. */
  onTask?: ((task: Task) => void) | undefined;
  /**
   * In Attention's lists, how many answers the list as read can hold (`answersIn`): its Task
   * answered since, its round control shows it as answered until the list is read again.
   */
  answersIn?: number | undefined;
  onFinished?: OnFinished;
  /** A change from its round control refused, with how to send it again. */
  onProblem: (refused: FinishRefused) => void;
  /** A change sent from its round control: what it gives is called once it is in, or kept Unsent. */
  onSending?: (() => (() => void) | undefined) | undefined;
}) {
  const marks = createUniqueId();
  const answered = () =>
    props.answersIn === undefined ? props.task : asAnswered(props.task, props.answersIn);
  const finishing = createFinishing({
    task: answered,
    onTask: (task) => props.onTask?.(task),
    onFinished: props.onFinished,
    onProblem: props.onProblem,
    onSending: props.onSending,
    // Its next Occurrence is made, so a Reopen would leave two open, as the said line has it.
    leaving: () =>
      props.task.recurrence !== null &&
      answered() !== props.task &&
      answered().state.is === "finished",
  });
  const lead = () => taskLead(props.task, props.timeZone, props.place, props.listedOn);
  const open = () => (props.task.state.is === "open" ? props.task.state : null);
  const record = () => openKey({ kind: "task", id: props.task.id });
  // How many words of a Delegated mark's Person's name it shows, all of them when undefined.
  const [kept, keep] = createSignal<number>();
  let body!: HTMLElement;
  let box!: HTMLInputElement;
  // The control `x` was pressed on, while the round control it presses changes, which `click()`
  // does before it returns: the finish was asked from there, so the focus is handed on from there
  // as from the round control itself.
  let keyedFrom: HTMLElement | null = null;
  // A listener of the row's own, heard before the rows' arrows (`arrow-list.ts`).
  const onKey = (event: KeyboardEvent) =>
    taskRowKey(event, {
      round: box,
      opener: props.onOpen ? body : undefined,
      // Neither while its answer is awaited, nor once it is Dropped.
      finish:
        box.disabled || finishing.sending()
          ? null
          : (from) => {
              keyedFrom = from;
              box.click();
              keyedFrom = null;
            },
      open: props.onOpen,
    });
  // What the row draws, read field by field: a read is reconciled into the same Task, so a title
  // or a Person's name changed elsewhere leaves `props.task` itself as it was.
  makesRoom(
    () => body,
    () => [
      props.task.title,
      lead(),
      Boolean(props.task.recurrence),
      open()?.waiting?.length,
      Boolean(open()?.delegated),
    ],
    keep,
  );
  const content = () => (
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
    <li class="task attention-row" classList={{ closed: finishing.closed() }} on:keydown={onKey}>
      <label class="attention-row-control">
        <input
          ref={box}
          type="checkbox"
          aria-label={props.task.title}
          aria-keyshortcuts="x"
          data-open-key={props.onOpen ? undefined : props.openKey}
          data-record={props.onOpen ? undefined : record()}
          aria-describedby={props.onOpen ? undefined : marks}
          {...finishing.control}
          onChange={(event) =>
            void finishing.toggle(event.currentTarget, keyedFrom ?? event.currentTarget)
          }
        />
      </label>
      <Show
        when={props.onOpen}
        fallback={
          // Its round control is named with the title and described by its marks, so a screen
          // reader is told them once.
          <span ref={body} class="attention-row-open" aria-hidden="true">
            {content()}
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
            data-record={record()}
            aria-haspopup="dialog"
            aria-label={openName(props.task.title, lead(), kept())}
            aria-describedby={marks}
            onClick={() => onOpen()()}
          >
            {content()}
            <ChevronRight size={16} aria-hidden="true" class="attention-row-chevron" />
          </button>
        )}
      </Show>
      <span id={marks} class="visually-hidden">
        <TaskMarks
          task={props.task}
          timeZone={props.timeZone}
          marks={props.place ? [cameUpWords(props.place)] : []}
          listedOn={props.listedOn}
          // A Person's name cut in the row is said whole here, the mark with it.
          named={props.onOpen ? namedMark(lead()) : undefined}
        />
      </span>
    </li>
  );
}

/**
 * An Occurrence of a Recurrence still to come, in the weeks ahead, as a Task's row there is drawn:
 * it does not exist yet, so there is nothing to finish, open or link to, and it says so.
 */
export function OccurrenceRow(props: { title: string; marks: Mark[] }) {
  let body!: HTMLElement;
  makesRoom(
    () => body,
    () => [props.title, props.marks],
  );
  return (
    <li class="task attention-row future-occurrence">
      <span class="attention-row-control" />
      {/* What is drawn, its title and one mark, is heard from the line under it whole. */}
      <span ref={body} class="attention-row-open" aria-hidden="true">
        <TitleShown title={props.title} />{" "}
        <LeadMark lead={{ parts: ["Not made yet"] }} kept={undefined} />
      </span>
      {/* Its title, then every mark apart: "Water the plants, Not made yet, Due 14 Dec". */}
      <span class="visually-hidden">
        {props.title}, <Marks marks={[{ words: "Not made yet" }, ...props.marks]} />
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
  /** It has no open Task, as `view_attention` flags it among the Projects. */
  noOpenTask?: boolean;
  openKey: string;
  onOpen: () => void;
}) {
  const marks = createUniqueId();
  const overdue = () => props.project.state.is === "open" && props.project.state.overdue !== null;
  const lead = (): Lead => {
    const due = props.project.due_date;
    const on = due === null ? null : dueOn(due, overdue(), props.timeZone);
    if (on?.tone !== undefined) return { ...dueLead(on), says: "due" };
    if (props.dueListed) return { parts: ["Project"], says: "project" };
    if (props.noOpenTask) return { parts: ["Needs a", "next Task"], tone: "flag" };
    return { parts: [`${props.actionable ?? 0} actionable`], says: "count" };
  };
  // Every mark but the one its name says, apart: "Project, Due 3 Dec". While it is flagged for
  // having no open Task its count is left out, since the flag says none is actionable; listed for
  // its Due Date, where its mark is that date or "Project", the flag is said here alone.
  const described = () => {
    const says = lead().says;
    return projectMarks(props.project, props.timeZone, {
      kind: says !== "project",
      actionable: says === "count" ? undefined : props.actionable,
      due: says !== "due",
      noOpenTask: props.noOpenTask,
    });
  };
  let button!: HTMLButtonElement;
  makesRoom(
    () => button,
    // Read field by field, as a Task's row does: a read keeps the same Project.
    () => [props.project.name, lead()],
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
        data-record={openKey({ kind: "project", id: props.project.id })}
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
        <Marks marks={described()} />
      </span>
    </li>
  );
}

/**
 * A row's mark, each part kept to one line, so a second line breaks only between them. A Delegated
 * mark whose Person's name has no room at all shows its day beside the sign for Delegated.
 */
function LeadMark(props: { lead: Lead | null; kept: number | undefined }): JSX.Element {
  return (
    <Show when={props.lead}>
      {(lead) => {
        const delegated = () => lead().says === "delegated";
        return (
          <span
            class="attention-row-lead"
            classList={{
              overdue: lead().tone === "overdue",
              "due-today": lead().tone === "today",
              flag: lead().tone === "flag",
            }}
            data-gives={lead().gives}
            data-person={delegated() ? lead().parts[0] : undefined}
            aria-hidden="true"
          >
            <Show when={delegated() && props.kept === 0}>
              <UserRound size={14} class="attention-row-sign" />{" "}
            </Show>
            <Index each={shownParts(lead(), props.kept)}>
              {(part, index) => (
                <>
                  {index > 0 ? " " : null}
                  <span
                    classList={{
                      "attention-row-part": true,
                      "attention-row-name": index === 0 && delegated() && props.kept !== 0,
                    }}
                  >
                    {part()}
                  </span>
                </>
              )}
            </Index>
          </span>
        );
      }}
    </Show>
  );
}

/**
 * Makes room in a row for its title (roomFor) once it is shown, again each time its width
 * changes, each time the size or the font of its text does (`followText`), and each time what it
 * shows does. A change of its height alone, as its title takes a line more or less, is not looked
 * at again. The row is no size container: iOS Safari locks up for good when a row's marks are laid
 * out again and again inside one. `body` is what holds its title and marks, the part of the row that opens its page or, in a row with none, the same line;
 * `keep` sets how many words of a Delegated mark's Person's name the row shows.
 */
function makesRoom(
  body: () => HTMLElement,
  shows: () => unknown,
  keep?: (words: number | undefined) => void,
) {
  onMount(() => {
    const row = body();
    if (keep) keepers.set(row, keep);
    widths.observe(row);
    onCleanup(() => {
      widths.unobserve(row);
      seenWidth.delete(row);
    });
  });
  createEffect(on(shows, () => askRoom(body()), { defer: true }));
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

/**
 * Makes room again in every row once their text is drawn at another size or in another font, as
 * the person changes the browser's text size or a font comes late: a row's width stays as it was
 * then, so nothing else says it. Given a hidden measure in a title's type and a mark's, from its `ref`, whose
 * width is its text's; hidden with its column it measures nothing, and shown again at the width it
 * had it asks for nothing, as the rows ask for themselves.
 */
export function followText(measure: HTMLElement) {
  let had = 0;
  const text = new ResizeObserver(() => {
    const width = measure.getBoundingClientRect().width;
    if (width === 0 || width === had) return;
    if (had > 0) for (const row of seenWidth.keys()) askRoom(row as HTMLElement);
    had = width;
  });
  onMount(() => text.observe(measure));
  onCleanup(() => text.disconnect());
}

/** The rows to make room in, together, once what is changing now has changed. */
const asked = new Set<HTMLElement>();

function askRoom(body: HTMLElement) {
  if (asked.size === 0) queueMicrotask(makeRoom);
  asked.add(body);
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
 * A row leaves its title room (section 8.3). The title keeps its floor, about 7em (styles.css), and
 * where the marks would take it below that, the signs give way first, since the row's description
 * and its page still say them. Any mark but Overdue and due today takes at most 40% of the part of the row
 * that opens it, and leaves the title whole in its two lines where it can: past that it takes a
 * second line. A Delegated mark, its day then under its Person's name, keeps the day and cuts the
 * name after a whole word, down to the first, as little as keeps the name within that 40% and the
 * title whole; where its first word is more than that, it takes what the title's floor leaves, and
 * where not even that fits, its day stands alone with the sign for Delegated. A mark shown whole or
 * not at all is left out if its second line is not enough. Overdue, due today, a count and a
 * one-word state are never cut nor left out: where even their second line runs past the row, as at
 * a large text size on a narrow phone, the mark goes under the title, at the row's end, and so does
 * a Delegated mark's day standing alone.
 *
 * Each step yields what it changes, written with every other row's (makeRoom), and looks at the
 * row as laid out after; a row with room as it is is only looked at.
 */
function* roomFor(body: HTMLElement): Generator<() => void, void, void> {
  const title = body.querySelector<HTMLElement>(".task-title");
  const signs = body.querySelector<HTMLElement>(".attention-row-signs");
  const lead = body.querySelector<HTMLElement>(".attention-row-lead");
  // What ends the row: its chevron, or in a row that opens no page its mark, else its signs. One
  // left out ends nowhere, and the signs are left out before the mark.
  const rowEnd = body.querySelector(".attention-row-chevron") ?? lead ?? signs;
  if (!title || !rowEnd || !body.isConnected) return;
  const words = lead?.dataset.person?.split(" ");
  const keep = keepers.get(body);

  yield () => {
    if (body.classList.contains("under")) body.classList.remove("under");
    if (signs) setShown(signs, true);
    if (lead) {
      setShown(lead, true);
      if (lead.classList.contains("wraps")) lead.classList.remove("wraps");
    }
    keep?.(undefined);
  };
  // Its Person's name whole once more, as the last time room was made may have left it out.
  const name = words && keep ? lead?.querySelector<HTMLElement>(".attention-row-name") : null;
  // What the 40% holds: a Delegated mark's name, or any other mark but Overdue and due today.
  const held = name ?? (lead && !lead.matches(".overdue, .due-today") ? lead : null);
  const box = body.getBoundingClientRect();
  // A row not shown, as Attention behind another tab, is made room in once it is.
  if (box.width === 0) return;
  const style = getComputedStyle(body);
  const end = box.right - Number.parseFloat(style.paddingRight);
  const content = end - box.left - Number.parseFloat(style.paddingLeft);
  // Nothing runs past the row's end: the title has its floor and each mark its width. Under the
  // title, a mark too wide for its line would push what ends the row to a line of its own.
  const fits = () => {
    const ends = rowEnd.getBoundingClientRect();
    if (ends.right > end + 0.5) return false;
    const markShown = lead?.hidden === false;
    const markEndsRow = rowEnd === lead;
    return !markShown || markEndsRow || ends.top < lead.getBoundingClientRect().bottom;
  };
  const titleWhole = () => title.scrollHeight <= title.clientHeight + 1;
  const within = () => !held || held.getBoundingClientRect().width <= content * 0.4 + 0.5;
  const roomy = () => fits() && (!held || (within() && titleWhole()));
  if (roomy()) return;

  if (signs && signs.childElementCount > 0 && !fits()) yield () => setShown(signs, false);
  if (!lead) return;
  if (name && words && keep) {
    // Its day under its name, before its name is cut.
    if (!(fits() && titleWhole())) yield () => lead.classList.add("wraps");
    for (let count = words.length - 1; count >= 1; count--) {
      if (roomy()) return;
      yield () => keep(count);
    }
    if (!fits()) yield () => keep(0);
    yield* underTitle(body, lead, fits);
    return;
  }
  if (roomy()) return;
  yield () => lead.classList.add("wraps");
  if (lead.dataset.gives === "whole" && !(fits() && within())) yield () => setShown(lead, false);
  else yield* underTitle(body, lead, fits);
}

/**
 * A mark never left out that still runs past its row goes under the title, at the row's end, on
 * one line if that is enough, else on two.
 */
function* underTitle(
  body: HTMLElement,
  lead: HTMLElement,
  fits: () => boolean,
): Generator<() => void, void, void> {
  if (fits()) return;
  yield () => {
    lead.classList.remove("wraps");
    body.classList.add("under");
  };
  if (!fits()) yield () => lead.classList.add("wraps");
}

/** Shows a part of a row or leaves it out, written only when that changes. */
function setShown(part: HTMLElement, shown: boolean) {
  if (part.hidden === shown) part.hidden = !shown;
}
