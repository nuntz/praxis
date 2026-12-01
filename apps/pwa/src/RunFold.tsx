import type { Effect, RunCall } from "@praxis/domain";
import { createSignal, Index, Show } from "solid-js";
import { answeredWords, changeHeading, deletion, toolWords } from "./change-words.ts";
import { inTrash } from "./in-trash.ts";
import { recordAnchor } from "./Journal.tsx";
import { latestRead } from "./latest-read.ts";
import { sectionAddress } from "./place.ts";
import { useCallTool } from "./tools.ts";

/**
 * Where a record a Run named is shown: an Entry or a Task in the Journal, a Project on its page in
 * Attention, a Person, who has no place of their own, in the search narrowed to them, and a record
 * deleted in the Trash, where its Restore is (ADR 0005: one way back, by ordinary means).
 */
export type RecordShown =
  | { in: "journal"; entry: string | null; anchor: string }
  | { in: "project"; id: string }
  | { in: "person"; id: string; name: string }
  | { in: "trash"; id: string };

/**
 * What a Run's fold is named by: how many tools it used, each counted once however often it was
 * called, never its calls, since a Call is spoken (GLOSSARY.md).
 */
export function toolsUsed(calls: RunCall[]): string {
  const count = new Set(calls.map((call) => call.tool)).size;
  if (count === 0) return "No tools used";
  return `${toolsInWords(count)} used`;
}

/** A count of tools in words: "1 tool", "2 tools". */
export function toolsInWords(count: number): string {
  return count === 1 ? "1 tool" : `${count.toLocaleString()} tools`;
}

/**
 * A Run's tools, inside its fold (section 8.5): each in words, the calls of one tool in a row one
 * line with their count, how any that did not succeed were answered, and each change they made
 * under it, linked to its record.
 */
export function ToolsUsed(props: {
  calls: RunCall[];
  onShowRecord: (shown: RecordShown) => void;
  /** Say words through the screen's one region (section 8.11). */
  onSay: (words: string) => void;
}) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: drawn with no bullets, a list is no longer one to Safari and VoiceOver unless it says so.
    <ul role="list" aria-label="Tools used">
      <Index each={inRows(props.calls)}>
        {(calls) => (
          <ToolLine calls={calls()} onShowRecord={props.onShowRecord} onSay={props.onSay} />
        )}
      </Index>
    </ul>
  );
}

/** The calls of one tool in a row, together: 15 edits one after another are one line. */
function inRows(calls: RunCall[]): [RunCall, ...RunCall[]][] {
  const rows: [RunCall, ...RunCall[]][] = [];
  for (const call of calls) {
    const row = rows.at(-1);
    if (row && row[0].tool === call.tool) row.push(call);
    else rows.push([call]);
  }
  return rows;
}

function ToolLine(props: {
  calls: [RunCall, ...RunCall[]];
  onShowRecord: (shown: RecordShown) => void;
  onSay: (words: string) => void;
}) {
  const tool = () => props.calls[0].tool;
  const said = () => {
    const times = props.calls.length;
    const answered = answeredWords(props.calls.map((call) => call.result));
    return [toolWords(tool()), ...(times > 1 ? [`${times} times`] : []), answered]
      .filter((each) => each !== null)
      .join(" · ");
  };
  const effects = () => props.calls.flatMap((call) => call.effects);
  return (
    <li class="run-call">
      <span>{said()}</span>
      <Show when={effects().length > 0}>
        {/* biome-ignore lint/a11y/noRedundantRoles: drawn with no bullets, a list is no longer one to Safari and VoiceOver unless it says so. */}
        <ul role="list" aria-label="Changes">
          <Index each={effects()}>
            {(effect) => (
              <ChangeLine
                tool={tool()}
                effect={effect()}
                onShowRecord={props.onShowRecord}
                onSay={props.onSay}
              />
            )}
          </Index>
        </ul>
      </Show>
    </li>
  );
}

/**
 * One change a call made, as what happened to the record, "Deleted: Return the drill", linked to
 * where it is shown. A record deleted since removed for good, or restored, has left the Trash: its
 * link followed says so in words, as an Entry's link to a record in the Trash says it is deleted.
 */
function ChangeLine(props: {
  tool: string;
  effect: Effect;
  onShowRecord: (shown: RecordShown) => void;
  onSay: (words: string) => void;
}) {
  const callTool = useCallTool();
  const [leftTrash, setLeftTrash] = createSignal(false);
  const shown = () => recordShown(props.tool, props.effect);

  // The link followed last wins: one followed before it, its Trash still being read, does nothing.
  const { read: follow } = latestRead(async (current, to: RecordShown) => {
    if (to.in !== "trash") return props.onShowRecord(to);
    // Where the Trash cannot be read, it is opened all the same, and says why it cannot show it.
    const trashed = await inTrash(current, callTool, to.id).catch(() => null);
    if (!current()) return;
    if (trashed === false) {
      // Shown where the focus stays, and said, each time the link is followed.
      setLeftTrash(true);
      return props.onSay(`${props.effect.summary} is no longer in the Trash.`);
    }
    setLeftTrash(false);
    props.onShowRecord(to);
  });

  return (
    <li>
      {changeHeading(props.tool, props.effect)}:{" "}
      <Show when={shown()} fallback={<span>{props.effect.summary}</span>}>
        {(to) => (
          <a
            href={addressOf(to())}
            onClick={(event) => {
              event.preventDefault();
              void follow(to());
            }}
          >
            {props.effect.summary}
          </a>
        )}
      </Show>
      <Show when={leftTrash()}>, no longer in the Trash</Show>
    </li>
  );
}

/** Where a change leads: a record's place, or for one deleted, the Trash; null for anything else. */
function recordShown(tool: string, effect: Effect): RecordShown | null {
  const { kind, id } = effect;
  if (kind !== "entry" && kind !== "task" && kind !== "project" && kind !== "person") return null;
  // Removed for good, it has no place left to show it.
  if (effect.what === "deleted")
    return deletion(tool, effect) === "to_trash" ? { in: "trash", id } : null;
  if (kind === "project") return { in: "project", id };
  if (kind === "person") return { in: "person", id, name: effect.summary };
  return { in: "journal", entry: kind === "entry" ? id : null, anchor: recordAnchor(kind, id) };
}

/** A link's own address: the Trash's section, or the column the record is shown in. */
function addressOf(to: RecordShown): string {
  if (to.in === "trash") return sectionAddress("trash");
  if (to.in === "journal") return `#${to.anchor}`;
  return to.in === "project" ? "#attention" : "#journal";
}
