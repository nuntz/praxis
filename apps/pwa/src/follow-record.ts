import { createEffect, createSignal, on } from "solid-js";
import { reloadLoses } from "./reload-loses.ts";

// The fields of Settings typed into, each of which a reload would lose until what is typed in it is
// sent (section 8.8): one line in the Release button's box however many.

/** A field in Settings typed into and not saved, as the Release button's box names it. */
const SETTINGS_TYPED = "What you typed in Settings, not saved";

/**
 * A field in Settings for the name of a record not made yet, as a new Context's: while something
 * is typed in it, a reload would lose it. `input` is the field's own handler; `made` says the
 * record was made from it, its form reset.
 */
export function typedNewName() {
  const [typed, setTyped] = createSignal(false);
  reloadLoses(() => (typed() ? SETTINGS_TYPED : null));
  return {
    input: (event: { currentTarget: HTMLInputElement }) =>
      setTyped(event.currentTarget.value !== ""),
    made: () => setTyped(false),
  };
}

/**
 * A text field in Settings that shows its record's value while nothing has been typed in it, as a
 * name's field does. What is typed is the person's until it is sent: a record read again
 * meanwhile never takes it back, as a field bound with `value={…}` would at each read
 * (`lint/bound-field.grit`). `typed` is called as the person types: typed back to the record's value, the
 * field follows it again, as it does once `showRecord` is called, for what is typed that says that
 * value in another way. `send` sends what was typed by `write`, which answers whether it was kept.
 * Kept, the field shows the record's value as it now is, unless typed in again meanwhile. Refused,
 * or not reaching Praxis, what is in the field stays, typed and not saved. While what is typed is
 * not sent, a reload would lose it; while it is out, the reload waits for its answer. Sent again
 * while what was sent before is still out, as it is until what follows its answer is read, only the
 * last sent settles the field: `send` answers whether what it sent was kept, and is the last.
 */
export function followRecord(field: () => HTMLInputElement, value: () => string) {
  const [typed, setTyped] = createSignal(false);
  // The last sent, while it is out.
  let out: symbol | null = null;
  reloadLoses(() => (typed() ? SETTINGS_TYPED : null));
  createEffect(
    on(value, (now) => {
      if (!typed() && out === null) field().value = now;
    }),
  );
  const compare = () => setTyped(field().value !== value());
  return {
    typed: compare,
    showRecord() {
      field().value = value();
      compare();
    },
    async send(write: () => Promise<boolean>): Promise<boolean> {
      const sent = Symbol();
      setTyped(false);
      out = sent;
      let kept = false;
      try {
        kept = await write();
      } finally {
        if (out !== sent) kept = false;
        else {
          out = null;
          if (kept && !typed()) field().value = value();
          compare();
        }
      }
      return kept;
    },
  };
}
