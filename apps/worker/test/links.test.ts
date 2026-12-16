import type { Entry } from "@praxis/domain";
import { describe, expect, test } from "vitest";
import { marked } from "./markers.ts";
import { agent, atOnce, connection, everyCaller, hand, newContext, value } from "./seam.ts";

type Context = ReturnType<typeof newContext>;

/** An Entry, a Task made with it, a Project and a Person, each in `context`. */
async function someRecords(context: Context) {
  const task = value(
    await context.call(hand, "record_entry", {
      words: marked("Landlord called"),
      tasks: [{ title: marked("Sign the lease") }],
    }),
  ).record.tasks[0];
  const project = value(
    await context.call(hand, "create_project", { name: marked("Move house") }),
  ).record;
  const person = value(await context.call(hand, "create_person", { name: marked("Ali") })).record;
  if (!task) throw new Error("No Task was made");
  return { task, project, person };
}

describe("record_entry's links", () => {
  test("are kept beside the words, each a Reference or a Mention, anchored or not, and the Entry is read with them", async () => {
    const context = newContext();
    const { task, project, person } = await someRecords(context);
    // Short enough that the Entry's summary is all of its words.
    const words = `@${person.name}`;
    const mention = { start: 0, end: words.length };

    const result = value(
      await context.call(hand, "record_entry", {
        words,
        links: [
          { to: { kind: "person", id: person.id }, anchor: mention },
          { to: { kind: "project", id: project.id } },
          { to: { kind: "task", id: task.id } },
        ],
      }),
    );

    expect(result.record.words).toBe(words);
    expect(result.record.links).toEqual([
      {
        kind: "mention",
        to: { kind: "person", id: person.id, summary: person.name },
        anchor: mention,
      },
      {
        kind: "reference",
        to: { kind: "project", id: project.id, summary: project.name },
        anchor: null,
      },
      { kind: "reference", to: { kind: "task", id: task.id, summary: task.title }, anchor: null },
    ]);
    // A link is part of the Entry: no record it names changes.
    expect(result.effects).toEqual([
      { kind: "entry", id: result.record.id, what: "made", summary: words, by: "call" },
    ]);
    for (const caller of everyCaller) {
      expect(value(await context.call(caller, "get_entry", { id: result.record.id }))).toEqual(
        result.record,
      );
    }
    const listed = value(await context.call(hand, "list_entries", {})).items[0];
    expect(listed).toEqual(result.record);
  });

  test("an Entry with no links is read with none", async () => {
    const context = newContext();

    const { record } = value(
      await context.call(hand, "record_entry", { words: marked("Nothing to link") }),
    );

    expect(record.links).toEqual([]);
  });

  test("a link may name a new Person or Project, made in the same call", async () => {
    const context = newContext();
    const ali = marked("Ali");
    const garden = marked("Garden");
    const words = marked("Met them");

    const { record, effects } = value(
      await context.call(connection, "record_entry", {
        words,
        links: [
          { to: { kind: "new_person", name: ali }, anchor: { start: 4, end: 8 } },
          { to: { kind: "new_project", name: garden } },
        ],
      }),
    );

    const [mention, reference] = record.links;
    expect(mention).toMatchObject({ kind: "mention", to: { kind: "person", summary: ali } });
    expect(reference).toMatchObject({
      kind: "reference",
      to: { kind: "project", summary: garden },
    });
    expect(effects).toEqual([
      { kind: "entry", id: record.id, what: "made", summary: words, by: "call" },
      { kind: "person", id: mention?.to.id, what: "made", summary: ali, by: "call" },
      { kind: "project", id: reference?.to.id, what: "made", summary: garden, by: "call" },
    ]);
    expect(value(await context.call(hand, "get_person", { id: mention?.to.id })).name).toBe(ali);
    expect(value(await context.call(hand, "get_project", { id: reference?.to.id })).name).toBe(
      garden,
    );
  });

  test("the words are never refused for a link: one to a record not in this Context is not kept, and the rest are", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const elsewhere = await someRecords(newContext());
    const words = marked("Linked here and elsewhere");

    const { record, effects } = value(
      await context.call(agent, "record_entry", {
        words,
        links: [
          { to: { kind: "task", id: elsewhere.task.id } },
          { to: { kind: "person", id: person.id } },
          { to: { kind: "project", id: elsewhere.project.id } },
          { to: { kind: "person", id: elsewhere.person.id } },
        ],
      }),
    );

    expect(record.words).toBe(words);
    expect(record.links).toEqual([
      {
        kind: "mention",
        to: { kind: "person", id: person.id, summary: person.name },
        anchor: null,
      },
    ]);
    expect(effects).toEqual([
      { kind: "entry", id: record.id, what: "made", summary: words, by: "call" },
    ]);
  });

  test("the words are never refused for an anchor: one past their end is kept without it", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const words = "Met Ali";

    const { record } = value(
      await context.call(hand, "record_entry", {
        words,
        links: [{ to: { kind: "person", id: person.id }, anchor: { start: 4, end: 8 } }],
      }),
    );

    expect(record.words).toBe(words);
    expect(record.links).toEqual([
      {
        kind: "mention",
        to: { kind: "person", id: person.id, summary: person.name },
        anchor: null,
      },
    ]);
  });

  test("an anchor that is no span at all is invalid input", async () => {
    const context = newContext();
    const { person } = await someRecords(context);

    for (const anchor of [
      { start: 3, end: 3 },
      { start: 4, end: 2 },
      { start: -1, end: 2 },
      { start: 0.5, end: 2 },
    ]) {
      const result = await context.call(hand, "record_entry", {
        words: marked("Met Ali"),
        links: [{ to: { kind: "person", id: person.id }, anchor }],
      });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
    expect(value(await context.call(hand, "list_entries", {})).items).toHaveLength(1);
  });

  test("a link's kind follows from what it names, and a caller cannot state it", async () => {
    const context = newContext();
    const { person } = await someRecords(context);

    for (const link of [
      { kind: "reference", to: { kind: "person", id: person.id } },
      { to: { kind: "entry", id: "an-entry" } },
      { to: { kind: "new_person" } },
      { to: { kind: "new_person", name: "Two\nlines" } },
    ]) {
      const result = await context.call(hand, "record_entry", {
        words: marked("Linked"),
        links: [link],
      });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    }
  });
});

