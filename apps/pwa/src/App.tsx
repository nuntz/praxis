import {
  type ClockFold,
  type ContextListing,
  conversationOpened,
  type Settings,
} from "@praxis/domain";
import BookOpen from "lucide-solid/icons/book-open";
import Inbox from "lucide-solid/icons/inbox";
import MessageCircle from "lucide-solid/icons/message-circle";
import PhoneIcon from "lucide-solid/icons/phone";
import SettingsIcon from "lucide-solid/icons/settings";
import X from "lucide-solid/icons/x";
import {
  batch,
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { Attention, type AttentionRowsWay } from "./Attention.tsx";
import { plainKey } from "./arrow-list.ts";
import { ContextSwitcher } from "./ContextSwitcher.tsx";
import { NewContext } from "./Contexts.tsx";
import {
  Conversation,
  conversationCallGoing,
  conversationComposerShown,
  conversationSaid,
  unreadBriefs,
} from "./Conversation.tsx";
import { Badge } from "./design/Badge.tsx";
import { Mark } from "./design/Mark.tsx";
import { Peer, type PeerId } from "./design/Peer.tsx";
import { Said } from "./design/Said.tsx";
import { deviceTimeZone } from "./device.ts";
import { receiveShared, wantComposer } from "./draft.ts";
import { inEntryPage } from "./EntryPage.tsx";
import { RestoreExport } from "./Export.tsx";
import { type FollowedAnswer, followedRead } from "./followed-read.ts";
import { CurrentHeldChanges, followHeldChanges } from "./HeldChanges.tsx";
import { handFocusAsItGoes } from "./hand-focus.ts";
import { Journal, recordAnchor } from "./Journal.tsx";
import {
  CONVERSATION_COMPOSER,
  followScreenKeys,
  JOURNAL_COMPOSER,
  type KeyTargets,
  SkipLinks,
} from "./keys.tsx";
import { Live, socketOpener } from "./live.ts";
import { CurrentContextLive, type CurrentLive, liveAddress } from "./live-context.ts";
import { CurrentMoveTargets } from "./Move.tsx";
import { inBetween } from "./media.ts";
import { followNotices } from "./Notices.tsx";
import { contextCopy, fetchIfMissing, keepCopyFresh, offlineCopy } from "./offline-copy.ts";
import { online } from "./online.ts";
import type { Opened } from "./open-key.ts";
import { closeOpenedAt } from "./opened-form.ts";
import { followAddress, keepInStep, leaveSettings, openSettings, place } from "./place.ts";
import { afterPress } from "./press.ts";
import { followRelease, ReleaseButton } from "./Release.tsx";
import type { RecordShown } from "./RunFold.tsx";
import { reloadLoses } from "./reload-loses.ts";
import { contextLanded, forgetLanded, holdPlace, pagesLanded, takeLanded } from "./reload-place.ts";
import { focusOpenedSettings, SettingsScreen, saysUnread } from "./Settings.tsx";
import { sectionChanges } from "./SettingsSection.tsx";
import { followSpend } from "./Spend.tsx";
import { scrollsAsPage } from "./scrolls-as-page.ts";
import { readStored, sideShown, store } from "./stored.ts";
import { showInTrash } from "./Trash.tsx";
import {
  CurrentContextId,
  CurrentContextTools,
  callDeploymentTool,
  contextTools,
  signInLapsed,
  Unanswered,
  Unreachable,
  unreachableMessage,
} from "./tools.ts";
import { ClearingCopy, knowShownContexts, refusedIn, UnsentStatus } from "./Unsent.tsx";
import { keepSending } from "./unsent.ts";
import { type ComposerOpening, composerOpened, followLaunches } from "./ways-in.ts";

/**
 * How long the screen waits for the live channel before reading anyway, as behind a proxy that
 * refuses WebSockets. Once the channel opens, what was read is read afresh.
 */
const READY_WITHIN = 3000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Where this browser keeps the Context it last showed, and the Contexts it last read, so Praxis
// opens on one with no network (stored.ts). Without storage the screen opens on the first Context
// with the network, and says so where it cannot reach it.
const LAST_SHOWN = "praxis.context";
const CONTEXTS_LAST_READ = "praxis.contexts";

/**
 * The main screen of the current Context: Attention, the Journal and the Conversation as three
 * peers (section 8.1, ADR 0022). Three columns on a desktop; in between, the Journal and the
 * Conversation, with Attention opened from the top bar; on a phone, three tabs, opening on
 * Attention. The widths are the stylesheet's; this holds which Context is current, which tab is
 * shown and whether Attention is open: in between, a layer over the other two, which are inert
 * while it is. Settings takes the main screen's place at its own address (section 8.6), with the
 * main screen kept underneath as it was left.
 */
export function App() {
  // The Deployment's Contexts, once read. One is current: the one this browser last showed, or
  // the first not retired. Everything below the top bar is that Context's alone.
  // Whether the Contexts shown are the ones this browser last read, as no network gave any.
  let shownAsLastRead = false;
  // Whether the last read's failure is one to leave unsaid: a call that never reached the tool
  // while the Contexts shown are the ones last read, which stay so until a read answers. A
  // refusal is always said.
  let unsaid = false;
  /**
   * The Contexts, a Deployment's view, read as the screen opens and again by no Context's change
   * but one to the current Context itself, shown as it brings it (`openLive`). With no network
   * the screen shows the ones last read, if any, and reads them again once the network is back
   * (`readContextsIfLastRead`). A lapsed sign-in shows none: signing in again is what mends it.
   * A change of the screen's own is shown at once, and a read sent before it is sent again
   * (`amend`), since the Deployment tools work again once the network is back.
   */
  const contextsRead: FollowedAnswer<ContextListing[]> = followedRead({
    read: async (current) => {
      try {
        const result = await callDeploymentTool("list_contexts", {});
        if (current()) unsaid = false;
        return result.ok ? { ok: true, value: result.value.items } : result;
      } catch (error) {
        if (current()) unsaid = shownAsLastRead;
        throw error;
      }
    },
    followsLive: false,
    offline() {
      if (contextsRead.answered() !== null) return null;
      const kept = readStored(CONTEXTS_LAST_READ);
      return kept?.some((context) => !context.retired) ? kept : null;
    },
    onShown(offline) {
      shownAsLastRead = offline;
    },
  });
  const contexts = contextsRead.answered;
  // A Notification's tap opens Praxis on its Context's Conversation (section 8.7).
  const opened = conversationOpened(location.search);
  if (opened !== null) {
    store(LAST_SHOWN, opened);
    history.replaceState(null, "", "/");
  }
  // The home-screen shortcut and the share sheet open Praxis on the Journal's composer, with what
  // was shared, or launch it into the window open (section 8.9).
  const openedAt = location.href;
  const openedOnComposer = composerOpened(new URL(openedAt));
  if (openedOnComposer) {
    openComposer(openedOnComposer);
    history.replaceState(null, "", "/");
  }
  // A reload from the Release button lands where the person was (section 8.8): on the Context it
  // showed, and the pages open over Attention, whose entries the browser kept, open again there.
  // Read only now, once both are put back to `/`: Settings, or one of its sections, has an address
  // of its own, which the browser's back and forward move between (section 8.6).
  onCleanup(followAddress(pagesLanded()));
  const [chosen, setChosen] = createSignal<string | null>(
    opened ?? contextLanded() ?? readStored(LAST_SHOWN),
  );
  const current = createMemo(() => {
    const shown = (contexts() ?? []).filter((context) => !context.retired);
    return shown.find((context) => context.id === chosen()) ?? shown[0] ?? null;
  });
  const currentId = createMemo(() => current()?.id ?? null);

  const [settings, setSettings] = createSignal<Settings | null>(null);
  const [problem, setProblem] = createSignal<string | null>(null);
  const [tab, setTab] = createSignal<PeerId>(
    opened !== null ? "conversation" : openedOnComposer ? "journal" : "attention",
  );
  const [attentionOpen, setAttentionOpen] = createSignal(false);
  // The side panel's tab is kept from what the screen shows, until #611 draws the side panel.
  holdPlace(() => {
    const context = currentId();
    if (context === null) return {};
    const attention = attentionOpen();
    return { context, tab: tab(), attention, side: sideShown(tab(), attention && inBetween()) };
  });
  // The tab and Attention's layer as that reload left them, once the Context shown is known, and
  // only for the one it showed: on another, as when that one was retired meanwhile, the screen
  // opens as Praxis always does, the place forgotten, and the entries the pages had in the
  // browser's history are gone back over.
  let landing = contextLanded() !== null;
  createComputed(() => {
    const id = currentId();
    if (!landing || id === null) return;
    landing = false;
    if (id !== contextLanded()) {
      forgetLanded();
      return keepInStep();
    }
    const tabLanded = takeLanded("tab", id);
    if (tabLanded !== null && opened === null && !openedOnComposer) setTab(tabLanded);
    setAttentionOpen(takeLanded("attention", id) ?? false);
  });
  // Without the settings the Journal is still shown, its times in the Context's zone as the
  // Offline Copy holds it, or with no copy in the Device's zone. This says why they are unread, or
  // why the last read of them since failed, until one is answered.
  const [unread, setUnread] = createSignal<{ message: string; forNetwork: boolean } | null>(null);
  const timeZone = createMemo(() => {
    const read = settings()?.time_zone;
    if (read !== undefined || unread() === null) return read;
    const id = currentId();
    return (id === null ? null : contextCopy(id))?.time_zone ?? deviceTimeZone();
  });
  /** What went wrong with the settings' read, none read, but for want of the network. */
  const settingsProblem = () => {
    const failed = unread();
    return failed === null || failed.forNetwork || !online() || settings() !== null
      ? null
      : failed.message;
  };
  /**
   * What the line at the top of the screen says: the last problem met, or what went wrong with the
   * settings' read, unless the section of Settings shown says that in their place (section 8.6).
   */
  const saidAtTop = () => {
    const saidInSection = settingsProblem() !== null && inSettings() && saysUnread(section());
    return problem() ?? (saidInSection ? null : (unread()?.message ?? null));
  };
  // The count is the Unsent writes the server refused, the Held Changes and the Due section
  // (section 8.3).
  const [dueCount, setDueCount] = createSignal(0);
  const [heldCount, setHeldCount] = createSignal(0);
  const refusedCount = () => {
    const id = currentId();
    return id === null ? 0 : refusedIn(id).length;
  };
  const count = () => refusedCount() + dueCount() + heldCount();
  let attentionButton!: HTMLButtonElement;
  let attentionHeading: HTMLHeadingElement | undefined;
  // Attention's way back to its list, every page over it closed.
  let attentionToList: (() => void) | undefined;
  // Attention's ways into its rows' Tab stop.
  let attentionRows: AttentionRowsWay | undefined;
  // The Journal's way to bring a record into view, once it is read, reading earlier Entries until
  // an Entry is shown.
  let journalToEntry: ((entry: string | null, anchor: string) => void) | undefined;
  // Attention's way to open a Task's or a Project's page, and the Journal's to search for a Person.
  let attentionToPage: ((record: Opened) => void) | undefined;
  let journalToPerson: ((person: { id: string; name: string }) => void) | undefined;

  /**
   * Open an Entry in the Journal, from a Task's page, as a search hit opens: on a phone the
   * Journal's tab shown, in between Attention's layer shut. The page stays as it is (section 8.3).
   */
  function toJournalEntry(id: string) {
    setTab("journal");
    setAttentionOpen(false);
    journalToEntry?.(id, recordAnchor("entry", id));
  }

  /**
   * Open a Task's or a Project's page in Attention, from a Run's fold or a Task's title in the
   * Journal: on a phone Attention's tab shown, in between its layer opened. The Journal stays where
   * it was (section 8.4).
   */
  function toAttentionPage(record: Opened) {
    setTab("attention");
    if (inBetween()) setAttentionOpen(true);
    attentionToPage?.(record);
  }

  /**
   * Show a column by its tab. The tab already shown takes the person back to its list: Attention's
   * pages close, as its Back does (section 8.1).
   */
  function showTab(shown: PeerId) {
    if (shown === "attention" && tab() === "attention") attentionToList?.();
    setTab(shown);
  }

  // In between, Attention open is a layer: the Journal and the Conversation under it are inert, so
  // Tab, a pointer and a screen reader reach only Attention and the top bar. A press outside it
  // closes it, and they stay inert until that press is done: on a touch screen the press's mouse
  // events and its click are aimed once the finger lifts, and would land on what is under it. Once
  // it is done the focus goes back to Attention's button, since the press landed on what was inert
  // and the focus fell to the page, from where the next Tab would start at the top.
  const layered = () => attentionOpen() && inBetween();
  const [pressedOut, setPressedOut] = createSignal(false);
  const underLayer = () => layered() || pressedOut();
  // Opened afresh, by whatever opens it, its rows' Tab stop is the first row again (section 8.3).
  createEffect(
    on(attentionOpen, (open, was) => {
      if (open && was === false) attentionRows?.toFirst();
    }),
  );

  /** Down from Attention's heading, where `a` and the skip link land, enters its rows at the stop. */
  function downFromHeading(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" || event.defaultPrevented || !plainKey(event)) return;
    if (event.target !== attentionHeading) return;
    if (attentionRows?.focusStop()) event.preventDefault();
  }

  /**
   * What in Attention takes the focus as it is brought into view: a Task's or Project's page open
   * over it, by its Back, since the page covers the column, header and all; else its heading.
   */
  function focusAttention() {
    const page = document.querySelector<HTMLElement>("#attention .inspector-back");
    (page ?? attentionHeading)?.focus();
  }

  /** Open Attention from the top bar, the focus on its heading, read out with its count. */
  function openAttention() {
    setAttentionOpen(true);
    focusAttention();
  }

  /** Put Attention away, by its button, its Close or Escape, the focus back on its button. */
  function closeAttention() {
    setAttentionOpen(false);
    attentionButton.focus();
  }

  /**
   * Escape, from Attention or anywhere in the top bar, puts Attention away only where it is a layer:
   * elsewhere its button is not shown. An Escape taken first, as the switcher's putting its list
   * away, is spent, and so is this one, so the search under the layer does not end on it too.
   */
  function putAttentionAway(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || !layered()) return;
    event.preventDefault();
    closeAttention();
  }

  createEffect(() => {
    if (!layered()) return;
    const outside = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("#attention, .top-bar")) return;
      setPressedOut(true);
      setAttentionOpen(false);
      afterPress(() => {
        setPressedOut(false);
        // Only from the page: a press that did give something the focus leaves it there.
        const fell = document.activeElement;
        if (fell === null || fell === document.body) attentionButton.focus();
      });
    };
    document.addEventListener("pointerdown", outside, true);
    onCleanup(() => document.removeEventListener("pointerdown", outside, true));
  });

  /**
   * Give a composer the caret: its column shown first, on a phone its tab and in between with
   * Attention shut, since a field in a hidden tab or under the layer takes no focus. Whether it had
   * one to give.
   */
  function toComposer(column: "journal" | "conversation", id: string): boolean {
    const field = document.getElementById(id);
    if (!field) return false;
    setTab(column);
    setAttentionOpen(false);
    setPressedOut(false);
    field.focus();
    return document.activeElement === field;
  }

  /**
   * Where the skip links and the keys lead (section 8.11). Attention opens in between, as from its
   * button; on a phone its tab shows first; on a desktop it is there, and its heading takes the focus.
   */
  const keyTargets: KeyTargets = {
    toJournalComposer: () => toComposer("journal", JOURNAL_COMPOSER),
    toConversationComposer: () => toComposer("conversation", CONVERSATION_COMPOSER),
    toAttention() {
      if (!attentionHeading) return false;
      if (inBetween()) openAttention();
      else {
        setTab("attention");
        focusAttention();
      }
      return true;
    },
  };
  onMount(() => followScreenKeys(keyTargets, () => current() !== null && !inSettings()));

  /**
   * Show a record a Run named, from the change it made (section 8.5): an Entry or a Task brought
   * into view in the Journal, a Project's page opened in Attention, the search narrowed to a
   * Person, and a record deleted in the Trash. On a phone its column's tab first, and in between
   * Attention's layer opened for a Project and shut for the Journal.
   */
  function showRecord(shown: RecordShown) {
    if (shown.in === "trash") return showInTrash(shown.id);
    if (shown.in === "project") return toAttentionPage({ kind: "project", id: shown.id });
    setTab("journal");
    setAttentionOpen(false);
    if (shown.in === "person") return journalToPerson?.(shown);
    journalToEntry?.(shown.entry, shown.anchor);
  }

  /**
   * Bring a Held Change into view in Attention, from the marker on its Entry: on a phone,
   * Attention's tab first, and in between, Attention opened.
   */
  function showHeldChange(anchor: string) {
    setTab("attention");
    if (inBetween()) setAttentionOpen(true);
    requestAnimationFrame(() => {
      const shown = document.getElementById(anchor);
      shown?.scrollIntoView({ block: "center" });
      shown?.focus();
    });
  }

  /** Give the composer the caret, with what was shared if anything was. */
  function openComposer(opening: ComposerOpening) {
    if (opening.shared === null) wantComposer();
    else receiveShared(opening.shared);
  }

  // Launched into this window, the Journal is shown first: on a phone the composer takes the caret
  // only once its tab is shown.
  onMount(() =>
    followLaunches(openedAt, (address) => {
      const opening = composerOpened(address);
      if (!opening) return;
      leaveSettings();
      setTab("journal");
      openComposer(opening);
    }),
  );

  /** Show another Context, with Attention shut. */
  function switchTo(id: string) {
    setAttentionOpen(false);
    setChosen(id);
    store(LAST_SHOWN, id);
  }

  /** Show a Context as a Deployment tool that changed it returned it. */
  function showChangedContext(changed: ContextListing) {
    contextsRead.amend((shown) =>
      (shown ?? []).map((context) => (context.id === changed.id ? changed : context)),
    );
    // The Context's own settings carry its name too.
    if (changed.id === currentId()) {
      setSettings((read) => (read ? { ...read, name: changed.name } : read));
    }
  }

  /** A Context deleted for good leaves the list: only a retired one can be, never the current. */
  function dropContext(id: string) {
    contextsRead.amend((shown) => (shown ?? []).filter((context) => context.id !== id));
  }

  function addContext(made: ContextListing) {
    contextsRead.amend((shown) => [...(shown ?? []), made]);
    switchTo(made.id);
  }

  /** Show the Contexts an Export brought back, on the first not retired. */
  function restored(listed: ContextListing[]) {
    contextsRead.amend(() => listed);
    const shown = listed.find((context) => !context.retired);
    if (shown) switchTo(shown.id);
  }

  // The screen of a Deployment with no Context: making the first and restoring an Export send through
  // one queue, so each holds the other while it is out. Once either is in, its forms go, and the
  // focus they held goes to the switcher, drawn for the Context now current (section 8.4).
  const holdsNone = createMemo(() => contexts()?.length === 0);
  const firstChanges = sectionChanges();
  let firstScreen: HTMLElement | undefined;
  let switcherButton: HTMLButtonElement | undefined;
  handFocusAsItGoes(
    () => !holdsNone(),
    () => firstScreen,
    () => switcherButton,
  );

  // Settings shows only over a Context, in place of its main screen, which stays as it was left
  // underneath: its tab, where each column was scrolled and its composers' drafts.
  const inSettings = () => place().settings && current() !== null;
  const section = () => {
    const at = place();
    return at.settings ? at.section : null;
  };
  let gear: HTMLButtonElement | undefined;
  // Escape returns to the main screen, unless something in Settings, such as a menu, took it first,
  // or the focus is in a form opened in a section, which it closes.
  onMount(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || !inSettings()) return;
      // Held down, its repeats are of a press already spent, as on a Keep it, which leaves nothing.
      if (event.repeat || closeOpenedAt(document.activeElement)) return;
      leaveSettings();
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });
  // Opened from the gear, Settings puts the focus on the heading of what it shows, once drawn; back
  // on the main screen, the person is where they opened Settings from (section 8.6).
  let fromGear = false;
  createEffect(
    on(inSettings, (shown, was) => {
      if (shown && fromGear) focusOpenedSettings();
      fromGear = false;
      if (was && !shown) gear?.focus();
    }),
  );

  onMount(() => onCleanup(followSpend()));
  // A refused Unsent write for a Context no longer shown is put to the person in the one that is.
  createEffect(() => {
    const listed = contexts();
    if (listed) knowShownContexts(listed.filter((each) => !each.retired).map((each) => each.id));
  });
  // One release watch for the whole screen, while it is open (section 8.8).
  onMount(() => onCleanup(followRelease()));
  // With no network and no Offline Copy, a reload opens a screen with neither the Journal nor
  // Attention until the network is back: the Release button asks first (section 8.8).
  reloadLoses(() =>
    !online() && offlineCopy() === null
      ? {
          says: "With no network and no Offline Copy, the Journal and Attention go until the network is back.",
          forAWhile: true,
        }
      : null,
  );
  // Unsent writes are sent while Praxis is open, whichever Context is shown (section 8.8).
  onMount(() => onCleanup(keepSending()));
  // The Offline Copy, where it is switched on, is fetched again while Praxis is open, and holds
  // the Context shown as soon as it can.
  onMount(() => onCleanup(keepCopyFresh()));
  createEffect(() => {
    const id = currentId();
    if (id !== null) fetchIfMissing(id);
  });

  // A tap on a Notification while Praxis is open here brings its Conversation into view.
  onMount(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const onMessage = (event: MessageEvent<{ open?: string }>) => {
      const id = conversationOpened(new URL(event.data?.open ?? "/", location.origin).search);
      if (id === null) return;
      leaveSettings();
      switchTo(id);
      setTab("conversation");
    };
    worker.addEventListener("message", onMessage);
    onCleanup(() => worker.removeEventListener("message", onMessage));
  });

  // What a read of the Contexts met is said on the screen's one line, which the rest of the screen
  // says on too: each failure, but one left unsaid while the Contexts shown are the ones last
  // read (`unsaid`).
  createEffect(
    on(
      contextsRead.failures,
      () => {
        if (!unsaid) setProblem(contextsRead.problem());
      },
      { defer: true },
    ),
  );

  /** Read the Contexts again if those shown are the ones last read, the network being back. */
  async function readContextsIfLastRead() {
    if (shownAsLastRead) await contextsRead.read();
  }

  onMount(() => {
    const onOnline = () => void readContextsIfLastRead();
    window.addEventListener("online", onOnline);
    onCleanup(() => window.removeEventListener("online", onOnline));
  });
  // What the browser keeps is the list as last shown, as read or as changed since.
  createEffect(() => {
    const listed = contexts();
    if (listed && !shownAsLastRead) store(CONTEXTS_LAST_READ, listed);
  });

  /** Read a Context's settings, while it is still current. */
  async function readSettings(id: string) {
    /** Why it could not be read, which the line at the top says in place of what it said before. */
    const failed = (message: string, forNetwork: boolean) =>
      batch(() => {
        setProblem(null);
        setUnread({ message, forNetwork });
      });
    try {
      const result = await contextTools(id)("get_settings", {});
      if (id !== currentId()) return;
      if (!result.ok) return failed(result.error.message, false);
      batch(() => {
        setSettings(result.value);
        setUnread(null);
      });
    } catch (error) {
      if (id !== currentId()) return;
      failed(
        unreachableMessage(error),
        error instanceof Unreachable && !(error instanceof Unanswered),
      );
    }
  }

  // Each Context starts with no settings shown, until its live channel has opened to read them.
  createEffect(
    on(currentId, () => {
      setSettings(null);
      setDueCount(0);
      setHeldCount(0);
      setUnread(null);
      setProblem(null);
    }),
  );

  /**
   * The live channel of the Context now current, open while it is (section 9.5): switching closes
   * it, and the next Context opens its own. What it brings about the Context itself, a new name
   * or time zone, is read here; the rest is heard by what shows it.
   */
  function openLive(id: string): CurrentLive {
    const tools = contextTools(id);
    const live = new Live({
      open: socketOpener(liveAddress(id)),
      listChanges: (input) => tools("list_changes", input),
      wait: pause,
      readyBy: pause(READY_WITHIN),
    });
    const wake = () => live.wake();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    onCleanup(() => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      live.close();
    });

    live.listen({
      async changed(change) {
        const onThis = change.effects.find((effect) => effect.kind === "context");
        if (!onThis) return;
        contextsRead.amend(
          (shown) =>
            shown?.map((context) =>
              context.id === onThis.id ? { ...context, name: onThis.summary } : context,
            ) ?? shown,
        );
        await readSettings(id);
      },
      async readAfresh() {
        // The channel opened once the network was back, after the screen opened with none.
        await readContextsIfLastRead();
        await readSettings(id);
      },
    });

    void live.ready.then(() => readSettings(id));
    return { listen: (listener) => live.listen(listener), ready: live.ready };
  }

  let screen!: HTMLDivElement;
  // A phone's screen too short for the column shown and its open composer (section 8.2).
  const paged = scrollsAsPage(() => screen);

  return (
    <div
      ref={screen}
      class={`screen accent-${current()?.accent ?? "slate"}`}
      data-tab={tab()}
      data-scrolls-as-page={paged() ? "" : undefined}
      data-attention={attentionOpen() ? "open" : "shut"}
    >
      {/* Escape from any control in the bar closes Attention in between (section 8.1). */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the bar is no control of its own: it hears the Escape of the controls in it, each of which the keyboard reaches directly. */}
      <header class="top-bar" onKeyDown={putAttentionAway}>
        <Show when={current() && !inSettings()}>
          <SkipLinks
            targets={keyTargets}
            attentionOpens={inBetween()}
            conversationComposerShown={conversationComposerShown()}
          />
        </Show>
        {/* The mark and the switcher hold one place on every screen with the bar (section 8.6). */}
        <h1 class="wordmark">
          <Mark />
          <span class="wordmark-word">Praxis</span>
        </h1>
        <Show when={current()}>
          {(shown) => (
            <ContextSwitcher
              current={shown()}
              contexts={contexts() ?? []}
              callGoing={conversationCallGoing()}
              onOpen={() => setAttentionOpen(false)}
              attentionOpen={attentionOpen()}
              onSwitch={switchTo}
              buttonRef={(button) => {
                switcherButton = button;
              }}
            />
          )}
        </Show>
        <Show when={current() && !inSettings()}>
          <button
            ref={attentionButton}
            type="button"
            class="attention-toggle"
            aria-expanded={attentionOpen()}
            aria-controls="attention"
            aria-keyshortcuts="a"
            title="Attention (a)"
            onClick={() => (attentionOpen() ? closeAttention() : openAttention())}
          >
            Attention
            <AttentionCount count={count()} />
          </button>
        </Show>
        <span class="top-bar-fill" />
        {/* A Call goes on while Settings is shown: it says so, and leads back to it (section 8.6). */}
        <Show when={inSettings() && conversationCallGoing()}>
          <button
            type="button"
            class="quiet on-a-call"
            onClick={() => {
              leaveSettings();
              setTab("conversation");
            }}
          >
            <span class="call-dot" aria-hidden="true" />
            On a Call
          </button>
        </Show>
        {/* Before Settings, or before Done in Settings; on its own line below 1200px (section 8.1). */}
        <ReleaseButton onProblem={setProblem} />
        {/* In the gear's place in Settings: Done, which leaves it as Escape and Back do (section 8.6). */}
        <Show when={inSettings()}>
          <span class="settings-hint">Esc closes</span>
          <button type="button" class="quiet settings-done" onClick={leaveSettings}>
            Done
          </button>
        </Show>
        <Show when={current() && !inSettings()}>
          <button
            ref={gear}
            type="button"
            class="icon-button"
            aria-label="Settings"
            title="Settings"
            onClick={() => {
              setAttentionOpen(false);
              fromGear = true;
              openSettings();
            }}
          >
            <SettingsIcon size={18} aria-hidden="true" />
          </button>
        </Show>
      </header>
      <UnsentStatus />
      <ClearingCopy />
      <Show when={signInLapsed()}>
        <p class="problem" role="alert">
          Your sign-in has lapsed. <a href="/">Sign in again</a> to carry on.
        </p>
      </Show>
      <Show when={saidAtTop()}>
        {(message) => (
          <p class="problem" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <Show when={holdsNone()}>
        <main ref={firstScreen} class="first-context">
          <NewContext
            heading="Make your first Context"
            changes={firstChanges}
            onMade={addContext}
          />
          <RestoreExport changes={firstChanges} onRestored={restored} />
        </main>
      </Show>
      {/* Keyed on the Context, so switching shows only the new one's and calls go only to it. */}
      <Show when={currentId()} keyed>
        {(id) => {
          const live = openLive(id);
          const heldChanges = followHeldChanges(contextTools(id), live);
          onCleanup(followNotices(contextTools(id)));
          createEffect(() => setHeldCount(heldChanges.all().length));
          return (
            <CurrentContextId.Provider value={id}>
              <CurrentContextTools.Provider value={contextTools(id)}>
                <CurrentContextLive.Provider value={live}>
                  <CurrentHeldChanges.Provider value={heldChanges}>
                    <CurrentMoveTargets.Provider
                      value={{
                        from: id,
                        to: () =>
                          (contexts() ?? []).filter((each) => each.id !== id && !each.retired),
                      }}
                    >
                      <Show when={inSettings()}>
                        <SettingsScreen
                          section={section()}
                          contextName={current()?.name ?? ""}
                          settings={settings()}
                          settingsProblem={settingsProblem()}
                          onSettingsChanged={(changed) => {
                            // One answered after a switch is of the Context left.
                            if (id === currentId()) setSettings(changed);
                          }}
                          unreadZone={timeZone() ?? null}
                          contexts={contexts() ?? []}
                          onContextChanged={showChangedContext}
                          onContextMade={addContext}
                          onContextDeleted={dropContext}
                          onProblem={setProblem}
                        />
                      </Show>
                      <main class="peers" hidden={inSettings()}>
                        <Peer
                          id="attention"
                          title="Attention"
                          aside={<AttentionCount count={count()} />}
                          end={
                            <button
                              type="button"
                              class="icon-button attention-close"
                              aria-label="Close Attention"
                              title="Close Attention"
                              onClick={closeAttention}
                            >
                              <X size={18} aria-hidden="true" />
                            </button>
                          }
                          headingRef={(heading) => {
                            attentionHeading = heading;
                          }}
                          headingKey={inBetween() ? undefined : "a"}
                          onKeyDown={(event) => {
                            putAttentionAway(event);
                            downFromHeading(event);
                          }}
                        >
                          <Show when={timeZone()} keyed>
                            {(zone) => (
                              <Attention
                                timeZone={zone}
                                onDueCount={setDueCount}
                                toJournalComposer={keyTargets.toJournalComposer}
                                giveToList={(toList) => {
                                  attentionToList = toList;
                                }}
                                giveToPage={(toPage) => {
                                  attentionToPage = toPage;
                                }}
                                giveToRows={(rows) => {
                                  attentionRows = rows;
                                }}
                                toJournalEntry={toJournalEntry}
                              />
                            )}
                          </Show>
                        </Peer>
                        {/* Today and the Entries' times follow the time zone, so a new one reads afresh,
                      inside a column that stays: the region is the same one before the zone is read
                      and after. */}
                        <Peer id="journal" title="Journal" inert={underLayer()}>
                          <Show when={timeZone()} keyed>
                            {(zone) => (
                              <Journal
                                timeZone={zone}
                                contextName={current()?.name}
                                onShowHeldChange={showHeldChange}
                                onOpenTask={(id) => toAttentionPage({ kind: "task", id })}
                                giveToEntry={(toEntry) => {
                                  journalToEntry = toEntry;
                                }}
                                giveToPerson={(toPerson) => {
                                  journalToPerson = toPerson;
                                }}
                              />
                            )}
                          </Show>
                        </Peer>
                        <Conversation
                          contextId={currentId() ?? ""}
                          contextName={current()?.name}
                          timeZone={timeZone()}
                          onShowRecord={showRecord}
                          inert={underLayer()}
                        />
                      </main>
                      <nav class="tabs" aria-label="Tabs" hidden={inSettings()}>
                        <TabButton tab="attention" shown={tab()} onShow={showTab}>
                          <Inbox size={20} aria-hidden="true" />
                          Attention
                          <span class="tab-badge">
                            <AttentionCount count={count()} />
                          </span>
                        </TabButton>
                        <TabButton tab="journal" shown={tab()} onShow={showTab}>
                          <BookOpen size={20} aria-hidden="true" />
                          Journal
                        </TabButton>
                        <TabButton tab="conversation" shown={tab()} onShow={showTab}>
                          <MessageCircle size={20} aria-hidden="true" />
                          Agent
                          <AgentMarks kinds={unreadBriefs()} callGoing={conversationCallGoing()} />
                        </TabButton>
                      </nav>
                    </CurrentMoveTargets.Provider>
                  </CurrentHeldChanges.Provider>
                </CurrentContextLive.Provider>
              </CurrentContextTools.Provider>
            </CurrentContextId.Provider>
          );
        }}
      </Show>
      {/* What the Conversation says, at the screen's level, so it is heard wherever the person is:
          on another tab, under Attention in between, or in Settings (section 8.11); and, from an
          Entry's page, which leaves nothing else in reach, once they leave it. */}
      <Said words={conversationSaid()} held={inEntryPage()} />
    </div>
  );
}

function TabButton(props: {
  tab: PeerId;
  shown: PeerId;
  onShow: (tab: PeerId) => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      aria-controls={props.tab}
      aria-current={props.shown === props.tab ? "true" : undefined}
      onClick={() => props.onShow(props.tab)}
    >
      {props.children}
    </button>
  );
}

/**
 * The Agent tab's marks (section 8.5): a dot while a Brief or a Review is unread, and while a Call
 * goes on its phone at the icon's other shoulder, so the two are never taken for each other. Both
 * are read out in words, in one piece: the browser puts a space before each piece hidden for a
 * screen reader, which a second piece would put before its comma.
 */
function AgentMarks(props: { kinds: ClockFold["kind"][]; callGoing: boolean }) {
  const named = () =>
    props.kinds.map((kind) => (kind === "brief" ? "Brief" : "Review")).join(" and ");
  const words = () =>
    `${props.kinds.length > 0 ? ` ${named()} unread` : ""}${props.callGoing ? ", on a Call" : ""}`;
  return (
    <>
      <Show when={props.kinds.length > 0}>
        <span class="unread-mark" aria-hidden="true" />
      </Show>
      <Show when={props.callGoing}>
        <span class="call-mark" aria-hidden="true">
          <PhoneIcon size={12} />
        </span>
      </Show>
      <Show when={words()}>
        <span class="visually-hidden">{words()}</span>
      </Show>
    </>
  );
}

/** The count of what is open for the person to act on, wherever Attention is named. */
function AttentionCount(props: { count: number }) {
  return <Badge count={props.count} label="to act on" />;
}
