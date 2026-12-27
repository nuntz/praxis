import type { ContextListing, MoveKind, MoveUnit, RecordKind } from "@praxis/domain";
import { createContext, createSignal, For, onCleanup, onMount, Show, useContext } from "solid-js";
import { madeOrNot, type NotMade } from "./late-words.ts";
import { latestRead } from "./latest-read.ts";
import { callDeploymentTool, unreachableMessage, useCallTool } from "./tools.ts";

/**
 * Where a record shown in the current Context can be moved: that Context, and the others not
 * retired, as the Deployment lists them.
 */
export type MoveTargets = { from: string; to: () => ContextListing[] };

export const CurrentMoveTargets = createContext<MoveTargets>();

/** What crosses the boundary, said once wherever a move is offered (section 3.9). */
const DROPPED =
  "Mentions, References and waits between what moves and what stays, delegations, a place in a Project that stays, a Follow-up link to an Entry that stays and a Standing mark are dropped. The words are kept.";

const KIND_NAME: Record<RecordKind, string> = {
  entry: "Entry",
  task: "Task",
  project: "Project",
  person: "Person",
};

/** A move as the person confirmed it: the whole unit they were shown, and where it goes. */
export type ConfirmedMove = {
  from: string;
  to: { id: string; name: string };
  record: { kind: MoveKind; id: string };
  unit: MoveUnit;
};

/** What `move_record` is asked for a move: exactly the unit shown. */
export function moveInput({ from, to, record, unit }: ConfirmedMove) {
  return { from, to: to.id, record, unit: unit.unit.map(({ id }) => id) };
}

/** What is told of a move on its way, where it was sent from. */
export type MoveOut = {
  /** It is answered, made or not: called first, before anything is said of it. */
  answered: () => void;
  /** It was made. */
  made: () => void;
  /** It was not made, and its form has gone by then, as with another page opened in its place. */
  refusedSince: (why: NotMade) => void;
  /** It was not made, and its form says why. */
  refusedHere?: (why: NotMade) => void;
};

/** Send a move, or send it again: what it says once it is in, or why it was not made. */
export async function sendMove(
  move: ConfirmedMove,
): Promise<{ made: string } | { notMade: NotMade }> {
  const answer = await madeOrNot(callDeploymentTool("move_record", moveInput(move)));
  if ("notMade" in answer) return answer;
  const { record, arrived } = answer.made.record;
  const [name, count] = [move.to.name, unitCount(move.unit)];
  return {
    made: arrived
      ? `“${record.summary}” moved to ${name}, with ${count}.`
      : `“${record.summary}” is on its way to ${name}, with ${count}: it shows there shortly.`,
  };
}

/**
 * Move an Entry or a Project to another Context (section 3.9): the person picks the Context and is
 * shown the whole unit, read with `get_move_unit`, before confirming. The move takes exactly the
 * unit shown; changed since, it is refused, and the unit is read again. Once it has moved, the
 * live channel takes it off the screen, so what moved is said through `onMoved`. Keep it here and
 * Escape close it through `onClose`. Nothing on it is turned off under the focus.
 */
