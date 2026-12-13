import {
  type Change,
  type ConnectionCall,
  isConnection,
  type ToolInput,
  type ToolResult,
} from "@praxis/domain";
import { ChevronRight } from "lucide-solid";
import { createSignal, For, Match, onMount, Show, Switch } from "solid-js";
import {
  callerName,
  changeCaller,
  type EffectLine,
  effectLines,
  readWords,
} from "./change-words.ts";
import { Problem } from "./design/SettingRows.tsx";
import { followedRead, type PageFrom } from "./followed-read.ts";
import { useLive } from "./live-context.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { callDeploymentTool, useCallTool, useContextId } from "./tools.ts";

/** Who the list is narrowed to: every caller, or one, a Connection by its id. */
type Narrowed = NonNullable<ToolInput<"list_changes">["caller"]> | null;

/** One line of the list: a change, or a Connection's read beside the changes. */
type Line = { kind: "change"; change: Change } | { kind: "read"; call: ConnectionCall };

/**
 * Where a page of the list goes on from: each list's cursor, or null once that list is read to its
 * end, or the narrowing shows none of it.
 */
type From = { changes: string | null; reads: string | null };

const atOf = (line: Line) => (line.kind === "change" ? line.change.at : line.call.at);

/** Whether a change was made by the caller the list is narrowed to. */
function madeBy(change: Change, narrowed: Narrowed): boolean {
  if (narrowed === null) return true;
  const { caller } = change;
  if (narrowed.kind === "connection") return isConnection(caller) && caller.id === narrowed.id;
  return caller.kind === narrowed.kind;
}

/** The option of the select for a narrowing, and back. */
function optionOf(narrowed: Narrowed): string {
  if (narrowed === null) return "";
  return narrowed.kind === "connection" ? `connection:${narrowed.id}` : narrowed.kind;
}

function narrowedBy(option: string): Narrowed {
  if (option === "") return null;
  if (option.startsWith("connection:")) {
    return { kind: "connection", id: option.slice("connection:".length) };
  }
  return { kind: option as "hand" | "agent" | "clock" };
}

/**
 * The current Context's Changes (section 8.6): what changed and who changed it, newest first,
 * narrowed to one caller if the person likes, with what its Connections read listed alongside.
 * The changes come from `list_changes` read newest first and from the live channel meanwhile; the
 * reads from `list_connection_calls`, which the live channel does not carry, so they are as of the
 * last read. Both lists are paged: the list shows only as far back as both have been read, so
 * nothing older shows while something newer is still unread on the other.
 */
