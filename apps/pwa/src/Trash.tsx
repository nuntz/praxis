import type { RecordKind, RecordNamed, TrashItem } from "@praxis/domain";
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { Problem, SaidRow, SettingsGroup } from "./design/SettingRows.tsx";
import { type Current, latestRead } from "./latest-read.ts";
import { focusOnMarking, MarkedLine, marksSentOnLeaving } from "./leaving.tsx";
import { useLive } from "./live-context.ts";
import { openSettings } from "./place.ts";
import { SettingsSection, sectionChanges } from "./SettingsSection.tsx";
import { type CallTool, needsNetwork, useCallTool } from "./tools.ts";

/** What each kind of record is called, in the glossary's words, one and many. */
const KIND: Record<RecordKind, string> = {
  entry: "Entry",
  task: "Task",
  project: "Project",
  person: "Person",
};
const KIND_PLURAL: Record<RecordKind, string> = {
  entry: "Entries",
  task: "Tasks",
  project: "Projects",
  person: "Persons",
};

/** Said wherever something is removed for good: a file the person downloaded is out of reach. */
export const DOWNLOADED =
  "Praxis cannot reach a file you downloaded, such as an Export: what is removed here stays in it.";

/**
 * Said beside it in the Trash (section 3.8): the Conversation keeps what the Agent quoted of a
 * record removed for good, dropped only when the person clears it, whole.
 */
const QUOTED =
  "The Conversation keeps what the Agent quoted of a record removed here until you clear it, in this Context's settings.";

/** Said by the screen when the removals marked could not be sent as the Trash was left (ADR 0027). */
export const NOTHING_REMOVED = "Praxis could not be reached: nothing was removed for good.";

/** Said when only some of them could be. */
const NOT_ALL_REMOVED =
  "Praxis could not be reached: some of what you marked was not removed for good.";

/** How an item is marked to be removed for good on leaving: by emptying the Trash, by itself, or not. */
type Mark = "emptying" | "one" | null;

/** What a restore said, standing where its item was: before the item that followed it, or last. */
type Said = { said: string; before: string | null };

/** The record the Trash is to show once read, by itself or gone with another, by its id. */
const [toShow, setToShow] = createSignal<string | null>(null);

/**
 * Open the Trash at a record deleted, by itself or with another, as a Run's fold leads there: its
 * item's Restore takes the focus, the earlier items read until it is shown.
 */
export function showInTrash(id: string) {
  setToShow(id);
  openSettings("trash");
}

/**
 * The current Context's Trash (section 8.6): each item, what went with it and when it will be
 * removed for good, read a page at a time. An item is restored whole. Removing one for good, or
 * emptying the Trash, only marks what would go, and the removals are sent when the Trash is left
 * (ADR 0027): by another section of Settings, by closing Settings or by switching Context, never
 * by the app being hidden. Each is the person's to take back meanwhile. The list is read again on
 * every change, since any delete, restore or removal changes it.
 */
