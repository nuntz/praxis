import { type ContextListing, conversationOpened, type Settings } from "@praxis/domain";
import BookOpen from "lucide-solid/icons/book-open";
import Inbox from "lucide-solid/icons/inbox";
import MessageCircle from "lucide-solid/icons/message-circle";
import PhoneIcon from "lucide-solid/icons/phone";
import SettingsIcon from "lucide-solid/icons/settings";
import {
  batch,
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { Attention, type AttentionRowsWay } from "./Attention.tsx";
import { agentDraftIn } from "./agent-draft.ts";
import { plainKey } from "./arrow-list.ts";
import { attentionLineIn } from "./attention-line.ts";
import { keepOnly } from "./by-context.ts";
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
import { Journal } from "./Journal.tsx";
import { journalLineIn } from "./journal-line.ts";
import { entryPageIn } from "./kept-page.ts";
import { keptUndrawn } from "./kept-undrawn.ts";
import {
  CONVERSATION_COMPOSER,
  followScreenKeys,
  JOURNAL_COMPOSER,
  type KeyTargets,
  SkipLinks,
} from "./keys.tsx";
import { LateRefusalsReadOut } from "./LateRefusals.tsx";
import { lateRefusalsIn } from "./late-refusals.ts";
import { Live, socketOpener } from "./live.ts";
import { CurrentContextLive, type CurrentLive, liveAddress } from "./live-context.ts";
import { CurrentMoveTargets } from "./Move.tsx";
import { onPhone, sidePanel } from "./media.ts";
import { followNotices } from "./Notices.tsx";
import type { Aim } from "./next-task.ts";
import { contextCopy, fetchIfMissing, keepCopyFresh, offlineCopy } from "./offline-copy.ts";
import { online } from "./online.ts";
import type { Opened } from "./open-key.ts";
import { closeOpenedAt } from "./opened-form.ts";
import { placePhoneTabs } from "./phone-tabs.ts";
import { followAddress, keepInStep, leaveSettings, openSettings, place } from "./place.ts";
import { followRelease, ReleaseButton } from "./Release.tsx";
import { reloadLoses } from "./reload-loses.ts";
import { contextLanded, forgetLanded, holdPlace, pagesLanded, takeLanded } from "./reload-place.ts";
import { focusOpenedSettings, SettingsScreen, saysUnread } from "./Settings.tsx";
import { sectionChanges } from "./SettingsSection.tsx";
import { followSpend } from "./Spend.tsx";
import { scrollsAsPage } from "./scrolls-as-page.ts";
import { placeTabs, sideTabOf } from "./side-tabs.ts";
import { readStored, type SideTab, store } from "./stored.ts";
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
import type { RecordShown } from "./where-now.ts";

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
 * peers (section 8.1, ADR 0022). From 1800px three columns; from 720px to 1799px the Journal beside
 * one side panel, which shows Attention or the Conversation, chosen by two tabs at its head (ADR
 * 0029); on a phone, three tabs, opening on Attention, as the side panel does. The widths are the
 * stylesheet's; this holds which Context is current, the phone's tab and the side panel's, which
 * follow each other. Settings takes the main screen's place at its own address (section 8.6),
 * with the main screen kept underneath as it was left.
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
  const [side, setSide] = createSignal<SideTab>(opened !== null ? "conversation" : "attention");
  // No layer opens over the Journal now: the place keeps the side panel's tab in its own field.
  holdPlace(() => {
    const context = currentId();
    return context === null ? {} : { context, tab: tab(), attention: false, side: side() };
  });
  // The tabs as that reload left them, once the Context shown is known, and only for the one it
  // showed: on another, as when that one was retired meanwhile, the screen opens as Praxis always
  // does, the place forgotten, and the entries the pages had in the browser's history are gone
  // back over.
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
    const sideLanded = takeLanded("side", id);
    if (opened !== null) return;
    if (tabLanded !== null && !openedOnComposer) setTab(tabLanded);
    if (sideLanded !== null) setSide(sideLanded);
  });

  /**
   * Show a column, on a phone by its tab and with the side panel by its own: showing Attention or
   * the Conversation sets both, and the Journal, always beside the side panel, leaves its tab as it
   * was (section 8.1).
   */
  function show(shown: PeerId) {
    setTab(shown);
    if (shown !== "journal") setSide(shown);
  }

  /**
   * Whether Attention or the Conversation is in view: by the phone's tab or the side panel's, and
   * from 1800px always, but never in Settings, which hides every column.
   */
  const inView = (column: SideTab) =>
    !inSettings() && (onPhone() ? tab() === column : !sidePanel() || side() === column);
  const conversationShown = () => inView("conversation");
  const attentionShown = () => inView("attention");
  /**
   * Whether an answer, or a failed Run's Notice, came while the Agent tab was not shown: its dot
   * says so until it is, across 720px too (section 8.5). It is the screen's alone, unlike a Brief's
   * or a Review's unread, which is the server's: a switch of Context drops it, and so
   * does the Conversation cleared.
   */
  const [unseen, setUnseen] = createSignal(false);
  function markUnseen() {
    if (!conversationShown()) setUnseen(true);
  }
  createEffect(() => {
    if (conversationShown()) setUnseen(false);
  });
  // A Message not sent is its Context's to say, whichever is shown since: one come with the Agent
  // tab not shown is marked on it until it is, through a switch of Context and back (section 8.5).
  const toAgent = createMemo(() => {
    const id = currentId();
    return id === null ? null : agentDraftIn(id);
  });
  createEffect(() => toAgent()?.seenWhile(conversationShown));
  createEffect(() => {
    if (conversationShown()) toAgent()?.seen();
  });
  const notSentUnseen = () => (conversationShown() ? "" : (toAgent()?.notSentUnseen() ?? ""));
  // What was refused late in the Context shown: one come with Attention not shown is marked on its
  // tab until it is, across 720px and through a switch of Context and back (section 8.3).
  const late = createMemo(() => {
    const id = currentId();
    return id === null ? null : lateRefusalsIn(id);
  });
  // Before the time zone is read the column shown says nothing yet, and nothing in it is seen.
  const attentionRead = () => attentionShown() && timeZone() !== undefined;
  createEffect(() => late()?.seenWhile(attentionRead));
  createEffect(() => {
    if (attentionRead()) late()?.seen();
  });
  const refusalUnseen = () => !attentionShown() && (late()?.unseen() ?? false);
  // The same of what was refused late in the Journal, and of what an Entry's page kept there says
  // was not made since a switch (section 8.4): the Journal is out of view on a phone's other tabs
  // and in Settings alone.
  const journalShown = () => !inSettings() && (!onPhone() || tab() === "journal");
  const journalLate = createMemo(() => {
    const id = currentId();
    return id === null ? null : [journalLineIn(id).late, entryPageIn(id).late];
  });
  const journalRead = () => journalShown() && timeZone() !== undefined;
  createEffect(() => {
    for (const each of journalLate() ?? []) each.seenWhile(journalRead);
  });
  createEffect(() => {
    if (journalRead()) for (const each of journalLate() ?? []) each.seen();
  });
  const journalUnseen = () =>
    !journalShown() && (journalLate() ?? []).some((each) => each.unseen());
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
  let attentionHeading: HTMLHeadingElement | undefined;
  let journalHeading: HTMLHeadingElement | undefined;
  // Attention's way back to its list, every page over it closed.
  let attentionToList: (() => void) | undefined;
  // Attention's ways into its rows' Tab stop.
  let attentionRows: AttentionRowsWay | undefined;
  // The Journal's way to bring an Entry into view, once it is read, reading earlier Entries until
  // it is shown.
  let journalToEntry: ((id: string) => void) | undefined;
  // Attention's way to open a Task's or a Project's page, and the Journal's to search for a Person.
  let attentionToPage: ((record: Opened) => void) | undefined;
  let journalToPerson: ((person: { id: string; name: string }) => void) | undefined;
  // The Journal's way to its composer, aimed at a Project for its next Task if one is given.
  let journalToComposer: ((aim: Aim | null) => void) | undefined;

  /**
   * Open an Entry in the Journal, from a Task's page, as a search hit opens: on a phone the
   * Journal's tab shown; beside the side panel, which stays as it is. The page stays as it is
   * (section 8.3).
   */
  function toJournalEntry(id: string) {
    setTab("journal");
    journalToEntry?.(id);
  }

  /**
   * Open a Task's or a Project's page in Attention, from a Run's fold or a Task's title in the
   * Journal: Attention shown first, by the phone's tab or the side panel's. The Journal stays where
   * it was (section 8.4).
   */
  function toAttentionPage(record: Opened) {
    show("attention");
    attentionToPage?.(record);
  }

  /**
   * Show a column by the phone's tab. The tab already shown takes the person back to its list:
   * Attention's pages close, as its Back does (section 8.1).
   */
  function showTab(shown: PeerId) {
    if (shown === "attention" && tab() === "attention") attentionToList?.();
    show(shown);
  }

  /**
   * Show a column by the side panel's tab, which keeps the focus: the tabs at the head of the
   * column shown take the place of those at the other's. Attention's, pressed while it is shown,
   * takes the person back to its list, as the phone's does; the Agent's then does nothing.
   */
  function showSide(shown: SideTab) {
    if (shown === side()) {
      if (shown === "attention") attentionToList?.();
      return;
    }
    // The tab pressed is in the column it hides, and so is the caret in a composer there: Safari
    // focuses no button on a press, so the focus in that column, or on nothing, goes to the tab
    // now shown. A focus elsewhere, as in the Journal, stays.
    const at = document.activeElement;
    const hidden = document.getElementById(side());
    const leftBehind = at === null || at === document.body || Boolean(hidden?.contains(at));
    show(shown);
    if (leftBehind) sideTabOf(shown)?.focus({ preventScroll: true });
  }

  /**
   * Down from Attention's heading, or from the side panel's Attention tab, where `a` and the skip
   * link land, enters its rows at the stop; over a page open, the page's Back.
   */
  function downFromHeading(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" || event.defaultPrevented || !plainKey(event)) return;
    const onTab = event.target === sideTabOf("attention");
    if (event.target !== attentionHeading && !onTab) return;
    const back = onTab ? pageBack() : null;
    if (back) back.focus();
    else if (!attentionRows?.focusStop()) return;
    event.preventDefault();
  }

  /** The Back of a Task's or Project's page open over Attention, if one is. */
  const pageBack = () => document.querySelector<HTMLElement>("#attention .inspector-back");

  /**
   * What in Attention takes the focus as it is brought into view: a Task's or Project's page open
   * over it, by its Back, since the page covers the column, header and all; else its heading.
   */
  function focusAttention(options?: FocusOptions) {
    (pageBack() ?? attentionHeading)?.focus(options);
  }

  /**
   * What in the Conversation takes the focus from its tab, the phone's or the side panel's, gone as
   * the width changed: on a phone its tab; wider its composer, as `m` gives it, or what stands in
   * the composer's place, on a Call the Call's Mute (section 6), else the Notice saying why there is
   * none, as at the spend cap or with no network. Before the Conversation is read none of them is
   * there, and the side panel's Agent tab takes it.
   */
  const conversationLanding = (layout: "phone" | "side" | "columns") =>
    layout === "phone"
      ? document.querySelector<HTMLElement>('nav.tabs [aria-controls="conversation"]')
      : (document.getElementById(CONVERSATION_COMPOSER) ??
        document.querySelector<HTMLElement>("#conversation .call-controls button") ??
        document.querySelector<HTMLElement>('#conversation .peer-foot > [tabindex="-1"]') ??
        (layout === "side" ? sideTabOf("conversation") : null));

  /**
   * Go to the Journal's composer, aimed at a Project if one is given: its column shown first, by
   * the phone's tab, since a field in a hidden column takes no focus. An Entry's page over it may
   * ask before it gives way (section 8.4). Whether there is a composer to go to.
   */
  function toJournalComposer(aim: Aim | null): boolean {
    if (!document.getElementById(JOURNAL_COMPOSER)) return false;
    show("journal");
    journalToComposer?.(aim);
    return true;
  }

  /**
   * Give the Conversation's composer the caret: its column shown first, by the phone's tab or the
   * side panel's, as for the Journal's. Whether there was one to give it to.
   */
  function toConversationComposer(): boolean {
    const field = document.getElementById(CONVERSATION_COMPOSER);
    if (!field) return false;
    show("conversation");
    field.focus();
    return document.activeElement === field;
  }

  /**
   * Where the skip links and the keys lead (section 8.11). Attention is shown first, by the phone's
   * tab or the side panel's; with the side panel its tab takes the focus, read out with its count,
   * and elsewhere its heading does.
   */
  const keyTargets: KeyTargets = {
    toJournalComposer: () => toJournalComposer(null),
    toConversationComposer,
    toAttention() {
      if (!attentionHeading) return false;
      show("attention");
      if (sidePanel()) sideTabOf("attention")?.focus();
      else focusAttention();
      return true;
    },
  };

  // The focus is never left behind a tab: crossing 720px or 1800px, the column that holds it is
  // shown, by the phone's tab or the side panel's, and the focus put back where it was if the
  // column hid it as the width changed. A focus lost as it was hidden is still held.
  let focusedLast: Element | null = null;
  onMount(() => {
    const focusIn = (event: FocusEvent) => {
      focusedLast = event.target instanceof Element ? event.target : null;
    };
    const focusOut = (event: FocusEvent) => {
      const left = event.target;
      if (event.relatedTarget === null && left instanceof Element && left.checkVisibility()) {
        focusedLast = null;
      }
    };
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", focusOut);
    onCleanup(() => {
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", focusOut);
    });
  });
  createEffect(
    on(
      () => (onPhone() ? "phone" : sidePanel() ? "side" : "columns"),
      (layout) => {
        const active = document.activeElement;
        const held = active !== null && active !== document.body ? active : focusedLast;
        if (!held?.isConnected) return;
        const phoneTab = held.closest("nav.tabs [aria-controls]");
        const column =
          phoneTab?.getAttribute("aria-controls") ??
          held.closest("#attention, #journal, #conversation")?.id;
        if (column !== "attention" && column !== "journal" && column !== "conversation") return;
        show(column);
        if (!(held instanceof HTMLElement)) return;
        // A phone's tab, gone with the phone's layout, hands the focus on to what it showed:
        // Attention's to the side panel's Attention tab, or from 1800px as `focusAttention` has it,
        // the Agent's to what the Conversation offers, and the Journal's to its heading, not its
        // composer, which would open for words no one asked to write, or to the Back of an Entry's
        // page open over it, which leaves the heading out of reach.
        if (phoneTab && layout !== "phone") {
          if (column === "journal") {
            const entryBack = document.querySelector<HTMLElement>("#journal .entry-page-back");
            (entryBack ?? journalHeading)?.focus({ preventScroll: true });
          } else if (column === "conversation") {
            conversationLanding(layout)?.focus({ preventScroll: true });
          } else if (layout === "side") sideTabOf("attention")?.focus({ preventScroll: true });
          else focusAttention({ preventScroll: true });
          return;
        }
        // Attention's heading is drawn nothing beside the side panel, so its tab takes the focus
        // there, as `a` and the focus keeper give it.
        if (layout === "side" && held === attentionHeading) {
          sideTabOf("attention")?.focus({ preventScroll: true });
          return;
        }
        if (layout === "side" || !held.closest(".side-tabs")) {
          if (document.activeElement !== held) held.focus({ preventScroll: true });
          return;
        }
        // A side panel's tab, either, gone with the side panel, whether or not the browser has
        // taken the focus from it yet, hands the focus on in the column it headed: in Attention to
        // its heading, or the page open over it; in the Conversation, which has no heading to take
        // it, on a phone to its tab, and from 1800px to its composer.
        if (column === "attention") focusAttention({ preventScroll: true });
        else conversationLanding(layout)?.focus({ preventScroll: true });
      },
      { defer: true },
    ),
  );
  onMount(() => followScreenKeys(keyTargets, () => current() !== null && !inSettings()));

  /**
   * Show a record a change names, a Run's (section 8.5) or a line of Changes' (section 8.6): an
   * Entry brought into view in the Journal, a Task's or a Project's page opened in Attention, the
   * search narrowed to a Person, and a record deleted in the Trash. On a phone its column's tab
   * first, and with the side panel Attention shown for a page, the panel left as it is for the
   * Journal. From Changes, all but the Trash leave Settings, as Done does.
   */
  function showRecord(shown: RecordShown) {
    if (shown.in === "trash") return showInTrash(shown.id);
    // Before Settings is left, which would show the tab left behind it for an instant: that would
    // count an answer come meanwhile as seen.
    if (shown.in === "page") show("attention");
    else setTab("journal");
    leaveSettings();
    if (shown.in === "page") {
      attentionToPage?.(shown.of);
      // One opened over another page takes the focus too, which the link followed had, or leaving
      // Settings gave to the gear.
      return focusAttention();
    }
    if (shown.in === "person") return journalToPerson?.(shown);
    journalToEntry?.(shown.entry);
  }

  /**
   * Bring a Held Change into view in Attention, from the marker on its Entry: Attention shown
   * first, by the phone's tab or the side panel's.
   */
  function showHeldChange(anchor: string) {
    show("attention");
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
      // First, so Settings left never shows the tab left behind it, as the Agent's, for an instant:
      // that would count an answer come meanwhile as seen.
      setTab("journal");
      leaveSettings();
      openComposer(opening);
    }),
  );

  /** Show another Context, the tabs as they are. */
  function switchTo(id: string) {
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
  // What is kept of a Context goes with it once it is deleted: what Attention says of its changes,
  // and the pages they hold.
  createEffect(() => {
    const listed = contexts();
    if (listed) keepOnly(listed.map((each) => each.id));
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
  // What other Contexts keep, their columns not drawn, is held here, for as long as the screen is.
  reloadLoses(() => keptUndrawn(currentId(), contexts() ?? []));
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
      // Together, so neither Attention behind Settings nor the Conversation of the Context left shows
      // for an instant: that would count what was refused there meanwhile as seen.
      batch(() => {
        show("conversation");
        leaveSettings();
        switchTo(id);
      });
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
  // Computed, so the one left is gone before anything is drawn or done by the time zone it had, as
  // what was refused late in the Context come back to would be counted as seen.
  createComputed(
    on(currentId, () => {
      setSettings(null);
      setDueCount(0);
      setHeldCount(0);
      setUnread(null);
      setProblem(null);
      setUnseen(false);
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

  /**
   * The side panel's two tabs, from 720px to 1799px (section 8.1): two buttons, as the phone's
   * tabs are, drawn at the head of each of the two columns, so the one shown's are the ones in
   * view, and the Call's bar can take the line under them in the Conversation's head. Attention's
   * carries its count and its unread dot, the Agent's its unread dot and the Call's mark at its
   * icon's shoulders, each named in words.
   */
  const sideTabs = () => (
    <nav class="side-tabs" aria-label="Side panel" ref={placeTabs}>
      <button
        type="button"
        aria-controls="attention"
        aria-current={side() === "attention" ? "true" : undefined}
        aria-keyshortcuts="a"
        title="Attention (a)"
        onClick={() => showSide("attention")}
      >
        <span class="side-tab-icon">
          <Inbox size={18} aria-hidden="true" />
          <RefusalMark unseen={refusalUnseen()} />
        </span>
        <span class="tab-name" data-name="Attention">
          <AttentionName count={count()} unseen={refusalUnseen()} />
        </span>
        <AttentionCount count={count()} unseen={refusalUnseen()} />
      </button>
      <button
        type="button"
        aria-controls="conversation"
        aria-current={side() === "conversation" ? "true" : undefined}
        title="Agent (m)"
        onClick={() => showSide("conversation")}
      >
        <span class="side-tab-icon">
          <MessageCircle size={18} aria-hidden="true" />
          <AgentMarks unseen={unseen()} notSent={notSentUnseen()} />
        </span>
        <span class="tab-name" data-name="Agent">
          <AgentName unseen={unseen()} notSent={notSentUnseen()} />
        </span>
      </button>
      <span class="text-measure side-tabs-room" aria-hidden="true" />
      <span class="text-measure side-call-room" aria-hidden="true" />
    </nav>
  );

  let screen!: HTMLDivElement;
  // A phone's screen too short for the column shown and its open composer (section 8.2).
  const paged = scrollsAsPage(() => screen);

  return (
    <div
      ref={screen}
      class={`screen accent-${current()?.accent ?? "slate"}`}
      data-tab={tab()}
      data-side={side()}
      data-scrolls-as-page={paged() ? "" : undefined}
    >
      <header class="top-bar">
        <Show when={current() && !inSettings()}>
          <SkipLinks targets={keyTargets} conversationComposerShown={conversationComposerShown()} />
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
              onSwitch={switchTo}
              buttonRef={(button) => {
                switcherButton = button;
              }}
            />
          )}
        </Show>
        <span class="top-bar-fill" />
        {/* A Call goes on while Settings is shown: it says so, and leads back to it (section 8.6). */}
        <Show when={inSettings() && conversationCallGoing()}>
          <button
            type="button"
            class="quiet on-a-call"
            onClick={() => {
              // First, as for a Notification's tap.
              show("conversation");
              leaveSettings();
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
          // Run as the Context is shown and not as its column is drawn, which a new time zone does
          // afresh.
          void attentionLineIn(id).cameBack(contextTools(id));
          void journalLineIn(id).cameBack(contextTools(id));
          entryPageIn(id).cameBack();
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
                          onShowRecord={showRecord}
                        />
                      </Show>
                      <main class="peers" hidden={inSettings()}>
                        <Peer
                          id="attention"
                          title="Attention"
                          tabs={sideTabs()}
                          aside={<AttentionCount count={count()} />}
                          headingRef={(heading) => {
                            attentionHeading = heading;
                          }}
                          headingKey={sidePanel() ? undefined : "a"}
                          onKeyDown={downFromHeading}
                        >
                          <Show when={timeZone()} keyed>
                            {(zone) => (
                              <Attention
                                timeZone={zone}
                                onDueCount={setDueCount}
                                toJournalComposer={toJournalComposer}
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
                        <Peer
                          id="journal"
                          title="Journal"
                          headingRef={(heading) => {
                            journalHeading = heading;
                          }}
                        >
                          <Show when={timeZone()} keyed>
                            {(zone) => (
                              <Journal
                                timeZone={zone}
                                contextName={current()?.name}
                                onShowHeldChange={showHeldChange}
                                onOpenTask={(id) => toAttentionPage({ kind: "task", id })}
                                onShowRecord={showRecord}
                                giveToEntry={(toEntry) => {
                                  journalToEntry = toEntry;
                                }}
                                giveToPerson={(toPerson) => {
                                  journalToPerson = toPerson;
                                }}
                                giveToComposer={(toComposer) => {
                                  journalToComposer = toComposer;
                                }}
                              />
                            )}
                          </Show>
                        </Peer>
                        <Conversation
                          contextId={currentId() ?? ""}
                          contextName={current()?.name}
                          timeZone={timeZone()}
                          shown={conversationShown()}
                          saysNothing={inEntryPage()}
                          onShowRecord={showRecord}
                          onArrived={markUnseen}
                          onCleared={() => setUnseen(false)}
                          tabs={sideTabs()}
                        />
                      </main>
                      <nav
                        class="tabs"
                        aria-label="Tabs"
                        hidden={inSettings()}
                        ref={placePhoneTabs}
                      >
                        <TabButton tab="attention" shown={tab()} onShow={showTab}>
                          <Inbox size={20} aria-hidden="true" />
                          <span class="tab-name" data-name="Attention">
                            <AttentionName count={count()} unseen={refusalUnseen()} />
                          </span>
                          <span class="tab-badge">
                            <AttentionCount count={count()} unseen={refusalUnseen()} />
                          </span>
                          <RefusalMark unseen={refusalUnseen()} />
                        </TabButton>
                        <TabButton tab="journal" shown={tab()} onShow={showTab}>
                          <BookOpen size={20} aria-hidden="true" />
                          <span class="tab-name" data-name="Journal">
                            <RefusalName name="Journal" unseen={journalUnseen()} />
                          </span>
                          <RefusalMark unseen={journalUnseen()} />
                        </TabButton>
                        <TabButton tab="conversation" shown={tab()} onShow={showTab}>
                          <MessageCircle size={20} aria-hidden="true" />
                          <span class="tab-name" data-name="Agent">
                            <AgentName unseen={unseen()} notSent={notSentUnseen()} />
                          </span>
                          <AgentMarks unseen={unseen()} notSent={notSentUnseen()} />
                        </TabButton>
                        <span class="text-measure tabs-room" aria-hidden="true" />
                      </nav>
                    </CurrentMoveTargets.Provider>
                  </CurrentHeldChanges.Provider>
                </CurrentContextLive.Provider>
              </CurrentContextTools.Provider>
            </CurrentContextId.Provider>
          );
        }}
      </Show>
      {/* What the Conversation says, a Message not sent while another Context was shown, and what was
          refused late with Attention not shown, at the screen's level, so it is heard wherever the
          person is: on another tab, behind the side panel's, or in Settings (section 8.11); and, from
          an Entry's page, which leaves nothing else in reach, once they leave it. */}
      <Said words={conversationSaid()} held={inEntryPage()}>
        {/* Keyed, so a switch of Context takes what was read out with it, never said on coming back. */}
        <Show when={late()} keyed>
          {(refusals) => <LateRefusalsReadOut late={refusals} held={inEntryPage()} />}
        </Show>
        <Show when={toAgent()} keyed>
          {(kept) => <LateRefusalsReadOut late={kept.late} held={inEntryPage()} />}
        </Show>
        <For each={journalLate()}>
          {(refusals) => <LateRefusalsReadOut late={refusals} held={inEntryPage()} />}
        </For>
      </Said>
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
 * What of the Conversation the Agent tab says is unread, after its name, or nothing (section 8.5):
 * which of a Brief and a Review is, " Brief unread", else ", unread" where `unseen` says an answer
 * or a failed Run's Notice came while the tab was not shown.
 */
function agentUnread(unseen: boolean): string {
  const kinds = unreadBriefs().map((kind) => (kind === "brief" ? "Brief" : "Review"));
  if (kinds.length > 0) return ` ${kinds.join(" and ")} unread`;
  return unseen ? ", unread" : "";
}

/**
 * The Agent tab's marks (section 8.5), the phone's and the side panel's: the unread dot, for a
 * Message not sent too (`notSent`, what the name says of it), and while a Call goes on its phone at
 * the icon's other shoulder, so the two are never taken for each other. Drawn only: `AgentName`
 * says them.
 */
function AgentMarks(props: { unseen: boolean; notSent: string }) {
  return (
    <>
      <Show when={agentUnread(props.unseen) || props.notSent}>
        <span class="unread-mark" aria-hidden="true" />
      </Show>
      <Show when={conversationCallGoing()}>
        <span class="call-mark" aria-hidden="true">
          <PhoneIcon size={12} />
        </span>
      </Show>
    </>
  );
}

/**
 * The Agent tab's name, the phone's and the side panel's, with what its marks say after it, in one
 * piece: what is unread, the Message not sent, then the Call, as "Agent Brief unread, Message not
 * sent, on a Call" or "Agent, unread, on a Call". The browser puts a space before each piece hidden
 * for a screen reader, which would stand before a comma after the word drawn: so the word drawn is
 * hidden from it, and said again in the piece.
 */
function AgentName(props: { unseen: boolean; notSent: string }) {
  const said = () =>
    `${agentUnread(props.unseen)}${props.notSent}${conversationCallGoing() ? ", on a Call" : ""}`;
  return (
    <Show when={said()} fallback="Agent">
      <span aria-hidden="true">Agent</span>
      <span class="visually-hidden">{`Agent${said()}`}</span>
    </Show>
  );
}

/** What Attention's tab's name, and the Journal's, ends with while a late refusal is unseen (section 8.3). */
const CHANGE_REFUSED = ", change refused";

/**
 * The mark of Attention's tab, the phone's and the side panel's, and of the phone's Journal tab: the
 * unread dot, while a late refusal is unseen. Drawn only: the tab's name or its count says it.
 */
function RefusalMark(props: { unseen: boolean }) {
  return (
    <Show when={props.unseen}>
      <span class="unread-mark" aria-hidden="true" />
    </Show>
  );
}

/** A tab's name, with what its mark says after it, in one piece, as `AgentName` is. */
function RefusalName(props: { name: string; unseen: boolean }) {
  return (
    <Show when={props.unseen} fallback={props.name}>
      <span aria-hidden="true">{props.name}</span>
      <span class="visually-hidden">{`${props.name}${CHANGE_REFUSED}`}</span>
    </Show>
  );
}

/** The Attention tab's name: where a count follows it, that ends the name with what its mark says. */
function AttentionName(props: { count: number; unseen: boolean }) {
  return <RefusalName name="Attention" unseen={props.unseen && props.count === 0} />;
}

/**
 * The count of what is open for the person to act on, wherever Attention is named, and on its tab
 * what its mark says after it: a refusal is not counted.
 */
function AttentionCount(props: { count: number; unseen?: boolean }) {
  return (
    <Badge count={props.count} label={props.unseen ? `to act on${CHANGE_REFUSED}` : "to act on"} />
  );
}
