import { describe, expect, test } from "bun:test";
import {
  type ConnectionCall,
  conversationToolNames,
  conversationTools,
  type Effect,
  toolNames,
  tools,
} from "@praxis/domain";
import {
  changeCaller,
  changeHeading,
  effectLines,
  effectWords,
  readWords,
  recordNamed,
} from "../src/change-words.ts";

// How Changes says what happened (section 8.6): each Effect as stored, read with the tool of the
// change it is in, in the glossary's words.

const effect = (over: Partial<Effect>): Effect => ({
  kind: "entry",
  id: "e1",
  what: "made",
  summary: "Called the plumber",
  by: "call",
  ...over,
});

/** An Effect alone in its change, as Changes says it. */
const wordsAlone = (tool: string, alone: Effect) => effectWords(tool, alone, [alone]);

describe("effectWords", () => {
  test("a record made says so", () => {
    expect(wordsAlone("record_entry", effect({}))).toBe("Entry made");
  });

  test.each([
    ["edit_entry", "entry", "Entry edited"],
    ["add_link", "entry", "Entry link added"],
    ["remove_link", "entry", "Entry link removed"],
    ["mark_standing", "entry", "Entry marked Standing"],
    ["unmark_standing", "entry", "Entry no longer Standing"],
    ["finish_task", "task", "Task finished"],
    ["drop_task", "task", "Task dropped"],
    ["reopen_task", "task", "Task reopened"],
    ["rename_task", "task", "Task renamed"],
    ["set_task_dates", "task", "Task dates set"],
    ["set_recurrence", "task", "Task Recurrence set"],
    ["remove_recurrence", "task", "Task Recurrence removed"],
    ["delegate_task", "task", "Task delegated"],
    ["take_back_task", "task", "Task taken back"],
    ["wait_on", "task", "Task set Waiting"],
    ["stop_waiting", "task", "Task no longer Waiting"],
    ["move_task", "task", "Task moved"],
    ["finish_project", "project", "Project finished"],
    ["drop_project", "project", "Project dropped"],
    ["reopen_project", "project", "Project reopened"],
    ["rename_project", "project", "Project renamed"],
    ["set_project_due_date", "project", "Project Due Date set"],
    ["rename_person", "person", "Person renamed"],
    ["set_time_zone", "context", "Context time zone set"],
    ["set_brief_time", "context", "Context Brief's time set"],
    ["set_review_time", "context", "Context Review's time set"],
    ["set_notifications", "context", "Context Notifications switched"],
  ] as const)("what %s itself changed is said by the tool", (tool, kind, words) => {
    expect(wordsAlone(tool, effect({ kind, what: "changed" }))).toBe(words);
  });

  test("anything else a call changed stays changed", () => {
    // The Task a Project is made from is put in it, which the Project's own line says.
    expect(wordsAlone("make_project_from_task", effect({ kind: "task", what: "changed" }))).toBe(
      "Task changed",
    );
    expect(wordsAlone("rename_context", effect({ kind: "context", what: "changed" }))).toBe(
      "Context changed",
    );
    // The log does not keep which edit the tap on a Held Change made.
    expect(wordsAlone("make_held_change", effect({ what: "changed" }))).toBe("Entry changed");
  });

  test("what a rule changed keeps its words, whatever the tool", () => {
    const byRule = effect({ kind: "task", what: "changed", by: "rule" });
    for (const tool of ["finish_task", "drop_task", "finish_project", "delete_person"]) {
      expect(wordsAlone(tool, byRule)).toBe("Task changed by a rule");
    }
  });

  test("a record deleted by a delete went to the Trash", () => {
    expect(wordsAlone("delete_entry", effect({ what: "deleted" }))).toBe("Entry sent to the Trash");
    expect(wordsAlone("delete_project", effect({ kind: "project", what: "deleted" }))).toBe(
      "Project sent to the Trash",
    );
    expect(wordsAlone("delete_entry", effect({ kind: "task", what: "deleted", by: "rule" }))).toBe(
      "Task sent to the Trash by a rule",
    );
    // The tap on a Held Change that deletes makes the delete the Agent asked for.
    expect(wordsAlone("make_held_change", effect({ what: "deleted" }))).toBe(
      "Entry sent to the Trash",
    );
  });

  test("a record made by a restore came back from the Trash", () => {
    expect(wordsAlone("restore", effect({}))).toBe("Entry restored from the Trash");
  });

  test("a record deleted from the Trash is removed for good, with its words", () => {
    const removed = effect({ what: "deleted", summary: "" });
    expect(wordsAlone("remove_for_good", removed)).toBe(
      "Entry removed for good: its words are gone",
    );
    expect(wordsAlone("empty_trash", { ...removed, kind: "task", by: "rule" })).toBe(
      "Task removed for good by a rule: its words are gone",
    );
  });

  test("an Entry changed by a restore of a Version has that Version's words", () => {
    expect(wordsAlone("restore_entry_version", effect({ what: "changed" }))).toBe(
      "Entry words restored to a Version",
    );
  });

  test("a Held Change is left, made by the tap, cancelled or lapsed", () => {
    const held = (over: Partial<Effect>) => effect({ kind: "held_change", ...over });
    expect(wordsAlone("edit_entry", held({}))).toBe("Held Change left");
    expect(wordsAlone("make_held_change", held({ what: "deleted" }))).toBe(
      "Held Change made by your tap",
    );
    expect(wordsAlone("cancel_held_change", held({ what: "deleted" }))).toBe(
      "Held Change cancelled",
    );
    expect(wordsAlone("edit_entry", held({ what: "deleted", by: "rule" }))).toBe(
      "Held Change lapsed",
    );
    // A tap on one lapses the others on its Entry.
    expect(wordsAlone("make_held_change", held({ what: "deleted", by: "rule" }))).toBe(
      "Held Change lapsed",
    );
  });

  test("what is no record keeps its stored words, the spend cap as the glossary writes it", () => {
    expect(wordsAlone("delete_context", effect({ kind: "context", what: "deleted" }))).toBe(
      "Context deleted",
    );
    expect(wordsAlone("set_spend_cap", effect({ kind: "spend_cap", what: "changed" }))).toBe(
      "The spend cap changed",
    );
  });
});