describe("add_link", () => {
  test("adds a Reference or a Mention to an Entry without changing its words, even the person's words for the Agent", async () => {
    const context = newContext();
    const { project, person } = await someRecords(context);
    const words = marked("Thinking about the move");
    const entry = value(await context.call(hand, "record_entry", { words })).record;

    const referenced = value(
      await context.call(agent, "add_link", {
        entry_id: entry.id,
        to: { kind: "project", id: project.id },
      }),
    );
    const mentioned = value(
      await context.call(agent, "add_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
        anchor: { start: 0, end: 8 },
      }),
    );

    expect(referenced.effects).toEqual([
      { kind: "entry", id: entry.id, what: "changed", summary: words, by: "call" },
    ]);
    expect(mentioned.record).toEqual({
      ...entry,
      links: [
        {
          kind: "reference",
          to: { kind: "project", id: project.id, summary: project.name },
          anchor: null,
        },
        {
          kind: "mention",
          to: { kind: "person", id: person.id, summary: person.name },
          anchor: { start: 0, end: 8 },
        },
      ],
    });
    expect(value(await context.call(hand, "get_entry", { id: entry.id }))).toEqual(
      mentioned.record,
    );
  });

  test("may name a new Person or Project to make in the same call", async () => {
    const context = newContext();
    const entry = value(await context.call(hand, "record_entry", { words: marked("Met") })).record;
    const name = marked("Bea");

    const { record, effects } = value(
      await context.call(connection, "add_link", {
        entry_id: entry.id,
        to: { kind: "new_person", name },
      }),
    );

    const person = record.links[0]?.to;
    expect(person).toEqual({ kind: "person", id: expect.any(String), summary: name });
    expect(effects).toEqual([
      { kind: "entry", id: entry.id, what: "changed", summary: entry.words, by: "call" },
      { kind: "person", id: person?.id, what: "made", summary: name, by: "call" },
    ]);
  });

  test("linking what an Entry already links changes nothing", async () => {
    const context = newContext();
    const { task } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("Signed it"),
        links: [{ to: { kind: "task", id: task.id }, anchor: { start: 0, end: 6 } }],
      }),
    ).record;

    for (const link of [
      { to: { kind: "task", id: task.id }, anchor: { start: 0, end: 6 } },
      { to: { kind: "task", id: task.id } },
    ]) {
      const result = value(await context.call(hand, "add_link", { entry_id: entry.id, ...link }));
      expect(result).toEqual({ record: entry, effects: [], changed: false });
    }
  });

  test("given no anchor, `null`, links the record with none beside a link at a span, once", async () => {
    const context = newContext();
    const { task } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("Signed it"),
        links: [{ to: { kind: "task", id: task.id }, anchor: { start: 0, end: 6 } }],
      }),
    ).record;
    const input = { entry_id: entry.id, to: { kind: "task", id: task.id }, anchor: null };

    const { record } = value(await context.call(hand, "add_link", input));

    expect(record.links.map((link) => link.anchor)).toEqual([{ start: 0, end: 6 }, null]);
    expect(value(await context.call(hand, "add_link", input))).toEqual({
      record,
      effects: [],
      changed: false,
    });
  });

  test("links a record in the Trash dormant: shown as deleted, and back with it on restore", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const words = marked("Ali called");
    const entry = value(await context.call(hand, "record_entry", { words })).record;
    value(await context.call(hand, "delete_person", { id: person.id }));

    const { record, effects } = value(
      await context.call(connection, "add_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
        anchor: { start: 0, end: 3 },
      }),
    );

    const dormant = {
      kind: "mention",
      to: { kind: "person", id: person.id, summary: person.name },
      anchor: { start: 0, end: 3 },
    };
    expect(record.links).toEqual([{ ...dormant, to: { ...dormant.to, deleted: true } }]);
    // The Entry changed: a dormant link is no Effect on the record it names (section 3.8).
    expect(effects).toEqual([
      { kind: "entry", id: entry.id, what: "changed", summary: words, by: "call" },
    ]);
    value(await context.call(hand, "restore", { id: person.id }));
    expect(value(await context.call(hand, "get_entry", { id: entry.id })).links).toEqual([dormant]);
  });

  test("a dormant link it made goes as its record is removed for good, the Entry changed by rule", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const words = marked("Ali called");
    const entry = value(await context.call(hand, "record_entry", { words })).record;
    value(await context.call(hand, "delete_person", { id: person.id }));
    value(
      await context.call(hand, "add_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
      }),
    );

    const { effects } = value(await context.call(hand, "remove_for_good", { id: person.id }));

    expect(effects).toContainEqual({
      kind: "entry",
      id: entry.id,
      what: "changed",
      summary: words,
      by: "rule",
    });
    expect(value(await context.call(hand, "get_entry", { id: entry.id })).links).toEqual([]);
  });

  test("the same record can be linked again at another span", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("Ali said Ali would"),
        links: [{ to: { kind: "person", id: person.id }, anchor: { start: 0, end: 3 } }],
      }),
    ).record;

    const { record } = value(
      await context.call(hand, "add_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
        anchor: { start: 9, end: 12 },
      }),
    );

    expect(record.links.map((link) => link.anchor)).toEqual([
      { start: 0, end: 3 },
      { start: 9, end: 12 },
    ]);
  });

  test("an Entry or a record that is not in this Context is not found", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(await context.call(hand, "record_entry", { words: marked("Here") })).record;
    const elsewhere = await someRecords(newContext());

    for (const input of [
      { entry_id: "no-such-entry", to: { kind: "person", id: person.id } },
      { entry_id: entry.id, to: { kind: "person", id: elsewhere.person.id } },
      { entry_id: entry.id, to: { kind: "task", id: elsewhere.task.id } },
    ]) {
      const result = await context.call(hand, "add_link", input);
      expect(result).toMatchObject({ ok: false, error: { code: "not_found" } });
    }
  });

  test("given the text its anchor spans, links only while the words hold that text there, and is stale once they do not", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", { words: "Met Ali today" }),
    ).record;
    const to = { kind: "person", id: person.id } as const;

    const changed = await context.call(hand, "add_link", {
      entry_id: entry.id,
      to,
      anchor: { start: 4, end: 7, text: "Bea" },
    });
    expect(changed).toMatchObject({
      ok: false,
      error: {
        code: "stale",
        message: "The Entry's words at that span have changed: read the Entry again.",
      },
    });

    const { record } = value(
      await context.call(hand, "add_link", {
        entry_id: entry.id,
        to,
        anchor: { start: 4, end: 7, text: "Ali" },
      }),
    );
    expect(record.links.map((link) => link.anchor)).toEqual([{ start: 4, end: 7 }]);
  });

  test("given the text its anchor spans, words cut short of the anchor's end since are stale, not malformed", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", { words: "Met Ali today" }),
    ).record;
    value(
      await context.call(hand, "edit_entry", {
        id: entry.id,
        words: "Met",
        version: entry.version,
      }),
    );

    const result = await context.call(hand, "add_link", {
      entry_id: entry.id,
      to: { kind: "person", id: person.id },
      anchor: { start: 4, end: 7, text: "Ali" },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "stale" } });
  });

  test("an anchor's text not as long as its span is invalid input, not stale, as no words could hold it there", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", { words: "Met Ali today" }),
    ).record;

    const result = await context.call(hand, "add_link", {
      entry_id: entry.id,
      to: { kind: "person", id: person.id },
      anchor: { start: 4, end: 7, text: "Alia" },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });

  test("an anchor past the end of the words is invalid input", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(await context.call(hand, "record_entry", { words: "Met Ali" })).record;

    const result = await context.call(hand, "add_link", {
      entry_id: entry.id,
      to: { kind: "person", id: person.id },
      anchor: { start: 4, end: 8 },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });
});

