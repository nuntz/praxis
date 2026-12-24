import type { Effect, RunCall } from "@praxis/domain";
import { Index, Show } from "solid-js";
import { answeredWords, changeHeading, deletion, recordNamed, toolWords } from "./change-words.ts";
import { type LinkFollowed, RecordLink } from "./RecordLink.tsx";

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
function toolsInWords(count: number): string {
  return count === 1 ? "1 tool" : `${count.toLocaleString()} tools`;
}

/**
 * A Run's tools, inside its fold (section 8.5): each in words, the calls of one tool in a row one
 * line with their count, how any that did not succeed were answered, and each change they made
 * under it, linked to its record.
 */
export function ToolsUsed(props: {
  calls: RunCall[];
  /** Follow a change's link to where its record is now. */
  onFollow: (link: LinkFollowed) => void;
}) {
  return (
    // biome-ignore lint/a11y/noRedundantRoles: drawn with no bullets, a list is no longer one to Safari and VoiceOver unless it says so.
    <ul role="list" aria-label="Tools used">
      <Index each={inRows(props.calls)}>
        {(calls) => <ToolLine calls={calls()} onFollow={props.onFollow} />}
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
  onFollow: (link: LinkFollowed) => void;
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
            {(effect) => <ChangeLine tool={tool()} effect={effect()} onFollow={props.onFollow} />}
          </Index>
        </ul>
      </Show>
    </li>
  );
}

/**
 * One change a call made, as what happened to the record, "Deleted: Return the drill", linked to
 * where the record is now. One the Run itself removed for good has no link: it is nowhere.
 */
function ChangeLine(props: {
  tool: string;
  effect: Effect;
  onFollow: (link: LinkFollowed) => void;
}) {
  const linked = () =>
    deletion(props.tool, props.effect) === "for_good" ? null : recordNamed(props.effect);
  return (
    <li>
      {changeHeading(props.tool, props.effect)}:{" "}
      <Show when={linked()} fallback={<span>{props.effect.summary}</span>}>
        {(record) => (
          <RecordLink record={record()} onFollow={props.onFollow}>
            {record().summary}
          </RecordLink>
        )}
      </Show>
    </li>
  );
}
