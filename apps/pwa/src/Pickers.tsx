import {
  type End,
  type NewLink,
  type Person,
  type Project,
  rankedByName,
  type Task,
} from "@praxis/domain";
import { createEffect, createSignal, createUniqueId, For, onMount, Show } from "solid-js";
import { type Current, latestRead } from "./latest-read.ts";
import { personsHeld, referencesHeld } from "./offline-copy.ts";
import { type CallTool, Unreachable, unreachableMessage } from "./tools.ts";

/**
 * The pickers of the Context's records: the composer's, which `@` and `#` open in the words, and
 * the search chips', which open from a chip (section 8.4). Each is one list of choices read the
 * same way, so a Person or a Project is picked alike wherever it is picked.
 */

/** One choice in a picker: a record there is, or a new one made from what was typed. */
export type Choice = { name: string; detail: string | null; to: NewLink["to"] };

/** How many records a picker offers at once. Typing more narrows them. */
const OFFERED = 8;

/**
 * What a picker offers for what was typed: the records whose names hold it, and whether they are
 * what the Offline Copy holds, read with no network; or what stopped them being read.
 */
export type Offered = { choices: Choice[]; held: boolean } | { problem: string };

/** What a helper gives once the read it runs in was overtaken: nothing, which that read drops. */
const OVERTAKEN: Offered = { choices: [], held: false };

/**
 * The Persons whose names hold what was typed, as `@` offers them, each told apart from another
 * with the same name by the latest Entry that Mentions them.
 */
export async function personsOffered(
  current: Current,
  callTool: CallTool,
  context: string,
  typed: string,
  timeZone: string,
): Promise<Offered> {
  try {
    const persons = await callTool("list_persons", named(typed));
    if (!current()) return OVERTAKEN;
    if (!persons.ok) return { problem: persons.error.message };
    return {
      choices: personChoices(persons.value.items, timeZone).slice(0, OFFERED),
      held: false,
    };
  } catch (error) {
    if (!(error instanceof Unreachable)) return { problem: unreachableMessage(error) };
    return {
      choices: personChoices(personsHeld(context, typed), timeZone).slice(0, OFFERED),
      held: true,
    };
  }
}

/**
 * The Projects whose names hold what was typed, and the Tasks too for `#`, which References
 * either. A Finished or Dropped Project is offered with the open ones, marked as such: `#` says
 * each choice's kind beside it, and a picker of Projects alone only how a closed one ended.
 */
export async function referencesOffered(
  current: Current,
  callTool: CallTool,
  context: string,
  typed: string,
  which: "projects" | "tasks and projects",
): Promise<Offered> {
  const withTasks = which === "tasks and projects";
  const choices = (projects: Project[], tasks: Task[], typed: string) =>
    offeredByName(projects, tasks, typed, withTasks);
  try {
    const [projects, tasks] = await Promise.all([
      callTool("list_projects", named(typed)),
      withTasks ? callTool("list_tasks", named(typed)) : null,
    ]);
    if (!current()) return OVERTAKEN;
    if (!projects.ok) return { problem: projects.error.message };
    if (tasks && !tasks.ok) return { problem: tasks.error.message };
    return {
      choices: choices(projects.value.items, tasks?.value.items ?? [], typed),
      held: false,
    };
  } catch (error) {
    if (!(error instanceof Unreachable)) return { problem: unreachableMessage(error) };
    const held = referencesHeld(context, typed);
    return { choices: choices(held.projects, withTasks ? held.tasks : [], typed), held: true };
  }
}

/**
 * The open Tasks and Projects whose names hold what was typed, as a Task can wait on them (section
 * 3.4): never the Task itself, nor the Project it is in, nor anything closed, which a wait is
 * refused on. It needs the network, as every write but two does (section 8.8).
 */
export async function waitTargetsOffered(
  current: Current,
  callTool: CallTool,
  waiting: { id: string; project: string | null },
  typed: string,
): Promise<Offered> {
  try {
    const [projects, tasks] = await Promise.all([
      callTool("list_projects", { state: "open", ...named(typed) }),
      callTool("list_tasks", { state: "open", ...named(typed) }),
    ]);
    if (!current()) return OVERTAKEN;
    if (!projects.ok) return { problem: projects.error.message };
    if (!tasks.ok) return { problem: tasks.error.message };
    return {
      choices: offeredByName(
        projects.value.items.filter((project) => project.id !== waiting.project),
        tasks.value.items.filter((task) => task.id !== waiting.id),
        typed,
        true,
      ),
      held: false,
    };
  } catch (error) {
    return { problem: unreachableMessage(error) };
  }
}

