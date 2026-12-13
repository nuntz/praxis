import { type Entry, STANDING_CEILING, standingSize, type ToolResult } from "@praxis/domain";
import { imageLoadingIn } from "@praxis/domain/markdown";
import { type JSX, Show } from "solid-js";
import { Problem, SettingsGroup } from "./design/SettingRows.tsx";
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

/**
 * The current Context's Standing Entries (section 8.6): the full list, newest first, with how much
 * of the ceiling they take. An Entry is marked standing from the Journal and unmarked from either.
 * It is read again on every change, since an edit, a delete or a restore can change it.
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
    read,
  } = followedRead({
    read: (current) => readStanding(current, callTool),
    // With no network the list is the Offline Copy's, as last fetched (section 8.8).
    offline: () => contextCopy(contextId)?.standing ?? null,
  });
  const { change, sending, problemAt } = sectionChanges();
  const dateFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeZone: props.timeZone,
  });
  const size = () => (entries() ?? []).reduce((sum, entry) => sum + standingSize(entry.words), 0);

  async function unmark(id: string) {
    if ((await change("standing", () => callTool("unmark_standing", { id }))) !== null) {
      await read();
    }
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
                  each: listed(),
                  empty: "No Entry is standing.",
                  row: (entry) => (
                    <li class="standing-item" data-testid="standing-entry">
                      <time class="standing-day" datetime={entry.at}>
                        {dateFormat.format(new Date(entry.at))}
                      </time>
                      <Words
                        words={entry.words}
                        images={
                          online() && !readFromCopy(contextId) ? imageLoadingIn(entry) : "never"
                        }
                      />
                      <div class="standing-actions">
                        <button
                          type="button"
                          class="quiet"
                          disabled={sending()}
                          onClick={() => void unmark(entry.id)}
                        >
                          Unmark
                        </button>
                      </div>
                    </li>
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
