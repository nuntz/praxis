import { z } from "zod";
import { AHEAD_DAYS, type Ahead, MOST_AHEAD_DAYS } from "./ahead.ts";
import type { Attention } from "./attention.ts";
import type { CallerKind } from "./callers.ts";
import type { ConnectionCall } from "./connection-calls.ts";
import type { RunRecord } from "./conversation.ts";
import { day, daysBefore, timeZone } from "./day.ts";
import type { ChangesPage, Written } from "./effects.ts";
import { type Entry, type Page, STANDING_CEILING, type Version } from "./entry.ts";
import type { Held, HeldChange } from "./held-change.ts";
import type { MoveUnit } from "./move.ts";
import type { StandingNotice } from "./notice.ts";
import type { Person } from "./person.ts";
import type { Project } from "./project.ts";
import { newRecurrence } from "./recurrence.ts";
import { failure, type ToolResult } from "./results.ts";
import { hasWords, narrowsSearch, type SearchIndex, type SearchResults } from "./search.ts";
import { clockTime, type Settings, weekday } from "./settings.ts";
import type { Task } from "./task.ts";
import type { Removal, TrashItem } from "./trash.ts";

/** Whether a caller is offered a tool (section 4.10). */
export type Offer = "yes" | "no";

type ToolDefinition = {
  description: string;
  input: z.ZodType;
  offered: Record<CallerKind, Offer>;
} & (
  | { kind: "read" }
  | {
      kind: "write";
      /**
       * Whether it can take away or overwrite what is there, rather than only add: MCP's
       * destructive hint (section 7.3). Nothing is lost for good either way: what a write takes
       * away is put back by ordinary means.
       */
      destructive: boolean;
      /**
       * Set for a write that changes no record: no Effect and nothing in the change log, so it
       * returns what it did in place of `Written` (ADR 0007). `derived` when it changes only what
       * is derived, as rebuilding the meaning index does; `conversation` when it changes only the
       * Conversation, which is not data (section 4.12), as clearing it does.
       */
      changesNoRecord?: "derived" | "conversation";
    }
);

const toEveryCaller: Record<CallerKind, Offer> = {
  hand: "yes",
  agent: "yes",
  clock: "yes",
  connection: "yes",
  read_only_connection: "yes",
};

/** A write offered to the hand, the Agent and a Connection, and never to a reader. */
const toEveryWriter: Record<CallerKind, Offer> = {
  hand: "yes",
  agent: "yes",
  clock: "no",
  connection: "yes",
  read_only_connection: "no",
};

/** A write offered to the person's hand alone. */
const toHandOnly: Record<CallerKind, Offer> = {
  hand: "yes",
  agent: "no",
  clock: "no",
  connection: "no",
  read_only_connection: "no",
};

/**
 * The optional key every write accepts (section 4.5). A repeat from the same caller within 30
 * days returns the first result and does nothing again.
 */
const key = z.string().min(1).max(200).optional();

/** A write's input: its own fields and the key. Deployment tools' writes take it too. */
export function writeInput<S extends z.ZodRawShape>(shape: S) {
  return z.strictObject({ ...shape, key });
}

/**
 * When an Unsent write was made, as an ISO 8601 instant (section 4.6): it sets the Entry's time and
 * the Task's closing day. Offered to the hand only, and refused if in the future.
 */
const madeAt = z.iso.datetime().optional();

/** Input fields offered to the person's hand alone: no other caller is given them, or may send them. */
const HAND_ONLY_FIELDS = { made_at: true } as const;

/** Days a caller's key for a write is remembered. */
export const KEY_DAYS = 30;

/** A key given at or before the instant this returns is forgotten by `at`. */
export function keysForgottenBy(at: number): number {
  return daysBefore(at, KEY_DAYS);
}

const words = z
  .string()
  .refine((value) => value.trim().length > 0, { message: "An Entry needs words." });

/** A Task's title: one line, kept exactly as given. A Task has no body. */
const title = z
  .string()
  .refine((value) => value.trim().length > 0, { message: "A Task needs a title." })
  .refine((value) => !/[\r\n]/.test(value), {
    message: "A Task's title is one line: say more in an Entry.",
  });

/** A Project's name: one line, kept exactly as given. A Project has no description. */
const name = z
  .string()
  .refine((value) => value.trim().length > 0, { message: "A Project needs a name." })
  .refine((value) => !/[\r\n]/.test(value), {
    message:
      "A Project's name is one line, and a Project has no description: say more in an Entry.",
  });

/** A Person's name: one line, kept exactly as given. Nothing else is kept about a Person. */
const personName = z
  .string()
  .refine((value) => value.trim().length > 0, { message: "A Person needs a name." })
  .refine((value) => !/[\r\n]/.test(value), {
    message:
      "A Person's name is one line, and nothing else is kept about them: say more in an Entry that Mentions them.",
  });

/** A record's id. */
const id = z.string().min(1);

/** A list's cursor, as the list gave it. */
const cursor = z.string().min(1).optional();

/** What was typed after `@` or `#`, to narrow a list to the names that hold it, for a picker. */
const named = z.string().min(1).optional();

/** What a link names: a Task or Project for a Reference, a Person for a Mention. */
const linkTarget = z.strictObject({ kind: z.enum(["task", "project", "person"]), id });

/** What a Task waits on: a Task or Project in its Context, never a Person. */
const waitTarget = z.strictObject({ kind: z.enum(["task", "project"]), id });

/** The check that a span's end comes after its start, as `refine` takes it. */
function endsAfterStart() {
  return [
    (span: { start: number; end: number }) => span.end > span.start,
    { message: "An anchor's end comes after its start." },
  ] as const;
}

