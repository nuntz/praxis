import { createSignal, onCleanup, onMount } from "solid-js";
import { Said } from "./design/Said.tsx";
import { LateRefusalsSaid } from "./LateRefusals.tsx";
import type { LateRefusals, SentInOrder } from "./late-refusals.ts";
import { linkFollower } from "./RecordLink.tsx";
import { useCallTool } from "./tools.ts";
import type { RecordShown } from "./where-now.ts";

/**
 * What was refused late in the Journal (section 8.4), under its line, or on the Entry's page open
 * over it: each names its record, linked to where it is now, as a Run's fold does. A link still
 * being looked up leads nowhere once the person has gone on to something else.
 */
export function JournalRefusals(props: {
  late: LateRefusals<SentInOrder>;
  /** Under an Entry's page, which says them in the line's place. */
  covered?: boolean | undefined;
  onShowRecord: (where: RecordShown) => void;
}) {
  const [heard, setHeard] = createSignal<{ text: string } | null>(null);
  const follow = linkFollower(useCallTool(), {
    lead: (where) => props.onShowRecord(where),
    say: (text) => setHeard({ text }),
  });
  onMount(() => {
    const goneOn = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest(".late-refusals")) follow(null);
    };
    document.addEventListener("pointerdown", goneOn);
    document.addEventListener("focusin", goneOn);
    onCleanup(() => {
      document.removeEventListener("pointerdown", goneOn);
      document.removeEventListener("focusin", goneOn);
      follow(null);
    });
  });
  return (
    <>
      <LateRefusalsSaid late={props.late} on="page" covered={props.covered} onFollow={follow} />
      <Said words={heard()} />
    </>
  );
}
