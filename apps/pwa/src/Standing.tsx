import {
  type Entry,
  STANDING_CEILING,
  standingSize,
  summarizeWords,
  type ToolResult,
} from "@praxis/domain";
import { type ImageLoading, imageLoadingIn } from "@praxis/domain/markdown";
import { createMemo, createSignal, createUniqueId, type JSX, Show } from "solid-js";
import {
  ChangeButton,
  Problem,
  placeBefore,
  SaidRow,
  SettingsGroup,
} from "./design/SettingRows.tsx";
import { followedRead } from "./followed-read.ts";
import type { Current } from "./latest-read.ts";
import { contextCopy, readFromCopy } from "./offline-copy.ts";
import { online } from "./online.ts";
import { listedCount, SettingsSection, sectionChanges } from "./SettingsSection.tsx";
import { type CallTool, useCallTool, useContextId } from "./tools.ts";
import { Words } from "./Words.tsx";

const characters = (count: number) => count.toLocaleString();

/**
 * The Context's Standing Entries, every page of them: the list is the full one, which the ceiling
 * keeps short. The first refusal answers for the whole read, and no more pages are read once the
 * read it runs in is overtaken (`current`, as `followedRead()` gives it), whose answer is dropped.
 */
async function readStanding(current: Current, callTool: CallTool): Promise<ToolResult<Entry[]>> {
  const read: Entry[] = [];
  let cursor: string | null | undefined;
  do {
    const result = await callTool("list_entries", {
      standing: true,
      ...(cursor ? { cursor } : {}),
    });
    if (!result.ok) return result;
    read.push(...result.value.items);
    cursor = result.value.next_cursor;
  } while (cursor && current());
  return { ok: true, value: read };
}

/** How many Entries stand, as the phone's list of sections shows it, or null unread. */
export async function standingListed(current: Current, callTool: CallTool): Promise<string | null> {
  const result = await readStanding(current, callTool);
  return result.ok ? listedCount(result.value.length) : null;
}

/** An Entry unmarked here, said where its row stood: before the row that followed it, or last. */
type Unmarked = { entry: Entry; before: string | null };

/** The id of an Entry's Unmark, which takes the focus once the Entry is marked standing again. */
const unmarkId = (id: string) => `unmark-${id}`;

/**
 * The current Context's Standing Entries (section 8.6): the full list, newest first, with how much
 * of the ceiling they take. An Entry is marked standing from the Journal and unmarked from either.
 * Unmarked here, it is said where it stood until the person's next act, with a way to mark it
 * standing again. The list is read again on every change, since an edit, a delete or a restore can
 * change it.
 */
