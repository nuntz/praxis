import {
  ACCENTS,
  type Accent,
  type ContextListing,
  type DeploymentToolInput,
  type DeploymentToolName,
} from "@praxis/domain";
import Archive from "lucide-solid/icons/archive";
import ArchiveRestore from "lucide-solid/icons/archive-arrow-up";
import Palette from "lucide-solid/icons/palette";
import Trash from "lucide-solid/icons/trash";
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onMount,
  Show,
  Switch,
} from "solid-js";
import type { Action } from "./design/Menu.tsx";
import {
  ChangeButton,
  Problem,
  placedBefore,
  SaidRow,
  SettingsGroup,
} from "./design/SettingRows.tsx";
import { deviceTimeZone } from "./device.ts";
import { ExportMade, MakeExport } from "./Export.tsx";
import { typedNewName } from "./follow-record.ts";
import { focusIfLost, focusOpened } from "./hand-focus.ts";
import { latestRead } from "./latest-read.ts";
import { marksSentOnLeaving } from "./leaving.tsx";
import { closedByEscape } from "./opened-form.ts";
import { RecordRow } from "./RecordRow.tsx";
import {
  listedCount,
  type SectionChanges,
  SettingsSection,
  sectionChanges,
} from "./SettingsSection.tsx";
import { TimeZonePicker } from "./TimeZonePicker.tsx";
import { DOWNLOADED } from "./Trash.tsx";
import { callDeploymentTool, useContextId } from "./tools.ts";

/** An accent as the person reads it. */
function accentName(accent: Accent): string {
  return accent[0]?.toUpperCase() + accent.slice(1);
}

/**
 * The accent a new Context starts on: the first that no Context in use has, so that colour tells
 * them apart. A retired Context's is free; with none free, it is the first of them all.
 */
function firstFreeAccent(contexts: ContextListing[]): Accent {
  const taken = new Set(contexts.filter(({ retired }) => !retired).map(({ accent }) => accent));
  return ACCENTS.find((accent) => !taken.has(accent)) ?? ACCENTS[0];
}

/** A Deployment tool that changes one Context, and returns it as it now is. */
type ContextChange = Extract<
  DeploymentToolName,
  "create_context" | "rename_context" | "set_context_accent" | "bring_back_context"
>;

/** The note of the only Context not retired, which `retire_context` refuses (section 4.11). */
const ONLY_ONE = "The only Context: make another to retire it.";

/** A Context deleted here, said where its row stood: before the row that followed it, or last. */
type Said = { said: string; before: string | null };

/**
 * What a Context marked to retire says until Contexts is left (ADR 0028): what else ends with it,
 * by how many Connections it has, or, unread, that any it has do.
 */
function retires(connections: number | undefined): string {
  const after =
    connections === undefined
      ? "Any Connections it has end."
      : connections === 0
        ? "Nothing else ends."
        : connections === 1
          ? "Its Connection ends."
          : `Its ${connections} Connections end.`;
  return `Retires when you leave Contexts. ${after}`;
}

/**
 * Whether a Context was just made from Contexts. Made, it becomes the current one, which draws
 * Settings afresh over it, so the Contexts drawn then give the focus back to New Context…, as
 * Cancel does.
 */
let madeHere = false;

/**
 * The Deployment's Contexts, in its settings (section 8.6): each with its accent, the current one
 * said so, renamed, given another accent, retired or brought back here, and a new one made from a
 * form opened on demand. Retiring hides a Context and deletes nothing; a retired one can then be
 * deleted for good (section 10.4). Retiring also ends its Connections, which bringing it back does
 * not, so Retire only marks it, and it retires as Contexts is left (ADR 0028). One deleted is said
 * where its row stood, until the person's next act here: a change sent, a mark, or what they open.
 */