export function Trash(props: {
  timeZone: string;
  /** Says what the screen must say once the Trash is no longer shown to say it. */
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  const live = useLive();
  const [items, setItems] = createSignal<TrashItem[] | null>(null);
  /** The cursor to the earlier items, or null once every one is shown. */
  const [earlierFrom, setEarlierFrom] = createSignal<string | null>(null);
  // What the last read met: in place of the list unread, and under it once read.
  const [problem, setProblem] = createSignal<string | null>(null);
  const changes = sectionChanges();
  /** The record id of the item whose restore is out, if one is. */
  const [restoring, setRestoring] = createSignal<string | null>(null);
  /** While the Trash is to be emptied on leaving: the `deleted_at` of the newest item it showed. */
  const [emptyingUpTo, setEmptyingUpTo] = createSignal<string | null>(null);
  /**
   * The items marked to be removed for good on leaving, by their record's id: leaving the Trash
   * sends them, and the emptying, but for those the emptying removes.
   */
  const markedOneByOne = (marked: ReadonlySet<string>) => {
    const upTo = emptyingUpTo();
    return (items() ?? [])
      .filter((item) => marked.has(item.record.id) && (upTo === null || item.deleted_at > upTo))
      .map((item) => item.record.id);
  };
  const marks = marksSentOnLeaving<string>({
    sends: (marked) => {
      const upTo = emptyingUpTo();
      return [
        ...(upTo === null ? [] : [() => callTool("empty_trash", { up_to: upTo })]),
        ...markedOneByOne(marked).map((id) => () => callTool("remove_for_good", { id })),
      ];
    },
    inWords: (marked) => {
      const oneByOne = markedOneByOne(marked).length;
      const named = [
        ...(emptyingUpTo() === null ? [] : ["the Trash to empty"]),
        ...(oneByOne === 0
          ? []
          : [
              oneByOne === 1
                ? "an item to remove for good"
                : `${oneByOne} items to remove for good`,
            ]),
      ];
      return named.length === 0 ? null : named.join(" and ");
    },
    onClear: () => setEmptyingUpTo(null),
    unsent: { nothing: NOTHING_REMOVED, notAll: NOT_ALL_REMOVED },
    onProblem: (message) => props.onProblem(message),
  });
  const [said, setSaid] = createSignal<Said | null>(null);
  const dates = {
    deleted: new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      timeZone: props.timeZone,
    }),
    stays: new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: props.timeZone,
    }),
  };

  /**
   * Read the newest items afresh, as many pages as were shown, or the next page of earlier ones.
   * A read overtaken by a later one is dropped, so the list shows the last the Context said.
   */
  const listed = latestRead(async (current, earlier: boolean) => {
    const shown = items() ?? [];
    let cursor = earlier ? earlierFrom() : null;
    if (earlier && cursor === null) return;
    const read: TrashItem[] = earlier ? [...shown] : [];
    try {
      do {
        const result = await callTool("list_trash", cursor === null ? {} : { cursor });
        if (!current()) return;
        if (!result.ok) return setProblem(result.error.message);
        read.push(...result.value.items);
        cursor = result.value.next_cursor;
      } while (!earlier && cursor !== null && read.length < shown.length);
      setProblem(null);
      setItems(keptAsShown(shown, read));
      setEarlierFrom(cursor);
    } catch (error) {
      if (!current()) return;
      setProblem(needsNetwork(error, "The Trash needs the network."));
    }
  });

  onMount(async () => {
    await live.ready;
    await listed.read(false);
  });
  // The item a record shown from elsewhere is in, its Restore taking the focus once drawn.
  const [shownItem, setShownItem] = createSignal<string | null>(null);
  createEffect(() => {
    const id = toShow();
    const read = items();
    if (id === null || read === null) return;
    const item = read.find(
      (each) => each.record.id === id || each.went_with.some((record) => record.id === id),
    );
    if (item) {
      setToShow(null);
      setShownItem(item.record.id);
      // Once only: a row drawn afresh by a later read leaves the focus where it is.
      return queueMicrotask(() => setShownItem(null));
    }
    // Not among those shown: read on until it is, or until there is nothing earlier.
    if (earlierFrom() !== null) void listed.read(true);
    else setToShow(null);
  });
  onCleanup(
    live.listen({ changed: () => listed.read(false), readAfresh: () => listed.read(false) }),
  );
  /** How an item is marked to be removed for good on leaving: by emptying, by itself, or not. */
  function markOf(item: TrashItem): Mark {
    const upTo = emptyingUpTo();
    if (upTo !== null && item.deleted_at <= upTo) return "emptying";
    return marks.has(item.record.id) ? "one" : null;
  }

  function setMark(id: string, on: boolean) {
    setSaid(null);
    marks.mark(id, on);
  }

  /**
   * Bring an item back, whole. What it brought back is said where it stood, and takes the focus;
   * a refusal leaves the focus on Restore, with the problem said.
   */
  async function restore(item: TrashItem) {
    // Pressed again while one is on its way, it asks nothing more.
    if (restoring() !== null) return;
    setSaid(null);
    setRestoring(item.record.id);
    try {
      const restored = await changes.change("trash", () =>
        callTool("restore", { id: item.record.id }),
      );
      if (restored === null) return;
      const shown = items() ?? [];
      const at = shown.findIndex((each) => each.record.id === item.record.id);
      marks.mark(item.record.id, false);
      setItems(shown.filter((each) => each.record.id !== item.record.id));
      setSaid({
        said: restoredWords(restored.record),
        before: shown[at + 1]?.record.id ?? null,
      });
      document.getElementById(saidId)?.focus();
      // A read still out answers from before the restore, so it is sent again.
      listed.changed();
      void listed.read(false);
    } finally {
      setRestoring(null);
    }
  }

  const saidId = createUniqueId();
  let emptyButton: HTMLButtonElement | undefined;
  // Emptied, the focus goes to Keep them, which gives it back to Empty the Trash.
  const keepThemRef = focusOnMarking(() => emptyingUpTo() !== null);

  /** The rows: each item, and what a restore said where the item it brought back stood. */
  const rows = createMemo(() => {
    const shown = items() ?? [];
    const line = said();
    if (line === null) return shown;
    const at =
      line.before === null ? -1 : shown.findIndex((each) => each.record.id === line.before);
    const index = at === -1 ? shown.length : at;
    return [...shown.slice(0, index), line, ...shown.slice(index)];
  });

  return (
    <SettingsSection note="What is deleted stays here 30 days, then it is removed for good. Restoring it brings back everything that went with it.">
      <Show when={items()} fallback={<Problem message={problem()} />}>
        {(listedItems) => (
          <>
            <Show when={emptyingUpTo() !== null && listedItems().length > 0}>
              <MarkedLine
                says="Everything in the Trash now is removed for good when you leave the Trash."
                keep="Keep them"
                keepRef={keepThemRef}
                onKeep={() => {
                  setSaid(null);
                  marks.clear();
                  emptyButton?.focus();
                }}
              />
            </Show>
            <SettingsGroup
              heading="In the Trash"
              problem={changes.problemAt("trash") ?? problem()}
              list={{
                each: rows(),
                // Said once nothing is left, beside what a restore said where the last item stood.
                none: listedItems().length === 0,
                empty: "The Trash is empty.",
                row: (row) =>
                  "said" in row ? (
                    <SaidRow id={saidId} said={row.said} />
                  ) : (
                    <TrashRow
                      item={row}
                      dates={dates}
                      mark={markOf(row)}
                      restoring={restoring() === row.record.id}
                      shown={shownItem() === row.record.id}
                      onRestore={() => void restore(row)}
                      onMark={(on) => setMark(row.record.id, on)}
                    />
                  ),
              }}
              below={
                <Show when={listedItems().length > 0}>
                  <Show when={earlierFrom() !== null}>
                    <button
                      type="button"
                      class="quiet"
                      onClick={() => {
                        setSaid(null);
                        void listed.read(true);
                      }}
                    >
                      Show earlier
                    </button>
                  </Show>
                  <p class="settings-note">
                    {DOWNLOADED} {QUOTED}
                  </p>
                  <Show when={emptyingUpTo() === null}>
                    <button
                      ref={emptyButton}
                      type="button"
                      class="quiet"
                      onClick={() => {
                        // Up to the newest delete shown: one made after it, unseen, stays.
                        const newest = listedItems()[0];
                        if (!newest) return;
                        setSaid(null);
                        setEmptyingUpTo(newest.deleted_at);
                      }}
                    >
                      Empty the Trash
                    </button>
                  </Show>
                </Show>
              }
            />
          </>
        )}
      </Show>
    </SettingsSection>
  );
}

