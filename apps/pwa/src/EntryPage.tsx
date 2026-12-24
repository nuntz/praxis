import { type Entry, inlineTasksAdded, isHeld, type Task } from "@praxis/domain";
import Check from "lucide-solid/icons/check";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import Plus from "lucide-solid/icons/plus";
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { followKeyboard, shownAboveKeyboardNow } from "./above-keyboard.ts";
import { focusIn, focusInOrLost, handFocus } from "./hand-focus.ts";
import { reloadLoses } from "./reload-loses.ts";
import { TaskItem } from "./TaskItem.tsx";
import { unreachableMessage, useCallTool } from "./tools.ts";

/**
 * Whether the person is in an Entry's page, the focus in it: what is under it is out of reach,
 * the page all there is, so what the Conversation says out of sight waits for them to leave it.
 */
const [inPage, setInPage] = createSignal(false);

export { inPage as inEntryPage };

/**
 * An Entry's page, over the whole Journal column (section 8.4): its words as typed, with no toolbar
 * and no preview, saved from the page's header; its Tasks, with a field that adds one at once and
 * leaves the words alone. The change to the words is made against the version the page opened on,
 * so one made meanwhile is never overwritten: it is `stale`, and the draft stays for the person to
 * keep or drop. A marked line the words gain makes a Task, as the composer's do; one they lose
 * deletes none. Leaving with words not saved, or a Task typed and not added, asks first.
 *
 * The Journal holds the page, not its Entry's row, and gives it the Entry as its live reads find it,
 * and says when it was made, as the page's heading names it. A newer Version is taken while nothing is changed here; with a change
 * made, the page says at once that Save would be refused. Its Entry gone elsewhere, the words stay,
 * Save is off, and the page says where it went.
 */