export function Contexts(props: {
  contexts: ContextListing[];
  onChanged: (context: ContextListing) => void;
  onMade: (context: ContextListing) => void;
  onDeleted: (id: string) => void;
  /** Says what the screen must say once Contexts is no longer shown to say it. */
  onProblem: (message: string) => void;
}) {
  // A Context deleted, said where its row stood until the person's next act.
  const [said, setSaid] = createSignal<Said | null>(null);
  const saidId = createUniqueId();
  const sent = sectionChanges();
  const changes: SectionChanges = {
    ...sent,
    change: (at, send, options) => {
      setSaid(null);
      return sent.change(at, send, options);
    },
  };
  const current = useContextId();
  const retiring = marksSentOnLeaving<string>({
    sends: (marked) =>
      [...marked].map((id) => async () => {
        const retired = await callDeploymentTool("retire_context", { id });
        if (retired.ok) props.onChanged(retired.value.record);
        return retired;
      }),
    inWords: (marked) =>
      marked.size === 0
        ? null
        : marked.size === 1
          ? "a Context to retire"
          : `${marked.size} Contexts to retire`,
    unsent: {
      nothing: "Praxis could not be reached: nothing was retired.",
      notAll: "Praxis could not be reached: some of what you marked was not retired.",
    },
    onProblem: (message) => props.onProblem(message),
  });
  const connected = connectionsByContext();
  const [making, setMaking] = createSignal(false);
  let newButton: HTMLButtonElement | undefined;
  onMount(() => {
    if (!madeHere) return;
    madeHere = false;
    focusIfLost(newButton);
  });
  const byId = (id: string) => props.contexts.find((context) => context.id === id);
  // A Context marked to retire is counted as retired, so the last one left is never marked too.
  const staying = () =>
    props.contexts.filter((context) => !context.retired && !retiring.has(context.id));

  /**
   * The rows: each Context by its id, so one changed keeps its row, and what is open in it; and what
   * a deletion said where its row stood.
   */
  const rows = createMemo((): (string | Said)[] => {
    const ids = props.contexts.map((context) => context.id);
    const line = said();
    return line === null ? ids : placedBefore(ids, (id) => id, line, line.before);
  });

  /** A Context is deleted: the line saying so takes its row's place, and the focus that went with it. */
  function deleted({ id, name }: ContextListing) {
    const ids = props.contexts.map((context) => context.id);
    const before = ids[ids.indexOf(id) + 1] ?? null;
    props.onDeleted(id);
    setSaid({ said: `${name} is deleted for good.`, before });
    focusIfLost(document.getElementById(saidId));
  }

  return (
    <SettingsSection note="Each Context keeps a Journal, a Conversation and settings of its own. Retiring one hides it and ends its Connections, and deletes nothing.">
      <SettingsGroup
        heading="Contexts"
        problem={changes.problemAt("contexts")}
        list={{
          each: rows(),
          empty: "No Context is made yet.",
          row: (row) =>
            typeof row === "string" ? (
              <Show when={byId(row)}>
                {(context) => (
                  <ContextRow
                    context={context()}
                    current={row === current}
                    only={staying().length === 1 && staying()[0]?.id === row}
                    changes={changes}
                    onOpen={() => setSaid(null)}
                    onChanged={props.onChanged}
                    onDeleted={deleted}
                    retiring={retiring.has(row) ? retires(connected.of(row)) : null}
                    onRetire={(on) => {
                      setSaid(null);
                      retiring.mark(row, on);
                      if (on) void connected.read();
                    }}
                  />
                )}
              </Show>
            ) : (
              <SaidRow id={saidId} said={row.said} />
            ),
        }}
      />
      <Show
        when={making()}
        fallback={
          <button
            ref={newButton}
            type="button"
            class="quiet"
            onClick={() => {
              setSaid(null);
              setMaking(true);
            }}
          >
            New Context…
          </button>
        }
      >
        <NewContext
          heading="New Context"
          contexts={props.contexts}
          changes={changes}
          onMade={(made) => {
            setMaking(false);
            madeHere = true;
            props.onMade(made);
            // Still here, when Settings was not drawn afresh for it.
            if (madeHere) {
              madeHere = false;
              focusIfLost(newButton);
            }
          }}
          onCancel={() => {
            setMaking(false);
            focusIfLost(newButton);
          }}
        />
      </Show>
    </SettingsSection>
  );
}