/**
 * One item: what was deleted, Restore, what went with it and when, and at the row's end, apart
 * from Restore, Remove for good or the mark that it will be. Each act is described by the record
 * line, so a list of buttons tells them apart.
 */
function TrashRow(props: {
  item: TrashItem;
  dates: { deleted: Intl.DateTimeFormat; stays: Intl.DateTimeFormat };
  mark: Mark;
  /** Whether this item's restore is out. */
  restoring: boolean;
  /** Whether the Trash was opened at it, its Restore taking the focus. */
  shown: boolean;
  onRestore: () => void;
  onMark: (on: boolean) => void;
}) {
  const recordId = createUniqueId();
  let removeButton: HTMLButtonElement | undefined;
  let restoreButton!: HTMLButtonElement;
  createEffect(() => {
    if (!props.shown) return;
    restoreButton.scrollIntoView({ block: "center" });
    restoreButton.focus();
  });
  // Marked by itself, the focus goes to its Keep it, which gives it back to Remove for good.
  const keepRef = focusOnMarking(() => props.mark === "one");
  return (
    <li class="trash-item" data-testid="trash-item">
      <div class="trash-words">
        <p class="trash-record" id={recordId}>
          <span class="trash-kind">{KIND[props.item.record.kind]}</span> {props.item.record.summary}
        </p>
        <button
          ref={restoreButton}
          type="button"
          class="quiet"
          // Only said to be disabled while a restore is out, so it keeps the focus.
          aria-disabled={props.restoring}
          aria-describedby={recordId}
          onClick={() => {
            if (!props.restoring) props.onRestore();
          }}
        >
          Restore
        </button>
        <Show when={props.item.went_with.length > 0}>
          <p class="settings-note">
            With it: <WentWith records={props.item.went_with} />
          </p>
        </Show>
        <p class="settings-note">
          Deleted {props.dates.deleted.format(new Date(props.item.deleted_at))} · Stays until{" "}
          {props.dates.stays.format(new Date(props.item.removed_at))}
        </p>
      </div>
      <div class="trash-removal">
        <Show
          when={props.mark !== null}
          fallback={
            <button
              ref={removeButton}
              type="button"
              class="quiet"
              aria-describedby={recordId}
              onClick={() => props.onMark(true)}
            >
              Remove for good
            </button>
          }
        >
          <MarkedLine
            says="Removed for good when you leave the Trash"
            of={recordId}
            keepRef={keepRef}
            // Marked by emptying, only Keep them takes it back.
            onKeep={
              props.mark === "one"
                ? () => {
                    props.onMark(false);
                    removeButton?.focus();
                  }
                : undefined
            }
          />
        </Show>
      </div>
    </li>
  );
}

