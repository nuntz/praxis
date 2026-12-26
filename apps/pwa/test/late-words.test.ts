import { describe, expect, test } from "bun:test";
import {
  type ChangeSent,
  type NotMade,
  notDoneWords,
  offersAgain,
  sameChange,
} from "../src/late-words.ts";

// What a late refusal says of the change a page or Attention's line made, and whether it offers Try
// again (section 8.3): the words of the spec's table, for each tool either calls.

const LAMP = { of: { kind: "task", id: "lamp" }, named: "Mend the lamp" } as const;
const LIGHTS = { of: { kind: "project", id: "lights" }, named: "Lights" } as const;

const REFUSED: NotMade = { kind: "refused", code: "refused", message: "Not now." };
const NOT_FOUND: NotMade = {
  kind: "refused",
  code: "not_found",
  message: "No such Task in this Context.",
};
const NO_ANSWER: NotMade = {
  kind: "no answer",
  message: "Praxis could not be reached: this needs the network.",
};
const LAPSED: NotMade = { kind: "not sent", message: "Your sign-in has lapsed." };

/** A change, its words once refused and once left with no answer, and whether each offers it again. */
type Case = {
  change: ChangeSent;
  was: string;
  mayHave: string;
  again?: { refused?: boolean; noAnswer?: boolean };
};

