import {
  type Change,
  type ConnectionCall,
  type Effect,
  isConnection,
  type RecordNamed,
  type ToolInput,
  type ToolResult,
} from "@praxis/domain";
import {
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
} from "solid-js";
import { plainKey } from "./arrow-list.ts";
import {
  callerName,
  changeCaller,
  type EffectLine,
  effectLines,
  readWords,
  recordNamed,
} from "./change-words.ts";
import { Fold } from "./design/Fold.tsx";
import { Said } from "./design/Said.tsx";
import { Problem } from "./design/SettingRows.tsx";
import { followedRead, type PageFrom } from "./followed-read.ts";
import { focusIfLost, focusInOrLost } from "./hand-focus.ts";
import { spendKey } from "./held-key.ts";
import { keptAsShown } from "./kept-as-shown.ts";
import { latestRead } from "./latest-read.ts";
import { useLive } from "./live-context.ts";
import { followed, settingsEntry } from "./place.ts";
import { SettingsSection, sectionHeadingId } from "./SettingsSection.tsx";
import { earlierFocus } from "./show-earlier.ts";
import { callDeploymentTool, useCallTool, useContextId } from "./tools.ts";
import { type RecordShown, type WhereNow, whereNow } from "./where-now.ts";

/** Who the list is narrowed to: every caller, or one, a Connection by its id. */
type Narrowed = NonNullable<ToolInput<"list_changes">["caller"]> | null;

/** What a page of the list was narrowed to as it was asked: a fresh one at each choice. */
type Asked = { by: Narrowed };

/** One line of the list: a change, or a Connection's read beside the changes. */
type Line = { kind: "change"; change: Change } | { kind: "read"; call: ConnectionCall };

/**
 * Where a page of the list goes on from: each list's cursor, or null once that list is read to its
 * end, or the narrowing shows none of it.
 */
type From = { changes: string | null; reads: string | null };

const atOf = (line: Line) => (line.kind === "change" ? line.change.at : line.call.at);

/** Why a link leads nowhere: its record is in neither the Context nor the Trash, or is not known. */
type Nowhere = Extract<WhereNow, string>;

/** What a link that leads nowhere says after its record's summary. */
const NOWHERE: Record<Nowhere, string> = {
  neither: "no longer in this Context",
  unknown: "Praxis could not be reached",
};

/** The same, as it is read out. */
function nowhereSaid({ summary }: RecordNamed, nowhere: Nowhere): string {
  return nowhere === "neither"
    ? `${summary} is ${NOWHERE.neither}.`
    : `${summary}: ${NOWHERE.unknown}.`;
}

/** A record's link as it is followed, and how it says that it leads nowhere, or no longer does. */
type LinkFollowed = {
  record: RecordNamed;
  /** What finds it again (`linkKey`). */
  key: string;
  saysNowhere: (nowhere: Nowhere | null) => void;
};

/** Where Changes was left by a link to the Trash, for Back to show it so again (section 8.6). */
type ChangesPlace = {
  by: Narrowed;
  /** The Connections it could be narrowed to. */
  connections: ConnectionNamed[];
  /** When the oldest line shown was: how far back its earlier pages reached. */
  backTo: string;
  /** The link followed (`linkKey`). */
  link: string;
};

/** A Connection the list can be narrowed to. */
type ConnectionNamed = { id: string; name: string };

/**
 * Keeps where Changes was left by a link to the Trash until Back returns to it: to the very entry
 * of the browser's history it was left from, so opened any other way it reads afresh. Settings
 * makes one as it opens, so leaving Settings, a switch of Context and a reload each forget it.
 */
export function changesLeft() {
  let left: { entry: string; place: ChangesPlace } | null = null;
  return {
    /** Changes is about to be left from here. */
    keep(place: ChangesPlace) {
      const entry = settingsEntry();
      left = entry === null ? null : { entry, place };
    },
    /** Where it was left, once, if it is being gone back to. */
    take(): ChangesPlace | null {
      if (left === null || left.entry !== settingsEntry()) return null;
      const { place } = left;
      left = null;
      return place;
    },
  };
}

/**
 * What finds a link again in the list read again. A change has no id: it is told by when it came
 * and its tool, and the link by which of the change's Effects it is of, and its record.
 */