function ContextRow(props: {
  context: ContextListing;
  /** Whether it is the current Context. */
  current: boolean;
  /** Whether it is the only Context not retired, which cannot be retired. */
  only: boolean;
  changes: SectionChanges;
  /** An act behind More that opens something in the row was chosen: Rename, Accent or Delete…. */
  onOpen: () => void;
  onChanged: (context: ContextListing) => void;
  onDeleted: (context: ContextListing) => void;
  /** What it says while marked to retire as Contexts is left, or null. */
  retiring: string | null;
  /** Mark it to retire, or take the mark off. */
  onRetire: (on: boolean) => void;
}) {
  const sending = () => props.changes.sending();
  // What an act behind More opened under the row.
  const [opened, setOpened] = createSignal<"accent" | "delete" | null>(null);
  let more: HTMLButtonElement | undefined;

  function open(what: "accent" | "delete") {
    props.onOpen();
    setOpened(what);
  }

  function close() {
    setOpened(null);
    focusIfLost(more);
  }

  async function send<N extends ContextChange>(tool: N, input: DeploymentToolInput<N>) {
    const changed = await props.changes.change("contexts", () => callDeploymentTool(tool, input));
    const context = (changed as { record: ContextListing } | null)?.record ?? null;
    if (context) props.onChanged(context);
    return context;
  }

  const note = () =>
    [
      accentName(props.context.accent),
      props.current && "Current",
      props.context.retired && "Retired",
    ]
      .filter(Boolean)
      .join(" · ");

  const ending = (): Action[] => {
    const id = props.context.id;
    if (props.context.retired) {
      return [
        {
          label: "Bring back",
          icon: ArchiveRestore,
          disabled: sending(),
          onSelect: () => void send("bring_back_context", { id }),
        },
        {
          label: "Delete…",
          icon: Trash,
          disabled: sending(),
          onSelect: () => open("delete"),
        },
      ];
    }
    if (props.only) return [];
    return [{ label: "Retire", icon: Archive, onSelect: () => props.onRetire(true) }];
  };

  return (
    <RecordRow
      testId="context-row"
      name={props.context.name}
      accent={props.context.accent}
      note={
        <>
          {note()}
          <Show when={props.only}>
            <span class="record-why">{ONLY_ONE}</span>
          </Show>
        </>
      }
      sending={sending()}
      onRenaming={props.onOpen}
      onRename={async (name) =>
        (await send("rename_context", { id: props.context.id, name })) !== null
      }
      moreRef={(button) => {
        more = button;
      }}
      marked={
        props.retiring === null
          ? undefined
          : { says: props.retiring, onKeep: () => props.onRetire(false) }
      }
      more={[
        {
          label: "Accent",
          icon: Palette,
          disabled: sending(),
          onSelect: () => open("accent"),
        },
        ...ending(),
      ]}
      under={
        <Switch>
          <Match when={opened() === "accent"}>
            <AccentChoice
              context={props.context}
              sending={sending()}
              onPick={async (accent) => {
                const changed = await send("set_context_accent", { id: props.context.id, accent });
                if (changed) close();
              }}
              onDone={close}
            />
          </Match>
          <Match when={opened() === "delete" && props.context.retired}>
            <DeleteContext
              context={props.context}
              changes={props.changes}
              onDeleted={props.onDeleted}
              onKept={close}
            />
          </Match>
        </Switch>
      }
    />
  );
}

/**
 * A Context's accents in place, under its row, as round swatches: the one it has ringed, and said
 * in words too. A tap on another gives it that one; on its own, or Escape, puts them away.
 */
