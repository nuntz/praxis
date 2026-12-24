import type {
  Caller,
  ConnectionCall,
  ConversationToolName,
  conversationTools,
  Effect,
  EffectKind,
  ErrorCode,
  RecordKind,
  RecordNamed,
  ToolName,
  tools,
} from "@praxis/domain";

/**
 * What each kind of thing an Effect names is called, in the glossary's words: one, and several,
 * as a rule's Effects folded into one line count them.
 */
const KIND: Record<EffectKind, { one: string; several: string }> = {
  entry: { one: "Entry", several: "Entries" },
  task: { one: "Task", several: "Tasks" },
  project: { one: "Project", several: "Projects" },
  person: { one: "Person", several: "Persons" },
  context: { one: "Context", several: "Contexts" },
  held_change: { one: "Held Change", several: "Held Changes" },
  connection: { one: "Connection", several: "Connections" },
  device: { one: "Device", several: "Devices" },
  spend_cap: { one: "The spend cap", several: "spend caps" },
};

const RECORDS: ReadonlySet<EffectKind> = new Set<RecordKind>([
  "entry",
  "task",
  "project",
  "person",
]);

/**
 * What happened to what an Effect names, in the glossary's words (GLOSSARY.md, Effect): the change
 * log keeps only made, changed or deleted, so the tool of the change it is in says which. A record
 * deleted by a delete went to the Trash, and one deleted from the Trash is removed for good; a
 * Held Change made is left, and one deleted is made by the tap, cancelled, or lapsed by rule. A
 * rule's part is said, but for a lapse, which only a rule does. `count` is how many it says it of,
 * for a rule's Effects folded into one line.
 */
function happened(tool: string, effect: Effect, count: number): string {
  const byRule = effect.by === "rule" ? " by a rule" : "";
  if (effect.kind === "held_change") {
    if (effect.what === "made") return `left${byRule}`;
    if (effect.what === "deleted") {
      if (effect.by === "rule") return "lapsed";
      if (tool === "make_held_change") return "made by your tap";
      if (tool === "cancel_held_change") return "cancelled";
    }
  } else if (RECORDS.has(effect.kind)) {
    const deleted = deletion(tool, effect);
    if (deleted === "to_trash") return `sent to the Trash${byRule}`;
    if (deleted === "for_good") {
      return `removed for good${byRule}: ${count === 1 ? "its" : "their"} words are gone`;
    }
    if (effect.what === "made" && tool === "restore") return `restored from the Trash${byRule}`;
    if (effect.what === "changed" && effect.kind === "entry" && tool === "restore_entry_version") {
      return `words restored to a Version${byRule}`;
    }
  }
  return `${effect.what}${byRule}`;
}

/**
 * What a call itself changed, said by its tool, as Changes says it after the kind of what it
 * changed. A tool or a kind not here stays "changed": the Task `make_project_from_task` puts in its
 * Project, and the Entry the tap on a Held Change changed, whose log does not keep which edit it
 * was.
 */
const CHANGED: Partial<Record<EffectKind, Partial<Record<WriteToolName, string>>>> = {
  entry: {
    edit_entry: "edited",
    add_link: "link added",
    remove_link: "link removed",
    mark_standing: "marked Standing",
    unmark_standing: "no longer Standing",
  },
  task: {
    finish_task: "finished",
    drop_task: "dropped",
    reopen_task: "reopened",
    rename_task: "renamed",
    set_task_dates: "dates set",
    set_recurrence: "Recurrence set",
    remove_recurrence: "Recurrence removed",
    delegate_task: "delegated",
    take_back_task: "taken back",
    wait_on: "set Waiting",
    stop_waiting: "no longer Waiting",
    move_task: "moved",
  },
  project: {
    finish_project: "finished",
    drop_project: "dropped",
    reopen_project: "reopened",
    rename_project: "renamed",
    set_project_due_date: "Due Date set",
  },
  person: { rename_person: "renamed" },
  context: {
    set_time_zone: "time zone set",
    set_brief_time: "Brief's time set",
    set_review_time: "Review's time set",
    set_notifications: "Notifications switched",
  },
};