/** A span of the words, in UTF-16 code units as JavaScript counts a string, end not included. */
const anchor = z
  .strictObject({ start: z.int().min(0), end: z.int().min(1) })
  .refine(...endsAfterStart());

/** A span of the words as `add_link` takes it, optionally with the text it is to span. */
const spanned = z
  .strictObject({ start: z.int().min(0), end: z.int().min(1), text: z.string().optional() })
  .refine(...endsAfterStart())
  // Text of another length could never be the words at the span, changed or not, so it is
  // malformed, not stale: a caller told to read the Entry again would only be refused again.
  .refine((span) => span.text === undefined || span.text.length === span.end - span.start, {
    message: "An anchor's text is as long as its span.",
  });

/** What a new link names: a record there is, or a new Person or Project to make in the call. */
const newLinkTarget = z.discriminatedUnion("kind", [
  linkTarget,
  z.strictObject({ kind: z.literal("new_person"), name: personName }),
  z.strictObject({ kind: z.literal("new_project"), name }),
]);

/** A link as a write takes it, kept beside the words and optionally anchored to a span of them. */
const newLink = z.strictObject({ to: newLinkTarget, anchor: anchor.optional() });

/** Tasks to make with an Entry, each with it as its Origin Entry. */
const newTasks = z.array(z.strictObject({ title })).optional();

/** The Version of an Entry's words a change to them was made against (section 4.8). */
const version = z.int().min(0);

/**
 * What a Connection is told when the words it would change are the person's (section 4.7), in
 * the refusal and in the description of each tool that can be held.
 */
export const HELD_FOR_A_CONNECTION =
  "Refused when the Entry's Author is the person: their words are changed only by them. Add a Follow-up with record_entry instead, or ask the person to make the edit.";

/**
 * What the description of each tool that can be held says (section 4.7): the Agent's call leaves
 * a Held Change, and a Connection's is refused.
 */
const HELD =
  "When the Entry's Author is the person, their words are changed only by their tap. From the Agent the call changes nothing and returns, with `held: true`, the Held Change it left for the tap, which a typed or spoken yes never makes. From a Connection it is refused: add a Follow-up with record_entry instead, or ask the person to make the edit.";

