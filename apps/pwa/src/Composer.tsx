import {
  type Entry,
  type EntryNamed,
  followEdit,
  type LinkQuery,
  linkQueryAt,
  pickLink,
} from "@praxis/domain";
import Check from "lucide-solid/icons/check";
import { createEffect, createSignal, onCleanup, Show, untrack } from "solid-js";
import { keepDraft, type Pick, takeCaret, takeDraft, takeShared, withShared } from "./draft.ts";
import { growWithWords } from "./grow-with-words.ts";
import { focusIn } from "./hand-focus.ts";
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
import { afterPress } from "./press.ts";
import { unreachableMessage, useCallTool, useContextId } from "./tools.ts";
import { recordEntry } from "./unsent.ts";

/**
 * The Journal's composer, which records an Entry with no model turn. `@` opens a picker of the
 * Context's Persons and `#` one of its Tasks and Projects. Only a pick makes a link: the editor
 * keeps each beside the words and passes them to `record_entry`, and never matches a name to a
 * record. The Entry it records may be a Follow-up to one the person chose, and may be aimed at a
 * Project, from its page, for its next Task: the Tasks it makes are put in it once it is recorded.
 * It empties as it sends, so the next Entry can be written while one is on its way; each is sent
 * once the one before it is answered, and one refused comes back (section 8.2).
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
  onRecorded: (entry: Entry) => void;
  /**
   * The Entry was kept Unsent on this Device, to be sent once Praxis can be reached, whether its
   * links or the Entry it followed up were left off for that, and the Project it was aimed at,
   * whose Tasks it makes once sent are not put in it.
   */
  onUnsent: (leftOff: boolean, aimedAt: Aim["project"] | null) => void;
  /** The draft came from another Context, and its links stayed there. */
  onLinksLeftOff: () => void;
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  const contextId = useContextId();
  let field!: HTMLTextAreaElement;
  // The draft outlives this Context's screen: the person may change the Context before sending.
  const draft = takeDraft(contextId);
  let { leftOff } = draft;
  if (leftOff) props.onLinksLeftOff();
  const [words, setWords] = createSignal(draft.words);
  const [picks, setPicks] = createSignal<Pick[]>(draft.picks);
  // The Project the next Entry is written for, from its page: it lasts one Entry (section 8.4).
  const [aim, setAim] = createSignal<Aim | null>(draft.aim);
  const [query, setQuery] = createSignal<LinkQuery | null>(null);
  // Where the picker the person shut with Escape starts, so it stays shut as they type on.
  const [shut, setShut] = createSignal<number | null>(null);
  const [choices, setChoices] = createSignal<Choice[]>([]);
  // The choice Enter or Tab picks. None at first when only a new record is offered, so `@ali`
  // and Enter is text and a new line.
  const [highlight, setHighlight] = createSignal(-1);
  const canRecord = () => words().trim() !== "";
  // At rest, with nothing written, no Follow-up chosen, no aim and the focus elsewhere, it folds
  // to one line.
  const [focused, setFocused] = createSignal(false);
  const folded = () => !focused() && words() === "" && !props.followingUp && !aim();
  const open = () => query() !== null && choices().length > 0;
  // What the open picker offers, said: a field's active descendant is followed poorly by some
  // screen readers, so its count and how to choose are said beside it.
  const [offerSaid, setOfferSaid] = createSignal("");
  // What the field is heard with: the Entry it follows up and the Project it is for, as shown.
  const described = () =>
    [props.followingUp ? FOLLOWING_UP : null, aim() ? AIMED_AT : null]
      .filter((id) => id !== null)
      .join(" ") || undefined;
  // The field's name, which its label shortens to "In <Context>" on the screen.
  const named = () =>
    props.contextName ? `Record an Entry in ${props.contextName}` : "Record an Entry";
  // An Entry on its way has left the words already, so what they hold is the draft, and never
  // shows again in the next Context to be sent twice.
  onCleanup(() => {
    keepDraft({ context: contextId, words: words(), picks: picks(), leftOff, aim: aim() });
  });
  // Aimed from a Project's page, at once, even while an Entry is on its way: it is for the next.
  createEffect(() => {
    const asked = takeAim(contextId);
    if (asked !== null) setAim(asked);
  });
  // Opened by the shortcut or the share sheet, the composer has the caret, after what was shared
  // (section 8.9). Nothing is recorded until the person sends it.
  createEffect(() => {
    const text = takeShared();
    if (text !== null) untrack(() => changeWords(withShared(words(), text)));
    if (!takeCaret()) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  });

  /** The words changed by one edit: each pick follows it, and one the edit typed into is lost. */
  function changeWords(after: string) {
    const before = words();
    setPicks((kept) => {
      const followed = followEdit(
        before,
        after,
        kept.map((pick) => pick.anchor),
      );
      return kept.flatMap((pick, i) => {
        const anchor = followed[i];
        return anchor ? [{ ...pick, anchor }] : [];
      });
    });
    setWords(after);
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
        ? await personsOffered(callTool, contextId, typed, props.timeZone)
        : await referencesOffered(callTool, contextId, typed, "tasks and projects");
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
    setOfferSaid(offeredSaid(PICKED[found.kind], offered.choices.length, made.length > 0, typed));
  });

  function shutPicker() {
    setQuery(null);
    setChoices([]);
    setOfferSaid("");
  }

  /** Pick a choice: its name goes into the words, and the link is kept beside them. */
  function choose(choice: Choice) {
    const found = query();
    if (!found) return;
    const picked = pickLink(field.value, found, field.selectionStart, choice.name);
    changeWords(picked.words);
    setPicks((kept) => [...kept, { to: choice.to, anchor: picked.anchor }]);
    shutPicker();
    field.focus();
    field.setSelectionRange(picked.caret, picked.caret);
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
      leftOff,
    };
    setWords("");
    setPicks([]);
    setAim(null);
    leftOff = false;
    shutPicker();
    if (sent.followingUp) props.onStopFollowingUp();
    onItsWay = onItsWay.then(() => send(sent));
  }

  async function send(sent: Sent) {
    try {
      // The editor finds the Inline Tasks and keeps the links; the server never reads words for them.
      // With no network the Entry is kept Unsent, and capture never fails (section 8.8).
      const outcome = await recordEntry(contextId, {
        words: sent.words,
        links: sent.picks,
        follow_up_to: sent.followingUp?.id ?? null,
      });
      if (outcome.kind === "refused") {
        putBack(sent);
        return props.onProblem(outcome.message);
      }
      if (outcome.kind === "made") {
        props.onRecorded(outcome.value);
        if (sent.aim) void putTasksMadeIn(callTool, sent.aim, outcome.value);
      } else props.onUnsent(outcome.leftOff, sent.aim?.project ?? null);
    } catch (error) {
      putBack(sent);
      props.onProblem(unreachableMessage(error));
    }
  }

  /**
   * A refused Entry back in the composer, ahead of anything typed since, a blank line between,
   * each pick kept on its words. Its Follow-up and aim come back unless others were chosen
   * meanwhile. Refused once the composer is gone, as the Context changed, its words are lost with
   * the screen, as a draft is.
   */
  function putBack(sent: Sent) {
    const since = words();
    const joined = since === "" ? sent.words : `${sent.words}\n\n${since}`;
    const by = joined.length - since.length;
    setPicks((kept) => [
      ...sent.picks,
      ...kept.map((pick) => ({
        ...pick,
        anchor: { start: pick.anchor.start + by, end: pick.anchor.end + by },
      })),
    ]);
    setWords(joined);
    leftOff ||= sent.leftOff;
    if (sent.aim && aim() === null) setAim(sent.aim);
    if (sent.followingUp && !props.followingUp) props.onFollowingUpBack(sent.followingUp);
    // A picker open on what was typed since is looked for again where its words now are.
    shutPicker();
    if (document.activeElement === field) look();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      record();
      return;
    }
    const found = query();
    if (!found) return;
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
          />
        )}
      </Show>
      <p class="visually-hidden" aria-live="polite" aria-atomic="true">
        {offerSaid()}
      </p>
      <form
        class="composer"
        data-testid="composer"
        data-folded={folded() ? "" : undefined}
        onFocusIn={() => setFocused(true)}
        onFocusOut={(event) => {
          const form = event.currentTarget;
          afterPress(() => setFocused(form.contains(document.activeElement)));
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
              <span id={FOLLOWING_UP}>Following up “{earlier().summary}”</span>
              <button
                type="button"
                class="quiet"
                onClick={(event) => {
                  // It goes as it is pressed: the focus it held goes to the words.
                  const handOn = focusIn(event.currentTarget);
                  props.onStopFollowingUp();
                  if (handOn) field.focus();
                }}
              >
                Not a Follow-up
              </button>
            </p>
          )}
        </Show>
        <Show when={aim()}>
          {(aimed) => (
            <p class="composer-follow-up">
              <span id={AIMED_AT}>Next Task for {aimed().project.name}</span>
              <button
                type="button"
                class="quiet"
                onClick={(event) => {
                  const handOn = focusIn(event.currentTarget);
                  setAim(null);
                  if (handOn) field.focus();
                }}
              >
                Not for {aimed().project.name}
              </button>
            </p>
          )}
        </Show>
        <div class="composer-row">
          <textarea
            ref={(element) => {
              field = element;
              growWithWords(element, () => [words(), props.followingUp, aim()]);
            }}
            id={JOURNAL_COMPOSER}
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
              changeWords(event.currentTarget.value);
              look();
            }}
            onKeyDown={onKeyDown}
            onKeyUp={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) look();
            }}
            onClick={look}
            onBlur={shutPicker}
          />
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

/** What each picker offers, as its count names it. */
const PICKED: Record<LinkQuery["kind"], { one: string; many: string }> = {
  mention: { one: "Person", many: "Persons" },
  reference: { one: "Task or Project", many: "Tasks and Projects" },
};

/**
 * What an open picker says of what it offers for what was typed: how many records, whether a new
 * one is offered after them, and how to choose; or that none holds what was typed.
 */
function offeredSaid(
  names: { one: string; many: string },
  records: number,
  made: boolean,
  typed: string,
): string {
  if (records > 0) {
    const count = `${records.toLocaleString()} ${records === 1 ? names.one : names.many}`;
    return `${count}${made ? ", and a new one" : ""}. Up and Down to choose, Enter to pick.`;
  }
  const none =
    typed === "" ? `No ${names.one} to choose.` : `No ${names.one} found for “${typed}”.`;
  return made ? `${none} Down to choose a new one, Enter to pick.` : none;
}

/** An Entry sent from the composer, held until its answer: all that comes back if it is refused. */
type Sent = {
  words: string;
  picks: Pick[];
  followingUp: EntryNamed | null;
  aim: Aim | null;
  leftOff: boolean;
};