function linkKey({ at, tool, effects }: Change, effect: Effect): string {
  return [at, tool, effects.indexOf(effect), effect.kind, effect.id].join(" ");
}

/**
 * How far back the lines read are whole: a list with more to give, by where the next page goes on
 * from, stops the other at its oldest line, so nothing it has still to give is left out between.
 * It is "" once both are read to their ends.
 */
function horizonOf(read: readonly Line[], from: From | null): string {
  const oldest = (kind: Line["kind"]) => read.findLast((line) => line.kind === kind);
  const horizons = [
    from?.changes == null ? null : oldest("change"),
    from?.reads == null ? null : oldest("read"),
  ].flatMap((line) => (line ? [atOf(line)] : []));
  // ISO instants of one form sort as their times do.
  return horizons.toSorted().at(-1) ?? "";
}

/** What the lines are given for their records' links. */
type Links = {
  follow: (link: LinkFollowed) => void;
  /** Whether the list is drawn as gone back to from the Trash, at the link of this key. */
  returnsTo: (key: string) => boolean;
};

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
export function Changes(props: {
  timeZone: string;
  /** Where it was left by a link to the Trash, which Back returns to. */
  left: ReturnType<typeof changesLeft>;
  /** Shows a record where it is now, in the Trash or on the main screen. */
  onShowRecord: (shown: RecordShown) => void;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  const live = useLive();
  // Gone back to from the Trash, where it was left, until the list is shown so again.
  const returned = untrack(() => props.left).take();
  let returning = returned;
  const [asked, setAsked] = createSignal<Asked>({ by: returned?.by ?? null });
  const narrowed = () => asked().by;
  // Whether the list before is gone, as the one narrowed to could not be read: until one is.
  const [dropped, setDropped] = createSignal(false);
  const [connections, setConnections] = createSignal<ConnectionNamed[]>([]);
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
   * more, as one read, so the last asked wins and a narrowing meanwhile drops what a read still out
   * answers. A change has no id to place it by, so the newest are read afresh on those the
   * narrowing shows, after any read still out: the answer then holds each, once. What the last read
   * met is said under the lists, which stay as last read; narrowed, they stay until the new ones are
   * read, and go if those could not be, so no caller's changes show under another's name.
   */
  const listed = followedRead({
    async page(from: From | null): Promise<ToolResult<PageFrom<Line, From, Asked>>> {
      const about = asked();
      const first = await onePage(about, from);
      // Gone back to from the Trash, the first page reaches as far back as the list did.
      const backTo = from === null ? returning?.backTo : undefined;
      if (backTo === undefined || !first.ok) return first;
      let { items, next_cursor } = first.value;
      // Narrowed meanwhile, its answer is dropped, so no more of it is read.
      while (next_cursor !== null && asked() === about && horizonOf(items, next_cursor) > backTo) {
        const next = await onePage(about, next_cursor);
        if (!next.ok) return next;
        items = [...items, ...next.value.items];
        next_cursor = next.value.next_cursor;
      }
      return { ok: true, value: { items, next_cursor, about } };

      async function onePage(
        about: Asked,
        from: From | null,
      ): Promise<ToolResult<PageFrom<Line, From, Asked>>> {
        const { by } = about;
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
            about,
          },
        };
      }
    },
    readAgainOn: (change) => madeBy(change, narrowed()),
    unreachedSaid: "The Changes need the network.",
    onShown() {
      earlier.shown();
      linkShown();
      setDropped(false);
    },
    onFailed() {
      earlier.failed();
      if (listed.about() !== asked()) setDropped(true);
    },
  });
  // Show earlier hands the focus to the first line it brought.
  const earlier = earlierFocus({ rows: ".change-line", more: listed.more });
  /**
   * A list is about to be drawn. Gone back to from the Trash, the focus goes to the link followed,
   * unless the person has moved on while the list was read, or stays on the section's heading if
   * the link is gone. A link drawn afresh without its words, as its record was removed for good,
   * leaves the focus it held to the heading too.
   */
  function linkShown() {
    const to = returning?.link;
    const at = document.activeElement;
    const held = at?.matches(".change-link") ? at : null;
    queueMicrotask(() => {
      const heading = document.getElementById(sectionHeadingId("changes"));
      if (to !== undefined) {
        returning = null;
        const link = document.querySelector<HTMLElement>(`[data-link="${CSS.escape(to)}"]`);
        if (link === null || !focusInOrLost(heading)) return;
        link.scrollIntoView({ block: "center" });
        link.focus({ preventScroll: true });
      } else if (held && !held.isConnected) focusIfLost(heading);
    });
  }
  const problem = listed.problem;
  /** Whether there is a list to show, as narrowed now or, until that is read, as before. */
  const loaded = () => listed.answered() !== null && !dropped();
  /** Whether the list shown is the one before, the one narrowed to still out. */
  const busy = () => loaded() && listed.about() !== asked();
  /** The lines as read, each kept as the object already shown. */
  const answeredLines = createMemo<Line[]>(
    (shown) => keptAsShown(shown, listed.answered() ?? []),
    [],
  );

  /** The Connections the list can be narrowed to: this Context's, and any seen in it, ended or not. */
  const connectionOptions = () => {
    const named = new Map(
      [...(returned?.connections ?? []), ...connections()].map(({ id, name }) => [id, name]),
    );
    for (const line of answeredLines()) {
      const caller = line.kind === "change" ? line.change.caller : line.call.caller;
      if (isConnection(caller) && !named.has(caller.id)) named.set(caller.id, caller.name);
    }
    return [...named].map(([id, name]) => ({ id, name }));
  };

  /** With nothing to show, who changed nothing: the caller the list shown was read for. */
  const nothingSaid = () => {
    const by = listed.about()?.by ?? null;
    if (by === null) return "Nothing changed here in the last 90 days.";
    if (by.kind !== "connection") {
      return `${callerName(by)} changed nothing here in the last 90 days.`;
    }
    const name = connectionOptions().find(({ id }) => id === by.id)?.name ?? "The Connection";
    return `${name} changed and read nothing here in the last 90 days.`;
  };

  /**
   * Both lists, newest first, as far back as both have been read (`horizonOf`).
   */
  const lines = (): Line[] => {
    const shown = answeredLines();
    const horizon = horizonOf(shown, listed.earlierFrom());
    return shown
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

  // What a link followed says, read out, where it leads nowhere.
  const [said, setSaid] = createSignal<{ text: string } | null>(null);
  // The link followed last wins, and none leads once the person asked for something else: Changes
  // narrowed, or left. Where its record is now is read as it is followed, never as it is drawn.
  const { read: follow } = latestRead(async (current, link: LinkFollowed | null) => {
    if (link === null) return;
    const where = await whereNow(current, callTool, link.record);
    if (!current()) return;
    if (typeof where === "string") {
      link.saysNowhere(where);
      return setSaid({ text: nowhereSaid(link.record, where) });
    }
    link.saysNowhere(null);
    const oldest = lines().at(-1);
    if (where.in === "trash" && oldest) {
      props.left.keep({
        by: narrowed(),
        connections: connectionOptions(),
        backTo: atOf(oldest),
        link: link.key,
      });
    }
    props.onShowRecord(where);
  });
  onCleanup(() => void follow(null));

  const links: Links = {
    follow: (link) => void follow(link),
    returnsTo: (key) => returning?.link === key,
  };

  function narrow(option: string) {
    void follow(null);
    returning = null;
    setAsked({ by: narrowedBy(option) });
    void listed.readAnew({ keepShown: true });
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
          {/* Each read makes these afresh, so the one narrowed to says it is chosen itself. */}
          <For each={connectionOptions()}>
            {(connection) => {
              const option = optionOf({ kind: "connection", id: connection.id });
              return (
                <option value={option} selected={option === optionOf(narrowed())}>
                  {connection.name}
                </option>
              );
            }}
          </For>
        </select>
      </label>
      <Show when={loaded()}>
        <Show
          when={lines().length > 0}
          fallback={
            <p class="settings-note" aria-busy={busy()}>
              {nothingSaid()}
            </p>
          }
        >
          <ol class="settings-box change-lines" aria-label="Changes and reads" aria-busy={busy()}>
            <For each={lines()}>
              {(line) =>
                line.kind === "change" ? (
                  <ChangeLine change={line.change} time={timeFormat} links={links} />
                ) : (
                  <ReadLine call={line.call} time={timeFormat} />
                )
              }
            </For>
          </ol>
        </Show>
        {/* Its cursor is the list's shown, so it is not offered while another is read. */}
        <Show when={!busy() && listed.more()}>
          <button
            type="button"
            class="quiet"
            onClick={(event) => {
              earlier.pressed(event.currentTarget);
              void listed.readEarlier();
            }}
          >
            Show earlier
          </button>
        </Show>
      </Show>
      <Problem message={problem()} />
      <Said words={said()} />
    </SettingsSection>
  );
}