/** The Context tools. The schemas live here; the tools run inside a Context's object. */
export const tools = {
  record_entry: {
    kind: "write",
    destructive: false,
    description:
      "Record an Entry in the Journal. The words are kept exactly as given and never read for Tasks or links: each Task to make with the Entry is given in `tasks`, and has the Entry as its Origin Entry, and each link in `links`. A link to a Task or Project is a Reference and one to a Person a Mention; it may name a new Person or Project to make, and may be anchored to a span of the words. `follow_up_to` names the one earlier Entry this one continues or corrects, if any: a Follow-up. The words are never refused for a link: one naming a record not in this Context is not kept, and an anchor past the words' end is left off. Read the Entry returned for the links kept.",
    input: writeInput({
      words,
      tasks: newTasks,
      links: z.array(newLink).optional(),
      follow_up_to: id.optional(),
      made_at: madeAt,
    }),
    offered: toEveryWriter,
  },
  get_entry: {
    kind: "read",
    description: "Get one Entry by its id.",
    input: z.strictObject({ id: z.string().min(1) }),
    offered: toEveryCaller,
  },
  list_entries: {
    kind: "read",
    description:
      "List the Journal's Entries, newest first, 50 to a page. Give `standing: true` to list only the Standing Entries: those the person marked for the Agent to keep honouring.",
    input: z.strictObject({
      cursor: z.string().min(1).optional(),
      standing: z.literal(true).optional(),
    }),
    offered: toEveryCaller,
  },
  edit_entry: {
    kind: "write",
    destructive: true,
    description: `Change an Entry's words, stating the \`version\` of them read with the Entry: a change against one no longer current is \`stale\`, so read the Entry again. The words before are kept as a Version, listed by list_entry_versions. Each Task to make with the new words is given in \`tasks\`, as for record_entry; words that lose a Task's line delete no Task. Its links stay: an anchor moves with what is changed around it, and one whose span the change touches stays without one. ${HELD}`,
    input: writeInput({ id, words, version, tasks: newTasks }),
    offered: toEveryWriter,
  },
  restore_entry_version: {
    kind: "write",
    destructive: true,
    description: `Put an Entry's words back to one of its Versions, numbered \`restore\` as list_entry_versions gave it, stating the \`version\` the Entry is at, as for edit_entry. It is a new change: the words it replaces become a Version and the others stay. It makes no Task, whatever the words hold. ${HELD}`,
    input: writeInput({ id, restore: version, version }),
    offered: toEveryWriter,
  },
  delete_entry: {
    kind: "write",
    destructive: true,
    description: `Send an Entry to the Trash, from which it can be restored for 30 days. The Tasks it is the Origin Entry of go with it, open or closed, with every Occurrence of a recurring one, and so do its own References and Mentions; each Task waiting on one of them stops waiting. A Follow-up of it stays, and shows that it continues a deleted Entry; every other link to it is kept, shown as deleted until it is restored. No Entry's words change. It is never refused for what hangs off it. ${HELD}`,
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  list_entry_versions: {
    kind: "read",
    description:
      "List an Entry's Versions, newest first, 50 to a page: every earlier state of its words, each with who changed them and when. A Version covers the words only, not the links.",
    input: z.strictObject({ id, cursor }),
    offered: toEveryCaller,
  },
  add_link: {
    kind: "write",
    destructive: false,
    description:
      "Link an Entry to a Task or Project (a Reference) or to a Person (a Mention), optionally anchored to a span of its words. The words never change, so this is never held. `to` may name a new Person or Project to make, and may name one in the Trash, which is linked dormant: shown as deleted, back with it on restore, and gone once it is removed for good. An anchor given its `text` links only while the words hold that text at its span, and is refused as stale otherwise. Linking what the Entry already links changes nothing, as two links alike, to one record at one span or both with none, are one link: with no anchor given, any link to that record; given an anchor, a link at that span; given `anchor: null`, a link with no anchor.",
    input: writeInput({ entry_id: id, to: newLinkTarget, anchor: spanned.nullable().optional() }),
    offered: toEveryWriter,
  },
  remove_link: {
    kind: "write",
    destructive: true,
    description:
      "Remove the links from an Entry to a Task, Project or Person: every one with no anchor given, the one at that span given an anchor, and the one with no anchor given `anchor: null`. Two links alike, to one record at one span or both with none, are one link. The words never change, so this is never held, and the record itself stays.",
    input: writeInput({ entry_id: id, to: linkTarget, anchor: anchor.nullable().optional() }),
    offered: toEveryWriter,
  },
  mark_standing: {
    kind: "write",
    destructive: false,
    description: `Mark an Entry as a Standing Entry, which the Agent is given at the start of every Run in this Context and keeps honouring; when two disagree, the newer wins. The Agent marks one only when the person asks, recording it first in the person's words, and never unasked. The words never change, so this is never held. A Context's Standing Entries hold ${STANDING_CEILING.toLocaleString("en")} characters in all at most: a mark that would pass that is refused, with the Standing Entries in the way. Marking a Standing Entry changes nothing, and a Follow-up to one is not standing unless marked itself.`,
    input: writeInput({ id }),
    offered: { ...toEveryWriter, connection: "no" },
  },
  unmark_standing: {
    kind: "write",
    destructive: true,
    description:
      "Unmark a Standing Entry: it stays in the Journal as an ordinary Entry, and the Agent is no longer given it. The Agent unmarks one only when the person asks. Unmarking an Entry that is not standing changes nothing.",
    input: writeInput({ id }),
    offered: { ...toEveryWriter, connection: "no" },
  },
  add_task: {
    kind: "write",
    destructive: false,
    description:
      "Make a Task on an Entry that exists, which becomes its Origin Entry. Every Task is made with an Entry named: there is no Task without one.",
    input: writeInput({ entry_id: z.string().min(1), title }),
    offered: toEveryWriter,
  },
  finish_task: {
    kind: "write",
    destructive: true,
    description:
      "Finish a Task: it was done. Finishing a Finished Task changes nothing, and a Dropped one is refused until it is reopened.",
    input: writeInput({ id: z.string().min(1), made_at: madeAt }),
    offered: toEveryWriter,
  },
  drop_task: {
    kind: "write",
    destructive: true,
    description:
      "Drop a Task: the person decided not to do it. It stays where it was; dropping is not deleting. Dropping a Dropped Task changes nothing, and a Finished one is refused until it is reopened.",
    input: writeInput({ id: z.string().min(1) }),
    offered: toEveryWriter,
  },
  reopen_task: {
    kind: "write",
    destructive: true,
    description:
      "Reopen a Finished or Dropped Task, so it is open again. Reopening an open Task changes nothing.",
    input: writeInput({ id: z.string().min(1) }),
    offered: toEveryWriter,
  },
  rename_task: {
    kind: "write",
    destructive: true,
    description: "Change a Task's title. A Task has a title and no body: say more in an Entry.",
    input: writeInput({ id: z.string().min(1), title }),
    offered: toEveryWriter,
  },
  set_task_dates: {
    kind: "write",
    destructive: true,
    description:
      'Set or clear a Task\'s Due Date, its Defer Date, or both. Each is a day written YYYY-MM-DD with no time of day, or null to clear it; one left out stays as it was. Dates are never prose: resolve "next Friday" with today and the time zone from get_settings. A Task is Overdue once its Due Date has passed and Deferred until its Defer Date comes.',
    input: writeInput({
      id: z.string().min(1),
      due_date: day.nullable().optional(),
      defer_date: day.nullable().optional(),
    }).refine((input) => input.due_date !== undefined || input.defer_date !== undefined, {
      message: "Give a due_date, a defer_date or both: a day to set it, or null to clear it.",
    }),
    offered: toEveryWriter,
  },
  set_recurrence: {
    kind: "write",
    destructive: true,
    description:
      'Put a Recurrence on a Task, or change the one it has: when the Task is finished or dropped, the next Occurrence is made by rule, a new Task with the same title, Project, Recurrence, delegation and Origin Entry, and its Defer Date as many days before its Due Date as this one\'s. The rule sets the next Due Date. A schedule is every N days, every N weeks on chosen weekdays, every N months on a day of the month or the last day ("last"), or every N years, and the next Due Date is the first day on it after both the current Due Date and the day the Task was closed; it counts from the Task\'s Due Date now, so every 2 weeks runs from this week. A day the month lacks falls on its last day. An interval ("interval") is counted from the day the Task was closed. The Task must have a Due Date and be open. A change applies from the next Occurrence: this one\'s Due Date stays. Setting the rule it has changes nothing.',
    input: writeInput({ id, recurrence: newRecurrence }),
    offered: toEveryWriter,
  },
  remove_recurrence: {
    kind: "write",
    destructive: true,
    description:
      "End a Task's Recurrence: closing it makes no next Occurrence. Give the open Occurrence, which is the one holding the rule. Its Due Date stays. Removing it from a Task with none changes nothing.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  delegate_task: {
    kind: "write",
    destructive: true,
    description:
      "Delegate a Task to a Person in this Context: they are doing it, and it is no longer actionable for the person, who still tracks it. Only this call delegates: a Mention never does. The Person has no access to Praxis and nothing is sent to them. Delegating to the Person it is Delegated to changes nothing; to another hands it on. A closed Task is refused until it is reopened. The delegation ends when the Task is finished, dropped or taken back.",
    input: writeInput({ id: z.string().min(1), person_id: z.string().min(1) }),
    offered: toEveryWriter,
  },
  take_back_task: {
    kind: "write",
    destructive: true,
    description:
      "Take back a Delegated Task: no Person is doing it any more, and it is the person's to act on again. Taking back a Task no one is doing changes nothing.",
    input: writeInput({ id: z.string().min(1) }),
    offered: toEveryWriter,
  },
  wait_on: {
    kind: "write",
    destructive: false,
    description:
      "Set a Task waiting on another Task or a Project in this Context, which can be in another Project. It is not actionable while what it waits on is open, and the wait ends by itself when that one is finished or dropped. A Task can wait on several. It never waits on a Person: delegate the Task, or wait on a Task Delegated to them. Waiting locks nothing: the Task can still be finished. Waiting on what it already waits on changes nothing. A wait that would make a cycle is refused, and so is one on the Project the Task is in, since closing that Project drops the Task rather than releasing it, one on something closed, or one from a closed Task until it is reopened.",
    input: writeInput({ id, on: waitTarget }),
    offered: toEveryWriter,
  },
  stop_waiting: {
    kind: "write",
    destructive: true,
    description:
      "Stop a Task waiting on a Task or Project. Stopping a wait the Task does not have changes nothing.",
    input: writeInput({ id, on: waitTarget }),
    offered: toEveryWriter,
  },
  delete_task: {
    kind: "write",
    destructive: true,
    description:
      "Send a Task to the Trash, from which it can be restored for 30 days. Its Recurrence goes with it when it is the open Occurrence, and no next Occurrence is made: deleting is not closing, so drop a Task the person decided not to do. Each Task waiting on it stops waiting. Its Origin Entry and earlier Occurrences stay, and an Entry that References it shows the link as deleted until it is restored. It is never refused for what hangs off it.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  get_task: {
    kind: "read",
    description:
      "Get one Task by its id, with its dates, its derived state and the reason for it: the end it reached and when, or, while open, whether it is actionable, what it waits on, who it is Delegated to, the day it is Deferred until and the day it became Overdue.",
    input: z.strictObject({ id: z.string().min(1) }),
    offered: toEveryCaller,
  },
  list_tasks: {
    kind: "read",
    description:
      "List the Context's Tasks, newest first, 50 to a page, open or closed, each with its derived state. Give a state to list only the open, Finished or Dropped ones, and `named` to list only those whose title holds it, whatever its case and accents: then those whose title starts with it come first, then those with a word that starts with it, then the rest, each newest first.",
    input: z.strictObject({
      cursor,
      state: z.enum(["open", "finished", "dropped"]).optional(),
      named,
    }),
    offered: toEveryCaller,
  },
  move_task: {
    kind: "write",
    destructive: true,
    description:
      "Put a Task in a Project, move it to another, or take it out of any with a project_id of null. A Task is in one Project at most, and a Project is the only thing that contains Tasks. Moving a Task into a Project it waits on is refused, since closing that Project would drop the Task rather than release it: stop the wait first.",
    input: writeInput({ id, project_id: id.nullable() }),
    offered: toEveryWriter,
  },
  make_project_from_task: {
    kind: "write",
    destructive: true,
    description:
      "Turn a Task that turns out to have parts into a Project, in one call: a Project is made, named after the Task unless a name is given, and the Task becomes its first Task, keeping its Origin Entry. A Task has no parts: add the others to the Project.",
    input: writeInput({ id, name: name.optional() }),
    offered: toEveryWriter,
  },
  create_project: {
    kind: "write",
    destructive: false,
    description:
      "Make a Project: work made of several Tasks. It has a name and, optionally, a Due Date written YYYY-MM-DD, which says nothing about its Tasks'. It has no description: say more in an Entry. Two Projects may share a name.",
    input: writeInput({ name, due_date: day.optional() }),
    offered: toEveryWriter,
  },
  rename_project: {
    kind: "write",
    destructive: true,
    description: "Change a Project's name.",
    input: writeInput({ id, name }),
    offered: toEveryWriter,
  },
  set_project_due_date: {
    kind: "write",
    destructive: true,
    description:
      "Set a Project's Due Date, a day written YYYY-MM-DD, or clear it with null. It says nothing about its Tasks' Due Dates. Resolve \"next Friday\" with get_settings first. An open Project is Overdue once its Due Date has passed.",
    input: writeInput({ id, due_date: day.nullable() }),
    offered: toEveryWriter,
  },
  finish_project: {
    kind: "write",
    destructive: true,
    description:
      "Declare a Project Finished. It is never Finished by its Tasks running out, only by this. The Tasks still open in it are Dropped. It is never refused.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  drop_project: {
    kind: "write",
    destructive: true,
    description:
      "Drop a Project: the person decided not to do it. It stays where it was; dropping is not deleting. The Tasks still open in it are Dropped. It is never refused.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  reopen_project: {
    kind: "write",
    destructive: true,
    description:
      "Reopen a Finished or Dropped Project, so it is open again. The Tasks dropped with it stay Dropped: reopen each one wanted.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  delete_project: {
    kind: "write",
    destructive: true,
    description:
      "Send a Project to the Trash, from which it can be restored for 30 days. Nothing goes with it: its Tasks stay, Finished ones among them, and show no Project, and each Task waiting on it stops waiting. To give up the work in it, drop the Project first. An Entry that References it shows the link as deleted until it is restored. It is never refused for what hangs off it.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  get_project: {
    kind: "read",
    description:
      "Get one Project by its id, with its Due Date, its state (open, perhaps Overdue, or the end declared and when) and its Tasks, each with its derived state.",
    input: z.strictObject({ id }),
    offered: toEveryCaller,
  },
  list_projects: {
    kind: "read",
    description:
      "List the Context's Projects, newest first, 50 to a page, each with its Tasks. Give a state to list only the open, Finished or Dropped ones, and `named` to list only those whose name holds it, whatever its case and accents: then those whose name starts with it come first, then those with a word that starts with it, then the rest, each newest first.",
    input: z.strictObject({
      cursor,
      state: z.enum(["open", "finished", "dropped"]).optional(),
      named,
    }),
    offered: toEveryCaller,
  },
  create_person: {
    kind: "write",
    destructive: false,
    description:
      "Make a Person: someone the person deals with, so Entries can Mention them. A Person has a name and nothing else: say more in an Entry that Mentions them. Two Persons may share a name, and are never taken to be the same.",
    input: writeInput({ name: personName }),
    offered: toEveryWriter,
  },
  rename_person: {
    kind: "write",
    destructive: true,
    description: "Change a Person's name.",
    input: writeInput({ id, name: personName }),
    offered: toEveryWriter,
  },
  delete_person: {
    kind: "write",
    destructive: true,
    description:
      "Send a Person to the Trash, from which they can be restored for 30 days. Nothing goes with them: each open Task Delegated to them is taken back, and an Entry that Mentions them shows the Mention as deleted until they are restored. It is never refused for what hangs off them.",
    input: writeInput({ id }),
    offered: toEveryWriter,
  },
  get_person: {
    kind: "read",
    description:
      "Get one Person by their id, with the latest Entry that Mentions them, which tells two Persons with one name apart.",
    input: z.strictObject({ id }),
    offered: toEveryCaller,
  },
  list_persons: {
    kind: "read",
    description:
      "List the Context's Persons, newest first, 50 to a page, each with the latest Entry that Mentions them. Give `named` to list only those whose name holds it, whatever its case and accents: then those whose name starts with it come first, then those with a word that starts with it, then the rest, each newest first.",
    input: z.strictObject({ cursor, named }),
    offered: toEveryCaller,
  },
  get_settings: {
    kind: "read",
    description:
      "Get this Context's settings: its name, its time zone, today's date there, when the Brief and the Review come, each a time of day in that time zone, null while it is off, and whether their Notifications are switched on. Today, and so whether a Task is Overdue or Deferred, is the current day in that time zone. Use them to resolve a day such as \"next Friday\" before giving it to a tool.",
    input: z.strictObject({}),
    offered: toEveryCaller,
  },
  set_time_zone: {
    kind: "write",
    destructive: true,
    description:
      "Change this Context's time zone, a zone of the IANA database such as Europe/Paris. It moves no date, since a Due Date and a Defer Date are days: only today shifts.",
    input: writeInput({ time_zone: timeZone }),
    offered: toHandOnly,
  },
  set_brief_time: {
    kind: "write",
    destructive: false,
    description:
      "Set the time of day the Brief comes in this Context, HH:MM on the 24-hour clock in its time zone, or switch it off with null. The Brief is the Message the Agent leaves each day, unasked, saying what needs attention. Set it only when the person asks.",
    input: writeInput({ time: clockTime.nullable() }),
    offered: { ...toHandOnly, agent: "yes" },
  },
  set_review_time: {
    kind: "write",
    destructive: false,
    description:
      "Set the day of the week and the time of day the Review comes in this Context, HH:MM on the 24-hour clock in its time zone, or switch it off with a time of null. A day left out stays as it was, and switching it off keeps its day. The Review is the Message the Agent leaves each week, unasked, listing what has gone stale or been missed. Set it only when the person asks.",
    input: writeInput({ day: weekday.optional(), time: clockTime.nullable() }),
    offered: { ...toHandOnly, agent: "yes" },
  },
  set_notifications: {
    kind: "write",
    destructive: false,
    description:
      "Switch this Context's Notifications on or off: one switch for both its Brief and its Review. A Device is sent one only while Notifications are switched on there too. Switching it to what it is changes nothing.",
    input: writeInput({ on: z.boolean() }),
    offered: toHandOnly,
  },
  view_attention: {
    kind: "read",
    description:
      "What in this Context is open for the person to act on, derived by rule and the same for every caller, in five sections in this order. `due`: every open Task that is Overdue or due today, whatever else holds for it, and every open Project that is, oldest Due Date first. `newly_actionable`: actionable Tasks whose wait ended, that were taken back or whose Defer Date came in the last seven days, newest first, each with why and when it came up. `delegated`: every other Delegated Task that is neither Waiting nor Deferred, oldest delegation first. `projects`: every open Project by name, with its count of actionable Tasks, flagged with `no_open_task` when it needs a next Task or finishing. `loose`: every other actionable Task in no Project, oldest first. A Task appears once, in the first section it fits; a Project in `due` is still in `projects`. A Waiting or Deferred Task that is not due is not shown: reach it through its Project, its Entry or search.",
    input: z.strictObject({}),
    offered: toEveryCaller,
  },
  view_ahead: {
    kind: "read",
    description: `What is coming in this Context in the days after today, derived by rule and the same for every caller: the open Tasks and Projects with a Due Date, and the open Tasks with a Defer Date, from tomorrow to \`to\`, ${AHEAD_DAYS} days after today unless \`days\` asks for 1 to ${MOST_AHEAD_DAYS}. What is due today or Overdue is not ahead: it is in view_attention's \`due\`. Each item is listed \`on\` one of its days, \`which\` says whether its Due Date or its Defer Date, and a Task with both in these days is listed on each; by day, Due Dates before Defer Dates. A Recurrence's future Occurrences are listed too as \`future_occurrence\`: they do not exist yet, so they have no id and nothing can link to them or wait on them. Each is worked out from the rule of the open Occurrence it \`follows\`, as if the one before it were closed on its Due Date, or today if that has passed; an interval's would move with a later closing.`,
    input: z.strictObject({ days: z.int().min(1).max(MOST_AHEAD_DAYS).optional() }),
    offered: toEveryCaller,
  },
  search: {
    kind: "read",
    description:
      "Search this Context: one ranked list, best match first, 50 to a page, of the Entries, Tasks, Projects and Persons whose words, title or name hold every word given, and of the Entries whose words mean what the words given mean, though they may not use them. Case and accents are set aside, and the last word, with nothing after it, also finds the words it begins, as while it is typed. Nothing in the Trash and no earlier Version of an Entry is searched. Each hit gives the record's kind, id and summary, when it was made, and an excerpt with the spans that matched by words, a word given of two letters or digits or fewer marked only beside a longer word's span unless every word given is that short, none for an Entry found by meaning alone; read the record by its id. A Task hit also carries where it stands, as get_task gives it: its `due_date`, `defer_date`, `recurrence` and derived `state` with the reason. A Project hit carries its `due_date` and `state` as get_project gives them, and its `actionable_tasks` and `no_open_task` as view_attention counts them. `words_only` is null when meaning was used, and otherwise says why the list is from words alone: `missing`, no meaning index in this Deployment; `stale`, it is being built from the Journal; `unreachable`, it did not answer this time; `cap_reached`, the month's spend has reached the cap. An Entry saved a moment ago is found by words at once and by meaning shortly after. Narrow it with any of: `from` and `to`, days in the Context's time zone, both included, by when a record was made; `project_id`, to the Tasks in that Project and the Entries that Reference it or hold a Task in it; `person_id`, to the Entries that Mention that Person and the Tasks ever Delegated to them; `author`, to the Entries and Tasks whose Author that is, a Connection by its name if given. Narrowed by a Project, a Person or an Author, no Project or Person is listed. Narrowed by any of these, a range of days or one end of it alone included, `words` may be left out: then the list is every Entry and Task the narrowing holds, newest first, 50 to a page, each with its first words as the excerpt and no spans, and meaning is not asked, so `words_only` is null. With no words and no narrowing, the search is refused.",
    input: z
      .strictObject({
        words: z.string().optional(),
        from: day.optional(),
        to: day.optional(),
        project_id: id.optional(),
        person_id: id.optional(),
        author: z
          .discriminatedUnion("kind", [
            z.strictObject({ kind: z.literal("person") }),
            z.strictObject({ kind: z.literal("agent") }),
            z.strictObject({ kind: z.literal("connection"), name: z.string().min(1).optional() }),
          ])
          .optional(),
        cursor,
      })
      .refine((input) => hasWords(input) || narrowsSearch(input), {
        message: "A search needs words.",
        path: ["words"],
      })
      .refine((input) => !(input.from && input.to && input.from > input.to), {
        message: "`from` is a day on or before `to`.",
      }),
    offered: toEveryCaller,
  },
  rebuild_search_index: {
    kind: "write",
    destructive: false,
    changesNoRecord: "derived",
    description:
      "Rebuild this Context's meaning index from its Journal: every Entry is embedded afresh, which costs a little and counts toward the spend cap. Until it is done, search answers from words alone and says so. No record changes.",
    input: writeInput({}),
    offered: toHandOnly,
  },
  clear_conversation: {
    kind: "write",
    destructive: true,
    changesNoRecord: "conversation",
    description:
      "Clear this Context's Conversation: every Message, what the Agent heard, said and called, is dropped at once, and the next Message starts it afresh. up_to is the time of the newest Message the person was shown, as list_messages gives it (a person's Message as sent, a Brief or a Review as taken): it is refused, and nothing is dropped, when a Message came after it, so clearing never drops what the person did not see. A Conversation that cannot be opened, or that the Deployment has no model to open, shows no Message, and is dropped whole whatever up_to says. The Journal, the change log and the Run records stay as they were; a Run Transcript can no longer be saved of a Run before it. It is refused while a Run is going. It cannot be undone.",
    input: writeInput({ up_to: z.iso.datetime() }),
    offered: toHandOnly,
  },
  restore: {
    kind: "write",
    destructive: false,
    description:
      "Bring back from the Trash the item holding a record, given the id of any record in it: the record deleted and everything that went with it come back together, as they were. A Task whose Origin Entry is in the Trash brings that Entry back, with what went with it. Each link the delete took away comes back unless its other end has changed since: a Task moved to another Project stays there, one Delegated to someone else stays so, and a wait resumes only if the waiting Task is still open. References, Mentions and Follow-up links always come back.",
    input: writeInput({ id }),
    offered: { ...toEveryWriter, connection: "no" },
  },
  remove_for_good: {
    kind: "write",
    destructive: true,
    description:
      "Remove for good the item in the Trash holding a record, given the id of any record in it, before its 30 days are up: the record, everything deleted with it and all its Versions go, with every dormant link to it, and nothing of it is left. A Follow-up of a removed Entry becomes an ordinary Entry. Its summaries in the change log are blanked. It cannot be undone.",
    input: writeInput({ id }),
    offered: toHandOnly,
  },
  empty_trash: {
    kind: "write",
    destructive: true,
    description:
      "Remove everything in the Trash deleted at or before up_to for good, as remove_for_good does for one item. It cannot be undone. up_to is the deleted_at of the newest item the person was shown, as list_trash gives it: anything deleted after it stays in the Trash, so emptying never removes what the person did not see.",
    input: writeInput({ up_to: z.iso.datetime() }),
    offered: toHandOnly,
  },
  list_trash: {
    kind: "read",
    description:
      "List what is in the Trash, newest delete first, 50 to a page: each item is what one delete sent there, the record deleted and what went with it, with when it was deleted and when it will be removed for good, 30 days after. Nothing in the Trash is in any other read: restore an item to read or change it again.",
    input: z.strictObject({ cursor }),
    offered: toEveryCaller,
  },
  make_held_change: {
    kind: "write",
    destructive: true,
    description:
      "Make a Held Change, by the person's tap: the change the Agent asked for is made as it was shown, its words the Agent's, and the Held Change is gone. One already made, cancelled or lapsed is not found.",
    input: writeInput({ id }),
    offered: toHandOnly,
  },
  cancel_held_change: {
    kind: "write",
    destructive: true,
    description:
      "Cancel a Held Change left for the person's tap: the Entry stays as it is. The Agent cancels one when the person tells it to. One already made, cancelled or lapsed is not found.",
    input: writeInput({ id }),
    offered: { ...toHandOnly, agent: "yes" },
  },
  list_held_changes: {
    kind: "read",
    description:
      "List the Held Changes left for the person's tap, newest first, 50 to a page: each a change to or delete of an Entry the person wrote that the Agent asked for, with the Entry's words before and after and, for a delete, the Tasks that would go with it. One lapses the moment its Entry changes underneath it.",
    input: z.strictObject({ cursor }),
    offered: { ...toEveryCaller, connection: "no", read_only_connection: "no" },
  },
  list_notices: {
    kind: "read",
    description:
      "List the standing Notices: what Praxis says of its own condition until its cause is gone, such as the model's provider refusing the key, or the month's spend nearing or reaching the cap.",
    input: z.strictObject({}),
    offered: toHandOnly,
  },
  list_runs: {
    kind: "read",
    description:
      "List this Context's Run records, newest first, 50 to a page: what started each Run, when, the model, its tokens and cost, how it ended and the changes it made, by kind and id. A Run record holds none of what was said, and is kept for good: a change older than the change log's 90 days is only counted, and a Run whose Conversation was cleared keeps its record.",
    input: z.strictObject({ cursor }),
    offered: toHandOnly,
  },
  get_run: {
    kind: "read",
    description: "Get one Run record by its id, as list_runs gives it: none of what was said.",
    input: z.strictObject({ id }),
    offered: toHandOnly,
  },
  list_connection_calls: {
    kind: "read",
    description:
      "List the calls this Context's Connections made, newest first, 50 to a page, reads among them: each one's Connection, tool, time, result code and how many records came back, and none of what it sent or was given. Kept 90 days. Narrow it to one Connection by its id with `connection_id`, and to the calls of tools that read with `reads_only`.",
    input: z.strictObject({
      cursor,
      connection_id: id.optional(),
      reads_only: z.boolean().optional(),
    }),
    offered: toHandOnly,
  },
  get_move_unit: {
    kind: "read",
    description:
      "Get what moving an Entry or a Project to another Context would take, for the person to see before confirming: its whole unit, and any Task in the Trash that stops it moving. An Entry's unit is the Entry, its Follow-ups and theirs in turn, and the Tasks that came from them; a Project's is the Project, its Tasks, their Origin Entries, those Entries' Follow-ups and theirs in turn, and any other Tasks those Entries made. Nothing in the Trash is in it.",
    input: z.strictObject({ kind: z.enum(["entry", "project"]), id }),
    offered: toHandOnly,
  },
  list_changes: {
    kind: "read",
    description:
      "List what changed in this Context since a cursor, oldest first: each write's Effects, its caller and when it arrived. Without a cursor it starts from the oldest change kept. Keep the cursor it gives to ask again later. The log keeps 90 days: when `read_afresh` is true the cursor was older than that, so read what you hold afresh and ask from the new cursor. Narrow it to one caller with `caller`: the person's hand, the Agent, the clock, or a Connection by its id. With `newest_first` it lists from the newest change back, and its cursor gives the earlier ones.",
    input: z.strictObject({
      cursor: z.string().min(1).optional(),
      caller: z
        .union([
          z.strictObject({ kind: z.enum(["hand", "agent", "clock"]) }),
          z.strictObject({ kind: z.literal("connection"), id }),
        ])
        .optional(),
      newest_first: z.boolean().optional(),
    }),
    offered: toEveryCaller,
  },
} as const satisfies Record<string, ToolDefinition>;

export type ToolName = keyof typeof tools;

export const toolNames = Object.keys(tools) as ToolName[];

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(tools, name);
}

