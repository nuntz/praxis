import {
  type Entry,
  type ErrorCode,
  followEdit,
  inlineTasks,
  KEY_DAYS,
  type NewLink,
  type Task,
  type ToolResult,
} from "@praxis/domain";
import { batch, createSignal, onCleanup } from "solid-js";
import { heldForUnsent, knowUnsent } from "./offline-copy.ts";
import { online } from "./online.ts";
import { keptIn } from "./reload-loses.ts";
import {
  readStored,
  store,
  type Unsent,
  type UnsentEntry,
  type UnsentFields,
  type UnsentFinish,
} from "./stored.ts";
import { contextTools, SignInLapsed, signInLapsed, Unreachable, unsentTools } from "./tools.ts";

// The two writes the Device takes with no network (section 8.8, ADR 0020): recording an Entry and
// finishing a Task. Each stays Unsent on this Device, in its storage, until Praxis receives it.
// The server judges it on arrival under the ordinary rules: the Device works out no Effect.

/**
 * Where this browser keeps its Unsent writes, in the order made. Every later release reads them as
 * stored there, since the screen that stored one may be replaced before it is sent (section 8.8).
 */
const UNSENT = "praxis.unsent";

const [all, setAll] = createSignal<Unsent[]>(readStored(UNSENT));

// Clearing the Offline Copy asks first about these (section 8.8).
knowUnsent(() => all().length > 0);

/**
 * What is typed in an Unsent Entry's editor and not saved, by its write: held here and not by the
 * editor, so it is there wherever the write is next shown, after a switch of Context, a new time
 * zone or a refusal (section 8.4). In memory only: a reload loses it, and it goes with its write.
 */
const [typed, setTyped] = createSignal<ReadonlyMap<string, string>>(new Map());

/** The words typed in this Unsent Entry's editor and not saved, or null where there are none. */
export function typedInUnsent(id: string): string | null {
  return typed().get(id) ?? null;
}

/** The words now in this Unsent Entry's editor: its own words again, nothing is typed. */
export function typeInUnsent(id: string, words: string | null): void {
  const write = all().find((each) => each.id === id);
  const own = write?.kind === "entry" && write.words === words;
  setTyped((now) => {
    const after = new Map(now);
    if (words === null || own || !write) after.delete(id);
    else after.set(id, words);
    return after;
  });
}

// The Unsent Entries whose editor is drawn, which says for itself what a reload would lose.
const [editorsDrawn, setEditorsDrawn] = createSignal<readonly string[]>([]);

/** Called in an editor's setup: this Unsent Entry's is drawn until it is disposed. */
export function editorDrawn(id: string): void {
  setEditorsDrawn((all) => [...all, id]);
  onCleanup(() => setEditorsDrawn((all) => all.toSpliced(all.indexOf(id), 1)));
}

/** What is typed in Unsent Entries' editors that are not drawn, by the Context of each. */
export function typedInUndrawn(): string[] {
  return all()
    .filter(({ id }) => typed().has(id) && !editorsDrawn().includes(id))
    .map((write) => write.context);
}

/** What a reload would lose of an Unsent Entry's editor, in the Context named where one is. */
export const editorLoss = (context: string | null) =>
  `Your changes to an Unsent Entry${keptIn(context)}, not saved`;

/** Show the writes as they now are: what was typed in one gone goes with it. */
function show(writes: Unsent[]): void {
  setAll(writes);
  if ([...typed().keys()].every((id) => writes.some((write) => write.id === id))) return;
  setTyped((now) => new Map([...now].filter(([id]) => writes.some((write) => write.id === id))));
}

/** Every Unsent write on this Device, in the order made, refused ones among them. */
export { all as unsent };

/**
 * Store the writes as they now are. Without storage they still live while Praxis is open: the
 * browser would not promise to keep them anyway, which the screen says (`storagePromised`).
 */
function save(writes: Unsent[]): void {
  show(writes);
  if (!store(UNSENT, writes)) setStoragePromised(false);
}

function update(id: string, change: (write: Unsent) => Unsent | null): void {
  save(
    all().flatMap((write) => {
      if (write.id !== id) return [write];
      const changed = change(write);
      return changed ? [changed] : [];
    }),
  );
}

