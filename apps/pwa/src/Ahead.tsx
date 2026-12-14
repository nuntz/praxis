import { type AheadItem, type Day, daysBetween, type Project, type Task } from "@praxis/domain";
import { type Accessor, For, Show } from "solid-js";
import { OccurrenceRow, ProjectRow, TaskRow } from "./AttentionRows.tsx";
import { followAttentionView, keyedBy } from "./attention-read.ts";
import { datedDay } from "./day-names.ts";
import { todayIn } from "./days.tsx";
import { AHEAD, openKey } from "./open-key.ts";
import { ReadFailed } from "./ReadFailed.tsx";
import { shortDay } from "./short-day.ts";
import { dueMark, type OnFinished, type SendAgain } from "./TaskItem.tsx";

/**
 * How far the weeks ahead reach, from the days they cover, both ends included: "the next 4 weeks",
 * in weeks where the days make whole weeks, else in days.
 */
export function reachSaid(from: Day, to: Day): string {
  const days = daysBetween(from, to) + 1;
  if (days % 7 === 0) return days === 7 ? "the next week" : `the next ${days / 7} weeks`;
  return days === 1 ? "tomorrow" : `the next ${days} days`;
}

/**
 * The weeks ahead, opened from Attention's Due section and shown in Attention, not a fourth peer
 * (section 8.3): what `view_ahead` lists in the days it covers unless asked, by day. A Recurrence's
 * Occurrences to come are marked as not made yet, and only what exists is finished from here. Each
 * is drawn as Attention's one-line row: a Task's finished from its round control and opening no
 * page, a Project's opening its page over Attention, as its row there does.
 * Derived on the server, like Attention, so any change to a Task, a Project or the Context's
 * settings is answered by reading it again.
 */
