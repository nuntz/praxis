import type { Project, Task } from "@praxis/domain";
import { createSignal, onCleanup } from "solid-js";
import { type Opened, openKey } from "./open-key.ts";

/**
 * What the answer to a change made from a page does in the panel of pages open over Attention as it
 * comes, which may be another than the one it was sent from (section 8.3).
 */
export type OpenPanel = {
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
 * for, and the panel now open. The column keeps them, not the panel: the person can open another
 * record's page meanwhile and close it, which disposes the panel, then open the first again.
 */
export type PageChanges = {
  /** Whether a change that holds this record's pages is on its way. */
  out: (of: Opened) => boolean;
  /** One is sent: this record's pages are held until what this returns is called. */
  sent: (of: Opened) => () => void;
  /** The panel open now, or null while no page is. */
  panel: () => OpenPanel | null;
  /** Called in a panel's setup: it is the one open until it is disposed. */
  opened: (panel: OpenPanel) => void;
};

export function createPageChanges(): PageChanges {
  const [records, setRecords] = createSignal<ReadonlySet<string>>(new Set());
  let open: OpenPanel | null = null;
  return {
    out: (of) => records().has(openKey(of)),
    sent(of) {
      const key = openKey(of);
      setRecords((out) => new Set(out).add(key));
      return () => setRecords((out) => new Set([...out].filter((each) => each !== key)));
    },
    panel: () => open,
    opened(panel) {
      open = panel;
      onCleanup(() => {
        if (open === panel) open = null;
      });
    },
  };
}
