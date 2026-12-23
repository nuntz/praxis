import type { CallEnd, RunEnd, ToolResult } from "@praxis/domain";
import type { RunRow } from "./run-rows.ts";

/**
 * One line per call for the platform's logs, from a Context's object or the Deployment object. It
 * carries only the tool's name, the result's code, how many Effects a write had and the time,
 * never words or names (section 2, principle 7). `tool` is null for a name no registry has.
 */
export function logCall(
  call: { tool: string | null; write: boolean },
  result: ToolResult<unknown>,
  ms: number,
): void {
  const line: Record<string, string | number> = {
    tool: call.tool ?? "unknown",
    result: result.ok ? "ok" : result.error.code,
    ms,
  };
  if (result.ok && call.write) {
    line.effects = (result.value as { effects: unknown[] }).effects.length;
  }
  console.log(JSON.stringify(line));
}

/**
 * One line as a Run's record ends, or is written already ended at the cap, so the month's spend
 * can be split and counted outside the screen (SPEC 5.8): how it ended, what started it, the
 * model, its tokens and its cost, and why when it failed, read back from the record, so the line
 * always equals it. Codes and figures alone (ADR 0010).
 */
export function logRun(run: RunRow & { ended: RunEnd }): void {
  const line: Record<string, string | number> = {
    run: run.ended,
    started_by: run.started_by,
    model: run.model,
    input: run.input_tokens,
    output: run.output_tokens,
    cacheRead: run.cache_read_tokens,
    cacheWrite: run.cache_write_tokens,
    cost: run.cost,
  };
  if (run.failure !== null) line.failure = run.failure;
  console.log(JSON.stringify(line));
}

/**
 * What a Call's line says: how it ended, its seconds and its cost, or a difference in them. One
 * going as its Context is deleted has no record to say how, since that went with the Context.
 */
export type CallLine = { how: CallEnd | "context_deleted"; seconds: number; cost: number };

/**
 * One line as a Call's row ends, or goes with its Context: how, how many seconds it was counted and
 * what it cost.
 */
export function logCallEnded(call: CallLine): void {
  console.log(JSON.stringify({ call: "ended", ...call }));
}

/**
 * One line as a late end corrects a Call's row: how it now ended, and the difference in its
 * seconds and cost, which a reader adds to the Call's earlier line, so the two equal its record.
 * It holds no id, so the earlier line can't be named and replaced.
 */
export function logCallCorrected(call: CallLine): void {
  console.log(JSON.stringify({ call: "corrected", ...call }));
}

/** One line as embedding is counted toward the month: how many texts, and what they cost. */
export function logEmbedding(texts: number, cost: number): void {
  console.log(JSON.stringify({ meaning: "embedded", texts, cost }));
}
