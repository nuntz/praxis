import type { Project, Task } from "@praxis/domain";
import { createSignal, onCleanup } from "solid-js";
import { type Opened, openKey } from "./open-key.ts";

/**
 * What the answer to a change made from a page does in the panel of pages open over Attention as it
 * comes, which may be another than the one it was sent from (section 8.3).
 */
export type ShownPanel = {
  /** Show a Task or a Project as the answer gave it, where its own page is the one shown. */
  place: (record: { task: Task } | { project: Project }) => void;
  /** Close every page of this record, with any choice open over it. */
  leave: (of: Opened) => void;
  /** Put the page of the Project made from a Task in its Task's place: false where that is not shown. */
  turnInto: (from: Opened, made: Project) => boolean;
  /** Say on the page shown what a change was refused. */
  refused: (message: string) => void;
};

/**
 * The changes made from the pages over Attention whose answer is out, by the record each was sent
 * for, and the panel now shown. The column keeps them, not the panel: the person can open another
 * record's page meanwhile and close it, which disposes the panel, then open the first again.
 */
export type PageChanges = {
  /** Whether this record's pages are held, a change made from one of them on its way. */
  holds: (of: Opened) => boolean;
  /** A change is sent: this record's pages are held until what this returns is called. */
  hold: (of: Opened) => () => void;
  /** The panel shown now, or null while no page is. */
  panel: () => ShownPanel | null;
  /** Called in a panel's setup: it is the one shown until it is disposed. */
  shows: (panel: ShownPanel) => void;
};

export function createPageChanges(): PageChanges {
  // The records whose pages are held, by their own keys.
  const [held, setHeld] = createSignal<ReadonlySet<string>>(new Set());
  let shown: ShownPanel | null = null;
  return {
    holds: (of) => held().has(openKey(of)),
    hold(of) {
      const key = openKey(of);
      setHeld((records) => new Set(records).add(key));
      return () => setHeld((records) => new Set([...records].filter((each) => each !== key)));
    },
    panel: () => shown,
    shows(panel) {
      shown = panel;
      onCleanup(() => {
        if (shown === panel) shown = null;
      });
    },
  };
}