/** Whether a caller is offered a Context tool: metadata of the tool, never a prompt (4.2). */
export function isOffered(name: ToolName, caller: CallerKind): boolean {
  return tools[name].offered[caller] === "yes";
}

/** The Context tools a caller is offered, in the registry's order. */
export function offeredTo(caller: CallerKind): ToolName[] {
  return toolNames.filter((name) => isOffered(name, caller));
}

export type WriteName = {
  [N in ToolName]: (typeof tools)[N]["kind"] extends "write" ? N : never;
}[ToolName];

export function isWrite(name: string): name is WriteName {
  return isToolName(name) && tools[name].kind === "write";
}

/**
 * The writes that change no record, only what is derived or the Conversation, and return no
 * Effects (ADR 0007).
 */
export type RecordlessWriteName = {
  [N in WriteName]: (typeof tools)[N] extends { changesNoRecord: string } ? N : never;
}[WriteName];

export function isRecordlessWrite(name: string): name is RecordlessWriteName {
  return isWrite(name) && "changesNoRecord" in tools[name];
}

export type ToolInput<N extends ToolName> = z.infer<(typeof tools)[N]["input"]>;

/** What each tool returns on success. */
export type ToolOutput = {
  record_entry: Written<Entry>;
  get_entry: Entry;
  list_entries: Page<Entry>;
  edit_entry: Written<Entry> | Held;
  restore_entry_version: Written<Entry> | Held;
  delete_entry: Written<TrashItem> | Held;
  list_entry_versions: Page<Version>;
  add_link: Written<Entry>;
  remove_link: Written<Entry>;
  mark_standing: Written<Entry>;
  unmark_standing: Written<Entry>;
  add_task: Written<Task>;
  finish_task: Written<Task>;
  drop_task: Written<Task>;
  reopen_task: Written<Task>;
  rename_task: Written<Task>;
  set_task_dates: Written<Task>;
  set_recurrence: Written<Task>;
  remove_recurrence: Written<Task>;
  delegate_task: Written<Task>;
  take_back_task: Written<Task>;
  wait_on: Written<Task>;
  stop_waiting: Written<Task>;
  delete_task: Written<TrashItem>;
  get_task: Task;
  list_tasks: Page<Task>;
  move_task: Written<Task>;
  make_project_from_task: Written<Project>;
  create_project: Written<Project>;
  rename_project: Written<Project>;
  set_project_due_date: Written<Project>;
  finish_project: Written<Project>;
  drop_project: Written<Project>;
  reopen_project: Written<Project>;
  delete_project: Written<TrashItem>;
  get_project: Project;
  list_projects: Page<Project>;
  create_person: Written<Person>;
  rename_person: Written<Person>;
  delete_person: Written<TrashItem>;
  get_person: Person;
  list_persons: Page<Person>;
  get_settings: Settings;
  set_time_zone: Written<Settings>;
  set_brief_time: Written<Settings>;
  set_review_time: Written<Settings>;
  set_notifications: Written<Settings>;
  view_attention: Attention;
  view_ahead: Ahead;
  search: SearchResults;
  rebuild_search_index: SearchIndex;
  /** The Conversation is cleared: it holds no Message now. */
  clear_conversation: { conversation: "cleared" };
  restore: Written<TrashItem>;
  remove_for_good: Written<Removal>;
  empty_trash: Written<Removal>;
  list_trash: Page<TrashItem>;
  list_changes: ChangesPage;
  make_held_change: Written<HeldChange>;
  cancel_held_change: Written<HeldChange>;
  list_held_changes: Page<HeldChange>;
  list_notices: { items: StandingNotice[] };
  list_runs: Page<RunRecord>;
  get_run: RunRecord;
  list_connection_calls: Page<ConnectionCall>;
  get_move_unit: MoveUnit;
};