/**
 * The first choices a picker offers of Projects and Tasks, ranked together by how their names hold
 * what was typed, each rank newest first by when each was made (section 3.2): a Task whose title
 * starts with it comes before a Project whose name only holds it, and a newer Project before an
 * older Task in the same rank. Two made at once keep the order they were given in.
 */
function offeredByName(
  projects: Project[],
  tasks: Task[],
  typed: string,
  kindSaid: boolean,
): Choice[] {
  const made = [
    ...projects.map((project) => ({ at: project.at, choice: projectChoice(project, kindSaid) })),
    ...tasks.map((task) => ({ at: task.at, choice: taskChoice(task) })),
  ];
  return rankedByName(made, typed, ({ choice }) => choice.name)
    .flatMap((rank) => rank.toSorted((one, other) => other.at.localeCompare(one.at)))
    .map(({ choice }) => choice)
    .slice(0, OFFERED);
}

function named(typed: string): { named?: string } {
  return typed === "" ? {} : { named: typed };
}

/**
 * The keys that move through a picker's choices and pick one, from the field that has the focus:
 * the arrows move the highlight and Enter picks it. True when the key was the picker's. A record
 * is picked so, and a time zone too.
 */
export function choiceKeys<Picked>(
  event: KeyboardEvent,
  list: {
    choices: Picked[];
    highlight: number;
    setHighlight: (at: number) => void;
    choose: (choice: Picked) => void;
  },
): boolean {
  const last = list.choices.length - 1;
  if (event.key === "ArrowDown") list.setHighlight(Math.min(list.highlight + 1, last));
  else if (event.key === "ArrowUp") list.setHighlight(Math.max(list.highlight - 1, 0));
  else if (event.key === "Enter" && list.highlight >= 0) {
    const choice = list.choices[list.highlight];
    if (choice) list.choose(choice);
  } else return false;
  event.preventDefault();
  return true;
}

/**
 * A picker's list of choices. The focus stays in the field typed into, and the highlighted choice
 * is told by its `aria-activedescendant`, each choice's id being `optionId` of its place. A list
 * shorter than its choices scrolls within itself, the highlighted one kept in view in it.
 */
export function ChoiceList(props: {
  id: string;
  /** What it lists: "Persons", "Tasks and Projects". */
  label: string;
  choices: Choice[];
  highlight: number;
  optionId: (index: number) => string;
  onChoose: (choice: Choice) => void;
  /** Given the list as it is drawn, as the composer's picker is fitted to the room above it. */
  ref?: (list: HTMLElement) => void;
}) {
  let list!: HTMLDivElement;
  createEffect(() => {
    const shown = props.choices.length > 0 ? list.children[props.highlight] : undefined;
    if (shown) keepInView(list, shown);
  });
  return (
    <div
      ref={(element) => {
        list = element;
        props.ref?.(element);
      }}
      id={props.id}
      class="link-picker"
      role="listbox"
      aria-label={props.label}
    >
      <For each={props.choices}>
        {(choice, index) => (
          <div
            id={props.optionId(index())}
            role="option"
            tabIndex={-1}
            aria-selected={props.highlight === index()}
            classList={{ highlighted: props.highlight === index() }}
            // Keep the focus in the field, so a pick in the words lands where the caret was.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => props.onChoose(choice)}
            // The keys are the field's own (choiceKeys), but an option given focus picks too.
            onKeyDown={(event) => {
              if (event.key === "Enter") props.onChoose(choice);
            }}
          >
            <ChoiceLabel choice={choice} />
          </div>
        )}
      </For>
    </div>
  );
}

/**
 * A choice scrolled into view within its list, the least way, and nothing round the list moved:
 * `scrollIntoView` would scroll the column or the page too, as the arrows never do.
 */
function keepInView(list: HTMLElement, choice: Element) {
  const within = list.getBoundingClientRect();
  const top = within.top + list.clientTop;
  const bottom = top + list.clientHeight;
  const shown = choice.getBoundingClientRect();
  if (shown.top < top) list.scrollTop -= top - shown.top;
  else if (shown.bottom > bottom) list.scrollTop += shown.bottom - bottom;
}

/**
 * A picker opened from a control rather than from the words, as a search chip opens one: a field
 * that narrows the choices as it is typed in, over the list of them. It offers what `offer` reads
 * for what is typed, and nothing typed yet offers the first of them. It never makes a record.
 */