describe("changeCaller", () => {
  test("a change is named by its caller", () => {
    expect(changeCaller({ kind: "hand" }, "record_entry")).toBe("You");
    expect(changeCaller({ kind: "agent" }, "edit_entry")).toBe("The Agent");
    expect(changeCaller({ kind: "clock" }, "add_task")).toBe("The clock");
    expect(changeCaller({ kind: "connection", id: "c1", name: "Claude" }, "record_entry")).toBe(
      "Claude",
    );
  });

  test("the person's tap on a Held Change makes the change for the Agent", () => {
    expect(changeCaller({ kind: "hand" }, "make_held_change")).toBe("You, for the Agent");
    // A cancel is the person's own.
    expect(changeCaller({ kind: "hand" }, "cancel_held_change")).toBe("You");
  });
});

/** A change's lines as they are read: each one's words, and the summary of each Effect in it. */
const linesRead = (tool: string, effects: Effect[]) =>
  effectLines(tool, effects).map((line) =>
    line.kind === "one"
      ? { kind: line.kind, words: line.words, summary: line.effect.summary }
      : {
          kind: line.kind,
          words: line.words,
          summaries: line.effects.map(({ summary }) => summary),
        },
  );

describe("effectLines", () => {
  const task = (id: string, over: Partial<Effect> = {}) =>
    effect({ kind: "task", id, what: "deleted", summary: `Task ${id}`, by: "rule", ...over });

  test("a rule's Effects of one kind and what fold into one line, the call's stay one each", () => {
    const lines = linesRead("delete_entry", [
      effect({ what: "deleted" }),
      task("t1"),
      task("t2"),
      task("t3"),
      effect({ kind: "held_change", id: "h1", what: "deleted", summary: "Edit", by: "rule" }),
      task("t4", { what: "changed" }),
    ]);
    expect(lines).toEqual([
      { kind: "one", words: "Entry sent to the Trash", summary: "Called the plumber" },
      {
        kind: "folded",
        words: "and 3 Tasks sent to the Trash by a rule",
        summaries: ["Task t1", "Task t2", "Task t3"],
      },
      { kind: "one", words: "Held Change lapsed", summary: "Edit" },
      { kind: "one", words: "Task changed by a rule", summary: "Task t4" },
    ]);
  });

  test("a fold holds only the Effects together, so each item emptied keeps its own", () => {
    const gone = (over: Partial<Effect>) => effect({ what: "deleted", summary: "", ...over });
    const lines = linesRead("empty_trash", [
      gone({ id: "e1" }),
      gone({ kind: "task", id: "t1", by: "rule" }),
      gone({ kind: "task", id: "t2", by: "rule" }),
      gone({ id: "e2" }),
      gone({ kind: "task", id: "t3", by: "rule" }),
      gone({ kind: "task", id: "t4", by: "rule" }),
    ]);
    expect(lines.map((line) => line.words)).toEqual([
      "Entry removed for good: its words are gone",
      "and 2 Tasks removed for good by a rule: their words are gone",
      "Entry removed for good: its words are gone",
      "and 2 Tasks removed for good by a rule: their words are gone",
    ]);
  });

  test("Effects the call made itself never fold", () => {
    const lines = linesRead("remove_for_good", [
      effect({ what: "deleted", summary: "" }),
      effect({ id: "e2", what: "deleted", summary: "" }),
    ]);
    expect(lines.map((line) => line.kind)).toEqual(["one", "one"]);
  });

  test("a fold that leads the change has no and, and words gone are theirs", () => {
    const gone = (id: string) => task(id, { summary: "" });
    expect(linesRead("empty_trash", [gone("t1"), gone("t2")])).toEqual([
      {
        kind: "folded",
        words: "2 Tasks removed for good by a rule: their words are gone",
        summaries: ["", ""],
      },
    ]);
  });

  test("a unit moved to another Context left this one, what went with it folded", () => {
    const left = (over: Partial<Effect>) => effect({ what: "deleted", summary: "", ...over });
    const lines = linesRead("move_record", [
      left({}),
      left({ id: "e2", by: "rule" }),
      left({ kind: "task", id: "t1", by: "rule" }),
      left({ kind: "task", id: "t2", by: "rule" }),
      task("t3", { what: "changed" }),
      effect({ kind: "held_change", id: "h1", what: "deleted", summary: "Edit", by: "rule" }),
    ]);
    expect(lines).toEqual([
      { kind: "one", words: "Entry moved to another Context", summary: "" },
      { kind: "one", words: "Entry moved to another Context by a rule", summary: "" },
      {
        kind: "folded",
        words: "and 2 Tasks moved to another Context by a rule",
        summaries: ["", ""],
      },
      // What stays and lost its wait on what left, and what lapsed, were not moved.
      { kind: "one", words: "Task changed by a rule", summary: "Task t3" },
      { kind: "one", words: "Held Change lapsed", summary: "Edit" },
    ]);
  });

  test("a unit moved here arrived from another Context, what came with it folded", () => {
    const lines = linesRead("move_record", [
      effect({ kind: "project", id: "p1", summary: "Shed" }),
      effect({ by: "rule" }),
      task("t1", { what: "made" }),
      task("t2", { what: "made" }),
    ]);
    expect(lines).toEqual([
      { kind: "one", words: "Project moved here from another Context", summary: "Shed" },
      {
        kind: "one",
        words: "Entry moved here from another Context by a rule",
        summary: "Called the plumber",
      },
      {
        kind: "folded",
        words: "and 2 Tasks moved here from another Context by a rule",
        summaries: ["Task t1", "Task t2"],
      },
    ]);
  });

  test("a unit that came back, its Context deleted, was made by a rule, none of it by the call", () => {
    const lines = linesRead("move_record", [
      effect({ by: "rule" }),
      task("t1", { what: "made" }),
      task("t2", { what: "made" }),
    ]);
    expect(lines.map((line) => line.words)).toEqual([
      "Entry made by a rule",
      "and 2 Tasks made by a rule",
    ]);
  });
});

