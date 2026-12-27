import {
  type ContextListing,
  type Entry,
  inlineTasksAdded,
  isHeld,
  summarizeWords,
  type Task,
  type ToolResult,
} from "@praxis/domain";
import { batch, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import { madeOrNot, type NotMade } from "./late-words.ts";
import { keptIn } from "./reload-loses.ts";
import { contextTools } from "./tools.ts";

/**
 * The Entry's page open over each Context's Journal (section 8.4), with what is typed on it, its
 * Save and its new Task on their way, and what of them was not made. Kept here, by Context, and not
 * by the page as drawn: a switch of Context or a new time zone takes the column away and the page
 * with it, and what is at stake there, or still to be answered, is there on coming back. A reload
 * loses it.
 */

/** Where an Entry's page puts the caret on opening: in its words, or in the field that adds a Task. */
export type PageStart = "words" | "task";

/**
 * Where an Entry went, gone from this Context while its page was open: to the Trash, to another
 * Context, or somewhere the Trash could not be read to tell.
 */
export type Gone = "deleted" | "moved" | "unknown";

/** Where the page gives the focus as it is drawn: a field, and its caret, or none for its end. */
export type FocusHeld = { field: PageStart; caret: [start: number, end: number] | null };

/** The Journal's column now drawn for the Context, for what an answer to the page does there. */
export type ColumnUnder = {
  /** An Entry as the column shows it, or nothing where it is not among those read. */
  entry: (id: string) => Entry | undefined;
  /** Show the Entry, or the Task, as a write of the page's returned it. */
  showEntry: (entry: Entry) => void;
  showTask: (task: Task) => void;
  /** Read an Entry as it now is, and show it: settled once it is, or could not be. */
  readEntry: (id: string) => Promise<void>;
};

/** The page as drawn. */
type PageDrawn = {
  /** The words are saved, with none typed since: it closes, asking first about a Task typed. */
  saved: () => void;
  /** Nothing is at stake on it as the person comes back: it closes, asked for by nobody. */
  close: () => void;
};

/** The page's own line on an Entry changed elsewhere, which is why a Save was refused for it too. */
const STALE =
  "This Entry was changed elsewhere, so Save would be refused. Your words are kept here: go back and discard them to see the Entry as it is now.";

/** A Save, or a new Task, that was not made: what was not done, and why. */
type NotDone = {
  of: "save" | "task";
  /** What was not done, by name, said before why once the person has been away since it was sent. */
  what: string;
  why: string;
  /** Its Entry was changed elsewhere, and still is: the page's own line says why. */
  stale: boolean;
  named: boolean;
};
/** What the page says was refused: one of those, or something else on it, by its reason alone. */
type PageProblem = NotDone | { of: "other"; why: string };

const saidByName = (each: PageProblem): each is NotDone & { named: true } =>
  each.of !== "other" && each.named;

/** A Save left with no answer: it may have been made, and is found so by the words it sent. */
type SaveLost = { key: string; words: string; version: number };
/** A new Task left with no answer, and the Entry's Tasks as it was first sent. */
type TaskLost = { key: string; title: string; had: ReadonlySet<string> };

export type KeptPage = ReturnType<typeof createKeptPage>;

/** The page open over a Context's Journal, or none, the same for each column drawn for it. */
export const entryPageIn = keptByContext((context) => {
  const [page, setPage] = createSignal<KeptPage | null>(null);
  let column: ColumnUnder | null = null;
  /** Take the page away, unless another has been opened since. */
  const close = (closing: KeptPage) => {
    if (page() === closing) setPage(null);
  };
  return {
    page,
    close,
    /**
     * Open an Entry's page, from a button, or none as a reload opens it again: not then in a Context
     * left while its Entry was read.
     */
    open(entry: Entry, start: PageStart, opener: HTMLButtonElement | null) {
      if (column === null) return;
      const opened: KeptPage = createKeptPage({
        context,
        entry,
        start,
        opener,
        column: () => column,
        close: () => close(opened),
      });
      setPage(opened);
    },
    /**
     * Called in the Journal's setup: its column is the one drawn until it is disposed, and with it
     * goes the page, unless something is at stake on it or on its way.
     */
    drawnOver(drawn: ColumnUnder) {
      column = drawn;
      onCleanup(() => {
        page()?.columnGoes();
        if (column === drawn) column = null;
      });
    },
    /**
     * The Context is shown, as the person comes back to it: the page kept takes no focus. Not
     * called for a new time zone, which leaves the focus in a field that had it.
     */
    cameBack: () => page()?.takeFocus(),
  };
});

const withoutAnswer = (notMade: NotMade) => notMade.kind === "no answer";

function createKeptPage(from: {
  context: string;
  entry: Entry;
  start: PageStart;
  opener: HTMLButtonElement | null;
  column: () => ColumnUnder | null;
  close: () => void;
}) {
  const { id } = from.entry;
  const callTool = contextTools(from.context);
  // Its Entry as last held, for when the Journal does not show it.
  const [entry, setEntry] = createSignal(from.entry);
  const [gone, setGone] = createSignal<Gone | null>(null);
  // As the page opened on it, or as it last saved it: what the next change is made against.
  const [opened, setOpened] = createSignal({
    words: from.entry.words,
    version: from.entry.version,
  });
  const [words, setWords] = createSignal(from.entry.words);
  const [title, setTitle] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [adding, setAdding] = createSignal(false);
  // The Entry changed elsewhere since the Version the words were changed from: Save would be
  // refused, and stays off.
  const [stale, setStaleNow] = createSignal(false);
  const [said, setSaid] = createSignal<string | null>(null);
  const [problems, setProblems] = createSignal<PageProblem[]>([]);
  // Whether its Entry was read, or found out of reach, since the page was last drawn afresh: until
  // then it says nothing, so what it says comes to a page already there, and is heard.
  const [entryRead, setEntryRead] = createSignal(true);
  // Whether, since then, its Entry was found to hold what was at stake, and the person has done
  // nothing on the page after: with nothing left, it closes once its Entry is read.
  let foundHeld = false;
  const [drawn, setDrawn] = createSignal<PageDrawn | null>(null);
  let focus: FocusHeld | null = { field: from.start, caret: null };
  // The Saves and new Tasks left with no answer, until one is found made or refused.
  let savesLost: SaveLost[] = [];
  let tasksLost: TaskLost[] = [];

  const changed = () => words() !== opened().words;
  const typed = () => title().trim() !== "";
  const nothingLeft = () => !changed() && !typed() && !saving() && !adding();
  /** Its Entry as the screen now holds it. */
  const entryNow = () => from.column()?.entry(id) ?? entry();

  function setStale(isStale: boolean) {
    setStaleNow(isStale);
    if (isStale) return;
    // A Save refused for it, said by name, has its own reason left: the page's line is no more true.
    setProblems((all) =>
      all.flatMap((each) => {
        if (each.of === "other" || !each.stale) return [each];
        return each.named ? [{ ...each, stale: false }] : [];
      }),
    );
  }
  const problemGoes = (of: PageProblem["of"]) =>
    setProblems((all) => all.filter((each) => each.of !== of));
  /** Say why something was not made: by its reason alone, or by name once the person has left. */
  const notDone = (of: NotDone["of"], what: string, why: string, stale = false) =>
    setProblems((all) => [
      ...all.filter((each) => each.of !== of),
      { of, what, why, stale, named: drawn() === null },
    ]);

  /** What the page says as alerts, none until its Entry is read: that it is stale is said once. */
  function alerts(): string[] {
    if (!entryRead()) return [];
    const lines = problems().flatMap((each) => {
      if (saidByName(each)) return [`${each.what} ${each.stale ? STALE : each.why}`];
      return each.of !== "other" && each.stale ? [] : [each.why];
    });
    const staleSaid = problems().some((each) => saidByName(each) && each.stale);
    return stale() && !staleSaid ? [...lines, STALE] : lines;
  }

  /** The words sent are the Entry's, as this Version of it. */
  function wordsSaved(sent: string, version: number, foundMade: boolean) {
    savesLost = [];
    batch(() => {
      problemGoes("save");
      setStale(false);
      setOpened({ words: sent, version });
    });
    // Words typed while it was out are not dropped: the page stays, with them still to save.
    if (words() !== sent) return setSaid("Saved. What you typed since is not saved yet.");
    // Found so as the person comes back, it asks nothing: the page closes once its Entry is read.
    if (!foundMade || entryRead()) drawn()?.saved();
  }

  /** The Task sent is made: its title goes, unless it was changed since. */
  function taskMade(sent: string) {
    tasksLost = tasksLost.filter((each) => each.title !== sent);
    batch(() => {
      problemGoes("task");
      if (title().trim() === sent) setTitle("");
    });
  }

  /**
   * Take the Entry as it now is, from a change made elsewhere or one of the page's own whose answer
   * was lost: found made, that counts as made. A newer Version is taken while nothing is changed on
   * the page, and one with the words on it leaves nothing to save; any other makes the page stale.
   * Not while a save is out, whose answer says what became of it, nor for a read older than the
   * Version the page has.
   */
  function takeEntry({ words: now, version, tasks }: Entry) {
    if (!adding()) {
      for (const { title: sent, had } of tasksLost) {
        if (!tasks.some((task) => task.title === sent && !had.has(task.id))) continue;
        foundHeld = true;
        taskMade(sent);
      }
    }
    if (saving() || version <= opened().version) return;
    if (savesLost.some((each) => each.words === now)) {
      foundHeld = true;
      return wordsSaved(now, version, true);
    }
    const same = now === opened().words;
    const typedSame = changed() && now === words();
    if (!same && !typedSame && changed()) return setStale(true);
    if (typedSame) foundHeld = true;
    batch(() => {
      // The words typed are the Entry's, so what was not saved of them is.
      if (typedSame) problemGoes("save");
      if (!same) setWords(now);
      setOpened({ words: now, version });
      setStale(false);
    });
  }

  /** With the page not drawn, it goes once nothing is at stake on it, on its way or to be said. */
  function goesUndrawn() {
    if (drawn() === null && nothingLeft() && problems().length === 0) from.close();
  }

  /**
   * Send a write under its key: the key of the same one left with no answer (`again`), so it is made
   * once. What refuses that may be the first's refusal, remembered, so it is sent once more, under
   * a new key. `maybe` is whether one not made may have been: with no answer, or where the sign-in
   * had lapsed as it was sent again, as the first still may.
   */
  async function sendOnce<T>(
    again: string | undefined,
    send: (key: string) => Promise<ToolResult<T>>,
  ) {
    const key = again ?? crypto.randomUUID();
    const answer = await madeOrNot(send(key));
    if ("made" in answer) return { key, answer, maybe: false };
    if (again === undefined) return { key, answer, maybe: withoutAnswer(answer.notMade) };
    if (answer.notMade.kind !== "refused") return { key, answer, maybe: true };
    const anew = crypto.randomUUID();
    const last = await madeOrNot(send(anew));
    return { key: anew, answer: last, maybe: "notMade" in last && withoutAnswer(last.notMade) };
  }

  const canSave = () =>
    !saving() && !stale() && gone() === null && changed() && words().trim() !== "";

  async function save() {
    if (!canSave()) return;
    // What was sent, and what it was sent against: the words can change while it is out.
    const sent = words();
    const { words: before, version } = opened();
    const lost = savesLost.find((each) => each.words === sent && each.version === version);
    const named = `The changes to “${summarizeWords(before)}”`;
    batch(() => {
      setSaving(true);
      setProblems([]);
      setSaid(null);
    });
    try {
      const { key, answer, maybe } = await sendOnce(lost?.key, (key) =>
        callTool("edit_entry", {
          id,
          words: sent,
          version,
          tasks: inlineTasksAdded(before, sent),
          key,
        }),
      );
      if ("made" in answer) {
        // A change by the person's own hand is never held.
        if (isHeld(answer.made)) throw new Error("A change by hand was held");
        const { record } = answer.made;
        const column = from.column();
        if (column === null) setEntry(record);
        // One made before gives back the Entry as it was then.
        else if (lost) void column.readEntry(id);
        else column.showEntry(record);
        return wordsSaved(sent, record.version, false);
      }
      const { notMade } = answer;
      savesLost = savesLost.filter((each) => each !== lost);
      const isStale = notMade.kind === "refused" && notMade.code === "stale";
      if (maybe) savesLost = [...savesLost, { key, words: sent, version }];
      // Refused for what may be an earlier Save of the page's own, its Entry says which it is.
      else if (isStale && savesLost.length > 0) await from.column()?.readEntry(id);
      setSaving(false);
      const typedNow = changed() ? words() : null;
      takeEntry(entryNow());
      const now = opened();
      const taken = now.version > version;
      // Found made, or changed elsewhere to the words typed since: there is nothing to say.
      if (taken && (now.words === sent || now.words === typedNow)) return;
      // The newer Version taken, as one changed back since, the page is not stale: Save works.
      const staleNow = isStale && !taken;
      if (staleNow) setStaleNow(true);
      const was = maybe ? "may not have been" : "were not";
      notDone("save", `${named} ${was} saved.`, notMade.message, staleNow);
    } finally {
      setSaving(false);
      // A change made elsewhere while the save was out is looked at now.
      takeEntry(entryNow());
      goesUndrawn();
    }
  }

  async function addTask() {
    const sent = title().trim();
    if (sent === "" || adding() || gone() !== null) return;
    const lost = tasksLost.find((each) => each.title === sent);
    const had = lost?.had ?? new Set(entryNow().tasks.map((task) => task.id));
    const named = summarizeWords(opened().words);
    batch(() => {
      setAdding(true);
      setProblems([]);
    });
    try {
      const { key, answer, maybe } = await sendOnce(lost?.key, (key) =>
        callTool("add_task", { entry_id: id, title: sent, key }),
      );
      if ("made" in answer) {
        const { record } = answer.made;
        const column = from.column();
        if (column === null) setEntry((held) => ({ ...held, tasks: [...held.tasks, record] }));
        else if (lost) void column.readEntry(id);
        else column.showTask(record);
        // A title typed while it was out stays, to be added next.
        return taskMade(sent);
      }
      const { notMade } = answer;
      tasksLost = tasksLost.filter((each) => each !== lost);
      if (maybe) tasksLost = [...tasksLost, { key, title: sent, had }];
      setAdding(false);
      takeEntry(entryNow());
      if (maybe && !tasksLost.some((each) => each.key === key)) return;
      const was = maybe ? "may not have been" : "was not";
      notDone("task", `“${sent}” ${was} added to “${named}”.`, notMade.message);
    } finally {
      setAdding(false);
      goesUndrawn();
    }
  }

  return {
    id,
    opener: from.opener,
    entry,
    setEntry,
    gone,
    setGone,
    words,
    title,
    /** The new Task's title typed. */
    typeTitle(now: string) {
      foundHeld = false;
      setTitle(now);
    },
    changed,
    typed,
    adding,
    alerts,
    /** What its status says, given once its Entry is read, as what was refused is. */
    said: () => (entryRead() ? said() : null),
    canSave,
    save,
    addTask,
    takeEntry,
    /** The words typed. Put back as they were opened, a stale page has nothing of its own to keep. */
    type(now: string) {
      foundHeld = false;
      setWords(now);
      if (!stale() || changed()) return;
      setStale(false);
      takeEntry(entryNow());
    },
    /**
     * Say why something else on the page was refused, or nothing more of it, in the place of what
     * was said before by its reason alone. What is said by name stays until the next Save or Add.
     */
    sayProblem(why: string | null) {
      setProblems((all) => [
        ...all.filter(saidByName),
        ...(why === null ? [] : [{ of: "other" as const, why }]),
      ]);
    },
    /** Called in the page's setup: it is drawn until it is disposed. */
    shows(page: PageDrawn) {
      setDrawn(page);
      onCleanup(() => setDrawn((now) => (now === page ? null : now)));
    },
    isDrawn: () => drawn() !== null,
    /** Where the focus goes as the page is drawn, given once. */
    takeFocus(): FocusHeld | null {
      const held = focus;
      focus = null;
      return held;
    },
    /** The page is drawn no more, the focus in one of its fields. */
    holdFocus(held: FocusHeld) {
      focus = held;
    },
    /**
     * The column goes, its Entry kept as it last held it: what was refused is said by name since.
     * With nothing at stake the page goes too, unless it has yet to say what was refused.
     */
    columnGoes() {
      const unsaid = !entryRead() && problems().length > 0;
      foundHeld = false;
      batch(() => {
        setEntry(entryNow());
        setProblems((all) =>
          all.flatMap((each) => (each.of === "other" ? [] : [{ ...each, named: true }])),
        );
        setEntryRead(false);
      });
      if (nothingLeft() && !unsaid) from.close();
    },
    /**
     * Its Entry was read since the page was drawn afresh, or could not be. Found to hold what was at
     * stake, the page closes; left with nothing by the person, as by a Task added, it stays.
     */
    readSinceDrawn() {
      takeEntry(entryNow());
      setEntryRead(true);
      if (foundHeld && nothingLeft() && problems().length === 0) drawn()?.close();
    },
  };
}

/** What a reload would lose of an Entry's page, a line each, in the Context named where one is. */
export function pageLosses(page: KeptPage, context: string | null): string[] {
  const where = keptIn(context);
  return [
    ...(page.changed() ? [`Your changes to an Entry's words${where}, not saved`] : []),
    ...(page.typed() ? [`Your new Task for an Entry${where}, not added`] : []),
  ];
}

/**
 * What was typed on the page of a Context and not saved, as the form that deletes the Context says
 * it goes too (section 10.4), or null where there is nothing.
 */
export function typedThere(context: ContextListing): string | null {
  const page = entryPageIn(context.id).page();
  const typed = [
    ...(page?.changed() ? ["your changes to an Entry's words"] : []),
    ...(page?.typed() ? ["your new Task for an Entry"] : []),
  ];
  if (typed.length === 0) return null;
  return `You typed here and did not save: ${typed.join(" and ")}. Bring ${context.name} back first to keep them.`;
}
