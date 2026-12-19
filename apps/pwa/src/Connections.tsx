import type {
  Connection,
  ContextListing,
  DeploymentToolInput,
  DeploymentToolName,
} from "@praxis/domain";
import Unplug from "lucide-solid/icons/unplug";
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { ChangeButton, Problem, SettingsGroup, SwitchInput } from "./design/SettingRows.tsx";
import { typedNewName } from "./follow-record.ts";
import { followedRead } from "./followed-read.ts";
import { focusIfLost, focusOpened } from "./hand-focus.ts";
import { marksSentOnLeaving } from "./leaving.tsx";
import { closedByEscape } from "./opened-form.ts";
import { RecordRow } from "./RecordRow.tsx";
import {
  listedCount,
  type SectionChanges,
  SettingsSection,
  sectionChanges,
} from "./SettingsSection.tsx";
import { callDeploymentTool, useContextId } from "./tools.ts";

/** A Deployment tool that changes one Connection, and returns it as it now is. */
type ConnectionChange = Extract<
  DeploymentToolName,
  "create_connection" | "rename_connection" | "set_connection_reading_only"
>;

/** What a Connection marked to end says until Connections is left (ADR 0028). */
const ENDS = "Ends when you leave Connections. Its address stops working.";

/** The whole address of a Connection, on this Deployment's own hostname, to paste into a client. */
function fullAddress(connection: Connection): string {
  return new URL(connection.address, location.origin).href;
}

/**
 * The Deployment's Connections, in its settings (section 8.6): each outside agent the person lets
 * work in one Context, with the address to paste into it. Made, renamed, limited to reading or
 * not, and ended here, by the person's hand only. Ending one cannot be put back, so End only marks
 * it, and it ends as Connections is left (ADR 0028): until then it works. Retiring a Context ends
 * its Connections, so the list is read again whenever the Contexts change.
 */
export function Connections(props: {
  contexts: ContextListing[];
  /** Says what the screen must say once Connections is no longer shown to say it. */
  onProblem: (message: string) => void;
}) {
  // A Deployment's view, read as Settings opens it and again whenever the Contexts change (below),
  // and by none of a Context's changes. What the read met is said in place of the list; a write's
  // refusal is said by its group (`problemAt`), and an ending's by the screen (`onProblem`).
  const listed = followedRead({
    read: async () => {
      const result = await callDeploymentTool("list_connections", {});
      return result.ok ? { ok: true, value: result.value.items } : result;
    },
    followsLive: false,
  });
  const connections = () => listed.answered() ?? [];
  const everRead = () => listed.answered() !== null;
  const problem = listed.problem;
  const changes = sectionChanges();
  const ending = marksSentOnLeaving<string>({
    sends: (marked) => [...marked].map((id) => () => callDeploymentTool("end_connection", { id })),
    inWords: (marked) =>
      marked.size === 0
        ? null
        : marked.size === 1
          ? "a Connection to end"
          : `${marked.size} Connections to end`,
    unsent: {
      nothing: "Praxis could not be reached: nothing was ended.",
      notAll: "Praxis could not be reached: some of what you marked was not ended.",
    },
    onProblem: (message) => props.onProblem(message),
  });
  const [making, setMaking] = createSignal(false);
  let newButton: HTMLButtonElement | undefined;
  const byId = (id: string) => connections().find((connection) => connection.id === id);
  const shown = () => props.contexts.filter((context) => !context.retired);
  const contextName = (id: string) =>
    props.contexts.find((context) => context.id === id)?.name ?? "";

  createEffect(
    on(
      () => props.contexts,
      () => void listed.read(),
      { defer: true },
    ),
  );

  // A write's answer is shown at once, and a read sent before it is sent again (`amend`).
  function made(connection: Connection) {
    listed.amend((shown) => [...(shown ?? []), connection]);
  }

  function show(changed: Connection) {
    listed.amend(
      (shown) =>
        shown?.map((connection) => (connection.id === changed.id ? changed : connection)) ?? shown,
    );
  }

  return (
    <SettingsSection note="An outside agent, such as Claude or ChatGPT, works in one Context through a Connection. Paste its address into the agent, and sign in there as yourself.">
      <Show when={!problem()} fallback={<Problem message={problem()} />}>
        <Show when={everRead()}>
          <SettingsGroup
            heading="Connections"
            problem={changes.problemAt("connections")}
            list={{
              // By id, so a Connection changed keeps its row, and what is open in it.
              each: connections().map((connection) => connection.id),
              empty: "No outside agent is connected.",
              row: (id) => (
                <Show when={byId(id)}>
                  {(connection) => (
                    <ConnectionRow
                      connection={connection()}
                      contextName={contextName(connection().context_id)}
                      changes={changes}
                      onChanged={show}
                      ending={ending.has(id)}
                      onEnd={(on) => ending.mark(id, on)}
                    />
                  )}
                </Show>
              ),
            }}
          />
        </Show>
      </Show>
      {/* With the list or what its read met, never before: what lands would move it down. */}
      <Show when={(everRead() || problem()) && shown().length > 0}>
        <Show
          when={making()}
          fallback={
            <button ref={newButton} type="button" class="quiet" onClick={() => setMaking(true)}>
              New Connection…
            </button>
          }
        >
          <NewConnection
            contexts={shown()}
            changes={changes}
            onMade={(connection) => {
              setMaking(false);
              made(connection);
              focusIfLost(newButton);
            }}
            onCancel={() => {
              setMaking(false);
              focusIfLost(newButton);
            }}
          />
        </Show>
      </Show>
    </SettingsSection>
  );
}