/**
 * Every write but one that changes no record returns `Written`, or `Held` for a held call (ADR
 * 0007): a write whose output is anything else fails the typecheck here until its definition says
 * what it changes in `changesNoRecord`.
 */
type NotWritten = {
  [N in Exclude<WriteName, RecordlessWriteName>]: ToolOutput[N] extends Written<unknown> | Held
    ? never
    : N;
}[Exclude<WriteName, RecordlessWriteName>];
export const everyWriteReportsEffects: [NotWritten] extends [never] ? true : NotWritten = true;

/** A tool's input checked against its schema, or the `invalid_input` saying what is wrong. */
export type Parsed<I> = { ok: true; input: I } | Extract<ToolResult<never>, { ok: false }>;

export function parseInput<I>(schema: z.ZodType, input: unknown): Parsed<I> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, input: parsed.data as I };
  const result = failure("invalid_input", z.prettifyError(parsed.error));
  return result as Extract<ToolResult<never>, { ok: false }>;
}

/**
 * A tool's input schema as this caller may send it: without the fields offered to the hand alone,
 * for any other caller.
 */
function inputFor(name: ToolName, caller: CallerKind): z.ZodType {
  const schema: z.ZodType = tools[name].input;
  if (caller === "hand" || !(schema instanceof z.ZodObject)) return schema;
  const handOnly = Object.keys(HAND_ONLY_FIELDS).some((field) => field in schema.shape);
  return handOnly ? schema.omit(HAND_ONLY_FIELDS) : schema;
}

/**
 * A tool's input schema as JSON Schema, as MCP lists it (section 7.3) and the Agent is given it:
 * what a caller other than the hand may send.
 */
export function inputJsonSchema(name: ToolName): Record<string, unknown> {
  return z.toJSONSchema(inputFor(name, "connection"), { io: "input" });
}

/** A tool's input checked against its schema as this caller may send it. */
export function parseToolInput<N extends ToolName>(
  name: N,
  input: unknown,
  caller: CallerKind,
): Parsed<ToolInput<N>> {
  return parseInput(inputFor(name, caller), input);
}
