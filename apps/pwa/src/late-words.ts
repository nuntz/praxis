import type {
  DeploymentToolInput,
  ErrorCode,
  RecordNamed,
  ToolInput,
  ToolName,
  ToolResult,
} from "@praxis/domain";
import { type Opened, openKey } from "./open-key.ts";
import { SignInLapsed, unreachableMessage } from "./tools.ts";

/**
 * What a late refusal says: a change made from a Task's or a Project's page, refused once neither
 * a page of its record nor the page it was made from is the one shown, or from a column, Attention's
 * or the Journal's, refused once that has gone, so it names both (sections 8.3 and 8.4). Why it was
 * not made is said after, in the words its answer, or the lack of one, gave.
 */

/** Why a change was not made, or may not have been. */
export type NotMade =
  /** The tool's own answer, told by its code, never by its words. */
  | { kind: "refused"; code: ErrorCode; message: string }
  /** The network gone, or Praxis answering with no tool's answer: it may have been made. */
  | { kind: "no answer"; message: string }
  /** Nothing went through: the sign-in had lapsed, or it waits for another change's answer. */
  | { kind: "not sent"; message: string };

/** What a tool's refusal says of the change it was asked for. */
export function refusedBy(error: { code: ErrorCode; message: string }): NotMade {
  return { kind: "refused", code: error.code, message: error.message };
}

/** What a call that threw says of its change; anything but want of an answer is a fault, thrown on. */
export function unanswered(error: unknown): NotMade {
  const message = unreachableMessage(error);
  return { kind: error instanceof SignInLapsed ? "not sent" : "no answer", message };
}

/** A call's value, or why the change it asked for was not made. */
export async function madeOrNot<T>(
  answer: Promise<ToolResult<T>>,
): Promise<{ made: T } | { notMade: NotMade }> {
  try {
    const result = await answer;
    return result.ok ? { made: result.value } : { notMade: refusedBy(result.error) };
  } catch (error) {
    return { notMade: unanswered(error) };
  }
}

/**
 * What a page, a row or the line asks of Praxis: a Context's tool with its input, or a move to
 * another Context.
 */
type Asked =
  | { [N in ToolName]: { tool: N; input: ToolInput<N> } }[ToolName]
  | { tool: "move_record"; input: DeploymentToolInput<"move_record"> };

/** What a change sent from a column or a page is made to: from the Journal, an Entry too. */
export type Changed = Opened | { kind: "entry"; id: string };

/** A change sent from a Task's or a Project's page, or from a column, as its words need it. */
export type ChangeSent<Of extends Changed = Opened> = Asked & {
  /** The Task, the Project or, from the Journal, the Entry it changes. */
  of: Of;
  /** Its title or name, or an Entry's summary, as the change was sent. */
  named: string;
  /**
   * What else it names: a Person, what it waits on, the Project it is put in, the Context, or a link
   * of an Entry, as its pill names it.
   */
  other?: { kind: "task" | "project" | "person" | "context" | "link"; name: string } | undefined;
};

/** How much of the title a record had a rename says, in characters as seen. */
const TITLE_KEPT = 40;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** A title cut after the last whole word within `TITLE_KEPT`, or within a first word longer. */
function cutTitle(title: string): string {
  const characters = Array.from(graphemes.segment(title), (each) => each.segment);
  if (characters.length <= TITLE_KEPT) return title;
  // One character more tells a word that ends just there from one that goes on.
  const wordEnd = characters.slice(0, TITLE_KEPT + 1).lastIndexOf(" ");
  return `${characters.slice(0, wordEnd > 0 ? wordEnd : TITLE_KEPT).join("")}…`;
}

/** A Task's title and an Entry's summary are quoted, and any other name is not. */
function said({ kind, name }: { kind: string; name: string }): string {
  return kind === "task" || kind === "entry" ? `“${name}”` : name;
}

/** What was not done, parted at the name of the record it was to be done to. */
export type NotDoneNaming = { before: string; name: string; after: string };

/** The record a change was made to, as the words name it, for a link to where it is now. */
export function recordOfChange({ of, named }: ChangeSent<Changed>): RecordNamed {
  return { kind: of.kind, id: of.id, summary: said({ kind: of.kind, name: named }) };
}

/** What was not done, or with `maybe`, as no answer came, may not have been. */
export function notDoneWords(change: ChangeSent<Changed>, maybe: boolean): string {
  const { before, name, after } = notDoneNaming(change, maybe);
  return `${before}${name}${after}`;
}