// Another window of Praxis on this Device changed them.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === UNSENT) show(readStored(UNSENT));
  });
}

/**
 * Whether the browser has promised to keep this Device's storage for good: null until asked. Praxis
 * asks once it holds an Unsent write, and says so beside the count where the browser will not.
 */
const [storagePromised, setStoragePromised] = createSignal<boolean | null>(null);

export { storagePromised };

async function askToKeepStorage(): Promise<void> {
  if (storagePromised() !== null) return;
  try {
    const storage = navigator.storage;
    if (!storage?.persist) return void setStoragePromised(false);
    setStoragePromised((await storage.persisted()) || (await storage.persist()));
  } catch {
    setStoragePromised(false);
  }
}

/** Whether a write is to be sent: one refused, or too old to send by itself, is the person's. */
export function toSend(write: Unsent): boolean {
  return write.refused === null;
}

/** The write being sent now, which the person cannot change until its answer is in. */
const [beingSent, setBeingSent] = createSignal<string | null>(null);

export { beingSent };

/** How long a key is remembered: a write keyed earlier is not sent by itself (section 8.8). */
const KEY_REMEMBERED = KEY_DAYS * 24 * 60 * 60 * 1000;

const TOO_OLD = `It was made more than ${KEY_DAYS} days ago, so Praxis can no longer tell whether it was already received. It was not sent.`;

const EDITED_TOO_LATE =
  "This Entry had already reached Praxis before your edit, so it is kept there with the words it had then. Copy your edit to make it in the Journal, or discard it here.";

/** What a sent write gave back, heard by whatever shows its Context. */
export type Sent =
  | { kind: "entry"; context: string; entry: Entry }
  /** `changed` is false where the Task was finished already, elsewhere, so this finish did nothing. */
  | { kind: "finish"; context: string; task: Task; changed: boolean };

const sentListeners = new Set<(sent: Sent) => void>();

/** Hear each Unsent write as the server accepts it. Returns how to stop. */
export function onSent(listener: (sent: Sent) => void): () => void {
  sentListeners.add(listener);
  return () => sentListeners.delete(listener);
}

/**
 * What became of a write made now: made, with whether it changed anything, refused at once, or kept
 * Unsent, with whether anything it was given was left off for that.
 */
export type Outcome<T> =
  | { kind: "made"; value: T; changed: boolean }
  | { kind: "unsent"; leftOff: boolean }
  | { kind: "refused"; code: ErrorCode; message: string };

/**
 * Make a write: sent at once while the Device has the network and nothing Unsent is to be sent
 * ahead of it, so writes are sent in the order made, and otherwise, or when the network fails or
 * the sign-in has lapsed on the way, kept Unsent with the time it was made. Its key goes with it
 * either way, so a write whose answer was lost is made once when it is sent again. A refusal at
 * once is the screen's to show, as any write's is.
 */
async function make<T>(
  write: Unsent,
  sendAtOnce: (key: string) => Promise<ToolResult<{ record: T; changed: boolean }>>,
  leftOff: boolean,
): Promise<Outcome<T>> {
  if (online() && !signInLapsed() && !all().some(toSend)) {
    try {
      // Sent at once, it is made when it arrives: the Device's clock is never set against it.
      const result = await sendAtOnce(write.key);
      if (result.ok) {
        return { kind: "made", value: result.value.record, changed: result.value.changed };
      }
      return { kind: "refused", code: result.error.code, message: result.error.message };
    } catch (error) {
      if (!(error instanceof Unreachable || error instanceof SignInLapsed)) throw error;
      if (error instanceof Unreachable) retryLater();
    }
  }
  save([...all(), write]);
  void askToKeepStorage();
  return { kind: "unsent", leftOff };
}

/** What a new Unsent write starts with. */
function newUnsent(context: string): UnsentFields {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    context,
    key: crypto.randomUUID(),
    keyed_at: now,
    made_at: now,
    refused: null,
  };
}

