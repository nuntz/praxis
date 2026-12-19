import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  Match,
  Show,
  Switch,
  splitProps,
} from "solid-js";
import { focusIfLost } from "../hand-focus.ts";

/**
 * A group of settings, as the design system's Settings pattern draws it: a heading in `muted`,
 * then a `surface` box of rows parted by hairlines, and under it what went wrong with a change
 * made in it, said once as an alert. It is a group, named by its heading; one that is a part of
 * its section on its own, as Backups and Export are of theirs, is a region instead. One that lists
 * something, as Contexts does, is a list named by its heading, one row for each item, and says in
 * one line in its box's place that it holds none.
 */
export function SettingsGroup<T>(props: {
  heading: string;
  children?: JSX.Element;
  /** A part of its section on its own: a region, by this id, rather than a group. */
  region?: string;
  /**
   * What it lists: each item, the row drawn for it, an `<li>`, and what it says with none. Where a
   * line said in a row's place stands among the items (`SaidRow`), `none` says whether it holds
   * none all the same, as the Trash does once its last item is restored.
   */
  list?: {
    each: readonly T[];
    row: (item: T) => JSX.Element;
    empty: JSX.Element;
    none?: boolean;
  };
  /** What went wrong with a change made in it, under the box. */
  problem?: string | null | undefined;
  /** The problem's id, where it describes the field it is about. */
  problemId?: string;
  /** Under the box, after the problem. */
  below?: JSX.Element;
}) {
  const headingId = createUniqueId();
  return (
    <Switch
      fallback={
        <fieldset class="settings-rows">
          <legend class="settings-rows-heading">{props.heading}</legend>
          <div class="settings-box">{props.children}</div>
          <Problem id={props.problemId} message={props.problem} />
          {props.below}
        </fieldset>
      }
    >
      <Match when={props.list}>
        {(list) => (
          <div class="settings-rows">
            <h3 id={headingId} class="settings-rows-heading">
              {props.heading}
            </h3>
            <Show when={list().each.length > 0}>
              <ul class="settings-box" aria-labelledby={headingId}>
                <For each={list().each}>{(item) => list().row(item)}</For>
              </ul>
            </Show>
            <Show when={list().none ?? list().each.length === 0}>
              <p class="settings-note settings-none">{list().empty}</p>
            </Show>
            <Problem id={props.problemId} message={props.problem} />
            {props.below}
          </div>
        )}
      </Match>
      <Match when={props.region}>
        {(id) => (
          <section id={id()} class="settings-group" aria-labelledby={`${id()}-heading`}>
            <h3 id={`${id()}-heading`} class="settings-rows-heading">
              {props.heading}
            </h3>
            <div class="settings-box">{props.children}</div>
            <Problem id={props.problemId} message={props.problem} />
            {props.below}
          </section>
        )}
      </Match>
    </Switch>
  );
}

/**
 * What an act said in its row's place in a list, as a Device removed or an item of the Trash
 * restored: a status, which takes the focus (`id`) and stays until the person's next act. What
 * takes the act back, as Mark standing again does, is a button under it (`act`).
 */
export function SaidRow(props: { id: string; said: string; act?: JSX.Element }) {
  return (
    <li class="settings-said-row">
      <p id={props.id} role="status" tabindex="-1">
        {props.said}
      </p>
      {props.act}
    </li>
  );
}

/**
 * A list's rows with one more among them, what an act said in its row's place or the row come back
 * to it: before the row that followed its own, by its id, or last where none did or that row has
 * gone since.
 */
export function placedBefore<Row, One>(
  rows: readonly Row[],
  idOf: (row: Row) => string,
  one: One,
  before: string | null,
): (Row | One)[] {
  const at = before === null ? -1 : rows.findIndex((row) => idOf(row) === before);
  const index = at === -1 ? rows.length : at;
  return [...rows.slice(0, index), one, ...rows.slice(index)];
}

/** What an act said in its row's place: before the row that followed it, by its id, or last. */
type SaidInPlace = { said: string; before: string | null };

/**
 * A list's rows, and what an act that took one of them away says in its place, as a Device removed,
 * a Context deleted or an item of the Trash restored: one line at a time, until `unsay`, which the
 * person's next act calls. `id` is the line's (`SaidRow`).
 */
export function saidInPlace<Row>(rows: () => readonly Row[], idOf: (row: Row) => string) {
  const [line, setLine] = createSignal<SaidInPlace | null>(null);
  const id = createUniqueId();
  return {
    id,
    /** The rows, the line among them where one is said. */
    rows: createMemo((): readonly (Row | SaidInPlace)[] => {
      const shown = rows();
      const said = line();
      return said === null ? shown : placedBefore(shown, idOf, said, said.before);
    }),
    /**
     * Say it where the row of this id stands as it is called, which `take` takes away, and give the
     * line the focus that went with the row.
     */
    say(rowId: string, said: string, take: () => void) {
      const shown = rows();
      const next = shown[shown.findIndex((row) => idOf(row) === rowId) + 1];
      take();
      setLine({ said, before: next === undefined ? null : idOf(next) });
      focusIfLost(document.getElementById(id));
    },
    unsay: () => setLine(null),
  };
}

