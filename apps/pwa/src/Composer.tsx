import {
  type Entry,
  type EntryNamed,
  type LinkQuery,
  linkQueryAt,
  pickLink,
  spaceAfterPick,
} from "@praxis/domain";
import Check from "lucide-solid/icons/check";
import { createEffect, createMemo, createSignal, onCleanup, Show, untrack } from "solid-js";
import { followInputMethod, leaveField, onBoxKey } from "./composer-keys.ts";
import { Said } from "./design/Said.tsx";
import {
  edited,
  giveBack,
  keepDraft,
  type LeftOff,
  NOTHING_WRITTEN,
  type Pick,
  type Sent,
  takeCaret,
  takeDraft,
  takeRefused,
  takeShared,
  type Written,
  withPutBack,
  withShared,
} from "./draft.ts";
import { growWithWords } from "./grow-with-words.ts";
import { handFocus } from "./hand-focus.ts";
import type { JournalChangeOut } from "./journal-line.ts";
import { ComposerKey, JOURNAL_COMPOSER } from "./keys.tsx";
import { latestRead } from "./latest-read.ts";
import { pointerHovers } from "./media.ts";
import { type Aim, putTasksMadeIn, takeAim } from "./next-task.ts";
import {
  type Choice,
  ChoiceList,
  choiceKeys,
  personsOffered,
  referencesOffered,
} from "./Pickers.tsx";
import { pickerRoom } from "./picker-room.ts";
import { afterClicks } from "./press.ts";
import { reloadLoses } from "./reload-loses.ts";
import { unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { recordEntry } from "./unsent.ts";

/**
 * The Journal's composer, which records an Entry with no model turn. `@` opens a picker of the
 * Context's Persons and `#` one of its Tasks and Projects. Only a pick makes a link: the editor
 * keeps each beside the words and passes them to `record_entry`, and never matches a name to a
 * record. The Entry it records may be a Follow-up to one the person chose, and may be aimed at a
 * Project, from its page, for its next Task: the Tasks it makes are put in it once it is recorded.
 * It empties as it sends, so the next Entry can be written while one is on its way; each is sent
 * once the one before it is answered, and one refused comes back, to the composer of its own
 * Context, though the person switched Context meanwhile (section 8.2).
 */
export function Composer(props: {
  /** The Context the Entry is recorded in, named on the composer once known. */
  contextName: string | undefined;
  /** The zone the Journal's days and times are shown in, the Context's. */
  timeZone: string;
  /** The earlier Entry the one recorded continues or corrects, if the person chose one. */
  followingUp: EntryNamed | null;
  /** The Follow-up chosen goes, as the person removes it or as it goes with the Entry sent. */
  onStopFollowingUp: () => void;
  /** The Entry sent as a Follow-up was refused, and it is a Follow-up again, as it was. */
  onFollowingUpBack: (earlier: EntryNamed) => void;
  /** An Entry is sent. */
  onSending: () => JournalChangeOut;
  onRecorded: (entry: Entry, out: JournalChangeOut) => void;
  /**
   * The Entry was kept Unsent on this Device, to be sent once Praxis can be reached, whether its
   * links or the Entry it followed up were left off for that, and the Project it was aimed at,
   * whose Tasks it makes once sent are not put in it.
   */
  onUnsent: (leftOff: boolean, aimedAt: Aim["project"] | null, out: JournalChangeOut) => void;
  /** The switch that left links of the draft off, while the Journal's line says so. */
  leftOff: LeftOff | null;
  /** The draft came from another Context and links of it stayed there, or none did, or it is empty. */
  onLeftOff: (leftOff: LeftOff | null) => void;
  /**
   * The composer was opened by the shortcut or the share sheet, and is to have the caret once it is
   * in reach: `giveCaret` gives it.
   */
  onCaretWanted: (giveCaret: () => void) => void;
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  let field!: HTMLTextAreaElement;
  let box!: HTMLFormElement;
  const inputMethod = followInputMethod();
  // The draft outlives this Context's screen: the person may change the Context before sending.
  const draft = takeDraft(contextId);
  props.onLeftOff(draft.leftOff);
  // The words, the links picked in them, and where the Entries refused and put back end.
  const [written, setWritten] = createSignal<Written>({
    words: draft.words,
    picks: draft.picks,
    putBack: draft.putBack,
  });
  // Read apart, so what shows the words is not run again for a change to the picks alone.
  const words = createMemo(() => written().words);
  const picks = () => written().picks;
  // What the draft will link, named as picked: each pick's name as its words hold it, in pick
  // order, so an edit that drops a pick takes its name off. Empty with no pick.
  const linkedNames = createMemo(() => {
    const { words, picks } = written();
    return picks.map(({ anchor }) => words.slice(anchor.start, anchor.end)).join(", ");
  });
  // The Project the next Entry is written for, from its page: it lasts one Entry (section 8.4).
  const [aim, setAim] = createSignal<Aim | null>(draft.aim);
  const [query, setQuery] = createSignal<LinkQuery | null>(null);
  // Where the picker the person shut with Escape starts, so it stays shut as they type on.
  const [shut, setShut] = createSignal<number | null>(null);
  const [choices, setChoices] = createSignal<Choice[]>([]);
  // The choice Enter or Tab picks. None at first when only a new record is offered, so `@ali`
  // and Enter is text and a new line.
  const [highlight, setHighlight] = createSignal(-1);
  // The last pick, until the next edit: a space typed straight after it takes the place of the
  // space it added, so the words keep one (section 3.2).
  let lastPick: ReturnType<typeof pickLink> | null = null;
  const canRecord = () => words().trim() !== "";
  // At rest, with nothing written, no Follow-up chosen, no aim and the focus elsewhere, it folds
  // to one line.
  const [focused, setFocused] = createSignal(false);
  const folded = () => !focused() && words() === "" && !props.followingUp && !aim();
  const open = () => query() !== null && choices().length > 0;
  // What the open picker offers, said: a field's active descendant is followed poorly by some
  // screen readers, so its count and how to choose are said beside it.
  const [offerSaid, setOfferSaid] = createSignal("");
  // The query the last answer was to, so a line saying it offered nothing is not left up while the
  // next query is asked.
  const [answered, setAnswered] = createSignal<LinkQuery | null>(null);
  // What the field is heard with: the Entry it follows up, the Project it is for and what it will
  // link, as shown.
  const described = () =>
    [props.followingUp ? FOLLOWING_UP : null, aim() ? AIMED_AT : null, linkedNames() ? LINKS : null]
      .filter((id) => id !== null)
      .join(" ") || undefined;
  // The field's name, which its label shortens to "In <Context>" on the screen.
  const named = () =>
    props.contextName ? `Record an Entry in ${props.contextName}` : "Record an Entry";
  // An Entry on its way has left the words already, so what they hold is the draft, and never
  // shows again in the next Context to be sent twice.
  onCleanup(() => {
    keepDraft({ context: contextId, ...written(), leftOff: props.leftOff, aim: aim() });
  });
  reloadLoses(() => (canRecord() ? "Your words in the Journal's composer" : null));
  // Aimed from a Project's page, at once, even while an Entry is on its way: it is for the next.
  createEffect(() => {
    const asked = takeAim(contextId);
    if (asked !== null) setAim(asked);
  });
  // An Entry refused comes back, and what refused it is said: at once, or, refused once the
  // Context was switched, as the person comes back to its own.
  createEffect(() => {
    const refused = takeRefused(contextId);
    untrack(() => {
      for (const { sent, problem } of refused) {
        putBack(sent);
        props.onProblem(problem);
      }
    });
  });
  // Opened by the shortcut or the share sheet, the composer has the caret, after what was shared
  // (section 8.9). What was shared is in the words at once, whether or not the caret can be given,
  // as with an Entry's page open over the composer. Nothing is recorded until the person sends it.
  createEffect(() => {
    const text = takeShared();
    if (text !== null) untrack(() => changeWords(withShared(words(), text)));
    // Once this effect is done: what gives way to the composer, as a phone's search does, is drawn
    // away only then, and until it is the field takes no focus.
    if (takeCaret()) queueMicrotask(() => props.onCaretWanted(caretAtEnd));
  });

  /** Give the words the caret, at their end. */
  function caretAtEnd() {
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /**
   * The words changed by one edit: each pick, and where the Entries put back end, follows it, and
   * one the edit typed into or across is lost.
   */
  function changeWords(after: string) {
    setWritten((was) => edited(was, after));
    // Emptied, it had no links to leave off.
    if (after === "") props.onLeftOff(null);
  }

  /** Open, narrow or shut the picker for where the caret now is. */
  function look() {
    const caret = field.selectionStart;
    const found = field.selectionEnd === caret ? linkQueryAt(field.value, caret) : null;
    if (found?.start !== shut()) setShut(null);
    if (!found || found.start === shut()) return shutPicker();
    setQuery(found);
    void offer(found);
  }

  // Each look asks afresh. Only the answer to the latest is shown.
  const { read: offer } = latestRead(async (current, found: LinkQuery) => {
    const typed = found.typed.trim();
    const offered =
      found.kind === "mention"
        ? await personsOffered(current, callTool, contextId, typed, props.timeZone)
        : await referencesOffered(current, callTool, contextId, typed, "tasks and projects");
    if (!current()) return;
    if ("problem" in offered) return props.onProblem(offered.problem);
    // Shut meanwhile, by Escape or by leaving the words, the query is no longer asked: its
    // answer would show for the next query until that one's own answer lands.
    if (!current() || query() !== found) return;
    // With no network the picker offers what the Offline Copy holds, and makes no new Person or
    // Project, since the Device cannot tell whether one of that name exists (section 8.8).
    const made: Choice[] =
      typed === "" || offered.held
        ? []
        : [
            found.kind === "mention"
              ? { name: typed, detail: null, to: { kind: "new_person", name: typed } }
              : { name: typed, detail: null, to: { kind: "new_project", name: typed } },
          ];
    setChoices([...offered.choices, ...made]);
    setHighlight(offered.choices.length > 0 ? 0 : -1);
    setOfferSaid(offeredSaid(PICKED[found.kind], offered.choices.length, typed, offered.held));
    setAnswered(found);
  });

  function shutPicker() {
    setQuery(null);
    setAnswered(null);
    setChoices([]);
    setOfferSaid("");
  }

  /** Pick a choice: its name goes into the words, and the link is kept beside them. */
  function choose(choice: Choice) {
    const found = query();
    if (!found) return;
    const picked = pickLink(field.value, found, field.selectionStart, choice.name);
    changeWords(picked.words);
    const pick: Pick = { to: choice.to, anchor: picked.anchor };
    setWritten((was) => ({ ...was, picks: [...was.picks, pick] }));
    shutPicker();
    field.focus();
    field.setSelectionRange(picked.caret, picked.caret);
    lastPick = picked;
  }

  // The Entries sent and not yet answered, as a chain: each goes once the one before it is
  // answered, so two sent in quick succession are made in the order sent.
  let onItsWay = Promise.resolve();

  /**
   * Send what the composer holds as an Entry. It empties at once, its links, Follow-up and aim
   * going with the words, so the next can be written meanwhile; what was sent is held until the
   * answer.
   */
  function record() {
    if (!canRecord()) return;
    const sent: Sent = {
      words: words(),
      picks: picks(),
      followingUp: props.followingUp,
      aim: aim(),
    };
    setWritten(NOTHING_WRITTEN);
    setAim(null);
    shutPicker();
    if (sent.followingUp) props.onStopFollowingUp();
    const out = props.onSending();
    onItsWay = onItsWay.then(() => send(sent, out));
  }

  async function send(sent: Sent, out: JournalChangeOut) {
    try {
      // The editor finds the Inline Tasks and keeps the links; the server never reads words for them.
      // With no network the Entry is kept Unsent, and capture never fails (section 8.8).
      const outcome = await recordEntry(contextId, {
        words: sent.words,
        links: sent.picks,
        follow_up_to: sent.followingUp?.id ?? null,
      });
      if (outcome.kind === "refused") {
        return giveBack({ context: contextId, sent, problem: outcome.message });
      }
      if (outcome.kind === "made") {
        props.onRecorded(outcome.value, out);
        if (sent.aim) void putTasksMadeIn(callTool, sent.aim, outcome.value);
      } else props.onUnsent(outcome.leftOff, sent.aim?.project ?? null, out);
    } catch (error) {
      giveBack({ context: contextId, sent, problem: unreachableMessage(error) });
    }
  }

  /**
   * A refused Entry back in the composer, ahead of anything typed since, after any put back before
   * it, a blank line between each, each pick kept on its words. Its Follow-up and aim come back
   * unless others were chosen meanwhile.
   */
  function putBack(sent: Sent) {
    setWritten((was) => withPutBack(was, contextId, sent));
    if (sent.aim && aim() === null) setAim(sent.aim);
    if (sent.followingUp && !props.followingUp) props.onFollowingUpBack(sent.followingUp);
    // A picker open on what was typed since is looked for again where its words now are.
    shutPicker();
    if (document.activeElement === field) look();
  }

  function onKeyDown(event: KeyboardEvent) {
    const composed = inputMethod.owns(event);
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      record();
      return;
    }
    const found = query();
    // With no picker to shut, Escape leaves the words for the composer's box, unless an input
    // method has it (section 8.2).
    if (!found) {
      leaveField(event, composed, box);
      return;
    }
    // Escape shuts a picker whose first answer is still out, or that answer opens it after.
    if (event.key === "Escape") {
      event.preventDefault();
      setShut(found.start);
      shutPicker();
      return;
    }
    if (!open()) return;
    const list = { choices: choices(), highlight: highlight(), setHighlight, choose };
    if (choiceKeys(event, list)) return;
    // In the words, Tab picks too, as Enter does.
    const choice = choices()[highlight()];
    if (event.key === "Tab" && choice) {
      event.preventDefault();
      choose(choice);
    }
  }

  const optionId = (index: number) => `link-choice-${index}`;

  return (
    <div class="composer-area">
      <Show when={open() && query()}>
        {(found) => (
          <ChoiceList
            id="link-picker"
            label={found().kind === "mention" ? "Persons" : "Tasks and Projects"}
            choices={choices()}
            highlight={highlight()}
            optionId={optionId}
            onChoose={choose}
            ref={pickerRoom}
          />
        )}
      </Show>
      {/*
       * Offering nothing at all, the picker says so where it would be, and not only out of sight:
       * `@` in a Context with no Persons yet would otherwise open nothing and say nothing.
       */}
      <Show when={!open() && query() !== null && answered() === query() && offerSaid()}>
        {(none) => (
          <p class="link-picker picker-none" data-testid="picker-none">
            {none()}
          </p>
        )}
      </Show>
      <Said words={offerSaid()} />
      <form
        ref={box}
        class="composer"
        data-testid="composer"
        data-folded={folded() ? "" : undefined}
        // Focusable by script alone, for Escape from the words (section 8.2): no Tab stop of its own.
        tabIndex={-1}
        onKeyDown={(event) => onBoxKey(event, field)}
        onFocusIn={() => setFocused(true)}
        onFocusOut={(event) => {
          const form = event.currentTarget;
          afterClicks(() => setFocused(form.contains(document.activeElement)));
        }}
        onSubmit={(event) => {
          event.preventDefault();
          // Record is disabled once its words go with the Entry, which would leave the focus on
          // the page: where the pointer hovers it goes back to the words, as Ctrl or Cmd and
          // Enter keeps it. On a touch screen it does not, so the keyboard closes.
          if (pointerHovers()) field.focus();
          record();
        }}
      >
        {/*
         * Colour never carries the Context alone: the composer names it, "In <Context>", so a cut
         * takes the end of a long name and never all of it. The field keeps its whole name.
         */}
        <label for={JOURNAL_COMPOSER} class="composer-label">
          <span class="composer-label-words">
            {props.contextName ? `In ${props.contextName}` : "Record an Entry"}
          </span>
          <ComposerKey shown={folded()} letter="r" />
        </label>
        <Show when={props.followingUp}>
          {(earlier) => (
            <p class="composer-follow-up">
              <span id={FOLLOWING_UP} class="composer-follow-up-words">
                Following up “{earlier().summary}”
              </span>
              <button
                type="button"
                class="text-act"
                // It goes as it is pressed: the focus it held goes to the words.
                onClick={(event) => handFocus(event.currentTarget, props.onStopFollowingUp, field)}
              >
                Not a Follow-up
              </button>
            </p>
          )}
        </Show>
        <Show when={aim()}>
          {(aimed) => (
            <p class="composer-follow-up">
              <span id={AIMED_AT} class="composer-follow-up-words">
                Next Task for {aimed().project.name}
              </span>
              <button
                type="button"
                class="text-act"
                onClick={(event) => handFocus(event.currentTarget, () => setAim(null), field)}
              >
                Not for this Project
              </button>
            </p>
          )}
        </Show>
        <div class="composer-row">
          <textarea
            ref={(element) => {
              field = element;
              growWithWords(element, () => [words(), props.followingUp, aim(), linkedNames()]);
            }}
            id={JOURNAL_COMPOSER}
            class="entry-draft"
            aria-label={named()}
            rows={2}
            aria-keyshortcuts="r"
            value={words()}
            // Heard with what the Entry follows up and the Project it is for, as both are shown.
            aria-describedby={described()}
            aria-autocomplete="list"
            aria-controls={open() ? "link-picker" : undefined}
            aria-activedescendant={open() && highlight() >= 0 ? optionId(highlight()) : undefined}
            onInput={(event) => {
              const typed = event.currentTarget.value;
              const kept = lastPick && spaceAfterPick(lastPick, typed);
              lastPick = null;
              changeWords(kept ? kept.words : typed);
              // The words stand as the pick left them, so they are put back in the field by hand.
              if (kept) {
                field.value = kept.words;
                field.setSelectionRange(kept.caret, kept.caret);
              }
              look();
            }}
            onKeyDown={onKeyDown}
            onCompositionEnd={(event) => inputMethod.ended(event.timeStamp)}
            onKeyUp={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) look();
            }}
            onClick={look}
            onBlur={shutPicker}
          />
          {/*
           * Under the words, what the draft will link, as the pills under its Entry will: a name
           * picked looks as one typed, which links nothing (section 3.2).
           */}
          <Show when={linkedNames()}>
            {(names) => (
              <p id={LINKS} class="composer-links">
                Links {names()}
              </p>
            )}
          </Show>
          <button
            type="submit"
            class="record-button"
            disabled={!canRecord()}
            data-nothing-to-send={words().trim() === "" ? "" : undefined}
          >
            <Check size={16} aria-hidden="true" />
            Record
          </button>
        </div>
      </form>
    </div>
  );
}