const CASES: Case[] = [
  {
    change: { ...LAMP, tool: "finish_task", input: { id: "lamp" } },
    was: "“Mend the lamp” was not finished.",
    mayHave: "“Mend the lamp” may not have been finished.",
  },
  {
    change: { ...LIGHTS, tool: "finish_project", input: { id: "lights" } },
    was: "Lights was not finished.",
    mayHave: "Lights may not have been finished.",
  },
  {
    change: { ...LAMP, tool: "drop_task", input: { id: "lamp" } },
    was: "“Mend the lamp” was not dropped.",
    mayHave: "“Mend the lamp” may not have been dropped.",
  },
  {
    change: { ...LIGHTS, tool: "drop_project", input: { id: "lights" } },
    was: "Lights was not dropped.",
    mayHave: "Lights may not have been dropped.",
  },
  {
    change: { ...LAMP, tool: "delete_task", input: { id: "lamp" } },
    was: "“Mend the lamp” was not deleted.",
    mayHave: "“Mend the lamp” may not have been deleted.",
  },
  {
    change: { ...LIGHTS, tool: "delete_project", input: { id: "lights" } },
    was: "Lights was not deleted.",
    mayHave: "Lights may not have been deleted.",
  },
  {
    change: { ...LAMP, tool: "reopen_task", input: { id: "lamp" } },
    was: "“Mend the lamp” was not reopened.",
    mayHave: "“Mend the lamp” may not have been reopened.",
  },
  {
    change: { ...LIGHTS, tool: "reopen_project", input: { id: "lights" } },
    was: "Lights was not reopened.",
    mayHave: "Lights may not have been reopened.",
  },
  {
    change: { ...LAMP, tool: "restore", input: { id: "lamp" } },
    was: "“Mend the lamp” was not restored.",
    mayHave: "“Mend the lamp” may not have been restored.",
  },
  {
    change: { ...LIGHTS, tool: "restore", input: { id: "lights" } },
    was: "Lights was not restored.",
    mayHave: "Lights may not have been restored.",
  },
  {
    change: { ...LAMP, tool: "rename_task", input: { id: "lamp", title: "Mend both lamps" } },
    was: "“Mend the lamp” was not renamed “Mend both lamps”.",
    mayHave: "“Mend the lamp” may not have been renamed “Mend both lamps”.",
  },
  {
    // A Project's name is quoted in its rename alone.
    change: { ...LIGHTS, tool: "rename_project", input: { id: "lights", name: "Lamps" } },
    was: "“Lights” was not renamed “Lamps”.",
    mayHave: "“Lights” may not have been renamed “Lamps”.",
  },
  {
    change: { ...LAMP, tool: "set_task_dates", input: { id: "lamp", due_date: "2098-03-05" } },
    was: "The Due Date of “Mend the lamp” was not changed.",
    mayHave: "The Due Date of “Mend the lamp” may not have been changed.",
  },
  {
    change: { ...LAMP, tool: "set_task_dates", input: { id: "lamp", defer_date: null } },
    was: "The Defer Date of “Mend the lamp” was not changed.",
    mayHave: "The Defer Date of “Mend the lamp” may not have been changed.",
  },
  {
    change: { ...LIGHTS, tool: "set_project_due_date", input: { id: "lights", due_date: null } },
    was: "The Due Date of Lights was not changed.",
    mayHave: "The Due Date of Lights may not have been changed.",
  },
  {
    change: {
      ...LAMP,
      tool: "set_recurrence",
      input: { id: "lamp", recurrence: { kind: "interval", every: 1, unit: "weeks" } },
    },
    was: "The Recurrence of “Mend the lamp” was not changed.",
    mayHave: "The Recurrence of “Mend the lamp” may not have been changed.",
  },
  {
    change: { ...LAMP, tool: "remove_recurrence", input: { id: "lamp" } },
    was: "The Recurrence of “Mend the lamp” was not changed.",
    mayHave: "The Recurrence of “Mend the lamp” may not have been changed.",
  },
  {
    change: {
      ...LAMP,
      tool: "delegate_task",
      input: { id: "lamp", person_id: "ana" },
      other: { kind: "person", name: "Ana Lima" },
    },
    was: "“Mend the lamp” was not Delegated to Ana Lima.",
    mayHave: "“Mend the lamp” may not have been Delegated to Ana Lima.",
  },
  {
    change: { ...LAMP, tool: "take_back_task", input: { id: "lamp" } },
    was: "“Mend the lamp” was not taken back.",
    mayHave: "“Mend the lamp” may not have been taken back.",
  },
  {
    change: {
      ...LAMP,
      tool: "wait_on",
      input: { id: "lamp", on: { kind: "task", id: "bulb" } },
      other: { kind: "task", name: "Change the bulb" },
    },
    was: "“Mend the lamp” was not set to wait on “Change the bulb”.",
    mayHave: "“Mend the lamp” may not have been set to wait on “Change the bulb”.",
  },
  {
    change: {
      ...LAMP,
      tool: "wait_on",
      input: { id: "lamp", on: { kind: "project", id: "shed" } },
      other: { kind: "project", name: "Shed" },
    },
    was: "“Mend the lamp” was not set to wait on Shed.",
    mayHave: "“Mend the lamp” may not have been set to wait on Shed.",
  },
  {
    change: {
      ...LAMP,
      tool: "stop_waiting",
      input: { id: "lamp", on: { kind: "task", id: "bulb" } },
      other: { kind: "task", name: "Change the bulb" },
    },
    was: "The wait of “Mend the lamp” on “Change the bulb” was not stopped.",
    mayHave: "The wait of “Mend the lamp” on “Change the bulb” may not have been stopped.",
  },
  {
    change: {
      ...LAMP,
      tool: "move_task",
      input: { id: "lamp", project_id: "shed" },
      other: { kind: "project", name: "Shed" },
    },
    was: "“Mend the lamp” was not put in Shed.",
    mayHave: "“Mend the lamp” may not have been put in Shed.",
  },
  {
    change: { ...LAMP, tool: "move_task", input: { id: "lamp", project_id: null } },
    was: "“Mend the lamp” was not taken out of its Project.",
    mayHave: "“Mend the lamp” may not have been taken out of its Project.",
  },
  {
    change: { ...LAMP, tool: "make_project_from_task", input: { id: "lamp" } },
    was: "“Mend the lamp” was not turned into a Project.",
    mayHave: "“Mend the lamp” may not have been turned into a Project.",
    // Had it been made, a second would make another Project.
    again: { noAnswer: false },
  },
  {
    change: {
      ...LIGHTS,
      tool: "move_record",
      input: { from: "work", to: "home", record: { kind: "project", id: "lights" }, unit: [] },
      other: { kind: "context", name: "Home" },
    },
    was: "The move of Lights to Home did not go through.",
    mayHave: "Lights may not have been moved to Home.",
    // What would move must be read and confirmed again.
    again: { refused: false },
  },
  {
    // A tool no words are given for, as one added later.
    change: { ...LAMP, tool: "remove_for_good", input: { id: "lamp" } },
    was: "“Mend the lamp” was not changed.",
    mayHave: "“Mend the lamp” may not have been changed.",
  },
  {
    change: { ...LIGHTS, tool: "remove_for_good", input: { id: "lights" } },
    was: "Lights was not changed.",
    mayHave: "Lights may not have been changed.",
  },
];