/**
 * One change: who made it and when, and what happened, in words: each Effect the call made a line
 * of its own, and a rule's of one kind and what folded into one. A line of the list is focusable by
 * script alone, as "Show earlier" hands the focus on to it: no Tab stop of its own.
 */
function ChangeLine(props: { change: Change; time: Intl.DateTimeFormat; links: Links }) {
  return (
    <li class="change-line" data-testid="change" tabindex="-1">
      <p class="change-meta">
        {changeCaller(props.change.caller, props.change.tool)},{" "}
        {props.time.format(new Date(props.change.at))}
      </p>
      <ul class="change-effects">
        <For each={effectLines(props.change.tool, props.change.effects)}>
          {(line) => <EffectItem change={props.change} line={line} links={props.links} />}
        </For>
      </ul>
    </li>
  );
}

/**
 * One line of a change's Effects. A rule's folded opens in place to list each by its summary,
 * unless none has one, as what was removed for good has not. Its own words only open it, and it is
 * drawn open where the person goes back to a link in it.
 */
function EffectItem(props: { change: Change; line: EffectLine; links: Links }) {
  const folded = () => (props.line.kind === "folded" ? props.line : null);
  return (
    <li>
      <Switch>
        <Match when={props.line.kind === "one" && props.line}>
          {(line) => (
            <>
              <span class="change-kind">{line().words}</span>{" "}
              <EffectSummary change={props.change} effect={line().effect} links={props.links} />
            </>
          )}
        </Match>
        <Match when={folded()?.effects.every(({ summary }) => summary === "") && folded()}>
          {(line) => <span class="change-kind">{line().words}</span>}
        </Match>
        <Match when={folded()}>
          {(line) => (
            <Fold
              words={<span class="change-kind">{line().words}</span>}
              open={line().effects.some((effect) =>
                props.links.returnsTo(linkKey(props.change, effect)),
              )}
            >
              <For each={line().effects}>
                {(effect) => (
                  <li>
                    <EffectSummary change={props.change} effect={effect} links={props.links} />
                  </li>
                )}
              </For>
            </Fold>
          )}
        </Match>
      </Switch>
    </li>
  );
}

