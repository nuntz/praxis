import { onCleanup } from "solid-js";
import { forget, type ReloadPlace, readStored, store } from "./stored.ts";

// Where the person was as the screen reloads into a Release, kept for this tab alone and read
// once by the next load, which lands there (section 8.8). Each part of the screen that holds some
// of it says its part as the screen reloads, and takes it back once, as it is drawn again: so a
// part drawn again later, as on a switch of Context and back, starts as it always does, and so
// does a later fresh open, or another tab.

const KEPT = "praxis.place";

/** Where nothing is kept: the screen as it opens. */
const NOWHERE: Omit<ReloadPlace, "context"> = {
  tab: "attention",
  attention: false,
  side: "attention",
  pages: [],
  entry: null,
  journal: null,
  conversation: null,
  search: null,
};

/** What a part of the screen holds of the place, as it is now. */
type Part = () => Partial<ReloadPlace>;

const parts = new Set<Part>();

/**
 * Say a part of the place as the screen reloads, for as long as the caller's owner lives, as a
 * component does while it is drawn, as `reloadLoses` joins its register.
 */
export function holdPlace(part: Part): void {
  parts.add(part);
  onCleanup(() => parts.delete(part));
}

/** Keep the place, as the screen is about to reload; with no Context shown, there is none. */
export function keepPlace(): void {
  const place = Object.assign({}, NOWHERE, ...[...parts].map((part) => part()));
  if (typeof place.context === "string") store(KEPT, place as ReloadPlace);
}

/** The place this load landed on, read once and forgotten, or null where none was kept. */
let landed: Partial<ReloadPlace> | null | undefined;

function placeLanded(): Partial<ReloadPlace> | null {
  if (landed === undefined) {
    landed = readStored(KEPT);
    forget(KEPT);
  }
  return landed;
}

/**
 * Forget the place this load landed on, every part of it: the screen opened on another Context
 * than it kept, as when that one was retired meanwhile, and opens as Praxis always does.
 */
export function forgetLanded(): void {
  placeLanded();
  landed = null;
}

/** The Context the screen was showing as it reloaded, which it opens on again. */
export function contextLanded(): string | null {
  return placeLanded()?.context ?? null;
}

/** Whether pages open over Attention are still to be taken, as they are once Attention is drawn. */
export function pagesLanded(): boolean {
  return (placeLanded()?.pages?.length ?? 0) > 0;
}

/**
 * A part of the place this load landed on, taken once: of the Context shown as it reloaded, or of
 * the screen itself where no Context is given; none once taken, or for another Context.
 */
export function takeLanded<K extends Exclude<keyof ReloadPlace, "context">>(
  key: K,
  context?: string,
): ReloadPlace[K] | null {
  const place = placeLanded();
  if (!place || (context !== undefined && place.context !== context)) return null;
  const part = place[key];
  delete place[key];
  return part ?? null;
}