export function Changes(props: { timeZone: string }) {
  const callTool = useCallTool();
  const contextId = useContextId();
  const live = useLive();
  const [narrowed, setNarrowed] = createSignal<Narrowed>(null);
  const [connections, setConnections] = createSignal<{ id: string; name: string }[]>([]);
  const timeFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: props.timeZone,
  });

  /** The reads of the Connections that the narrowing shows: of one, of every one, or none. */
  const readsInput = (by: Narrowed, cursor?: string): ToolInput<"list_connection_calls"> => ({
    reads_only: true,
    ...(by?.kind === "connection" ? { connection_id: by.id } : {}),
    ...(cursor === undefined ? {} : { cursor }),
  });
  const showsReads = (by: Narrowed) => by === null || by.kind === "connection";

  /**
   * Both lists read a page of each at a time, the newest first, or the earlier of each that has
   * more, as one read, so the last asked wins and a change or a narrowing meanwhile drops what a
   * read still out answers. A change has no id to place it by, so the newest are read afresh on
   * each one the narrowing shows: the answer then holds it, once. What the last read met is said
   * under the lists, which stay as last read.
   */
  const listed = followedRead({
    async page(from: From | null): Promise<ToolResult<PageFrom<Line, From>>> {
      const by = narrowed();
      const asksChanges = from === null || from.changes !== null;
      const asksReads = showsReads(by) && (from === null || from.reads !== null);
      const [changed, called] = await Promise.all([
        asksChanges
          ? callTool("list_changes", {
              newest_first: true,
              ...(from?.changes == null ? {} : { cursor: from.changes }),
              ...(by === null ? {} : { caller: by }),
            })
          : null,
        asksReads
          ? callTool("list_connection_calls", readsInput(by, from?.reads ?? undefined))
          : null,
      ]);
      if (changed !== null && !changed.ok) return changed;
      if (called !== null && !called.ok) return called;
      const next: From = {
        changes: changed?.value.more ? changed.value.cursor : null,
        reads: called?.value.next_cursor ?? null,
      };
      return {
        ok: true,
        value: {
          items: [
            ...(changed?.value.items ?? []).map((change): Line => ({ kind: "change", change })),
            ...(called?.value.items ?? []).map((call): Line => ({ kind: "read", call })),
          ],
          next_cursor: next.changes === null && next.reads === null ? null : next,
        },
      };
    },
    readAgainOn: (change) => madeBy(change, narrowed()),
    needsNetwork: "The Changes need the network.",
  });
  const problem = listed.problem;
  /** Whether the lists have been read once, as narrowed now. */
  const loaded = () => listed.answered() !== null;
  const changes = () =>
    (listed.answered() ?? []).flatMap((line) => (line.kind === "change" ? [line.change] : []));
  const connectionReads = () =>
    (listed.answered() ?? []).flatMap((line) => (line.kind === "read" ? [line.call] : []));

  /** The Connections the list can be narrowed to: this Context's, and any seen in it, ended or not. */
  const connectionOptions = () => {
    const named = new Map(connections().map(({ id, name }) => [id, name]));
    for (const line of [
      ...changes().map((change) => change.caller),
      ...connectionReads().map((call) => call.caller),
    ]) {
      if (isConnection(line) && !named.has(line.id)) named.set(line.id, line.name);
    }
    return [...named].map(([id, name]) => ({ id, name }));
  };

  /**
   * Both lists, newest first, as far back as both have been read: a list with more stops the other
   * at its oldest line, so nothing it has still to give is left out between.
   */
  const lines = (): Line[] => {
    const shownChanges = changes();
    const shownReads = connectionReads();
    const from = listed.earlierFrom();
    const horizons = [
      from?.changes == null ? null : shownChanges.at(-1)?.at,
      from?.reads == null ? null : shownReads.at(-1)?.at,
    ].filter((at): at is string => typeof at === "string");
    // ISO instants of one form sort as their times do.
    const horizon = horizons.toSorted().at(-1) ?? "";
    return [
      ...shownChanges.map((change): Line => ({ kind: "change", change })),
      ...shownReads.map((call): Line => ({ kind: "read", call })),
    ]
      .filter((line) => atOf(line) >= horizon)
      .toSorted((a, b) => (atOf(a) < atOf(b) ? 1 : atOf(a) > atOf(b) ? -1 : 0));
  };

  onMount(async () => {
    await live.ready;
    try {
      const listed = await callDeploymentTool("list_connections", {});
      if (listed.ok) {
        setConnections(
          listed.value.items
            .filter((connection) => connection.context_id === contextId)
            .map(({ id, name }) => ({ id, name })),
        );
      }
    } catch {
      // The Connections seen in the list are offered still.
    }
  });
  function narrow(option: string) {
    setNarrowed(narrowedBy(option));
    void listed.readAnew();
  }

  return (
    <SettingsSection note="What changed in this Context in the last 90 days and who changed it, newest first, with what its Connections read.">
      <label class="changes-by">
        Made by
        <select
          value={optionOf(narrowed())}
          onChange={(event) => narrow(event.currentTarget.value)}
        >
          <option value="">Anyone</option>
          <option value="hand">You</option>
          <option value="agent">The Agent</option>
          <option value="clock">The clock, in a Brief or a Review</option>
          <For each={connectionOptions()}>
            {(connection) => (
              <option value={optionOf({ kind: "connection", id: connection.id })}>
                {connection.name}
              </option>
            )}
          </For>
        </select>
      </label>
      <Show when={loaded()}>
        <Show
          when={lines().length > 0}
          fallback={<p class="settings-note">Nothing changed here in the last 90 days.</p>}
        >
          <ol class="settings-box change-lines" aria-label="Changes and reads">
            <For each={lines()}>
              {(line) =>
                line.kind === "change" ? (
                  <ChangeLine change={line.change} time={timeFormat} />
                ) : (
                  <ReadLine call={line.call} time={timeFormat} />
                )
              }
            </For>
          </ol>
        </Show>
        <Show when={listed.more()}>
          <button type="button" class="quiet" onClick={() => void listed.readEarlier()}>
            Show earlier
          </button>
        </Show>
      </Show>
      <Problem message={problem()} />
    </SettingsSection>
  );
}

/**
 * One change: who made it and when, and what happened, in words: each Effect the call made a line
 * of its own, and a rule's of one kind and what folded into one.
 */
function ChangeLine(props: { change: Change; time: Intl.DateTimeFormat }) {
  return (
    <li class="change-line" data-testid="change">
      <p class="change-meta">
        {changeCaller(props.change.caller, props.change.tool)},{" "}
        {props.time.format(new Date(props.change.at))}
      </p>
      <ul class="change-effects">
        <For each={effectLines(props.change.tool, props.change.effects)}>
          {(line) => <EffectItem line={line} />}
        </For>
      </ul>
    </li>
  );
}

/**
 * One line of a change's Effects. A rule's folded opens in place to list each by its summary,
 * unless none has one, as what was removed for good has not.
 */
function EffectItem(props: { line: EffectLine }) {
  const folded = () => (props.line.kind === "folded" ? props.line : null);
  return (
    <li>
      <Switch>
        <Match when={props.line.kind === "one" && props.line}>
          {(line) => (
            <>
              <span class="change-kind">{line().words}</span> {line().summary}
            </>
          )}
        </Match>
        <Match when={folded()?.summaries.every((summary) => summary === "") && folded()}>
          {(line) => <span class="change-kind">{line().words}</span>}
        </Match>
        <Match when={folded()}>
          {(line) => (
            <details class="change-rule">
              <summary>
                <ChevronRight class="change-rule-chevron" size={14} aria-hidden="true" />
                <span class="change-kind">{line().words}</span>
              </summary>
              <ul>
                <For each={line().summaries}>{(summary) => <li>{summary}</li>}</For>
              </ul>
            </details>
          )}
        </Match>
      </Switch>
    </li>
  );
}

/** One read by a Connection: what it did, and how many records came back or what it was answered. */
function ReadLine(props: { call: ConnectionCall; time: Intl.DateTimeFormat }) {
  return (
    <li class="change-line" data-testid="connection-read">
      <p class="change-meta">
        {callerName(props.call.caller)}, {props.time.format(new Date(props.call.at))}
      </p>
      <p class="change-read">{readWords(props.call)}</p>
    </li>
  );
}