export function Standing(props: {
  timeZone: string;
  /** The section's note in place of its own, as the Offline Copy's list says it needs the network. */
  note?: JSX.Element;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  // Read again on every change. What the read met is said in place of the list; an unmarking's
  // refusal is said by its group (`problemAt`).
  const {
    answered: entries,
    problem,
    amend,
  } = followedRead({
    read: (current) => readStanding(current, callTool),
    // With no network the list is the Offline Copy's, as last fetched (section 8.8).
    offline: () => contextCopy(contextId)?.standing ?? null,
  });
  const { change, problemAt } = sectionChanges();
  const dateFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: props.timeZone,
  });
  const size = () => (entries() ?? []).reduce((sum, entry) => sum + standingSize(entry.words), 0);

  const byId = (id: string) => (entries() ?? []).find((entry) => entry.id === id);
  const [unmarked, setUnmarked] = createSignal<Unmarked | null>(null);
  const saidId = createUniqueId();

  /**
   * The rows: each Entry by its id, so a row stays the element it was, and keeps the focus, as the
   * list is read again; and the Entry unmarked, where its row stood.
   */
  const rows = createMemo((): (string | Unmarked)[] => {
    const ids = (entries() ?? []).map((entry) => entry.id);
    const line = unmarked();
    if (line === null) return ids;
    const index = placeBefore(ids, line.before);
    return [...ids.slice(0, index), line, ...ids.slice(index)];
  });

  /** The Entry listed after this one, or null for the last and for one no longer listed. */
  function after(id: string): string | null {
    const listed = entries() ?? [];
    const at = listed.findIndex((entry) => entry.id === id);
    return at === -1 ? null : (listed[at + 1]?.id ?? null);
  }

  /** Unmark an Entry: the line saying so takes its row's place, and the focus. */
  async function unmark(entry: Entry) {
    setUnmarked(null);
    const followedBy = after(entry.id);
    const answer = await change("standing", () => callTool("unmark_standing", { id: entry.id }));
    if (answer === null) return;
    // Where it stands now, or stood as it was pressed: the live channel can bring the change first.
    const before = byId(entry.id) ? after(entry.id) : followedBy;
    amend((shown) => shown?.filter((each) => each.id !== entry.id) ?? null);
    setUnmarked({ entry: answer.record, before });
    document.getElementById(saidId)?.focus();
  }

  /**
   * Mark the Entry unmarked standing again: back where its row stood, its Unmark takes the focus. A
   * refusal, as when the Standing Entries hold too much, leaves the line and the focus on its button.
   */
  async function markAgain(line: Unmarked) {
    const { id } = line.entry;
    const answer = await change("standing", () => callTool("mark_standing", { id }));
    if (answer === null) return;
    amend((shown) => {
      if (shown === null) return shown;
      const others = shown.filter((each) => each.id !== id);
      const index = placeBefore(
        others.map((each) => each.id),
        line.before,
      );
      return [...others.slice(0, index), answer.record, ...others.slice(index)];
    });
    // Another Entry unmarked meanwhile has the focus.
    if (unmarked() !== line) return;
    setUnmarked(null);
    document.getElementById(unmarkId(id))?.focus();
  }

  return (
    <SettingsSection
      note={
        props.note ??
        "The Agent is given these at the start of every Run here and keeps honouring them, the newer where two disagree. Mark an Entry standing from the Journal."
      }
    >
      <Show when={!problem()} fallback={<Problem message={problem()} />}>
        <Show when={entries()}>
          {(listed) => (
            <>
              <Show when={listed().length > 0}>
                <p class="settings-note" data-testid="standing-size">
                  {characters(size())} of {characters(STANDING_CEILING)} characters
                </p>
              </Show>
              <SettingsGroup
                heading="Standing Entries"
                problem={problemAt("standing")}
                list={{
                  each: rows(),
                  // Said once none stands, beside the line where the last Entry stood.
                  none: listed().length === 0,
                  empty: "No Entry is standing.",
                  row: (row) =>
                    typeof row === "string" ? (
                      <Show when={byId(row)}>
                        {(entry) => (
                          <StandingRow
                            entry={entry()}
                            day={dateFormat.format(new Date(entry().at))}
                            images={
                              online() && !readFromCopy(contextId)
                                ? imageLoadingIn(entry())
                                : "never"
                            }
                            onUnmark={() => unmark(entry())}
                          />
                        )}
                      </Show>
                    ) : (
                      <SaidRow
                        id={saidId}
                        said={`“${summarizeWords(row.entry.words)}” is no longer standing.`}
                        act={
                          <ChangeButton
                            class="quiet"
                            aria-describedby={saidId}
                            onPress={() => markAgain(row)}
                          >
                            Mark standing again
                          </ChangeButton>
                        }
                      />
                    ),
                }}
              />
            </>
          )}
        </Show>
      </Show>
    </SettingsSection>
  );
}

/** A Standing Entry: its day, its words and Unmark, described by them so each is told apart. */
function StandingRow(props: {
  entry: Entry;
  day: string;
  images: ImageLoading;
  onUnmark: () => Promise<unknown>;
}) {
  const wordsId = createUniqueId();
  return (
    <li class="standing-item" data-testid="standing-entry">
      <time class="standing-day" datetime={props.entry.at}>
        {props.day}
      </time>
      <div id={wordsId}>
        <Words words={props.entry.words} images={props.images} />
      </div>
      <div class="standing-actions">
        <ChangeButton
          id={unmarkId(props.entry.id)}
          class="quiet"
          aria-describedby={wordsId}
          onPress={props.onUnmark}
        >
          Unmark
        </ChangeButton>
      </div>
    </li>
  );
}
