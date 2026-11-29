import { type Effect, type Entry, inlineTasksAdded, isHeld, type Task } from "@praxis/domain";
import Check from "lucide-solid/icons/check";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import Plus from "lucide-solid/icons/plus";
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { Portal } from "solid-js/web";
import { shownAboveKeyboardNow } from "./above-keyboard.ts";
import { TaskItem } from "./TaskItem.tsx";
import { unreachableMessage, useCallTool } from "./tools.ts";

/**
 * An Entry's page, over the whole Journal column (section 8.4): its words as typed, with no toolbar
 * and no preview, saved from the page's header; its Tasks, with a field that adds one at once and
 * leaves the words alone. The change to the words is made against the version the page opened on,
 * so one made meanwhile is never overwritten: it is `stale`, and the draft stays for the person to
 * keep or drop. A marked line the words gain makes a Task, as the composer's do; one they lose
 * deletes none. Leaving with words not saved asks first.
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
  start: "words" | "task";
  /** The Journal column the page is over. */
  column: HTMLElement;
  onSaved: (entry: Entry) => void;
  onTask: (task: Task) => void;
  /** The Entry is back from the Trash, by the page's Restore: shown once what it changed is read. */
  onRestored: (effects: Effect[]) => Promise<void>;
  onClose: () => void;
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
  const [restoring, setRestoring] = createSignal(false);
  const changed = () => words() !== opened().words;
  const canSave = () =>
    !saving() && !stale() && props.gone === null && changed() && words().trim() !== "";
  let field!: HTMLTextAreaElement;
  let taskField!: HTMLInputElement;
  let keep: HTMLButtonElement | undefined;
  let page!: HTMLElement;
  let body!: HTMLDivElement;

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
  // While the keyboard comes up, iOS's measures of the page disagree for a moment, and once they
  // settle it says nothing more: each change is measured again on every frame for a while after.
  const SETTLE_MS = 600;
  let settling = 0;
  let settleUntil = 0;
  const fitAboveKeyboard = () => {
    fit();
    settleUntil = performance.now() + SETTLE_MS;
    if (settling) return;
    const again = () => {
      fit();
      settling = performance.now() < settleUntil ? requestAnimationFrame(again) : 0;
    };
    settling = requestAnimationFrame(again);
  };
  window.visualViewport?.addEventListener("resize", fitAboveKeyboard);
  window.visualViewport?.addEventListener("scroll", fitAboveKeyboard);
  window.addEventListener("scroll", fitAboveKeyboard);
  onCleanup(() => {
    cancelAnimationFrame(settling);
    window.visualViewport?.removeEventListener("resize", fitAboveKeyboard);
    window.visualViewport?.removeEventListener("scroll", fitAboveKeyboard);
    window.removeEventListener("scroll", fitAboveKeyboard);
  });

  // The field grows with the words. Measured at `auto`, it is as short as it can be for a moment,
  // which clamps the page's scroll: the page is given back where it was, so a key typed in long
  // words never moves it.
  const grow = () => {
    const scrolled = body.scrollTop;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
    body.scrollTop = scrolled;
  };

  // The column under the page is out of reach while it is open: the page is all there is.
  const under = [...props.column.children].filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  onMount(() => {
    for (const child of under) child.inert = true;
    fitAboveKeyboard();
    grow();
    if (props.start === "task") taskField.focus();
    else {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  });
  onCleanup(() => {
    for (const child of under) child.inert = false;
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
    grow();
  }
  createEffect(on(() => props.entry.version, takeNewer, { defer: true }));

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
      // Words typed while it was out are not dropped: the page stays, with them still to save.
      if (words() === sent) return props.onClose();
      setOpened({ words: sent, version: result.value.record.version });
      setSaid("Saved. What you typed since is not saved yet.");
    } catch (error) {
      setProblem(unreachableMessage(error));
    } finally {
      setSaving(false);
      // A change made elsewhere while the save was out is looked at now.
      takeNewer();
    }
  }

  /** Bring the Entry back from the Trash, so the words can be saved against it again. */
  async function restore() {
    if (restoring()) return;
    setRestoring(true);
    setProblem(null);
    try {
      const result = await callTool("restore", { id: props.entry.id });
      if (!result.ok) return setProblem(result.error.message);
      await props.onRestored(result.value.effects);
      // Restore goes once the Entry is back: the focus goes on to the words.
      field.focus();
    } catch (error) {
      setProblem(unreachableMessage(error));
    } finally {
      setRestoring(false);
    }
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

  /** Back to the Journal, asking first when the words were changed and not saved. */
  function leave() {
    if (changed() && !asking()) {
      setAsking(true);
      queueMicrotask(() => keep?.focus());
      return;
    }
    props.onClose();
  }

  function keepEditing() {
    setAsking(false);
    field.focus();
  }

  return (
    <Portal mount={props.column}>
      <section
        ref={page}
        class="entry-page"
        role="dialog"
        aria-labelledby={`entry-page-when-${props.entry.id}`}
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
          <div class="entry-page-ask" role="alertdialog" aria-label="Your changes are not saved">
            <span class="entry-page-ask-said">Your changes to the words are not saved.</span>
            <button ref={keep} type="button" class="quiet" onClick={keepEditing}>
              Keep editing
            </button>
            <button type="button" class="entry-page-discard" onClick={() => props.onClose()}>
              Discard them
            </button>
          </div>
        </Show>
        <div ref={body} class="entry-page-body">
          <Show when={problem()}>
            {(message) => (
              <p class="problem" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <Show when={props.gone}>
            {(where) => (
              <p class="entry-page-said" role="status">
                {GONE_SAID[where()]}
                <Show when={where() === "deleted"}>
                  {" "}
                  <button
                    type="button"
                    class="quiet"
                    disabled={restoring()}
                    onClick={() => void restore()}
                  >
                    Restore
                  </button>
                </Show>
              </p>
            )}
          </Show>
          <Show when={stale()}>
            <p class="problem" role="alert">
              {STALE}
            </p>
          </Show>
          <Show when={said()}>
            {(message) => (
              <p class="entry-page-said" role="status">
                {message()}
              </p>
            )}
          </Show>
          <label class="visually-hidden" for={`edit-${props.entry.id}`}>
            The Entry's words
          </label>
          <textarea
            ref={field}
            id={`edit-${props.entry.id}`}
            class="entry-page-words"
            value={words()}
            onInput={(event) => {
              setWords(event.currentTarget.value);
              setAsking(false);
              grow();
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
                onInput={(event) => setTitle(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void addTask();
                  }
                }}
              />
              <button
                type="button"
                class="quiet entry-page-add-button"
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
 * Where an Entry went, gone from this Context while its page was open: to the Trash, to another
 * Context, or somewhere the Trash could not be read to tell.
 */
export type Gone = "deleted" | "moved" | "unknown";

const GONE_SAID: Record<Gone, string> = {
  deleted: "Sent to the Trash elsewhere. Your words are kept here.",
  moved: "Moved to another Context elsewhere. Your words are kept here.",
  unknown: "Gone from this Context elsewhere. Your words are kept here.",
};

/** Said once the Entry changed elsewhere since the words were changed here: Save is then off. */
const STALE =
  "This Entry was changed elsewhere, so Save would be refused. Your words are kept here: go back and discard them to see the Entry as it is now.";

/** How much of the column is under the on-screen keyboard: none of it while the page is pinched in. */
function underKeyboard(column: Element): number {
  const under = column.getBoundingClientRect().bottom - shownAboveKeyboardNow(column).bottom;
  return Math.max(0, Math.round(under));
}