/** The ids of what the composer's field is heard with, beside it. */
const FOLLOWING_UP = `${JOURNAL_COMPOSER}-following-up`;
const AIMED_AT = `${JOURNAL_COMPOSER}-aimed-at`;
const LINKS = `${JOURNAL_COMPOSER}-links`;

/** What each picker offers, as its count names it. */
const PICKED: Record<LinkQuery["kind"], Picked> = {
  mention: { one: "Person", many: "Persons", sign: "@", makes: "one" },
  reference: { one: "Task or Project", many: "Tasks and Projects", sign: "#", makes: "a Project" },
};

/**
 * What a picker offers, as it says so: one record and many, the sign typed to open it, and what a
 * name typed after the sign makes.
 */
type Picked = { one: string; many: string; sign: string; makes: string };

/**
 * What an open picker says of what it offers for what was typed: how many records, whether a new
 * one is offered after them, and how to choose; or that none holds what was typed, and, with
 * nothing typed and none to choose, how to make one. With no network, read from the Offline Copy
 * (`held`), it makes none.
 */
function offeredSaid(names: Picked, records: number, typed: string, held: boolean): string {
  const made = typed !== "" && !held;
  if (records > 0) {
    const count = `${records.toLocaleString()} ${records === 1 ? names.one : names.many}`;
    return `${count}${made ? ", and a new one" : ""}. Up and Down to choose, Enter to pick.`;
  }
  const howToMake = held ? "" : ` Type a name after the ${names.sign} to make ${names.makes}.`;
  const none =
    typed === ""
      ? `No ${names.one} to choose.${howToMake}`
      : `No ${names.one} found for “${typed}”.`;
  return made ? `${none} Down to choose a new one, Enter to pick.` : none;
}
