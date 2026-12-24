import { createSignal } from "solid-js";

// Where the screen is, as its address says (section 8.6): `/` is the main screen, `/settings` is
// Settings at its first section, and `/settings/<section>` one section. The new-entry address and a
// Notification's are read once by the screen and put back to `/` before this reads the address.
// The pages open over Attention have entries in the browser's history too, at the main screen's
// own address, and no address of their own (section 8.3), and so has a search suspended by opening
// what it found, which Back returns to (section 8.4).

/** Each section of Settings, by its name in the address, in the order Settings lists them. */
export const SECTIONS = [
  "general",
  "brief-and-review",
  "standing",
  "changes",
  "trash",
  "conversation-and-search",
  "contexts",
  "connections",
  "devices",
  "spend",
  "backups",
] as const;

export type Section = (typeof SECTIONS)[number];

/**
 * Where the screen is. In Settings, `section` is the one the address names, or null at `/settings`
 * itself, which a desktop shows as General and a phone as the list of sections.
 */
type Place = { settings: false } | { settings: true; section: Section | null };

const MAIN: Place = { settings: false };
const SETTINGS = "/settings";

/** The place an address names. An unknown section shows General. */
function placeAt(path: string): Place {
  if (path === SETTINGS || path === `${SETTINGS}/`) return { settings: true, section: null };
  if (!path.startsWith(`${SETTINGS}/`)) return MAIN;
  const named = path.slice(SETTINGS.length + 1);
  return { settings: true, section: SECTIONS.find((each) => each === named) ?? "general" };
}

/** A section's address. */
export function sectionAddress(section: Section | null): string {
  return section === null ? SETTINGS : `${SETTINGS}/${section}`;
}

const [place, setPlace] = createSignal<Place>(MAIN);

export { place };

/**
 * What each entry of the browser's history keeps: how many entries Settings has pushed since the
 * main screen, so leaving Settings goes back to the main screen's own entry, as it was left; how
 * many pages were open over Attention, the main screen's own entry having none; whether a search
 * was suspended, 1 or none, the entry under the one it pushed being the search's own; and for an
 * entry of Settings, an id of its own (`settingsVisit`).
 */
type Pushed = { settingsDepth?: number; pages?: number; search?: number; settingsVisit?: string };

function counted(key: Exclude<keyof Pushed, "settingsVisit">): number {
  const count = (history.state as Pushed | null)?.[key];
  return typeof count === "number" ? count : 0;
}

function depth(): number {
  return counted("settingsDepth");
}

/**
 * The entry of the browser's history Settings is shown from, by an id of its own, so a section
 * tells being gone back to from being opened again: null outside Settings. It is named a visit, as
 * an Entry is the Journal's. It is told again as the place moves (`place`), to the same address too.
 */
export function settingsVisit(): string | null {
  place();
  return (history.state as Pushed | null)?.settingsVisit ?? null;
}

/**
 * Follow the address: read it now and as the browser's back and forward move it. Settings opened
 * at its own address, by a link or a reload, has the main screen put behind it, so Back from it
 * reaches the main screen. `pagesLanded`, the reload from the Release button opens pages again
 * over Attention (section 8.8), whose entries the browser has kept: they stay, until the screen
 * says the pages are back, or cannot come back (`keepInStep`). Returns a way to stop following.
 */
export function followAddress(pagesLanded = false): () => void {
  const opened = placeAt(location.pathname);
  if (opened.settings && depth() === 0) {
    const address = location.pathname;
    history.replaceState(null, "", "/");
    const pushed: Pushed = { settingsDepth: 1, settingsVisit: crypto.randomUUID() };
    history.pushState(pushed, "", address);
  }
  // Opened again on a page's entry or a suspended search's, as by a reload, the screen shows no page
  // and no search: the entry is the main screen's once more.
  if (!opened.settings && aheadOfScreen() && !pagesLanded) {
    history.replaceState(null, "", location.pathname);
  }
  setPlace(opened);
  const moved = () => {
    setPlace(placeAt(location.pathname));
    historyMoved();
  };
  window.addEventListener("popstate", moved);
  return () => window.removeEventListener("popstate", moved);
}

/** Show Settings at a section, or at its first: a new entry in the browser's history. */
export function openSettings(section: Section | null = null) {
  const address = sectionAddress(section);
  if (address === location.pathname) return;
  const pushed: Pushed = {
    settingsDepth: depth() + 1,
    pages: counted("pages"),
    search: counted("search"),
    settingsVisit: crypto.randomUUID(),
  };
  history.pushState(pushed, "", address);
  setPlace(placeAt(address));
}

/**
 * Show the main screen again, as it was left, and take the browser back to its entry, so forward
 * reaches Settings again as it would after Back. Pages over Attention closed while Settings was
 * shown, as by a switch of Context, are gone back over too, and so is a search suspended then.
 */