export function EntryPage(props: {
  /** The Entry as the Journal last read it: its last copy, once it is gone. */
  entry: Entry;
  /** Where the Entry went, gone from this Context elsewhere while the page was open, if it has. */
  gone: Gone | null;
  timeZone: string;
  /** When the Entry was made, with its day, as the page's header says it. */
  when: string;
  /** Where the caret goes on opening: the words, or the field that adds a Task. */
  start: PageStart;
  /** The Journal column the page is over. */
  column: HTMLElement;
  onSaved: (entry: Entry) => void;
  onTask: (task: Task) => void;
  /** Bring the Entry back from the Trash, by the page's Restore, as the Journal restores one. */
  onRestore: () => Promise<Restored>;
  /** Whether an Entry is on its way back from the Trash, which Restore waits for. */
  restoring: boolean;
  /**
   * Hands over the way to close the page for a link into the Journal followed from elsewhere, or a
   * way to the composer or the search, which would lead under it: as Back does, asking first about
   * what is at stake, then on to what was asked for.
   */
  giveCloseFor: (closeFor: (goOn: GoOn) => void) => void;
  /** The page closes, to go on to what a link leads to if it closes for one. */
  onClose: (goOn: GoOn | null) => void;
}) {
  const callTool = useCallTool();
  // As the page opened on it, or as it last saved it: what the next change is made against.
  const [opened, setOpened] = createSignal({
    words: props.entry.words,
    version: props.entry.version,
  });
  const [words, setWords] = createSignal(props.entry.words);
  const [said, setSaid] = createSignal<string | null>(null);
  const [title, setTitle] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [adding, setAdding] = createSignal(false);
  const [asking, setAsking] = createSignal(false);
  const [problem, setProblem] = createSignal<string | null>(null);
  // The Entry changed elsewhere since the Version the words were changed from: Save would be
  // refused, and stays off.
  const [stale, setStale] = createSignal(false);
  // What closing the page goes on to, while its question is up for a link: the last one followed.
  let goOn: GoOn | null = null;
  // Whether the page has closed: a save out as it did, answered since, has no page left to close,
  // and never closes the one opened after it.
  let closed = false;
  const changed = () => words() !== opened().words;
  const typed = () => title().trim() !== "";
  // What leaving would lose, as the question before it names it: nothing, once the words are saved
  // or put back and the Task added or its field emptied.
  const atStake = (): string | null => {
    if (changed() && typed()) return `${WORDS_NOT_SAVED}, and your new Task is not added.`;
    if (changed()) return `${WORDS_NOT_SAVED}.`;
    if (typed()) return "Your new Task is not added.";
    return null;
  };
  // The question's name, for what is at stake, as its line says it.
  const askedOf = () => {
    if (changed() && typed()) return "Your changes are not saved and your new Task is not added";
    return changed() ? "Your changes are not saved" : "Your new Task is not added";
  };
  reloadLoses(() => (changed() ? "Your changes to an Entry's words, not saved" : null));
  reloadLoses(() => (typed() ? "Your new Task for an Entry, not added" : null));
  const canSave = () =>
    !saving() && !stale() && props.gone === null && changed() && words().trim() !== "";
  let field!: HTMLTextAreaElement;
  let taskField!: HTMLInputElement;
  let keep: HTMLButtonElement | undefined;
  let ask: HTMLDivElement | undefined;
  let page!: HTMLElement;

  // iOS does not shrink the page for its keyboard: the page ends where the keyboard begins, so its
  // last rows, the field that adds a Task among them, scroll above it rather than under it. The
  // page shrinking can win the race with iOS's own scroll to the field with the caret, which then
  // sits below the page's end: the field that adds a Task is brought back above it. The words are
  // not, since iOS keeps their caret in view in the page itself.
  let fitted = 0;
  const fit = () => {
    const under = underKeyboard(props.column);
    if (under === fitted) return;
    fitted = under;
    page.style.bottom = `${under}px`;
    if (document.activeElement === taskField) taskField.scrollIntoView({ block: "nearest" });
  };

  // The column under the page is out of reach while it is open: the page is all there is.
  const under = [...props.column.children].filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  onMount(() => {
    for (const child of under) child.inert = true;
    onCleanup(followKeyboard(fit));
    if (props.start === "task") taskField.focus();
    else {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  });
  onCleanup(() => {
    for (const child of under) child.inert = false;
    setInPage(false);
    closed = true;
  });

  /**
   * The Entry as it now is, from a change made elsewhere: a newer Version is taken while nothing is
   * changed on the page, and else makes the page stale. Not while a save is out, whose answer says
   * what became of it, nor for a read older than the Version the page has.
   */
  function takeNewer() {
    if (saving()) return;
    const { words: now, version } = props.entry;
    const from = opened();
    if (version <= from.version) return;
    if (now === from.words) return setOpened({ words: now, version });
    if (changed()) return setStale(true);
    setOpened({ words: now, version });
    setWords(now);
  }
  createEffect(on(() => props.entry.version, takeNewer, { defer: true }));
  // A stale page whose words are put back as they were opened has nothing of its own left to
  // keep: it is stale no more, and takes the newer Version.
  createEffect(
    on(
      changed,
      (isChanged) => {
        if (isChanged || !stale()) return;
        setStale(false);
        takeNewer();
      },
      { defer: true },
    ),
  );

  // A Task added while the question is asked, the one thing at stake, leaves nothing to ask about:
  // the page closes for a link that waited on it, and else the question goes, and the focus it held
  // goes back to the field that added it.
  createEffect(
    on(atStake, (stake) => {
      if (stake !== null || !asking()) return;
      if (goOn) close();
      else handFocus(ask, stopAsking, taskField);
    }),
  );

  async function save() {
    if (!canSave()) return;
    setSaving(true);
    setProblem(null);
    setSaid(null);
    // What was sent, and what it was sent against: the words can change while it is out.
    const sent = words();
    const from = opened();
    try {
      const result = await callTool("edit_entry", {
        id: props.entry.id,
        words: sent,
        version: from.version,
        tasks: inlineTasksAdded(from.words, sent),
      });
      if (!result.ok) {
        if (result.error.code === "stale") return setStale(true);
        return setProblem(result.error.message);
      }
      // A change by the person's own hand is never held.
      if (isHeld(result.value)) throw new Error("A change by hand was held");
      props.onSaved(result.value.record);
      setOpened({ words: sent, version: result.value.record.version });
      // Saved, the page closes, asking first about a Task typed and not added (section 8.4),
      // whether or not the question was already asked of the words.
      if (words() === sent) return typed() ? askFirst() : close();
      // Words typed while it was out are not dropped: the page stays, with them still to save.
      setSaid("Saved. What you typed since is not saved yet.");
    } catch (error) {
      setProblem(unreachableMessage(error));
    } finally {
      setSaving(false);
      // A change made elsewhere while the save was out is looked at now.
      takeNewer();
    }
  }

  /**
   * Bring the Entry back from the Trash, so the words can be saved against it again. Restore goes
   * once the Entry is back: the focus it held goes on to the words.
   */
  async function restore(button: HTMLButtonElement) {
    setProblem(null);
    const held = focusIn(button);
    const restored = await props.onRestore();
    if (!restored.back) {
      if (restored.problem) setProblem(restored.problem);
      return;
    }
    if (held && focusInOrLost(button)) field.focus();
  }

  async function addTask() {
    const named = title().trim();
    if (named === "" || adding() || props.gone !== null) return;
    setAdding(true);
    setProblem(null);
    try {
      const result = await callTool("add_task", { entry_id: props.entry.id, title: named });
      if (!result.ok) return setProblem(result.error.message);
      props.onTask(result.value.record);
      // A title typed while it was out stays, to be added next.
      if (title().trim() === named) setTitle("");
    } catch (error) {
      setProblem(unreachableMessage(error));
    } finally {
      setAdding(false);
    }
  }

  /**
   * Back to the Journal, asking first when the words were changed and not saved, or a Task typed
   * and not added. Pressed while the question is up for a link, it asks for itself, in the link's
   * place.
   */
  function leave() {
    if (atStake() !== null && (!asking() || goOn)) {
      goOn = null;
      return askFirst();
    }
    close();
  }

  /** Close the page, going on to what a link that waited on it leads to, if one did. */
  function close() {
    if (!closed) props.onClose(goOn);
  }

  // A link followed while the question is up, by Back or by another link, is asked about too, in
  // the first one's place: only an answer, never a second link, discards what is at stake.
  props.giveCloseFor((followed) => {
    goOn = followed;
    if (atStake() === null) close();
    else askFirst();
  });

  /** Ask before leaving, about what is at stake, the focus on Keep editing. */
  function askFirst() {
    setAsking(true);
    queueMicrotask(() => keep?.focus());
  }

  /** The question goes with the page kept, and with it the link that waited on its answer. */
  function stopAsking() {
    goOn = null;
    setAsking(false);
  }

  /** Back to the field that holds what is at stake: the words first. */
  function keepEditing() {
    stopAsking();
    if (changed() || !typed()) field.focus();
    else taskField.focus();
  }

  return (
    <Portal mount={props.column}>
      <section
        ref={page}
        class="entry-page"
        role="dialog"
        aria-labelledby={`entry-page-when-${props.entry.id}`}
        onFocusIn={() => setInPage(true)}
        onFocusOut={(event) => {
          if (!page.contains(event.relatedTarget as Node | null)) setInPage(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          if (asking()) keepEditing();
          else leave();
        }}
      >
        <header class="entry-page-head">
          <button
            type="button"
            class="entry-page-back"
            aria-label="Back to the Journal"
            onClick={leave}
          >
            <ChevronLeft size={20} aria-hidden="true" />
            <span>Journal</span>
          </button>
          {/* Its heading, which names the page: the Journal's own is one level up. */}
          <div class="entry-page-when">
            <h2 id={`entry-page-when-${props.entry.id}`}>
              <span class="visually-hidden">The Entry of </span>
              {props.when}
            </h2>
            <Show when={props.entry.edited}>
              {" "}
              <span class="entry-page-edited">· Edited</span>
            </Show>
          </div>
          <button
            type="button"
            class="entry-page-save"
            disabled={!canSave()}
            onClick={() => void save()}
          >
            <Check size={16} aria-hidden="true" />
            Save
          </button>
        </header>
        <Show when={asking()}>
          <div
            ref={ask}
            class="entry-page-ask"
            role="alertdialog"
            aria-label={askedOf()}
            aria-describedby={`entry-page-ask-${props.entry.id}`}
            // Enter still held from the link or the button that raised the question answers nothing:
            // its repeats would press Keep editing unseen, then type new lines in the words.
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.repeat) event.preventDefault();
            }}
          >
            <span id={`entry-page-ask-${props.entry.id}`} class="entry-page-ask-said">
              {atStake()}
            </span>
            <div class="entry-page-ask-answers">
              <button ref={keep} type="button" class="quiet" onClick={keepEditing}>
                Keep editing
              </button>
              <button type="button" class="entry-page-discard" onClick={close}>
                Discard them
              </button>
            </div>
          </div>
        </Show>
        <div class="entry-page-body">
          <Show when={problem()}>
            {(message) => (
              <p class="problem" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <Show when={stale()}>
            <p class="problem" role="alert">
              {STALE}
            </p>
          </Show>
          {/*
           * The page's status, always on it and taking no room while empty, so what it says is
           * announced as it comes: where the Entry went elsewhere, and Saved.
           */}
          <p class="entry-page-said" role="status">
            <Show when={props.gone}>
              {(where) => (
                <>
                  {GONE_SAID[where()]}
                  <Show when={where() === "deleted"}>
                    {" "}
                    <button
                      type="button"
                      class="text-act"
                      disabled={props.restoring}
                      onClick={(event) => void restore(event.currentTarget)}
                    >
                      Restore
                    </button>
                  </Show>
                </>
              )}
            </Show>
            <Show when={props.gone && said()}> </Show>
            {said()}
          </p>
          <label class="visually-hidden" for={`edit-${props.entry.id}`}>
            The Entry's words
          </label>
          <textarea
            ref={field}
            id={`edit-${props.entry.id}`}
            class="entry-page-words"
            value={words()}
            onInput={(event) => {
              // First, or words put back as they were would close the page for a link.
              stopAsking();
              setWords(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void save();
              }
            }}
          />
          <p class="entry-page-hint">A line starting [] adds a Task when the words are saved.</p>
          <h3 class="entry-page-title">Its Tasks</h3>
          <ul class="task-list" aria-label="Tasks">
            <For each={props.entry.tasks}>
              {(task) => (
                <TaskItem
                  task={task}
                  timeZone={props.timeZone}
                  onTask={props.onTask}
                  onProblem={setProblem}
                />
              )}
            </For>
            <li class="task entry-page-add">
              <span class="entry-page-add-mark" aria-hidden="true" />
              <input
                ref={taskField}
                type="text"
                aria-label="New Task for this Entry"
                placeholder="Add a Task to this Entry"
                value={title()}
                onInput={(event) => {
                  stopAsking();
                  setTitle(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void addTask();
                  }
                }}
              />
              <button
                type="button"
                class="text-act entry-page-add-button"
                disabled={adding() || props.gone !== null || title().trim() === ""}
                onClick={() => void addTask()}
              >
                <Plus size={16} aria-hidden="true" />
                Add
              </button>
            </li>
          </ul>
          <p class="entry-page-hint">
            A Task added here is added at once. The words stay as they are.
          </p>
        </div>
      </section>
    </Portal>
  );
}

/**
 * Goes on to what a link into the Journal, followed from elsewhere on the screen, leads to, or to
 * its composer or its search, each a link here too.
 */
export type GoOn = {
  /** Done as the page closes, whether or not the Journal is shown then, as aiming the composer is. */
  asPageCloses?: () => void;
  /** Leads there, once the Journal is shown: what it leads to takes the focus. */
  lead: () => void;
};

/** Where an Entry's page puts the caret on opening: in its words, or in the field that adds a Task. */
export type PageStart = "words" | "task";

/**
 * What a Restore came to: the Entry back, or not, with the problem that refused it, or with none,
 * as one already on its way was asked for nothing more.
 */
export type Restored = { back: true } | { back: false; problem?: string };

/**
 * Where an Entry went, gone from this Context while its page was open: to the Trash, to another
 * Context, or somewhere the Trash could not be read to tell.
 */
export type Gone = "deleted" | "moved" | "unknown";

const GONE_SAID: Record<Gone, string> = {
  deleted: "Sent to the Trash elsewhere. Your words are kept here.",
  moved: "Moved to another Context elsewhere. Your words are kept here.",
  unknown: "Gone from this Context elsewhere. Your words are kept here.",
};

/** The words at stake on leaving, as the question before it names them. */
const WORDS_NOT_SAVED = "Your changes to the words are not saved";

/** Said once the Entry changed elsewhere since the words were changed here: Save is then off. */
const STALE =
  "This Entry was changed elsewhere, so Save would be refused. Your words are kept here: go back and discard them to see the Entry as it is now.";

/** How much of the column is under the on-screen keyboard: none of it while the page is pinched in. */
function underKeyboard(column: Element): number {
  const under = column.getBoundingClientRect().bottom - shownAboveKeyboardNow(column).bottom;
  return Math.max(0, Math.round(under));
}