function AccentChoice(props: {
  context: ContextListing;
  sending: boolean;
  onPick: (accent: Accent) => Promise<void>;
  onDone: () => void;
}) {
  const now = createUniqueId();
  let fieldset!: HTMLFieldSetElement;
  onMount(() => fieldset.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus());

  return (
    <fieldset
      ref={fieldset}
      class="accent-choice"
      aria-describedby={now}
      on:keydown={(event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        props.onDone();
      }}
    >
      <legend class="visually-hidden">Accent of {props.context.name}</legend>
      <span class="accent-swatches">
        <For each={ACCENTS}>
          {(accent) => (
            <ChangeButton
              class={`accent-swatch accent-${accent}`}
              aria-label={accentName(accent)}
              title={accentName(accent)}
              aria-pressed={accent === props.context.accent}
              sending={props.sending}
              onPress={() =>
                accent === props.context.accent ? props.onDone() : props.onPick(accent)
              }
            />
          )}
        </For>
      </span>
      <span id={now} class="settings-row-note">
        {accentName(props.context.accent)} now
      </span>
    </fieldset>
  );
}

/**
 * Deleting a retired Context for good (section 10.4): the person is offered an Export first, told
 * what cannot be reached, and deletes it only once they have typed its name, which the tool checks
 * too. It opens with the focus on its first words, not in the name's field, whose keyboard on a
 * phone would cover them and the Export. Keep it, or Escape, closes it.
 */
function DeleteContext(props: {
  context: ContextListing;
  changes: SectionChanges;
  onDeleted: (context: ContextListing) => void;
  onKept: () => void;
}) {
  let shown!: HTMLFormElement;
  let firstWords!: HTMLParagraphElement;
  onMount(() => focusOpened(shown, firstWords));
  const [typed, setTyped] = createSignal("");
  const [exported, setExported] = createSignal<string | null>(null);
  const sending = () => props.changes.sending();
  // What went wrong here, the Export offered or the delete, is said in this form.
  const at = `delete ${props.context.id}`;

  async function remove(event: SubmitEvent) {
    event.preventDefault();
    const name = typed();
    const context = props.context;
    const deleted = await props.changes.change(at, () =>
      callDeploymentTool("delete_context", { id: context.id, name }),
    );
    if (deleted !== null) props.onDeleted(context);
  }

  return (
    <form
      // As Keep it does, so nothing while a change is out.
      ref={(form) => {
        shown = form;
        closedByEscape(form, () => {
          if (!sending()) props.onKept();
        });
      }}
      class="delete-context"
      aria-label={`Delete ${props.context.name}`}
      onSubmit={(event) => void remove(event)}
    >
      <p ref={firstWords} class="settings-note" tabIndex={-1}>
        Deleting {props.context.name} removes everything in it for good: its Journal and its Trash,
        its Run records and its Conversation, what search holds of it, and its Connections. There is
        no Trash for it and no way back. An Export keeps a copy.
      </p>
      <div class="delete-context-export">
        {/* Quiet beside the form's one solid button, Delete for good (section 8.6). */}
        <MakeExport changes={props.changes} at={at} onMade={setExported} quiet />
        <ExportMade name={exported()} />
      </div>
      <p class="settings-note">
        {DOWNLOADED} Its files in Backups go as those Backups age out, within 30 days.
      </p>
      <label>
        Type {props.context.name} to delete it
        <input
          type="text"
          autocomplete="off"
          spellcheck={false}
          value={typed()}
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
      </label>
      <div class="delete-context-actions">
        <ChangeButton disabled={typed() !== props.context.name} sending={sending()}>
          Delete {props.context.name} for good
        </ChangeButton>
        <ChangeButton class="quiet" sending={sending()} onPress={() => props.onKept()}>
          Keep it
        </ChangeButton>
      </div>
      <Problem message={props.changes.problemAt(at)} />
    </form>
  );
}

/**
 * Make a Context with its name, its time zone, picked from the list and starting as this Device's,
 * and its accent, starting as the first that no Context in use has.
 * It is also how the first Context is made, in a Deployment that has none yet, where it stays open
 * and sends through the changes it shares with restoring an Export; in Settings, through its
 * section's, opened on demand under a heading of its own, brought into view with the focus in its
 * first field, and closed once made, or cancelled by its Cancel or Escape.
 */