export function WeeksAhead(props: {
  id: string;
  timeZone: string;
  onFinished: OnFinished;
  /**
   * Given, as they are shown, the signal set once each of their reads is drawn and the count of
   * their reads that failed, followed while they are shown, so a row a read takes away hands the
   * focus on as Attention's rows do, and a wait on their read is settled by it; and how to read
   * them again, as a page shut asks (section 8.3).
   */
  followRead: (
    answered: Accessor<unknown>,
    failures: Accessor<number>,
    read: () => Promise<void>,
  ) => void;
  /** A change made from them is in: the column ends what a change from it was refused. */
  onChange: () => void;
  /**
   * A change from a row refused, said on Attention's line, with how to send it again and the row's
   * key (section 8.3).
   */
  onRefused: (message: string, again: SendAgain | undefined, key: string) => void;
  /** A change sent from a row, by its key, before its answer. */
  onSending: (key: string) => void;
  /** The list they are drawn in, which takes the focus their read's Try again had once one is shown. */
  list: () => HTMLElement | undefined;
  /** Open a Project's page over Attention, the focus coming back to its row by `key`. */
  onOpenProject: (project: Project, key: string) => void;
  /** Whether an open Project has no open Task, as Attention flags it: `view_ahead` does not. */
  flagged: (projectId: string) => boolean;
  /** Their end's Hide: shuts them, the focus on the toggle that opened them. */
  onHide: () => void;
}) {
  // A Task finished Unsent leaves it at once, as it leaves the rest of Attention (section 8.8).
  // It is not in the Offline Copy: with no network it says so, and a read that fails otherwise, in
  // their words.
  const { view, answered, problem, failures, read } = followAttentionView({
    tool: "view_ahead",
    failedSaid: "The weeks ahead could not be read.",
    without: (shown, finishedUnsent) => ({
      ...shown,
      items: shown.items.filter((item) => item.kind !== "task" || !finishedUnsent(item.task)),
    }),
    // A Task can be listed twice, on its Defer Date and on its Due Date.
    keyed: (shown) => ({
      ...shown,
      items: shown.items.map((item) =>
        keyedBy(
          item,
          item.kind === "task"
            ? `${item.which}-task-${item.task.id}`
            : item.kind === "project"
              ? `project-${item.project.id}`
              : `${item.which}-occurrence-${item.occurrence.follows}-${item.occurrence.due_date}`,
        ),
      ),
    }),
  });

  props.followRead(answered, failures, read);

  // The days by themselves, so a day's heading, and its list, stays as its items change.
  const items = () => view()?.items ?? [];
  const days = () => [...new Set(items().map((item) => item.on))];

  return (
    <section id={props.id} class="weeks-ahead" aria-label="The weeks ahead">
      <Show when={problem()}>
        {(message) => (
          <ReadFailed
            message={message()}
            failures={failures()}
            read={read}
            focusAfter={props.list}
          />
        )}
      </Show>
      <Show when={view()}>
        {(shown) => (
          <>
            <For each={days()}>
              {(day) => (
                <div class="weeks-ahead-day">
                  <h4 class="weeks-ahead-day-title">{datedDay(day, todayIn(props.timeZone))}</h4>
                  <ul class="task-list">
                    <For each={items().filter((item) => item.on === day)}>
                      {(item) => (
                        <AheadEntry
                          item={item}
                          timeZone={props.timeZone}
                          onTask={() => {
                            props.onChange();
                            void read();
                          }}
                          onFinished={props.onFinished}
                          onOpenProject={props.onOpenProject}
                          flagged={props.flagged}
                          onRefused={props.onRefused}
                          onSending={props.onSending}
                        />
                      )}
                    </For>
                  </ul>
                </div>
              )}
            </For>
            <Show when={shown().items.length === 0}>
              <p class="peer-note">
                Nothing is due or Deferred until {shortDay(shown().to, todayIn(props.timeZone))}.
              </p>
            </Show>
            {/* Where they end, above Newly actionable, so where the rest of Attention starts again. */}
            <p class="weeks-ahead-end">
              That is {reachSaid(shown().from, shown().to)}.{" "}
              <button type="button" class="quiet" onClick={() => props.onHide()}>
                Hide
              </button>
            </p>
          </>
        )}
      </Show>
    </section>
  );
}

/** One thing listed on a day of the weeks ahead. */
function AheadEntry(props: {
  item: AheadItem;
  timeZone: string;
  onTask: (task: Task) => void;
  onFinished: OnFinished;
  onOpenProject: (project: Project, key: string) => void;
  flagged: (projectId: string) => boolean;
  onRefused: (message: string, again: SendAgain | undefined, key: string) => void;
  onSending: (key: string) => void;
}) {
  const item = props.item;
  if (item.kind === "task") {
    // Attention's own row, finished from its round control, with no chevron and no page.
    const key = openKey({ kind: "task", id: item.task.id }, `${AHEAD}-${item.which}`);
    return (
      <TaskRow
        task={item.task}
        timeZone={props.timeZone}
        listedOn={item.which}
        openKey={key}
        onTask={props.onTask}
        onFinished={props.onFinished}
        onProblem={(message, again) => props.onRefused(message, again, key)}
        onSending={() => props.onSending(key)}
      />
    );
  }
  if (item.kind === "project") {
    const key = openKey({ kind: "project", id: item.project.id }, AHEAD);
    return (
      <ProjectRow
        project={item.project}
        timeZone={props.timeZone}
        dueListed
        noOpenTask={props.flagged(item.project.id)}
        openKey={key}
        onOpen={() => props.onOpenProject(item.project, key)}
      />
    );
  }
  const { title, due_date, defer_date } = item.occurrence;
  const deferred = defer_date && `Defer Date ${shortDay(defer_date, todayIn(props.timeZone))}`;
  return (
    <OccurrenceRow
      title={title}
      marks={[dueMark(due_date, false, props.timeZone), ...(deferred ? [{ words: deferred }] : [])]}
    />
  );
}