describe("remove_link", () => {
  test("removes every link from an Entry to a record, without changing its words", async () => {
    const context = newContext();
    const { project, person } = await someRecords(context);
    const words = marked("Ali and Ali on the move");
    const entry = value(
      await context.call(hand, "record_entry", {
        words,
        links: [
          { to: { kind: "person", id: person.id }, anchor: { start: 0, end: 3 } },
          { to: { kind: "project", id: project.id } },
          { to: { kind: "person", id: person.id }, anchor: { start: 8, end: 11 } },
        ],
      }),
    ).record;

    const { record, effects } = value(
      await context.call(agent, "remove_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
      }),
    );

    expect(record).toEqual({ ...entry, links: [entry.links[1]] });
    expect(effects).toEqual([
      { kind: "entry", id: entry.id, what: "changed", summary: words, by: "call" },
    ]);
    expect(value(await context.call(hand, "get_person", { id: person.id })).latest_mention).toBe(
      null,
    );
  });

  test("given an anchor, removes only the link at that span", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("Ali and Ali"),
        links: [
          { to: { kind: "person", id: person.id }, anchor: { start: 0, end: 3 } },
          { to: { kind: "person", id: person.id }, anchor: { start: 8, end: 11 } },
        ],
      }),
    ).record;

    const { record } = value(
      await context.call(hand, "remove_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
        anchor: { start: 8, end: 11 },
      }),
    );

    expect(record.links).toEqual([entry.links[0]]);
  });

  test("given no anchor, `null`, removes only the link with none, and those at a span stay", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("Ali and Ali"),
        links: [
          { to: { kind: "person", id: person.id }, anchor: { start: 0, end: 3 } },
          { to: { kind: "person", id: person.id } },
          { to: { kind: "person", id: person.id }, anchor: { start: 8, end: 11 } },
        ],
      }),
    ).record;

    const { record } = value(
      await context.call(hand, "remove_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
        anchor: null,
      }),
    );

    expect(record.links).toEqual([entry.links[0], entry.links[2]]);
    // Asked again, there is none with no anchor left to remove.
    expect(
      value(
        await context.call(hand, "remove_link", {
          entry_id: entry.id,
          to: { kind: "person", id: person.id },
          anchor: null,
        }),
      ),
    ).toEqual({ record, effects: [], changed: false });
  });

  test("two links alike, to one record at one span or both with none, read as one, and given that anchor or `null` go together; added again, one is back", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const to = { kind: "person", id: person.id } as const;
    const span = { start: 0, end: 3 };
    const entry = value(
      await context.call(hand, "record_entry", {
        words: marked("Ali and Ali"),
        links: [{ to, anchor: span }, { to }, { to, anchor: span }, { to }],
      }),
    ).record;
    const anchors = async () =>
      value(await context.call(hand, "get_entry", { id: entry.id })).links.map(
        (link) => link.anchor,
      );

    expect(entry.links.map((link) => link.anchor)).toEqual([span, null]);
    expect(await anchors()).toEqual([span, null]);

    for (const anchor of [span, null]) {
      value(await context.call(hand, "remove_link", { entry_id: entry.id, to, anchor }));
    }
    expect(await anchors()).toEqual([]);

    // Put back as the screen does, one add_link for the one link read.
    const { record } = value(
      await context.call(hand, "add_link", { entry_id: entry.id, to, anchor: span }),
    );
    expect(record.links.map((link) => link.anchor)).toEqual([span]);
  });

  test("removes a link to a record in the Trash, which no restore brings back to the Entry", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const words = marked("Ali called");
    const entry = value(
      await context.call(hand, "record_entry", {
        words,
        links: [{ to: { kind: "person", id: person.id }, anchor: { start: 0, end: 3 } }],
      }),
    ).record;
    value(await context.call(hand, "delete_person", { id: person.id }));

    const { record, effects } = value(
      await context.call(hand, "remove_link", {
        entry_id: entry.id,
        to: { kind: "person", id: person.id },
        anchor: { start: 0, end: 3 },
      }),
    );

    expect(record).toEqual({ ...entry, links: [] });
    expect(effects).toEqual([
      { kind: "entry", id: entry.id, what: "changed", summary: words, by: "call" },
    ]);
    value(await context.call(hand, "restore", { id: person.id }));
    expect(value(await context.call(hand, "get_entry", { id: entry.id })).links).toEqual([]);
  });

  test("removing a link the Entry does not have changes nothing", async () => {
    const context = newContext();
    const { task } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", { words: marked("Alone") }),
    ).record;

    const result = value(
      await context.call(hand, "remove_link", {
        entry_id: entry.id,
        to: { kind: "task", id: task.id },
      }),
    );

    expect(result).toEqual({ record: entry, effects: [], changed: false });
  });

  test("an Entry that is not in this Context is not found", async () => {
    const context = newContext();
    const { task } = await someRecords(context);

    const result = await context.call(hand, "remove_link", {
      entry_id: "no-such-entry",
      to: { kind: "task", id: task.id },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("a Person's latest Mention", () => {
  test("tells two Persons with one name apart by the latest Entry that Mentions each", async () => {
    const context = newContext("2026-11-01T09:00:00.000Z");
    const name = marked("Ali");
    const neighbour = value(await context.call(hand, "create_person", { name })).record;
    const colleague = value(await context.call(hand, "create_person", { name })).record;
    const mention = async (words: string, id: string): Promise<Entry> =>
      value(
        await context.call(hand, "record_entry", {
          words,
          links: [{ to: { kind: "person", id } }],
        }),
      ).record;

    await mention(marked("Fence repaired"), neighbour.id);
    context.advance(60_000);
    const latestForNeighbour = await mention(marked("Borrowed the ladder"), neighbour.id);
    context.advance(60_000);
    const latestForColleague = await mention(marked("Reviewed the budget"), colleague.id);

    const { items } = value(await context.call(connection, "list_persons", {}));

    expect(items).toEqual([
      {
        ...colleague,
        latest_mention: {
          entry: latestForColleague.id,
          at: "2026-11-01T09:02:00.000Z",
          summary: latestForColleague.words,
        },
      },
      {
        ...neighbour,
        latest_mention: {
          entry: latestForNeighbour.id,
          at: "2026-11-01T09:01:00.000Z",
          summary: latestForNeighbour.words,
        },
      },
    ]);
  });
});

describe("an Entry's links when its words change", () => {
  /** "Met @Ali today", Mentioning a Person anchored to "@Ali", and Referencing a Project. */
  async function linked(context: Context) {
    const { person, project } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words: "Met @Ali today",
        links: [
          { to: { kind: "person", id: person.id }, anchor: { start: 4, end: 8 } },
          { to: { kind: "project", id: project.id } },
        ],
      }),
    ).record;
    return { entry, person, project };
  }

  const edit = (context: Context, id: string, words: string, version = 0) =>
    context.call(hand, "edit_entry", { id, words, version });

  test.each([
    ["typing before it moves it along", "I met @Ali today", { start: 6, end: 10 }],
    ["typing after it keeps it", "Met @Ali today, again", { start: 4, end: 8 }],
    ["deleting before it moves it back", "@Ali today", { start: 0, end: 4 }],
    ["changing text on both sides of it moves it", "I met @Ali yesterday", { start: 6, end: 10 }],
  ])("an anchor %s, and the Entry is the one Effect", async (_, words, anchor) => {
    const context = newContext();
    const { entry, person } = await linked(context);

    const result = atOnce(await edit(context, entry.id, words));

    expect(result.record.links.map((link) => link.anchor)).toEqual([anchor, null]);
    expect(result.effects).toEqual([
      { kind: "entry", id: entry.id, what: "changed", summary: words, by: "call" },
    ]);
    // It holds through a later change, as the words read then.
    const later = atOnce(await edit(context, entry.id, `${words}!`, 1)).record;
    expect(later.links[0]).toEqual({
      kind: "mention",
      to: { kind: "person", id: person.id, summary: person.name },
      anchor,
    });
  });

  test.each([
    ["typing inside its span", "Met @Alxi today"],
    ["deleting part of its span", "Met @Al today"],
    ["replacing all the words", "Something else"],
    ["on both sides of its span and inside it", "I met @Alex yesterday"],
  ])("a change %s keeps the link without its anchor", async (_, words) => {
    const context = newContext();
    const { entry, person, project } = await linked(context);

    const { record } = atOnce(await edit(context, entry.id, words));

    expect(record.links).toEqual([
      {
        kind: "mention",
        to: { kind: "person", id: person.id, summary: person.name },
        anchor: null,
      },
      {
        kind: "reference",
        to: { kind: "project", id: project.id, summary: project.name },
        anchor: null,
      },
    ]);
    // Gone for good: words that hold its text there again do not bring it back.
    const back = atOnce(await edit(context, entry.id, "Met @Ali today", 1)).record;
    expect(back.links.map((link) => link.anchor)).toEqual([null, null]);
  });

  test("a restore moves anchors as an edit does, and a Version keeps no links of its own", async () => {
    const context = newContext();
    const { entry } = await linked(context);
    value(await edit(context, entry.id, "I met @Ali yesterday"));

    const { record } = atOnce(
      await context.call(hand, "restore_entry_version", { id: entry.id, restore: 0, version: 1 }),
    );

    expect(record.words).toBe("Met @Ali today");
    expect(record.links.map((link) => link.anchor)).toEqual([{ start: 4, end: 8 }, null]);
  });

  test("two equal spans each keep their own anchor through a change around them", async () => {
    const context = newContext();
    const { person } = await someRecords(context);
    const mention = { kind: "person" as const, id: person.id };
    const entry = value(
      await context.call(hand, "record_entry", {
        words: "Met @Ali, then @Ali today",
        links: [
          { to: mention, anchor: { start: 4, end: 8 } },
          { to: mention, anchor: { start: 15, end: 19 } },
        ],
      }),
    ).record;

    const words = "I met @Ali, and then @Ali yesterday";
    const { record } = atOnce(await edit(context, entry.id, words));

    expect(record.links.map((link) => link.anchor)).toEqual([
      { start: 6, end: 10 },
      { start: 21, end: 25 },
    ]);
    const back = atOnce(
      await context.call(hand, "restore_entry_version", { id: entry.id, restore: 0, version: 1 }),
    ).record;
    expect(back.links.map((link) => link.anchor)).toEqual([
      { start: 4, end: 8 },
      { start: 15, end: 19 },
    ]);
  });

  const long = "and so on ".repeat(300);

  test.each([
    [
      "a Mention put just before it",
      "Met @Ali today",
      { start: 4, end: 8 },
      "Met @Bob and @Ali today",
      { start: 13, end: 17 },
    ],
    [
      "a change on both sides of a span inside a word",
      "Met Alibaba today",
      { start: 4, end: 7 },
      "I met Alibabab yesterday",
      { start: 6, end: 9 },
    ],
    [
      "a change at both ends of long words",
      `Met @Ali today, ${long}fin`,
      { start: 4, end: 8 },
      `I met @Ali today, ${long}the end`,
      { start: 6, end: 10 },
    ],
  ])("an anchor keeps its text through %s", async (_, words, anchor, edited, moved) => {
    const context = newContext();
    const { person } = await someRecords(context);
    const entry = value(
      await context.call(hand, "record_entry", {
        words,
        links: [{ to: { kind: "person", id: person.id }, anchor }],
      }),
    ).record;

    const { record } = atOnce(await edit(context, entry.id, edited));

    expect(record.links.map((link) => link.anchor)).toEqual([moved]);
  });
});