/**
 * Record an Entry in a Context, Unsent if need be. Sent at once it takes its links and the Entry it
 * follows up. Kept Unsent it takes only the links to records the Offline Copy holds and a Follow-up
 * to an Entry it holds, none with no copy, and says when it left any off (section 8.8).
 */
export function recordEntry(
  context: string,
  entry: { words: string; links: NewLink[]; follow_up_to: string | null },
): Promise<Outcome<Entry>> {
  const tasks = inlineTasks(entry.words);
  const { links, follow_up_to, leftOff } = heldForUnsent(context, entry);
  const write: UnsentEntry = {
    ...newUnsent(context),
    kind: "entry",
    words: entry.words,
    tasks,
    links,
    follow_up_to,
  };
  return make(
    write,
    (key) =>
      contextTools(context)("record_entry", {
        words: entry.words,
        tasks,
        links: entry.links,
        ...(entry.follow_up_to ? { follow_up_to: entry.follow_up_to } : {}),
        key,
      }),
    leftOff,
  );
}

/** Finish a Task in a Context, Unsent if need be. */
export function finishTask(
  context: string,
  task: { id: string; title: string },
): Promise<Outcome<Task>> {
  const write: UnsentFinish = {
    ...newUnsent(context),
    kind: "finish",
    task: { id: task.id, title: task.title },
  };
  return make(write, (key) => contextTools(context)("finish_task", { id: task.id, key }), false);
}

/**
 * An Unsent Entry with these words, the Inline Tasks they hold, and its links followed through the
 * change, as the composer follows a pick: a link whose span the change typed into is lost.
 */
function withWords(write: Unsent, words: string): Unsent {
  if (write.kind !== "entry") return write;
  const anchored = write.links.flatMap((link) => (link.anchor ? [link.anchor] : []));
  const followed = followEdit(write.words, words, anchored);
  let next = 0;
  const links = write.links.flatMap((link) => {
    if (!link.anchor) return [link];
    const anchor = followed[next++];
    return anchor ? [{ ...link, anchor }] : [];
  });
  return { ...write, words, tasks: inlineTasks(words), links };
}

/** Change an Unsent Entry's words, and its Inline Tasks with them, leaving no trace. */
export function editUnsent(id: string, words: string): void {
  // At once, so its row drawn again with these words is not drawn with its editor open.
  batch(() => {
    typeInUnsent(id, null);
    update(id, (write) => withWords(write, words));
  });
}

/** Discard an Unsent write, or undo an Unsent finish, or dismiss a refused one: no trace is left. */
export function discardUnsent(id: string): void {
  update(id, () => null);
}

/**
 * Discard the Unsent writes the person was asked about, as they chose to with the Offline Copy
 * cleared: never one made since, and never the one out to the server, whose answer is still to
 * come and is dealt with as any other's.
 */
export function discardUnsentWrites(ids: string[]): void {
  const out = beingSent();
  save(all().filter((write) => write.id === out || !ids.includes(write.id)));
}

/**
 * Send a refused Entry again, with these words. It takes a new key, since the server remembers the
 * refusal under the old one, and keeps the time it was made.
 */
export function sendAgain(id: string, words: string): void {
  batch(() => {
    typeInUnsent(id, null);
    update(id, (write) => ({
      ...withWords(write, words),
      key: crypto.randomUUID(),
      keyed_at: new Date().toISOString(),
      refused: null,
    }));
  });
  void sendUnsent();
}

/** The finish of a Task kept Unsent and still to be sent, if there is one. */
export function unsentFinishOf(task: string): UnsentFinish | null {
  return (
    all().find(
      (write): write is UnsentFinish =>
        write.kind === "finish" && write.task.id === task && toSend(write),
    ) ?? null
  );
}

let sending = false;

/**
 * Send what is to be sent, one at a time in the order made, while Praxis is open and has the
 * network (section 8.8). A refusal is kept with the server's reason, and the rest go on, since no
 * Unsent write depends on another. A network failure stops it, to be tried again; a lapsed sign-in
 * too, until the person signs in again.
 */