function ConnectionRow(props: {
  connection: Connection;
  contextName: string;
  changes: SectionChanges;
  onChanged: (connection: Connection) => void;
  /** Whether it is marked to end as Connections is left. */
  ending: boolean;
  /** Mark it to end, or take the mark off. */
  onEnd: (on: boolean) => void;
}) {
  const sending = () => props.changes.sending();
  const readingOnly = createUniqueId();

  async function send<N extends ConnectionChange>(tool: N, input: DeploymentToolInput<N>) {
    const changed = await props.changes.change("connections", () =>
      callDeploymentTool(tool, input),
    );
    const connection = (changed as { record: Connection } | null)?.record ?? null;
    if (connection) props.onChanged(connection);
    return connection;
  }

  const note = () =>
    [`in ${props.contextName}`, props.connection.reading_only && "Reading only"]
      .filter(Boolean)
      .join(" · ");

  return (
    <RecordRow
      testId="connection-row"
      name={props.connection.name}
      note={note()}
      detail={<Address connection={props.connection} />}
      act={
        <span class="record-switch">
          <label for={readingOnly}>Reading only</label>
          <SwitchInput
            id={readingOnly}
            // In words, not by the row's title, which is gone while its name's field is open.
            aria-description={props.connection.name}
            checked={props.connection.reading_only}
            onTurn={async (on) => {
              const input = { id: props.connection.id, reading_only: on };
              return (await send("set_connection_reading_only", input)) !== null;
            }}
          />
        </span>
      }
      sending={sending()}
      onRename={async (name) =>
        (await send("rename_connection", { id: props.connection.id, name })) !== null
      }
      more={[{ label: "End", icon: Unplug, onSelect: () => props.onEnd(true) }]}
      marked={props.ending ? { says: ENDS, onKeep: () => props.onEnd(false) } : undefined}
    />
  );
}

/** How long "Copied" is said once an address is copied. */
const COPIED_FOR = 2000;

/**
 * A Connection's whole address, in mono, to paste into an outside agent, with a quiet Copy that
 * says for a moment that it copied it.
 */
function Address(props: { connection: Connection }) {
  const [said, setSaid] = createSignal("");
  let saying: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(saying));

  async function copy() {
    clearTimeout(saying);
    try {
      await navigator.clipboard.writeText(fullAddress(props.connection));
      setSaid("Copied");
      saying = setTimeout(() => setSaid(""), COPIED_FOR);
    } catch {
      setSaid("Not copied: select the address to copy it.");
    }
  }

  return (
    <span class="record-address">
      <span class="record-address-text" translate="no">
        {fullAddress(props.connection)}
      </span>
      <button
        type="button"
        class="quiet"
        aria-label={`Copy the address of ${props.connection.name}`}
        onClick={() => void copy()}
      >
        Copy
      </button>
      <span class="record-copied" role="status">
        {said()}
      </span>
    </span>
  );
}

/**
 * Make a Connection with its name, its Context, which starts as the current one and never changes
 * once it is made, and whether it reads only.
 */
function NewConnection(props: {
  contexts: ContextListing[];
  changes: SectionChanges;
  onMade: (connection: Connection) => void;
  onCancel: () => void;
}) {
  const { change, sending, problemAt } = props.changes;
  const readingOnly = createUniqueId();
  const staysId = createUniqueId();
  // Held here: the current Context renamed elsewhere has its choice drawn anew, which must neither
  // take the place of another one picked nor lose its own.
  const [picked, setPicked] = createSignal(useContextId());
  const name = typedNewName();
  let shown!: HTMLFormElement;
  let nameField!: HTMLInputElement;
  onMount(() => focusOpened(shown, nameField));

  async function make(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = new FormData(form);
    const input = {
      name: String(fields.get("name") ?? ""),
      context_id: String(fields.get("context_id") ?? ""),
      reading_only: fields.get("reading_only") !== null,
    };
    const made = await change("new-connection", () =>
      callDeploymentTool("create_connection", input),
    );
    if (made === null) return;
    form.reset();
    name.made();
    props.onMade(made.record);
  }

  return (
    <form
      ref={(form) => {
        shown = form;
        closedByEscape(form, () => props.onCancel());
      }}
      class="new-context new-record"
      aria-label="New Connection"
      onSubmit={(event) => void make(event)}
    >
      <h3 class="label">New Connection</h3>
      <div class="new-record-fields">
        <label>
          Name
          <input ref={nameField} name="name" type="text" required onInput={name.input} />
        </label>
        {/* What is said of the field is outside its label: it describes the field, not names it. */}
        <div class="new-record-field">
          <label>
            Context
            <select
              name="context_id"
              aria-describedby={staysId}
              onChange={(event) => setPicked(event.currentTarget.value)}
            >
              <For each={props.contexts}>
                {(context) => (
                  <option value={context.id} selected={context.id === picked()}>
                    {context.name}
                  </option>
                )}
              </For>
            </select>
          </label>
          <span id={staysId} class="settings-row-note">
            This cannot be changed later.
          </span>
        </div>
        <span class="record-switch">
          <label for={readingOnly}>Reading only</label>
          <SwitchInput id={readingOnly} name="reading_only" />
        </span>
        <span class="new-record-acts">
          <ChangeButton sending={sending()}>Make the Connection</ChangeButton>
          <button type="button" class="quiet" onClick={() => props.onCancel()}>
            Cancel
          </button>
        </span>
      </div>
      <Problem message={problemAt("new-connection")} />
    </form>
  );
}

/** How many Connections there are, as the phone's list of sections shows it, or null unread. */
export async function connectionsListed(): Promise<string | null> {
  const result = await callDeploymentTool("list_connections", {});
  return result.ok ? listedCount(result.value.items.length) : null;
}