export function ChoicePicker(props: {
  /** What it lists, as the list is named: "Projects". */
  label: string;
  /** The field's name: "Find a Project". */
  fieldLabel: string;
  /** Said in the field while it is empty, where nothing else names it on the screen. */
  placeholder?: string;
  /** What is said when nothing it lists holds what was typed. */
  none: string;
  /** What to offer for what is typed, read in the picker's `latestRead()`, whose `current` it is given. */
  offer: (current: Current, typed: string) => Promise<Offered>;
  onPick: (choice: Choice) => void;
}) {
  const id = createUniqueId();
  const [typed, setTyped] = createSignal("");
  const [choices, setChoices] = createSignal<Choice[] | null>(null);
  const [highlight, setHighlight] = createSignal(-1);
  const [problem, setProblem] = createSignal<string | null>(null);

  // Each change to what is typed asks afresh. Only the answer to the latest is shown.
  const { read: offer } = latestRead(async (current, asked: string) => {
    const offered = await props.offer(current, asked.trim());
    if (!current()) return;
    if ("problem" in offered) return setProblem(offered.problem);
    setProblem(null);
    setChoices((shown) => keptChoices(shown, offered.choices));
    setHighlight(offered.choices.length > 0 ? 0 : -1);
  });
  onMount(() => void offer(""));

  const optionId = (index: number) => `${id}-choice-${index}`;
  const shown = () => choices() ?? [];
  return (
    <div class="choice-picker">
      <input
        type="text"
        class="choice-field"
        role="combobox"
        aria-label={props.fieldLabel}
        placeholder={props.placeholder}
        aria-autocomplete="list"
        aria-expanded={shown().length > 0}
        aria-controls={`${id}-choices`}
        aria-activedescendant={highlight() >= 0 ? optionId(highlight()) : undefined}
        autocomplete="off"
        value={typed()}
        onInput={(event) => {
          setTyped(event.currentTarget.value);
          void offer(event.currentTarget.value);
        }}
        onKeyDown={(event) =>
          choiceKeys(event, {
            choices: shown(),
            highlight: highlight(),
            setHighlight,
            choose: props.onPick,
          })
        }
      />
      <ChoiceList
        id={`${id}-choices`}
        label={props.label}
        choices={shown()}
        highlight={highlight()}
        optionId={optionId}
        onChoose={props.onPick}
      />
      {/* A status there from the first, so the line is heard once as it shows. */}
      <div class="choice-said" role="status">
        <Show when={choices()?.length === 0}>
          <p class="choice-none">{props.none}</p>
        </Show>
      </div>
      <Show when={problem()}>
        {(message) => (
          <p class="problem" role="alert">
            {message()}
          </p>
        )}
      </Show>
    </div>
  );
}

/**
 * The choices offered, each one already shown kept as it was, so its row stays the same row and is
 * not drawn again: the answer to what was first typed, offering what a later answer offers too,
 * would otherwise redraw every row under the pointer or a screen reader.
 */
function keptChoices(shown: Choice[] | null, offered: Choice[]): Choice[] {
  const same = (one: Choice, other: Choice) =>
    one.name === other.name &&
    one.detail === other.detail &&
    JSON.stringify(one.to) === JSON.stringify(other.to);
  return offered.map((choice) => shown?.find((was) => same(was, choice)) ?? choice);
}

function ChoiceLabel(props: { choice: Choice }) {
  const { to, name, detail } = props.choice;
  if (to.kind === "new_person") return <>New Person “{name}”</>;
  if (to.kind === "new_project") return <>New Project “{name}”</>;
  return (
    <>
      <span class="choice-name">{name}</span>
      <Show when={detail}>{(said) => <span class="choice-detail"> · {said()}</span>}</Show>
    </>
  );
}

/**
 * The Persons offered, each told apart from another with the same name by the latest Entry that
 * Mentions them. The picker never takes two such Persons to be one.
 */
function personChoices(persons: Person[], timeZone: string): Choice[] {
  const named = Map.groupBy(persons, (person) => person.name);
  return persons.map((person) => ({
    name: person.name,
    detail: (named.get(person.name)?.length ?? 0) > 1 ? latestMention(person, timeZone) : null,
    to: { kind: "person", id: person.id },
  }));
}

function latestMention(person: Person, timeZone: string): string {
  const latest = person.latest_mention;
  if (!latest) return "never Mentioned";
  const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone });
  return `last in “${latest.summary}”, ${day.format(new Date(latest.at))}`;
}

/** Each end as the screen names it. */
const END: Record<End, string> = { finished: "Finished", dropped: "Dropped" };

/** A Project offered, saying it is one when other kinds are offered beside it. */
function projectChoice(project: Project, kindSaid: boolean): Choice {
  const ended = project.state.is === "open" ? null : END[project.state.is];
  const detail = kindSaid ? (ended ? `Project, ${ended}` : "Project") : ended;
  return { name: project.name, detail, to: { kind: "project", id: project.id } };
}

function taskChoice(task: Task): Choice {
  const state = task.state.is === "open" ? "Task" : `Task, ${END[task.state.is]}`;
  return { name: task.title, detail: state, to: { kind: "task", id: task.id } };
}