/** What a restore brought back, as said where it stood: "“Paint the hall” and 2 Tasks are back…". */
function restoredWords(item: TrashItem): string {
  const { kind, summary } = item.record;
  const named = kind === "entry" || kind === "task" ? `“${summary}”` : summary;
  const counted = new Map<RecordKind, number>();
  for (const record of item.went_with)
    counted.set(record.kind, (counted.get(record.kind) ?? 0) + 1);
  const parts = [
    named,
    ...[...counted].map(([of, n]) => `${n} ${n === 1 ? KIND[of] : KIND_PLURAL[of]}`),
  ];
  const which = new Intl.ListFormat("en", { type: "conjunction" }).format(parts);
  const where = kind === "entry" || kind === "task" ? " in the Journal" : "";
  return `${which} ${parts.length === 1 ? "is" : "are"} back${where}.`;
}

/**
 * The items as read, each kept as the object already shown where it reads the same, so a row the
 * person has the focus in stays the element it was.
 */
function keptAsShown(shown: TrashItem[], read: TrashItem[]): TrashItem[] {
  const byId = new Map(shown.map((item) => [item.record.id, item]));
  return read.map((item) => {
    const was = byId.get(item.record.id);
    return was && JSON.stringify(was) === JSON.stringify(item) ? was : item;
  });
}

/** What went with a deleted record, each named by its kind and its summary. */
function WentWith(props: { records: RecordNamed[] }) {
  return (
    <For each={props.records}>
      {(record, index) => (
        <>
          {index() > 0 && "; "}
          {KIND[record.kind]} {record.summary}
        </>
      )}
    </For>
  );
}

/**
 * What the Trash holds, as the phone's list of sections shows it: how many items its first page
 * holds, with "+" past it, or that it is empty; null unread.
 */
export async function trashListed(current: Current, callTool: CallTool): Promise<string | null> {
  const result = await callTool("list_trash", {});
  if (!current() || !result.ok) return null;
  const { items, next_cursor } = result.value;
  if (items.length === 0) return "Empty";
  return next_cursor === null ? String(items.length) : `${items.length}+`;
}