export function MoveRecord(props: {
  record: { kind: MoveKind; id: string };
  onMoved: (said: string) => void;
  onClose: () => void;
  /** A move is sent. Given none, one not made once this has gone is said nowhere. */
  onSending?: (move: ConfirmedMove) => MoveOut;
  /** Another change holds the page this is on: no move is sent, and it stays open. */
  held?: boolean;
}) {
  const callTool = useCallTool();
  const targets = useContext(CurrentMoveTargets);
  const others = () => targets?.to() ?? [];
  const [unit, setUnit] = createSignal<MoveUnit | null>(null);
  const [to, setTo] = createSignal<string>(others()[0]?.id ?? "");
  const [problem, setProblem] = createSignal<string | null>(null);
  const [sending, setSending] = createSignal(false);
  // Whether a move, or another change to the record, is out: it stays open, and sends nothing.
  const stays = () => sending() || props.held === true;

  // The last read wins, so a unit read again after a refusal never gives way to an earlier answer.
  const { read: readUnit } = latestRead(async (current) => {
    try {
      const result = await callTool("get_move_unit", props.record);
      if (!current()) return;
      if (!result.ok) return setProblem(result.error.message);
      setUnit(result.value);
    } catch (error) {
      if (current()) setProblem(unreachableMessage(error));
    }
  });

  onMount(() => void readUnit());
  let gone = false;
  onCleanup(() => {
    gone = true;
  });

  // Whether Move it can be confirmed now: said on it, never by turning it off, so a press made while
  // a move or a read is out keeps the focus on it.
  const confirmable = () =>
    !stays() && unit() !== null && (unit()?.in_the_trash.length ?? 0) === 0 && others().length > 0;

  async function move(event: SubmitEvent) {
    event.preventDefault();
    const shown = unit();
    const destination = others().find((context) => context.id === to());
    if (!confirmable() || !targets || !shown || !destination) return;
    const confirmed = {
      from: targets.from,
      to: { id: destination.id, name: destination.name },
      record: props.record,
      unit: shown,
    };
    setSending(true);
    const out = props.onSending?.(confirmed);
    try {
      let answer: Awaited<ReturnType<typeof sendMove>>;
      try {
        answer = await sendMove(confirmed);
      } finally {
        out?.answered();
      }
      if ("made" in answer) {
        out?.made();
        return props.onMoved(answer.made);
      }
      const { notMade: why } = answer;
      if (gone) return out?.refusedSince(why);
      out?.refusedHere?.(why);
      setProblem(why.message);
      // What was shown is not what would move: it cannot be confirmed until read again.
      if (why.kind === "refused" && why.code === "refused") {
        setUnit(null);
        await readUnit();
      }
    } finally {
      setSending(false);
    }
  }

  const heading = () => `Move this ${KIND_NAME[props.record.kind]} to another Context`;

  return (
    <form
      class="move-record"
      aria-label={heading()}
      onSubmit={(event) => void move(event)}
      // Escape closes it, as it closes the menu it was opened from: listened for on the form itself,
      // so stopping it there keeps it from anything around the Journal.
      on:keydown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if (!stays()) props.onClose();
      }}
    >
      <Show
        when={others().length > 0}
        fallback={<p class="settings-note">There is no other Context to move it to.</p>}
      >
        <label>
          Move to
          <select value={to()} onChange={(event) => setTo(event.currentTarget.value)}>
            <For each={others()}>
              {(context) => <option value={context.id}>{context.name}</option>}
            </For>
          </select>
        </label>
      </Show>
      <Show when={unit()}>
        {(shown) => (
          <>
            <p class="move-record-note">Everything that moves with it:</p>
            <ul class="move-record-unit" aria-label="What moves">
              <For each={shown().unit}>
                {(record) => (
                  <li>
                    <span class="task-mark">{KIND_NAME[record.kind]}</span> {record.summary}
                  </li>
                )}
              </For>
            </ul>
            <Show when={shown().in_the_trash.length > 0}>
              <p class="problem" role="alert">
                A Task from what would move is in the Trash, and a Task never leaves its Origin
                Entry: restore it, or remove it for good, before moving.{" "}
                {shown()
                  .in_the_trash.map(({ summary }) => `“${summary}”`)
                  .join(", ")}
              </p>
            </Show>
            <p class="move-record-note">{DROPPED}</p>
          </>
        )}
      </Show>
      <div class="move-record-actions">
        <button type="submit" aria-disabled={confirmable() ? undefined : "true"}>
          Move it
        </button>
        <button
          type="button"
          class="quiet"
          aria-disabled={stays() ? "true" : undefined}
          onClick={() => {
            if (!stays()) props.onClose();
          }}
        >
          Keep it here
        </button>
      </div>
      <Show when={problem()}>
        {(message) => (
          <p class="problem" role="alert">
            {message()}
          </p>
        )}
      </Show>
    </form>
  );
}

/** How many records move with the one asked for, said in words. */
function unitCount(unit: MoveUnit): string {
  const more = unit.unit.length - 1;
  return more === 0 ? "nothing else" : more === 1 ? "1 more record" : `${more} more records`;
}