export function leaveSettings() {
  if (!place().settings) return;
  const back = depth();
  setPlace(MAIN);
  if (back > 0) traverse(-back);
  else history.replaceState(null, "", "/");
}

// The pages open over Attention, each an entry of the browser's history on top of the main
// screen's, as many as are open (section 8.3). Going back through history closes the top page, as
// its Back does; a page closed any other way takes the browser back over its entry.

/** How many pages the screen shows open over Attention. */
let pagesOpen = 0;
/** Closes the pages over the first `to`, as their Back does, or says they stay open. */
let closePages: ((to: number) => boolean) | null = null;
/**
 * Brings back the search suspended by opening what it found, as Back reaches the entry under its
 * own (section 8.4), or null while no search is suspended.
 */
let searchBack: (() => void) | null = null;
/**
 * A move through history this screen asked for has not arrived: until it has, the entry the
 * browser shows is not the one it is going to, so nothing more is pushed or gone back over.
 */
let traversing = false;

/** How many searches are suspended: 1 or none. */
function searchesSuspended(): number {
  return searchBack === null ? 0 : 1;
}

/** Whether the entry the browser shows has more pages or a search than the screen shows. */
function aheadOfScreen(): boolean {
  return counted("pages") > pagesOpen || counted("search") > searchesSuspended();
}

function traverse(delta: number) {
  traversing = true;
  history.go(delta);
}

/**
 * Keep the pages open over Attention in the browser's history. `close` closes the pages over the
 * first `to`, as their Back does, and says whether it could: not while a change on its way
 * holds the page shown (section 8.3). Returns how to say how many pages are open, each time that changes,
 * and none once they are gone.
 */
export function followPages(close: (to: number) => boolean): (open: number) => void {
  closePages = close;
  return (open) => {
    pagesOpen = open;
    if (open === 0 && closePages === close) closePages = null;
    keepInStep();
  };
}

/**
 * Keep a search suspended by opening what it found in the browser's history: one entry pushed over
 * the screen's own, so Back returns to the search, and `back` brings it back once it does (section
 * 8.4). Returns how to say the search came back, or ended, any other way, which takes the browser
 * back over its entry.
 */
export function suspendSearch(back: () => void): () => void {
  searchBack = back;
  keepInStep();
  return () => {
    if (searchBack !== back) return;
    searchBack = null;
    keepInStep();
  };
}

/**
 * Give the browser as many entries as the screen shows: one pushed for each page opened over
 * Attention and for a search suspended, and the browser taken back over those of the pages closed
 * and of a search back or ended, one entry at a time, as one may lie under another. Not while
 * Settings is shown, which going back would leave: leaving it goes back over them. The screen
 * calls it once the pages a reload landed on are back, or could not come back (section 8.8), so
 * Back never steps through an entry of a page not open.
 */
export function keepInStep() {
  if (traversing || place().settings) return;
  if (aheadOfScreen()) return traverse(-1);
  const pages = counted("pages");
  const search = counted("search");
  for (let more = pages + 1; more <= pagesOpen; more++) {
    history.pushState({ pages: more, search } satisfies Pushed, "", location.pathname);
  }
  if (search < searchesSuspended()) {
    history.pushState({ pages: pagesOpen, search: 1 } satisfies Pushed, "", location.pathname);
  }
}

/**
 * The browser moved through history. A move the screen asked for has arrived. Else the person went
 * back: the pages over the entry gone back to close, unless they stay open, when the browser goes
 * forward to their entry again, or the search suspended comes back. Or forward onto a page's entry
 * or a suspended search's, which opens no page and suspends no search, so the entry is put back to
 * what the screen shows.
 */
function historyMoved() {
  if (traversing) {
    traversing = false;
    return keepInStep();
  }
  const entries = counted("pages");
  if (entries < pagesOpen) {
    const was = pagesOpen;
    pagesOpen = entries;
    if (!closePages?.(entries)) {
      pagesOpen = was;
      return traverse(was - entries);
    }
  }
  if (searchBack !== null && counted("search") === 0) {
    const back = searchBack;
    searchBack = null;
    back();
  }
  // In Settings, pages closed under it keep their entries until it is left, which goes back over
  // them.
  if (place().settings) return;
  if (aheadOfScreen()) {
    const state = history.state as Pushed | null;
    const shown: Pushed = { ...state, pages: pagesOpen, search: searchesSuspended() };
    history.replaceState(shown, "", location.pathname);
  } else keepInStep();
}

/** Follow a link as the screen does, unless the person asked the browser for a tab of its own. */
export function followed(event: MouseEvent, go: () => void) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  event.preventDefault();
  go();
}