export async function sendUnsent(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      if (!online() || signInLapsed()) return;
      const next = all().find(toSend);
      if (!next) return;
      if (Date.now() - Date.parse(next.keyed_at) > KEY_REMEMBERED) {
        update(next.id, (write) => ({ ...write, refused: TOO_OLD }));
        continue;
      }
      // The person cannot change it while it is out, so what was sent is what the answer is to.
      setBeingSent(next.id);
      let result: ToolResult<{ record: Entry | Task; changed: boolean }>;
      try {
        result = await sendOne(next);
      } catch (error) {
        // A lapsed sign-in waits for the person to sign in again, which opens Praxis afresh.
        if (error instanceof SignInLapsed) return;
        if (error instanceof Unreachable) return retryLater();
        throw error;
      } finally {
        setBeingSent(null);
      }
      pause = FIRST_PAUSE;
      if (!result.ok) {
        const reason = result.error.message;
        update(next.id, (write) => ({ ...write, refused: reason }));
        continue;
      }
      // Shown as accepted before it leaves the Device, so it is never shown as neither.
      const sent: Sent =
        next.kind === "entry"
          ? { kind: "entry", context: next.context, entry: result.value.record as Entry }
          : {
              kind: "finish",
              context: next.context,
              task: result.value.record as Task,
              changed: result.value.changed,
            };
      for (const listener of sentListeners) listener(sent);
      // An Entry whose answer was lost reached Praxis before the person edited it here: its key
      // gave back the first words, so the edit is put to them rather than dropped (section 8.8).
      // So are words typed in its editor and not saved as it was accepted.
      if (sent.kind === "entry" && next.kind === "entry") {
        const typedIn = typedInUnsent(next.id);
        const edit = typedIn?.trim() ? typedIn : next.words;
        if (sent.entry.words !== edit) {
          batch(() => {
            typeInUnsent(next.id, null);
            update(next.id, (write) => ({ ...withWords(write, edit), refused: EDITED_TOO_LATE }));
          });
          continue;
        }
      }
      discardUnsent(next.id);
    }
  } finally {
    sending = false;
  }
}

/**
 * One Unsent write, sent as it was made, with its key and its time: no write on its way for a
 * reload to wait on, as the new screen sends it again if its answer is lost (section 8.8).
 */
function sendOne(write: Unsent): Promise<ToolResult<{ record: Entry | Task; changed: boolean }>> {
  const tools = unsentTools(write.context);
  const { key, made_at } = write;
  if (write.kind === "finish") return tools("finish_task", { id: write.task.id, key, made_at });
  const links = write.links.map(({ to, anchor }) => ({
    to: { kind: to.kind, id: to.id },
    ...(anchor ? { anchor } : {}),
  }));
  return tools("record_entry", {
    words: write.words,
    tasks: write.tasks,
    ...(links.length > 0 ? { links } : {}),
    ...(write.follow_up_to ? { follow_up_to: write.follow_up_to.id } : {}),
    key,
    made_at,
  });
}

/** How long after a network failure what is to be sent is tried again: it doubles each time. */
const FIRST_PAUSE = 2000;
const LONGEST_PAUSE = 60_000;
let pause = FIRST_PAUSE;
let retry: ReturnType<typeof setTimeout> | null = null;

/**
 * Try again after a network failure, a little later each time, since the Device may still say it
 * has the network when it cannot reach Praxis. One with no network waits to be back online.
 */
function retryLater(): void {
  if (retry !== null) return;
  retry = setTimeout(() => {
    retry = null;
    void sendUnsent();
  }, pause);
  pause = Math.min(pause * 2, LONGEST_PAUSE);
}

/**
 * Send what is to be sent now and whenever the Device may have the network again: coming back
 * online or into view. Returns how to stop.
 */
export function keepSending(): () => void {
  const send = () => void sendUnsent();
  const onVisible = () => {
    if (document.visibilityState === "visible") send();
  };
  window.addEventListener("online", send);
  document.addEventListener("visibilitychange", onVisible);
  if (all().length > 0) void askToKeepStorage();
  send();
  return () => {
    window.removeEventListener("online", send);
    document.removeEventListener("visibilitychange", onVisible);
    if (retry !== null) clearTimeout(retry);
    retry = null;
  };
}
