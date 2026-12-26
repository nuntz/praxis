import {
  type AheadDate,
  type Day,
  dayIn,
  nextOccurrence,
  type OpenState,
  type Project,
  type ProjectState,
  type Task,
  type TaskDates,
  waitedOnName,
} from "@praxis/domain";
import Calendar from "lucide-solid/icons/calendar";
import { type Accessor, createComputed, createSignal, Index, on, Show } from "solid-js";
import { todayIn } from "./days.tsx";
import { madeOrNot, type NotMade, refusedBy, unanswered } from "./late-words.ts";
import type { LineAction } from "./line-said.ts";
import { nextDaysWords } from "./recurrence-words.ts";
import { SettlingField } from "./SettlingField.tsx";
import { shortDay } from "./short-day.ts";
import { type CallTool, unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { beingSent, discardUnsent, finishTask, unsentFinishOf } from "./unsent.ts";

/** A Task's title or a Project's name as the person typed it. */
export function TitleShown(props: { title: string }) {
  return <span class="task-title">{props.title}</span>;
}

/**
 * A Task where it is shown, in the Journal on the Entry it hangs off or on that Entry's page,
 * finished or reopened from there by its round control (section 8.3). Each state that holds is its
 * own mark, Overdue is marked on the date, and nothing is ranked. The control alone finishes it,
 * its target its own, as a Task found in search has it, so a tap on the title never does: under its
 * Entry the title opens its page, and on the Entry's page it is only shown.
 */
export function TaskItem(props: {
  task: Task;
  /** The Context's time zone, in which the day it was Delegated is told. */
  timeZone: string;
  /** Its id on the page, where it is the place a link to the Task leads. */
  anchor?: string;
  /** Opens its page, from its title, which is otherwise only shown. */
  onOpen?: () => void;
  onTask: (task: Task) => void;
  onFinished?: OnFinished;
  onProblem: (message: string) => void;
}) {
  const [editingDates, setEditingDates] = createSignal(false);
  const finishing = createFinishing({
    task: () => props.task,
    onTask: props.onTask,
    onFinished: props.onFinished,
    onProblem: ({ why }) => props.onProblem(why.message),
  });

  return (
    <li
      class="task task-row"
      id={props.anchor}
      tabIndex={props.anchor === undefined ? undefined : -1}
      classList={{ closed: finishing.closed() }}
    >
      <span class="task-head">
        {/* The round control, named by the title, which is no part of its target. */}
        <label class="task-control">
          <input
            type="checkbox"
            aria-label={props.task.title}
            checked={finishing.checked()}
            disabled={finishing.sending() || finishing.dropped()}
            onChange={(event) => void finishing.toggle(event.currentTarget)}
          />
        </label>
        <Show when={props.onOpen} fallback={<TitleShown title={props.task.title} />}>
          {(onOpen) => (
            // Named as Attention's row that opens the same page, the title it shows in its name.
            <button
              type="button"
              class="task-open"
              aria-haspopup="dialog"
              aria-label={`Open “${props.task.title}”`}
              onClick={() => onOpen()()}
            >
              <TitleShown title={props.task.title} />
            </button>
          )}
        </Show>
      </span>
      {/* Its marks together, on the line under its title. */}
      <span class="task-marks">
        <TaskMarks task={props.task} timeZone={props.timeZone} />
      </span>
      {/* A well-known action, so its icon stands alone, named for the Task (section 8.11). */}
      <button
        type="button"
        class="task-dates-toggle"
        aria-label={`Dates for ${props.task.title}`}
        title={`Dates for ${props.task.title}`}
        aria-expanded={editingDates()}
        onClick={() => setEditingDates((shown) => !shown)}
      >
        <Calendar size={18} aria-hidden="true" />
      </button>
      <Show when={editingDates()}>
        <TaskDatesEditor task={props.task} onTask={props.onTask} onProblem={props.onProblem} />
      </Show>
    </li>
  );
}

/**
 * What finishing a Task where it is shown needs of it: its title, where it stands, and what its
 * Recurrence makes of the finish.
 */
type Finishable = Pick<Task, "id" | "title" | "state" | "recurrence">;

/**
 * A Task finished from its round control: as it was when finished, and as the server then said it
 * is, or null while its finish is Unsent on this Device, and whether this finish changed it, rather
 * than finding it finished already, elsewhere.
 */
export type Finish = {
  task: Omit<Finishable, "state">;
  finished: Task | null;
  changed: boolean;
};

/**
 * A Task was finished from its round control, or by `x` on another control of its row: the control
 * it was finished from is given.
 */
export type OnFinished = (finish: Finish, control: HTMLElement) => void;

/**
 * A round control's change refused, sent again, as Attention's line offers it: why it was refused
 * again, or null once it is made or kept Unsent, a finish handed on as the control's own is.
 */
export type SendAgain = LineAction;

/** A round control's change refused: which, why, and how to send it again from the control. */
export type FinishRefused = {
  task: Finish["task"];
  /** A finish, or else a Reopen. */
  finish: boolean;
  why: NotMade;
  /** For one made from the round control itself, as Attention's line offers it (section 8.3). */
  again?: SendAgain;
};

/**
 * Whether a finish has made its Task's next Occurrence, or found it made by one elsewhere: a Task
 * with a Recurrence whose finish has reached the server, so reopening the one finished would leave
 * two open (section 3.5).
 */
export function madeNextOccurrence(finish: Finish): finish is MadeNext {
  const { task, finished } = finish;
  return finished !== null && task.recurrence !== null;
}

/** A finish that made its Task's next Occurrence: reached the server, with a Recurrence. */
type MadeNext = Finish & {
  task: { recurrence: NonNullable<Task["recurrence"]> };
  finished: Task;
};

/**
 * What a finish from a round control says, in Attention and in search alike: Finished, and once it
 * has made the next Occurrence, that Occurrence's Due Date and the day it is Deferred until, worked
 * out as the Worker's close did: from the day it closed the Task, and from the dates it closed it
 * with, as its answer gives them, since they may have been changed elsewhere meanwhile. The rule is
 * the one the Task had here, as the close takes it off the one finished. Of a Task finished
 * elsewhere first no day is said: it answers with its dates as they stand now, which may not be
 * those it was closed with.
 */
export function finishedSaid(finish: Finish, timeZone: string): string {
  const text = `Finished “${finish.task.title}”.`;
  if (!madeNextOccurrence(finish)) return text;
  const { task, finished } = finish;
  const { due_date, defer_date } = finished;
  if (!finish.changed || due_date === null) return text;
  const today = todayIn(timeZone);
  const closedOn =
    finished.state.is === "finished" ? dayIn(Date.parse(finished.state.at), timeZone) : today;
  const next = nextOccurrence(task.recurrence, { due_date, defer_date }, closedOn);
  return `${text} Next due ${nextDaysWords(next, today).join(" ")}`;
}

/** What a Task reopened from a round control, or by Reopen, says. */
export function reopenedSaid(title: string): string {
  return `Reopened “${title}”.`;
}

/**
 * The finish or Reopen on its way for each Task, by the Task's id: true for a finish. Kept here and
 * not in the row it was pressed on: a read meanwhile can draw that row again, as a new object or in
 * another section, and every row showing the Task, old or new, is busy until the answer is in. A
 * Task has one out at a time, as every round control showing it, and its Try again, asks first.
 */
const [changesOut, setChangesOut] = createSignal<ReadonlyMap<string, boolean>>(new Map());

/** What a Reopen says while the Task's Unsent finish is being sent, which it cannot undo. */
export const FINISH_ON_ITS_WAY = "Its finish is on its way to Praxis: Reopen it once it is in.";

/** Whether a finish or Reopen of this Task, sent from a round control, is on its way. */
export function finishOut(id: string): boolean {
  return changesOut().has(id);
}

/** What another change to a record on its way says to a Try again, which sends nothing. */
export function anotherOnItsWay(kind: "Task" | "Project"): string {
  return `Another change to this ${kind} is on its way to Praxis: try again once it is in.`;
}

/** A Task's finish or Reopen is sent. Returns how to say its answer is in. */
function markOut(id: string, finish: boolean): () => void {
  setChangesOut((out) => new Map(out).set(id, finish));
  return () => setChangesOut((out) => new Map([...out].filter(([task]) => task !== id)));
}

/**
 * What the last answer to a finish or Reopen of each Task said of it, by the Task's id, and which
 * answer it was, counted from the first. Kept by Task as what is on its way is, so every round
 * control showing the Task goes from pressed to answered, until its own place is read again.
 */
let answersCounted = 0;
const [answers, setAnswers] = createSignal<ReadonlyMap<string, { finished: boolean; at: number }>>(
  new Map(),
);

/** A finish or Reopen of this Task is answered: the Task as the server then said it is. */
export function answeredAs(task: Task) {
  answersCounted += 1;
  const answer = { finished: task.state.is === "finished", at: answersCounted };
  setAnswers((before) => new Map(before).set(task.id, answer));
}

/**
 * A finish or a Reopen, as a round control sends either: the Task as the server then said it is,
 * with whether this changed it, or null once a finish is kept Unsent; or why it was not made.
 */
async function sendFinish(
  contextId: string,
  callTool: CallTool,
  task: Pick<Task, "id" | "title">,
  finish: boolean,
): Promise<{ made: { task: Task; changed: boolean } | null } | { notMade: NotMade }> {
  if (!finish) {
    const answer = await madeOrNot(callTool("reopen_task", { id: task.id }));
    if ("notMade" in answer) return answer;
    answeredAs(answer.made.record);
    return { made: { task: answer.made.record, changed: answer.made.changed } };
  }
  try {
    // With no network the finish is kept Unsent, and the Task shows it.
    const outcome = await finishTask(contextId, task);
    if (outcome.kind === "refused") return { notMade: refusedBy(outcome) };
    if (outcome.kind === "unsent") return { made: null };
    answeredAs(outcome.value);
    return { made: { task: outcome.value, changed: outcome.changed } };
  } catch (error) {
    return { notMade: unanswered(error) };
  }
}

/**
 * A round control's change refused, sent again with its control gone, as a late refusal's Try again
 * does (section 8.3): busy on every round control showing the Task meanwhile, as the control's own
 * is. A Task finished Unsent since is finished as was asked, and a Reopen undoes that finish, unless
 * it is being sent.
 */
export async function finishAgain(
  contextId: string,
  callTool: CallTool,
  task: Pick<Task, "id" | "title">,
  finish: boolean,
): ReturnType<typeof sendFinish> {
  const unsent = unsentFinishOf(task.id);
  if (unsent) {
    if (finish) return { made: null };
    if (beingSent() === unsent.id) {
      return { notMade: { kind: "not sent", message: FINISH_ON_ITS_WAY } };
    }
    discardUnsent(unsent.id);
    return { made: null };
  }
  const answered = markOut(task.id, finish);
  try {
    return await sendFinish(contextId, callTool, task, finish);
  } finally {
    answered();
  }
}

/**
 * Finishing and reopening a Task from where it is shown, by its round control, through the tools
 * Attention uses: with no network a finish is kept Unsent, and a finish still Unsent is undone on
 * the Device. What the server says of the Task after is given to `onTask`, and a finish made, sent
 * or Unsent, is what `setFinished` gives back, and what `toggle` gives `onFinished`.
 */
export function createFinishing(props: {
  task: () => Finishable;
  onTask: (task: Task) => void;
  onFinished?: OnFinished | undefined;
  /** A change refused, or that never reached Praxis: which and why, with how to send it again. */
  onProblem: (refused: FinishRefused) => void;
  /**
   * A change sent from the round control, before its answer: the person's next change, as
   * Attention's line counts it (section 8.3). What it gives is called once that change is in, or
   * kept Unsent.
   */
  onSending?: (() => (() => void) | undefined) | undefined;
  /**
   * Each read shown of the place it is in, for one that does not show an answer at once: from an
   * answer until the next read, the round control shows the Task as the answer said it is.
   */
  reads?: Accessor<unknown> | undefined;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  // How many answers were in as its place was last read. What the place holds of a Task answered
  // since is from before the change, so the answer says whether it is finished; else null.
  const [readAt, setReadAt] = createSignal(answersCounted);
  const { reads } = props;
  if (reads) createComputed(on(reads, () => setReadAt(answersCounted), { defer: true }));
  const answeredFinished = () => {
    const answer = reads && answers().get(props.task().id);
    return answer && answer.at > readAt() ? answer.finished : null;
  };
  // What a press asked for, on this row or another showing the Task, until its answer is in.
  const asked = () => changesOut().get(props.task().id);
  const sending = () => asked() !== undefined;
  const finished = () => answeredFinished() ?? props.task().state.is === "finished";
  // Finished on this Device and not yet sent; one the server refused is shown in Attention instead.
  const unsentFinish = () => unsentFinishOf(props.task().id);
  const shownFinished = () => finished() || unsentFinish() !== null;
  // As pressed while its answer is out: a read of the Task meanwhile, from before the change, would
  // take back what the person sees they did.
  const checked = () => asked() ?? shownFinished();

  /** What a refusal says goes to `refused`, as the round control's own does. */
  async function setFinished(
    finish: boolean,
    refused: (refused: FinishRefused) => void = props.onProblem,
  ): Promise<Finish | null> {
    // A finish still Unsent is undone on the Device, with no trace (section 8.8).
    const unsent = unsentFinish();
    if (unsent) {
      discardUnsent(unsent.id);
      return null;
    }
    // Read before the answer, since the Task may be a store's, which the live channel changes.
    const { id, title, recurrence } = props.task();
    const task = { id, title, recurrence };
    const answered = markOut(id, finish);
    try {
      const answer = await sendFinish(contextId, callTool, task, finish);
      if ("notMade" in answer) {
        refused({ task, finish, why: answer.notMade });
        return null;
      }
      const { made } = answer;
      if (made === null) return { task, finished: null, changed: false };
      // What a rule did besides, releasing a Task waiting on it or making the next Occurrence,
      // comes over the live channel.
      props.onTask(made.task);
      return finish ? { task, finished: made.task, changed: made.changed } : null;
    } finally {
      answered();
    }
  }

  /**
   * The round control changed: whatever the answer, it shows the Task as it now stands. `from` is
   * the control it was changed from, the round control itself unless a key on its row changed it.
   */
  async function toggle(box: HTMLInputElement, from: HTMLElement = box) {
    const finish = box.checked;
    const isIn = props.onSending?.();
    const refused = await change(finish, box, from);
    if (refused === null) return isIn?.();
    props.onProblem({ ...refused, again: (_, sent) => sendAgain(finish, box, from, sent) });
  }

  /**
   * The change sent: the round control shows the Task as it then stands, a finish handed on. Null
   * once it is made, or why it was refused.
   */
  async function change(
    finish: boolean,
    box: HTMLInputElement,
    from: HTMLElement,
  ): Promise<FinishRefused | null> {
    let refused: FinishRefused | null = null;
    const finished = await setFinished(finish, (why) => {
      refused = why;
    });
    // As the server last said it is, or finished Unsent on this Device.
    box.checked = shownFinished();
    if (finished) props.onFinished?.(finished, from);
    return refused;
  }

  /** The change refused sent again, as a Try again does: why it was refused again, or null. */
  async function sendAgain(
    finish: boolean,
    box: HTMLInputElement,
    from: HTMLElement,
    sent: () => void,
  ): Promise<NotMade | null> {
    // Pressed meanwhile on another row showing the Task, whose answer says how it stands.
    if (sending()) return { kind: "not sent", message: anotherOnItsWay("Task") };
    // Finished since from another row and kept Unsent, as was asked: sent on, it would be undone.
    if (finish && unsentFinish()) return null;
    sent();
    return (await change(finish, box, from))?.why ?? null;
  }

  const dropped = () => props.task().state.is === "dropped";

  /** A press on the round control while its finish or Reopen is on its way changes nothing. */
  function cancelPressWhileSending(event: MouseEvent) {
    if (sending()) event.preventDefault();
  }

  return {
    sending,
    /**
     * What a round control drawn as a checkbox is given, in Attention, the weeks ahead and the
     * pages over them: Finished as `checked` says, and busy, not disabled, while its finish
     * or Reopen is on its way, so it keeps the keyboard's focus, a screen reader hears it is busy
     * and a press sends nothing more (section 8.3). Disabled once Dropped. Spread on the control,
     * whose getters it then follows.
     */
    control: {
      get checked() {
        return checked();
      },
      get "aria-busy"() {
        return sending() ? ("true" as const) : undefined;
      },
      get disabled() {
        return dropped();
      },
      onClick: cancelPressWhileSending,
    },
    /** Finished, on the server or Unsent on this Device. */
    shownFinished,
    /** What the round control shows: `shownFinished`, or, its answer still out, as it was pressed. */
    checked,
    dropped,
    /** At an end, or finished Unsent: drawn muted. */
    closed: () => props.task().state.is !== "open" || unsentFinish() !== null,
    setFinished,
    toggle,
  };
}

/**
 * The tone a mark is drawn in, wherever it is shown: Overdue, due today, a Project needing a next
 * Task, or finished Unsent.
 */
export type MarkTone = "overdue" | "today" | "flag" | "unsent";

/** A mark in words, and the tone it is drawn in. */
export type Mark = { words: string; tone?: MarkTone };

/**
 * Which of a Task's marks a row's open button says in its name, so its description leaves it out
 * and it is heard once: its Due Date, why it came up, the day it is Deferred until, or Dropped.
 * Waiting and Delegated, which the row says without what or who, stay in the description whole.
 */
export type MarkNamed = "due" | "came-up" | "deferred" | "dropped";

/**
 * Where a Due Date stands, a Task's or a Project's, in the Context's time zone: Overdue, due today,
 * or neither, with its day as "3 Dec". Every mark of a Due Date, in a row or a description, is
 * worked out from it.
 */
export function dueOn(
  due: Day,
  overdue: boolean,
  timeZone: string,
): { tone?: "overdue" | "today"; day: string } {
  const today = todayIn(timeZone);
  if (overdue) return { tone: "overdue", day: shortDay(due, today) };
  if (due === today) return { tone: "today", day: "today" };
  return { day: shortDay(due, today) };
}

/**
 * Each state that holds for a Task as its own mark, wherever it is shown: finished Unsent, the marks
 * the place adds, Dropped, its Due Date with Overdue, Recurring, Waiting, Delegated and Deferred.
 */
export function TaskMarks(props: {
  task: Pick<Task, "id" | "state" | "due_date" | "recurrence">;
  /**
   * The Context's time zone, in which the day it was Delegated is told, with a year only for another
   * year than today's there, as Attention's rows say it.
   */
  timeZone: string;
  /** What the place showing it adds, such as why it is listed there: "Taken back today". */
  marks?: string[];
  /** The mark said in the name of what it describes, which it leaves out. */
  named?: MarkNamed | undefined;
  /**
   * In the weeks ahead, the date it is listed on, whose mark comes first, as its row leads with it,
   * the rest in their order (section 8.3).
   */
  listedOn?: AheadDate | undefined;
}) {
  const marks = (): Mark[] => {
    const task = props.task;
    const open = task.state.is === "open" ? task.state : null;
    const today = todayIn(props.timeZone);
    const day = (of: Day) => shortDay(of, today);
    const told = (mark: MarkNamed) => props.named !== mark;
    const due =
      task.due_date !== null && told("due")
        ? dueMark(task.due_date, open?.overdue != null, props.timeZone)
        : null;
    const deferred =
      open?.deferred && told("deferred")
        ? { words: `Deferred until ${day(open.deferred.until)}` }
        : null;
    const leading =
      props.listedOn === "due_date" ? due : props.listedOn === "defer_date" ? deferred : null;
    const shown: Mark[] = leading ? [leading] : [];
    // Each in its place, but the one that leads.
    const unlessLeading = (mark: Mark | null) => {
      if (mark && mark !== leading) shown.push(mark);
    };
    if (unsentFinishOf(task.id)) shown.push({ words: "Finished, Unsent", tone: "unsent" });
    if (told("came-up")) for (const words of props.marks ?? []) shown.push({ words });
    if (task.state.is === "dropped" && told("dropped")) shown.push({ words: "Dropped" });
    unlessLeading(due);
    if (task.recurrence) shown.push({ words: "Recurring" });
    if (open?.waiting) shown.push({ words: waitingWords(open.waiting) });
    if (open?.delegated) {
      const since = day(dayIn(Date.parse(open.delegated.since), props.timeZone));
      shown.push({ words: `Delegated to ${open.delegated.to.name} since ${since}` });
    }
    unlessLeading(deferred);
    return shown;
  };
  return <Marks marks={marks()} />;
}

/**
 * What a Task waits on, as its mark says it: the first thing waited on, then "and 2 more" for the
 * rest, a number even when it is 1, so a Task waiting on long-named Projects keeps a short mark. The
 * full list is on the Task's page.
 */
function waitingWords(waiting: NonNullable<OpenState["waiting"]>): string {
  const [first, ...rest] = waiting;
  const named = first ? waitedOnName(first.on) : "";
  return rest.length === 0 ? `Waiting on ${named}` : `Waiting on ${named} and ${rest.length} more`;
}

/**
 * Marks, each its own, told apart to a screen reader: each but the last is followed by ", " heard
 * and not drawn (`.told` in styles.css), so a description reads "Due 26 Nov, Overdue, Recurring"
 * with nothing trailing, where the marks are drawn apart by their gap.
 */
export function Marks(props: { marks: Mark[] }) {
  return (
    <Index each={props.marks}>
      {(mark, index) => (
        <span
          class="task-mark"
          classList={{
            overdue: mark().tone === "overdue",
            "due-today": mark().tone === "today",
            flag: mark().tone === "flag",
            "unsent-mark": mark().tone === "unsent",
            told: index < props.marks.length - 1,
          }}
        >
          {mark().words}
        </span>
      )}
    </Index>
  );
}

/**
 * A Due Date, a Task's or a Project's, with Overdue marked on it, and today's said as today, in
 * the Context's time zone. Both are bold, and only Overdue is in `warn` (section 8.11).
 */
export function dueMark(due: Day, overdue: boolean, timeZone: string): Mark {
  const { tone, day } = dueOn(due, overdue, timeZone);
  if (tone === "overdue") return { words: `Due ${day}, Overdue`, tone };
  if (tone === "today") return { words: "Due today", tone };
  return { words: `Due ${day}` };
}

/** What a Project's state is called in its marks. */
const PROJECT_STATE: Record<ProjectState["is"], string> = {
  open: "Open",
  finished: "Finished",
  dropped: "Dropped",
};

/**
 * A Project's marks, in the one order every place keeps: "Project", where its place says it this
 * way; its state, at an end, or open too where its place says that; its count of actionable Tasks;
 * its Due Date; and Attention's flag while it is open with no open Task, which leaves the count
 * out, since it says none is actionable. Each place asks for those it tells: its row in Attention,
 * its page and search.
 */
export function projectMarks(
  project: Pick<Project, "state" | "due_date">,
  timeZone: string,
  told: {
    kind?: boolean;
    state?: "ended" | "always";
    actionable?: number | undefined;
    due?: boolean;
    noOpenTask?: boolean | undefined;
  },
): Mark[] {
  const open = project.state.is === "open" ? project.state : null;
  const flagged = open !== null && told.noOpenTask === true;
  const stated = told.state === "always" || (told.state === "ended" && open === null);
  const due = told.due ? project.due_date : null;
  return [
    ...(told.kind ? [{ words: "Project" }] : []),
    ...(stated ? [{ words: PROJECT_STATE[project.state.is] }] : []),
    ...(told.actionable !== undefined && !flagged
      ? [{ words: `${told.actionable} actionable` }]
      : []),
    ...(due === null ? [] : [dueMark(due, open?.overdue != null, timeZone)]),
    ...(flagged ? [{ words: "Needs a next Task or finishing", tone: "flag" as const }] : []),
  ];
}

/**
 * Each send of a Task's dates from the Journal is numbered, and an answer is placed only if no
 * later send's answer for that Task is placed already: one from before it would show the Task
 * without the later day. The count is the Journal's, not an editor's: dates closed and
 * opened again are a new editor, and an answer to the first still lands.
 */
let dateSends = 0;
const datesPlaced = new Map<string, number>();

/**
 * A Task's Due Date and Defer Date, each set once it settles and cleared by emptying it. Kept or
 * refused, the field shows the day the server last said the Task has, once left (`SettlingField`).
 */
function TaskDatesEditor(props: {
  task: Task;
  onTask: (task: Task) => void;
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  async function setDate(id: string, field: keyof TaskDates, day: string) {
    // biome-ignore lint/plugin: a write, not a read: latestRead() would drop an earlier answer once a later day is sent, though the later one may be refused, and send it again after a change.
    const mine = ++dateSends;
    try {
      const result = await callTool("set_task_dates", { id, [field]: day === "" ? null : day });
      if (!result.ok) return props.onProblem(result.error.message);
      if (mine < (datesPlaced.get(id) ?? 0)) return;
      datesPlaced.set(id, mine);
      props.onTask(result.value.record);
    } catch (error) {
      props.onProblem(unreachableMessage(error));
    }
  }

  // The Task the fields are for, as they are drawn: a day sent once they are gone is still its.
  const id = props.task.id;
  const field = (name: keyof TaskDates, label: string) => (
    <label class="task-date">
      {label}
      <SettlingField
        type="date"
        value={props.task[name]}
        onSettle={(day) => setDate(id, name, day)}
      />
    </label>
  );

  return (
    <div class="task-dates">
      {field("due_date", "Due Date")}
      {field("defer_date", "Defer Date")}
    </div>
  );
}