export function NewContext(props: {
  heading: string;
  /** The Deployment's Contexts, the retired ones too: none given where the first is made. */
  contexts?: ContextListing[];
  changes: SectionChanges;
  onMade: (context: ContextListing) => void;
  /** Close it unmade: given where it was opened on demand. */
  onCancel?: () => void;
}) {
  const { change, sending, problemAt } = props.changes;
  const [zone, setZone] = createSignal(deviceTimeZone());
  const zoneId = createUniqueId();
  // Until the person picks one, the accent stays free as the Contexts listed above the form are
  // given others, brought back or deleted. One picked is theirs, whatever those take.
  const [picked, setPicked] = createSignal<Accent | null>(null);
  const accent = () => picked() ?? firstFreeAccent(props.contexts ?? []);
  // A name typed in Settings and not made: the first Context's own screen is no section of it.
  const name = props.onCancel ? typedNewName() : null;
  let shown!: HTMLFormElement;
  let nameField!: HTMLInputElement;
  onMount(() => {
    if (props.onCancel) focusOpened(shown, nameField);
  });

  async function make(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const input = {
      name: String(fields.get("name") ?? ""),
      time_zone: zone(),
      accent: accent(),
    };
    const made = await change("new-context", () => callDeploymentTool("create_context", input));
    if (made === null) return;
    form.reset();
    name?.made();
    setZone(deviceTimeZone());
    setPicked(null);
    props.onMade(made.record);
  }

  return (
    <form
      ref={(form) => {
        shown = form;
        if (props.onCancel) closedByEscape(form, () => props.onCancel?.());
      }}
      class="new-context"
      classList={{ "new-record": props.onCancel !== undefined }}
      aria-label={props.heading}
      onSubmit={(event) => void make(event)}
    >
      {/* A heading of the page where the first is made, and of Contexts' section in Settings. */}
      <Show when={props.onCancel} fallback={<h2>{props.heading}</h2>}>
        <h3 class="label">{props.heading}</h3>
      </Show>
      <div class="new-record-fields">
        <label>
          Name
          <input
            ref={nameField}
            name="name"
            type="text"
            required
            onInput={(event) => name?.input(event)}
          />
        </label>
        {/* Not a label round the field: it would name the field by the zones listed under it. */}
        <div class="new-context-zone">
          <label for={zoneId}>Time zone</label>
          <TimeZonePicker id={zoneId} value={zone()} onPick={setZone} />
        </div>
        <label>
          Accent
          <select onChange={(event) => setPicked(event.currentTarget.value as Accent)}>
            <For each={ACCENTS}>
              {(each) => (
                <option value={each} selected={each === accent()}>
                  {accentName(each)}
                </option>
              )}
            </For>
          </select>
        </label>
        <span class="new-record-acts">
          <ChangeButton sending={sending()}>Make the Context</ChangeButton>
          <Show when={props.onCancel}>
            {(cancel) => (
              <button type="button" class="quiet" onClick={() => cancel()()}>
                Cancel
              </button>
            )}
          </Show>
        </span>
      </div>
      <Problem message={problemAt("new-context")} />
    </form>
  );
}

/**
 * How many Connections each Context has, read as Contexts opens and again as one is marked to
 * retire, which ends them; unknown until read, or when the read fails.
 */
function connectionsByContext() {
  const [counted, setCounted] = createSignal<ReadonlyMap<string, number> | null>(null);
  const { read } = latestRead(async (current) => {
    try {
      const listed = await callDeploymentTool("list_connections", {});
      if (!current() || !listed.ok) return;
      const counts = new Map<string, number>();
      for (const { context_id } of listed.value.items) {
        counts.set(context_id, (counts.get(context_id) ?? 0) + 1);
      }
      setCounted(counts);
    } catch {
      // Unread, the mark says any Connections it has end.
    }
  });
  onMount(() => void read());
  return {
    read,
    of: (id: string) => {
      const counts = counted();
      return counts === null ? undefined : (counts.get(id) ?? 0);
    },
  };
}

/** How many Contexts are not retired, as the phone's list of sections shows it. */
export function contextsListed(contexts: ContextListing[]): string {
  return listedCount(contexts.filter((context) => !context.retired).length);
}