describe("recordNamed", () => {
  test.each(["entry", "task", "project", "person"] as const)("a %s is a record", (kind) => {
    expect(recordNamed(effect({ kind, id: "r1", summary: "Shed" }))).toEqual({
      kind,
      id: "r1",
      summary: "Shed",
    });
  });

  test("a setting, a Held Change and a record whose summary was blanked have nothing to link", () => {
    expect(recordNamed(effect({ kind: "context", what: "changed", summary: "Home" }))).toBeNull();
    expect(recordNamed(effect({ kind: "held_change", summary: "Edit" }))).toBeNull();
    expect(recordNamed(effect({ what: "deleted", summary: "" }))).toBeNull();
  });
});

describe("changeHeading", () => {
  test("a Run's fold keeps its own words, its line above naming the tool", () => {
    const changed = (over: Partial<Effect> = {}) => effect({ what: "changed", ...over });
    expect(changeHeading("edit_entry", changed())).toBe("Changed");
    expect(changeHeading("finish_task", changed({ kind: "task" }))).toBe("Changed");
    expect(changeHeading("finish_task", changed({ kind: "task", by: "rule" }))).toBe(
      "Changed by a rule",
    );
    expect(changeHeading("set_brief_time", changed({ kind: "context" }))).toBe("Changed");
    expect(changeHeading("restore_entry_version", changed())).toBe("Words restored to a Version");
  });
});

describe("readWords", () => {
  const read = (over: Partial<ConnectionCall>): ConnectionCall => ({
    at: "2026-11-27T09:00:00.000Z",
    caller: { kind: "connection", id: "c1", name: "Claude" },
    tool: "search",
    kind: "read",
    result: "ok",
    records: 3,
    ...over,
  });

  test("a read is named in words, with how many records came back", () => {
    expect(readWords(read({}))).toBe("Searched: 3 records");
    expect(readWords(read({ tool: "list_entries", records: 1 }))).toBe("Listed Entries: 1 record");
    expect(readWords(read({ tool: "get_entry", records: 1 }))).toBe("Read an Entry: 1 record");
  });

  test("an answer other than ok is said in a sentence", () => {
    expect(readWords(read({ result: "invalid_input", records: 0 }))).toBe(
      "Searched: the request was malformed",
    );
  });

  test("a name that is no tool of Praxis's is said as none", () => {
    expect(readWords(read({ tool: null, kind: null, result: "not_found", records: 0 }))).toBe(
      "Called a tool Praxis does not have",
    );
  });

  test("every read tool has its words, and every answer its sentence", () => {
    const reads = [
      ...toolNames.filter((name) => tools[name].kind === "read"),
      ...conversationToolNames.filter((name) => conversationTools[name].kind === "read"),
    ];
    expect(reads.length).toBeGreaterThan(20);
    for (const tool of reads) {
      expect(readWords(read({ tool }))).not.toContain(tool);
    }
    for (const result of ["not_found", "not_offered", "held", "stale", "refused"] as const) {
      const [, answered = ""] = readWords(read({ result })).split(": ");
      expect(answered.split(" ").length).toBeGreaterThan(2);
    }
  });
});