/**
 * What happened to what an Effect names, as Changes says it: what the call itself changed by its
 * tool, and a record moved to or from another Context, whose name the log does not hold, as moved;
 * else as `happened` has it. `among` is every Effect of its change: a unit that came back because
 * the Context it went to was deleted is made by a rule, none of it by the call, and so was not
 * moved here from another. A Run's fold does not say it so, since its line above names the tool.
 */
function said(tool: string, effect: Effect, among: Effect[], count: number): string {
  if (effect.what === "changed" && effect.by === "call") {
    const words = CHANGED[effect.kind]?.[tool as WriteToolName];
    if (words !== undefined) return words;
  }
  if (tool === "move_record" && RECORDS.has(effect.kind) && among.some(({ by }) => by === "call")) {
    const byRule = effect.by === "rule" ? " by a rule" : "";
    if (effect.what === "deleted") return `moved to another Context${byRule}`;
    if (effect.what === "made") return `moved here from another Context${byRule}`;
  }
  return happened(tool, effect, count);
}

/**
 * One Effect of a change made with this tool, as Changes says it: "Entry sent to the Trash".
 * `among` is every Effect of the change, itself included.
 */
export function effectWords(tool: string, effect: Effect, among: Effect[]): string {
  return `${KIND[effect.kind].one} ${said(tool, effect, among, 1)}`;
}

/**
 * A line of a change's Effects, with what it is of: one Effect, or a rule's Effects of one kind and
 * what folded into one, which opens in place to list each by its summary.
 */
export type EffectLine =
  | { kind: "one"; words: string; effect: Effect }
  | { kind: "folded"; words: string; effects: Effect[] };

/**
 * A change's Effects as Changes lists them, in order: each the call made one line of its own, and
 * a rule's of one kind and what that follow one another folded into one, as the 30 Tasks deleting
 * an Entry sends with it to the Trash fold into "and 30 Tasks sent to the Trash by a rule". Only
 * those together fold, so each item emptied from the Trash keeps what went with it. A rule's that
 * has none like it beside it stays a line of its own.
 */
export function effectLines(tool: string, effects: Effect[]): EffectLine[] {
  const runs: Effect[][] = [];
  // What a rule's Effects fold by: what they name the kind of, and what happened to it.
  const foldKey = (effect: Effect) => `${effect.kind} ${said(tool, effect, effects, 1)}`;
  for (const effect of effects) {
    const run = runs.at(-1);
    const joins =
      run !== undefined &&
      effect.by === "rule" &&
      run[0]?.by === "rule" &&
      foldKey(run[0]) === foldKey(effect);
    if (joins) run.push(effect);
    else runs.push([effect]);
  }
  return runs.map((run, index): EffectLine => {
    const [first] = run as [Effect, ...Effect[]];
    if (run.length === 1) {
      return { kind: "one", words: effectWords(tool, first, effects), effect: first };
    }
    const counted = `${run.length} ${KIND[first.kind].several} ${said(tool, first, effects, run.length)}`;
    return {
      kind: "folded",
      words: index === 0 ? counted : `and ${counted}`,
      effects: run,
    };
  });
}

/** Whether what an Effect is on is a record, and not a setting, a Held Change or another thing. */
export function isRecordKind(kind: Effect["kind"]): kind is RecordKind {
  return RECORDS.has(kind);
}

/**
 * The record an Effect names, where its summary can link to it: null for what is no record, as a
 * setting or a Held Change, and for a record whose summary was blanked as it was removed for good or
 * moved, which has no words to link.
 */
export function recordNamed({ kind, id, summary }: Effect): RecordNamed | null {
  return summary !== "" && isRecordKind(kind) ? { kind, id, summary } : null;
}

/** A caller as Changes names them. */
export function callerName(caller: Caller): string {
  switch (caller.kind) {
    case "hand":
      return "You";
    case "agent":
      return "The Agent";
    case "clock":
      return "The clock";
    case "connection":
    case "read_only_connection":
      return caller.name;
  }
}

