import type { RecordNamed } from "@praxis/domain";
import { createSignal, type JSX, Show } from "solid-js";
import { plainKey } from "./arrow-list.ts";
import { spendKey } from "./held-key.ts";
import { latestRead } from "./latest-read.ts";
import { followed } from "./place.ts";
import type { CallTool } from "./tools.ts";
import { type RecordShown, type WhereNow, whereNow } from "./where-now.ts";

/** Why a link leads nowhere: its record is in neither the Context nor the Trash, or is not known. */
type Nowhere = Extract<WhereNow, string>;

/** What a link that leads nowhere says after its record's summary. */
const NOWHERE: Record<Nowhere, string> = {
  neither: "no longer in this Context",
  unknown: "Praxis could not be reached",
};

/** The same, as it is read out. */
function nowhereSaid({ summary }: RecordNamed, nowhere: Nowhere): string {
  return nowhere === "neither"
    ? `${summary} is ${NOWHERE.neither}.`
    : `${summary}: ${NOWHERE.unknown}.`;
}

/** A record's link as it is followed, and how it says that it leads nowhere, or no longer does. */
export type LinkFollowed = {
  record: RecordNamed;
  saysNowhere: (nowhere: Nowhere | null) => void;
};

/**
 * Follows the links of one list of changes, Changes' (section 8.6) or the Conversation's Runs'
 * (section 8.5), to where each record is now, read as its link is followed, never as it is drawn.
 * The link followed last wins, and null follows none, so one still out leads nowhere once the
 * person asked for something else. One that leads nowhere says so after its summary, and read out.
 */
export function followLinks<L extends LinkFollowed>(
  callTool: CallTool,
  to: {
    /** Goes where a link leads. */
    lead: (where: RecordShown, link: L) => void;
    /** Says words through the screen's one region (section 8.11). */
    say: (words: string) => void;
  },
): (link: L | null) => void {
  const { read } = latestRead(async (current, link: L | null) => {
    if (link === null) return;
    const where = await whereNow(current, callTool, link.record);
    if (!current()) return;
    if (typeof where === "string") {
      link.saysNowhere(where);
      return to.say(nowhereSaid(link.record, where));
    }
    link.saysNowhere(null);
    to.lead(where, link);
  });
  return (link) => void read(link);
}

/**
 * A record a change names, by its summary, linked to where it is now (`followLinks`), which says
 * so after it where that is nowhere, or Praxis could not be reached to say.
 */
export function RecordLink(props: {
  record: RecordNamed;
  onFollow: (link: LinkFollowed) => void;
  class?: string;
  /** What finds the link again once it is drawn afresh. */
  key?: string;
  /** The summary, as it is drawn. */
  children: JSX.Element;
}) {
  const [nowhere, setNowhere] = createSignal<Nowhere | null>(null);
  const follow = () => props.onFollow({ record: props.record, saysNowhere: setNowhere });
  return (
    <>
      {/* A tab of its own opens on the main screen: where the record is, is not known yet. */}
      <a
        href="/"
        class={props.class}
        data-link={props.key}
        onClick={(event) => followed(event, follow)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.repeat || !plainKey(event)) return;
          // Held, it presses nothing where the link leads, as the Trash's Restore.
          spendKey(event);
          follow();
        }}
      >
        {props.children}
      </a>
      <Show when={nowhere()}>{(why) => `, ${NOWHERE[why()]}`}</Show>
    </>
  );
}