for (const { change, was, mayHave, again } of CASES) {
  describe(`${change.tool}: ${was}`, () => {
    test("refused, it was not done", () => {
      expect(notDoneWords(change, false)).toBe(was);
      expect(offersAgain(change, REFUSED)).toBe(again?.refused ?? true);
    });

    test("what it names not found, it is not offered again", () => {
      expect(offersAgain(change, NOT_FOUND)).toBe(false);
    });

    test("with no answer, it may not have been done", () => {
      expect(notDoneWords(change, true)).toBe(mayHave);
      expect(offersAgain(change, NO_ANSWER)).toBe(again?.noAnswer ?? true);
    });

    test("the sign-in lapsed, it is offered again", () => {
      expect(offersAgain(change, LAPSED)).toBe(true);
    });
  });
}

describe("the title a record had, in a rename", () => {
  const renamed = (was: string) =>
    notDoneWords(
      { of: LAMP.of, named: was, tool: "rename_task", input: { id: "lamp", title: "N" } },
      false,
    );

  test("of 40 characters is whole", () => {
    const forty = "Send the signed agreement to procurement";
    expect(forty).toHaveLength(40);
    expect(renamed(forty)).toBe(`“${forty}” was not renamed “N”.`);
  });

  test("longer, is cut after the last whole word within 40 characters", () => {
    expect(renamed("Send the countersigned agreement to procurement before Friday")).toBe(
      "“Send the countersigned agreement to…” was not renamed “N”.",
    );
  });

  test("whose 40th character ends a word keeps that word", () => {
    expect(renamed("Send the signed agreement to procurement before Friday")).toBe(
      "“Send the signed agreement to procurement…” was not renamed “N”.",
    );
  });

  test("whose first word alone is longer is cut within it", () => {
    expect(renamed(`${"a".repeat(50)} lamp`)).toBe(`“${"a".repeat(40)}…” was not renamed “N”.`);
  });

  test("is cut by characters as seen, never within one", () => {
    expect(renamed("👩‍👩‍👧".repeat(41))).toBe(`“${"👩‍👩‍👧".repeat(40)}…” was not renamed “N”.`);
  });

  test("typed is whole, however long, and so is a title in every other form", () => {
    const long = "Send the countersigned agreement to procurement before the quarter closes";
    expect(
      notDoneWords({ ...LAMP, tool: "rename_task", input: { id: "lamp", title: long } }, false),
    ).toBe(`“Mend the lamp” was not renamed “${long}”.`);
    expect(
      notDoneWords({ ...LAMP, named: long, tool: "drop_task", input: { id: "lamp" } }, false),
    ).toBe(`“${long}” was not dropped.`);
  });
});

describe("the same change to the same record", () => {
  const due: ChangeSent = {
    ...LAMP,
    tool: "set_task_dates",
    input: { id: "lamp", due_date: "2098-03-05" },
  };

  test("is the same whatever it was changed to", () => {
    expect(
      sameChange(due, { ...LAMP, tool: "set_task_dates", input: { id: "lamp", due_date: null } }),
    ).toBe(true);
    const chosen: ChangeSent = {
      ...LAMP,
      tool: "set_recurrence",
      input: { id: "lamp", recurrence: { kind: "interval", every: 1, unit: "weeks" } },
    };
    expect(sameChange(chosen, { ...LAMP, tool: "remove_recurrence", input: { id: "lamp" } })).toBe(
      true,
    );
  });

  test("is not a Defer Date for a Due Date, nor another record's", () => {
    expect(
      sameChange(due, { ...LAMP, tool: "set_task_dates", input: { id: "lamp", defer_date: null } }),
    ).toBe(false);
    const lamp: ChangeSent = { ...LAMP, tool: "drop_task", input: { id: "lamp" } };
    expect(
      sameChange(lamp, {
        of: { kind: "task", id: "bulb" },
        named: "Change the bulb",
        tool: "drop_task",
        input: { id: "bulb" },
      }),
    ).toBe(false);
  });

  test("is not a wait on something else", () => {
    const waits = (id: string): ChangeSent => ({
      ...LAMP,
      tool: "wait_on",
      input: { id: "lamp", on: { kind: "task", id } },
      other: { kind: "task", name: id },
    });
    expect(sameChange(waits("bulb"), waits("lock"))).toBe(false);
    expect(sameChange(waits("bulb"), waits("bulb"))).toBe(true);
  });
});