/**
 * Who made a change, as its line names them: its caller, and for the person's tap on a Held
 * Change, the Agent it was made for, since its Version and edited mark name the Agent (section
 * 4.7).
 */
export function changeCaller(caller: Caller, tool: string): string {
  const name = callerName(caller);
  return tool === "make_held_change" ? `${name}, for the Agent` : name;
}

/** The tools of a Context and of its Conversation that read. */
type ReadToolName =
  | { [N in ToolName]: (typeof tools)[N]["kind"] extends "read" ? N : never }[ToolName]
  | {
      [N in ConversationToolName]: (typeof conversationTools)[N]["kind"] extends "read" ? N : never;
    }[ConversationToolName];

/**
 * What each read did, in words, as a Connection's read in Changes says it. Every read tool has its
 * own, so a new one says what it does. A Connection is offered no Conversation tool, but one it
 * asks for anyway is kept with its refusal.
 */
const READ: Record<ReadToolName, string> = {
  get_entry: "Read an Entry",
  list_entries: "Listed Entries",
  list_entry_versions: "Listed an Entry's Versions",
  get_task: "Read a Task",
  list_tasks: "Listed Tasks",
  get_project: "Read a Project",
  list_projects: "Listed Projects",
  get_person: "Read a Person",
  list_persons: "Listed Persons",
  get_settings: "Read the Context's settings",
  view_attention: "Viewed Attention",
  view_ahead: "Viewed the weeks ahead",
  search: "Searched",
  list_trash: "Listed the Trash",
  list_held_changes: "Listed the Held Changes",
  list_notices: "Listed the Notices",
  list_runs: "Listed the Agent's Runs",
  get_run: "Read a Run",
  list_connection_calls: "Listed the Connections' calls",
  get_move_unit: "Read what a move would take",
  list_changes: "Listed the Changes",
  list_messages: "Read the Conversation",
};

/**
 * Each answer other than ok, said as what happened to the request, as Changes says a Connection's
 * read was answered, and short, as a Run's fold says it after its tool: "Searched · not found".
 */
const ANSWERED: Record<ErrorCode, { whole: string; short: string }> = {
  not_found: { whole: "what it asked for is not there", short: "not found" },
  invalid_input: { whole: "the request was malformed", short: "malformed" },
  not_offered: { whole: "that tool is not offered to it", short: "not offered" },
  held: { whole: "the change waits for your tap", short: "waits for your tap" },
  stale: {
    whole: "it asked of words that have changed since",
    short: "of words changed since",
  },
  refused: { whole: "the request was refused", short: "refused" },
};

/**
 * One read by a Connection, as Changes says it: what it did, and how many records came back or
 * what it was answered, "Searched: 3 records".
 */
export function readWords(call: ConnectionCall): string {
  if (call.tool === null) return "Called a tool Praxis does not have";
  const did = Object.hasOwn(READ, call.tool)
    ? READ[call.tool as ReadToolName]
    : `Read with ${call.tool}`;
  const answered =
    call.result === "ok"
      ? `${call.records} ${call.records === 1 ? "record" : "records"}`
      : ANSWERED[call.result].whole;
  return `${did}: ${answered}`;
}

/** The tools of a Context that write. */
type WriteToolName = {
  [N in ToolName]: (typeof tools)[N]["kind"] extends "write" ? N : never;
}[ToolName];

/**
 * What each write did, in words, as a Run's fold names its tools (section 8.5), whose raw names
 * stay in the Run's transcript. Every write has its own, so a new one says what it does.
 */