/** What went wrong, said where it happened as an alert, or nothing. */
export function Problem(props: { message: string | null | undefined; id?: string | undefined }) {
  return (
    <Show when={props.message}>
      {(message) => (
        <p id={props.id} class="problem" role="alert">
          {message()}
        </p>
      )}
    </Show>
  );
}

/**
 * One setting in its group's box: its words on the left, its name and what it does, and its
 * control on the right. One that does not fit beside its words goes under them and starts where
 * they start, the time zone field across the whole row; a switch stays beside them. A field or a
 * switch is labelled by the name and described by the words under it, so tapping the name reaches
 * it; a button names itself, and the row only says why.
 */
export function SettingRow(props: {
  title: JSX.Element;
  description?: JSX.Element;
  /** The control, given the ids that label and describe a field or a switch; none says why not. */
  control?: (ids: { id: string; describedBy: string | undefined }) => JSX.Element;
  /** Whether the control is a field or a switch the name labels, rather than a button. */
  labels?: boolean;
  /** The labelled control's id, where something else reaches it by its own. */
  id?: string;
}) {
  const id = props.id ?? createUniqueId();
  const described = createUniqueId();
  return (
    <div class="settings-row">
      <div class="settings-row-words">
        <Show when={props.labels} fallback={<span class="settings-row-title">{props.title}</span>}>
          <label for={id} class="settings-row-title">
            {props.title}
          </label>
        </Show>
        <Show when={props.description}>
          <span id={described} class="settings-row-note">
            {props.description}
          </span>
        </Show>
      </div>
      <Show when={props.control}>
        {(control) => (
          <div class="settings-row-control">
            {control()({ id, describedBy: props.description ? described : undefined })}
          </div>
        )}
      </Show>
    </div>
  );
}

/**
 * A control whose change is out (section 8.11): said to be unavailable rather than disabled, which
 * would drop the keyboard's focus, so it keeps it, and whoever draws it sends nothing more for a
 * press meanwhile. `whileOut` runs what the control was pressed for, until its change is answered.
 */
function changeOut() {
  const [out, setOut] = createSignal(false);
  async function whileOut<T>(send: () => Promise<T> | T): Promise<T> {
    setOut(true);
    try {
      return await send();
    } finally {
      setOut(false);
    }
  }
  return { out, whileOut };
}

/**
 * A button that sends a change, which a press meanwhile does not send again: out until what
 * `onPress` gives is settled, it is said to be unavailable and keeps the focus (`changeOut`). With
 * no `onPress` it submits its form, and `sending` says when that is out: the browser clicks it for
 * Enter in the form's fields too, so neither sends the form again.
 */
export function ChangeButton(
  props: Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type" | "aria-disabled"> & {
    onPress?: () => unknown;
    /**
     * A change is out though this press did not send it, as another button's of its section, or
     * what it would change is still to be read, as the cap is for Set cap.
     */
    sending?: boolean;
  },
) {
  const [own, button] = splitProps(props, ["onPress", "sending"]);
  const pressed = changeOut();
  const out = () => pressed.out() || own.sending === true;
  return (
    <button
      {...button}
      type={own.onPress ? "button" : "submit"}
      aria-disabled={out() ? "true" : undefined}
      onClick={(event) => {
        if (out()) event.preventDefault();
        else if (own.onPress) void pressed.whileOut(own.onPress);
      }}
    />
  );
}

/**
 * A switch, as the design system draws it, never a checkbox: a native checkbox with the switch
 * role, so it keeps the checkbox's keyboard, Space turning it, and its form behaviour. Turned, it
 * is given to `onTurn`, and put back as it was when the change it was turned for did not go
 * through, or was not made yet, as `onTurn` answers. Until then it is said to be unavailable, keeps
 * the focus, and does not turn again (`changeOut`).
 */
export function SwitchInput(
  props: Omit<
    JSX.InputHTMLAttributes<HTMLInputElement>,
    "onChange" | "onClick" | "type" | "role" | "aria-disabled"
  > & {
    /** The switch was turned on or off: whether the change it was turned for went through. */
    onTurn?: (on: boolean) => Promise<boolean> | boolean;
    /**
     * Its change is out though this press did not send it, as one sent once a question is answered,
     * or waits for that answer.
     */
    sending?: boolean;
  },
) {
  const [own, input] = splitProps(props, ["onTurn", "sending"]);
  const turning = changeOut();
  const out = () => turning.out() || own.sending === true;
  return (
    <input
      {...input}
      type="checkbox"
      // biome-ignore lint/a11y/useAriaPropsForRole: a checkbox says whether it is on by its own checked state, which aria-checked would only contradict (ARIA in HTML).
      role="switch"
      class="switch"
      aria-disabled={out() ? "true" : undefined}
      onClick={(event) => {
        // Space, a tap and a tap on its name all click it: prevented, it stays as it is.
        if (out()) event.preventDefault();
      }}
      onChange={(event) => {
        const toggle = event.currentTarget;
        const on = toggle.checked;
        const { onTurn } = own;
        if (!onTurn) return;
        void turning
          .whileOut(() => onTurn(on))
          .then((done) => {
            if (!done) toggle.checked = !on;
          });
      }}
    />
  );
}