/** The same, in its parts. */
export function notDoneNaming(change: ChangeSent<Changed>, maybe: boolean): NotDoneNaming {
  const it = said({ kind: change.of.kind, name: change.named });
  const other = change.other ? said(change.other) : "";
  const was = maybe ? "may not have been" : "was not";
  const parts = (before: string, after: string, name = it) => ({ before, name, after });
  switch (change.tool) {
    case "finish_task":
    case "finish_project":
      return parts("", ` ${was} finished.`);
    case "drop_task":
    case "drop_project":
      return parts("", ` ${was} dropped.`);
    case "delete_task":
    case "delete_project":
    case "delete_entry":
      return parts("", ` ${was} deleted.`);
    case "reopen_task":
    case "reopen_project":
      return parts("", ` ${was} reopened.`);
    case "restore":
      return parts("", ` ${was} restored.`);
    case "rename_task":
      return parts("", ` ${was} renamed “${change.input.title}”.`, `“${cutTitle(change.named)}”`);
    case "rename_project":
      return parts("", ` ${was} renamed “${change.input.name}”.`, `“${cutTitle(change.named)}”`);
    case "set_task_dates":
      return parts(
        `The ${change.input.due_date === undefined ? "Defer" : "Due"} Date of `,
        ` ${was} changed.`,
      );
    case "set_project_due_date":
      return parts("The Due Date of ", ` ${was} changed.`);
    case "set_recurrence":
    case "remove_recurrence":
      return parts("The Recurrence of ", ` ${was} changed.`);
    case "delegate_task":
      return parts("", ` ${was} Delegated to ${other}.`);
    case "take_back_task":
      return parts("", ` ${was} taken back.`);
    case "wait_on":
      return parts("", ` ${was} set to wait on ${other}.`);
    case "stop_waiting":
      return parts("The wait of ", ` on ${other} ${was} stopped.`);
    case "move_task":
      return change.input.project_id === null
        ? parts("", ` ${was} taken out of its Project.`)
        : parts("", ` ${was} put in ${other}.`);
    case "make_project_from_task":
      return parts("", ` ${was} turned into a Project.`);
    case "move_record":
      return maybe
        ? parts("", ` may not have been moved to ${other}.`)
        : parts("The move of ", ` to ${other} did not go through.`);
    case "remove_link":
      return parts(`${other} ${was} removed from `, ".");
    // The line's Put back is the one change that adds a link by itself.
    case "add_link":
      return parts(`${other} ${was} put back in `, ".");
    case "mark_standing":
      return parts("", ` ${was} marked Standing.`);
    case "unmark_standing":
      return parts("", ` ${was} unmarked Standing.`);
    case "restore_entry_version":
      return parts("", ` ${was} restored to an earlier Version.`);
    default:
      // A tool added later, until it has words of its own.
      return parts("", ` ${was} changed.`);
  }
}

/** Whether a change not made can be sent again as it was. */
export function offersAgain(change: ChangeSent<Changed>, why: NotMade): boolean {
  if (why.kind === "not sent") return true;
  if (why.kind === "no answer") {
    // The one change here not safe to repeat: had it been made, a second would make another Project.
    return change.tool !== "make_project_from_task";
  }
  // What is not found stays so; what a move refused would move must be read and confirmed again.
  return why.code !== "not_found" && change.tool !== "move_record";
}

/** Whether two changes are the same one to the same record, whatever each would change it to. */
export function sameChange(one: ChangeSent<Changed>, another: ChangeSent<Changed>): boolean {
  return changeKey(one) === changeKey(another);
}

/** Which change it is, and to which record: the same for each try at it, whatever it asks. */
export function changeKey(change: ChangeSent<Changed>): string {
  const of = openKey(change.of);
  switch (change.tool) {
    case "set_task_dates":
      return `${of} ${change.input.due_date === undefined ? "defer" : "due"}`;
    case "set_recurrence":
    case "remove_recurrence":
      return `${of} recurrence`;
    // A Task can wait on several, each wait a change of its own.
    case "wait_on":
    case "stop_waiting":
      return `${of} ${change.tool} ${openKey(change.input.on)}`;
    // Of an Entry's links, which can name one record twice, each at its span is its own.
    case "remove_link":
    case "add_link": {
      const { to, anchor } = change.input;
      const at = anchor ? `${anchor.start}-${anchor.end}` : "unanchored";
      return `${of} ${change.tool} ${"id" in to ? openKey(to) : to.name} ${at}`;
    }
    default:
      return `${of} ${change.tool}`;
  }
}