const WROTE: Record<WriteToolName, string> = {
  record_entry: "Recorded an Entry",
  edit_entry: "Edited an Entry",
  restore_entry_version: "Restored an Entry's Version",
  delete_entry: "Deleted an Entry",
  add_link: "Added a link",
  remove_link: "Removed a link",
  mark_standing: "Marked an Entry Standing",
  unmark_standing: "Took an Entry's Standing mark off",
  add_task: "Added a Task",
  finish_task: "Finished a Task",
  drop_task: "Dropped a Task",
  reopen_task: "Reopened a Task",
  rename_task: "Renamed a Task",
  set_task_dates: "Set a Task's dates",
  set_recurrence: "Set a Recurrence",
  remove_recurrence: "Removed a Recurrence",
  delegate_task: "Delegated a Task",
  take_back_task: "Took back a Task",
  wait_on: "Set a Task waiting",
  stop_waiting: "Stopped a Task waiting",
  delete_task: "Deleted a Task",
  move_task: "Moved a Task",
  make_project_from_task: "Made a Project from a Task",
  create_project: "Made a Project",
  rename_project: "Renamed a Project",
  set_project_due_date: "Set a Project's Due Date",
  finish_project: "Finished a Project",
  drop_project: "Dropped a Project",
  reopen_project: "Reopened a Project",
  delete_project: "Deleted a Project",
  create_person: "Made a Person",
  rename_person: "Renamed a Person",
  delete_person: "Deleted a Person",
  set_time_zone: "Set the time zone",
  set_brief_time: "Set the Brief's time",
  set_review_time: "Set the Review's time",
  set_notifications: "Switched Notifications",
  rebuild_search_index: "Rebuilt the search index",
  clear_conversation: "Cleared the Conversation",
  restore: "Restored from the Trash",
  remove_for_good: "Removed from the Trash for good",
  empty_trash: "Emptied the Trash",
  make_held_change: "Made a Held Change",
  cancel_held_change: "Cancelled a Held Change",
};

/** A tool a Run called, in words: what it does, or that Praxis has no tool of that name. */
export function toolWords(tool: string): string {
  if (Object.hasOwn(WROTE, tool)) return WROTE[tool as WriteToolName];
  if (Object.hasOwn(READ, tool)) return READ[tool as ReadToolName];
  return "Called a tool Praxis does not have";
}

/** A call's answer as a Run's fold says it after its tool, one still running included. */
const answeredShort = (code: ErrorCode | "running") =>
  code === "running" ? "still running" : ANSWERED[code].short;

/**
 * How the calls of one line of a Run's fold were answered, each answer other than ok said once:
 * for one call, its answer, "not found"; for several, how many had each, "2 not found, 1
 * refused". Null when every one was ok.
 */
export function answeredWords(results: (ErrorCode | "ok" | "running")[]): string | null {
  const counts = new Map<ErrorCode | "running", number>();
  for (const result of results) {
    if (result !== "ok") counts.set(result, (counts.get(result) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  const said = [...counts].map(([code, count]) => ({ code, count }));
  if (results.length === 1) return said.map(({ code }) => answeredShort(code)).join(", ");
  return said.map(({ code, count }) => `${count} ${answeredShort(code)}`).join(", ");
}

/**
 * What happened to what an Effect names, as a Run's fold leads its line with it: "Recorded" for an
 * Entry made, "Added" for a Task, a Project or a Person made, "Changed", "Deleted" for one sent to
 * the Trash and "Removed for good" from it, else in `happened`'s words for the tool of its call;
 * "by a rule" where a rule made it.
 */
export function changeHeading(tool: string, effect: Effect): string {
  const byRule = effect.by === "rule" ? " by a rule" : "";
  const deleted = deletion(tool, effect);
  if (deleted === "to_trash") return `Deleted${byRule}`;
  if (deleted === "for_good") return `Removed for good${byRule}`;
  if (RECORDS.has(effect.kind) && effect.what === "made" && tool !== "restore") {
    return `${effect.kind === "entry" ? "Recorded" : "Added"}${byRule}`;
  }
  const words = happened(tool, effect, 1);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Where a record an Effect names went, deleted with this tool: to the Trash, where its Restore is,
 * as any delete sends one, or out of it for good; null for any other change.
 */
export function deletion(tool: string, effect: Effect): "to_trash" | "for_good" | null {
  if (!RECORDS.has(effect.kind) || effect.what !== "deleted") return null;
  if (tool.startsWith("delete_") || tool === "make_held_change") return "to_trash";
  if (tool === "remove_for_good" || tool === "empty_trash") return "for_good";
  return null;
}