/**
 * What an Effect names, by its summary: a record linked to where it is now (section 8.6), which
 * says so after it where that is nowhere, or Praxis could not be reached to say; anything else in
 * words alone.
 */
function EffectSummary(props: { change: Change; effect: Effect; links: Links }) {
  const [nowhere, setNowhere] = createSignal<Nowhere | null>(null);
  const key = () => linkKey(props.change, props.effect);
  return (
    <Show when={recordNamed(props.effect)} fallback={props.effect.summary}>
      {(record) => {
        const follow = () =>
          props.links.follow({ record: record(), key: key(), saysNowhere: setNowhere });
        return (
          <>
            {/* A tab of its own opens on the main screen: where the record is, is not known yet. */}
            <a
              href="/"
              class="change-link"
              data-link={key()}
              onClick={(event) => followed(event, follow)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.repeat || !plainKey(event)) return;
                // Held, it presses nothing where the link leads, as the Trash's Restore.
                spendKey(event);
                follow();
              }}
            >
              <span class="change-summary">{record().summary}</span>
            </a>
            <Show when={nowhere()}>{(why) => `, ${NOWHERE[why()]}`}</Show>
          </>
        );
      }}
    </Show>
  );
}

/** One read by a Connection: what it did, and how many records came back or what it was answered. */
function ReadLine(props: { call: ConnectionCall; time: Intl.DateTimeFormat }) {
  return (
    <li class="change-line" data-testid="connection-read" tabindex="-1">
      <p class="change-meta">
        {callerName(props.call.caller)}, {props.time.format(new Date(props.call.at))}
      </p>
      <p class="change-read">{readWords(props.call)}</p>
    </li>
  );
}
