import type { ContextListing, Settings as ContextSettings } from "@praxis/domain";
import type { LucideIcon } from "lucide-solid";
import Archive from "lucide-solid/icons/archive";
import ChevronRight from "lucide-solid/icons/chevron-right";
import Gauge from "lucide-solid/icons/gauge";
import Globe from "lucide-solid/icons/globe";
import Layers from "lucide-solid/icons/layers";
import MessageCircle from "lucide-solid/icons/message-circle";
import Pin from "lucide-solid/icons/pin";
import Plug from "lucide-solid/icons/plug";
import ChangesIcon from "lucide-solid/icons/rotate-ccw-clock";
import Smartphone from "lucide-solid/icons/smartphone";
import Sunrise from "lucide-solid/icons/sunrise";
import TrashIcon from "lucide-solid/icons/trash";
import { createEffect, createUniqueId, For, type JSX, on, onCleanup, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { BackupsAndExport, backupsListed } from "./Backups.tsx";
import { Changes, changesLeft } from "./Changes.tsx";
import { Connections, connectionsListed } from "./Connections.tsx";
import {
  BriefAndReview,
  briefAndReviewListed,
  ConversationAndSearch,
  GeneralSettings,
  generalListed,
} from "./ContextSettings.tsx";
import { Contexts, contextsListed } from "./Contexts.tsx";
import { Devices, devicesListed } from "./Devices.tsx";
import { Problem } from "./design/SettingRows.tsx";
import { type Current, latestRead } from "./latest-read.ts";
import { onPhone } from "./media.ts";
import {
  followed,
  openSettings,
  SECTIONS,
  type Section,
  sectionAddress,
  settingsVisit,
} from "./place.ts";
import { SettingsSection, ShownSection, sectionHeadingId } from "./SettingsSection.tsx";
import { SpendSettings, spendListed } from "./Spend.tsx";
import { Standing, standingListed } from "./Standing.tsx";
import { Trash, trashListed } from "./Trash.tsx";
import { type CallTool, useCallTool } from "./tools.ts";
import type { RecordShown } from "./where-now.ts";

type SettingsProps = {
  section: Section | null;
  contextName: string;
  settings: ContextSettings | null;
  /**
   * What went wrong with the read of the settings, none read and the network there, for the section
   * shown to say in their place (`saysUnread`).
   */
  settingsProblem: string | null;
  onSettingsChanged: (settings: ContextSettings) => void;
  /**
   * The zone the Standing Entries are shown in with the settings' read failed, the Offline Copy's or
   * the Device's: null until it has.
   */
  unreadZone: string | null;
  contexts: ContextListing[];
  onContextChanged: (changed: ContextListing) => void;
  onContextMade: (made: ContextListing) => void;
  onContextDeleted: (id: string) => void;
  /**
   * Says a problem on the screen, for a section that has left it, as what the Trash, Contexts,
   * Connections and Conversation and search marked does when it cannot be sent (ADR 0028).
   */
  onProblem: (message: string) => void;
  /** Shows a record that a line of Changes names, where it is now. */
  onShowRecord: (shown: RecordShown) => void;
};

/** What a section is shown from: Settings' own props, and what needs the network saying so. */
type ShownFrom = {
  props: SettingsProps;
  needsNetwork: () => JSX.Element;
  /** Where Changes was left for the Trash, for as long as Settings is shown. */
  changesLeft: ReturnType<typeof changesLeft>;
};

/** Each section of Settings, as the screen lists it and shows it. */
type SectionShown = {
  name: string;
  icon: LucideIcon;
  /** The current Context's section, or the Deployment's. */
  ofContext: boolean;
  /**
   * What it holds now, as the phone's list of sections shows it, where the screen knows it: a
   * count only above zero (`listedCount`), or a state such as "Off". Each section's own module
   * gives it.
   */
  value?: (props: SettingsProps) => string | null;
  /**
   * What it holds now, where only a read of its own tells: as `value` does, or null unread. Read in
   * the list's `latestRead()`, whose `current` it is given.
   */
  read?: (current: Current, callTool: CallTool) => Promise<string | null>;
  /** The section itself. */
  panel: (from: ShownFrom) => JSX.Element;
};

/**
 * A section that needs the Context's settings, while they are unread: it says what went wrong with
 * their read, or with Praxis out of reach, whatever the Device says of its network, that it needs
 * the network.
 */
function Unread(props: { from: ShownFrom }) {
  const problem = () => props.from.props.settingsProblem;
  return (
    <SettingsSection note={problem() === null ? props.from.needsNetwork() : undefined}>
      <Problem message={problem()} />
    </SettingsSection>
  );
}

/** A section that needs the Context's settings, shown once they are read. */
function withSettings(from: ShownFrom, panel: (settings: () => ContextSettings) => JSX.Element) {
  return (
    <Show when={from.props.settings} fallback={<Unread from={from} />}>
      {(read) => panel(read)}
    </Show>
  );
}

/** The main screen's title, as `index.html` gives it, and Settings'. */
const MAIN_PAGE_TITLE = "Praxis";
const SETTINGS_PAGE_TITLE = `Settings – ${MAIN_PAGE_TITLE}`;

/** Each section, in the order Settings lists them. */
const SHOWN: Record<Section, SectionShown> = {
  general: {
    name: "General",
    icon: Globe,
    ofContext: true,
    value: (props) => props.settings && generalListed(props.settings),
    panel: (from) =>
      withSettings(from, (settings) => (
        <GeneralSettings settings={settings()} onChanged={from.props.onSettingsChanged} />
      )),
  },
  "brief-and-review": {
    name: "Brief and Review",
    icon: Sunrise,
    ofContext: true,
    value: (props) => props.settings && briefAndReviewListed(props.settings),
    panel: (from) =>
      withSettings(from, (settings) => (
        <BriefAndReview settings={settings()} onChanged={from.props.onSettingsChanged} />
      )),
  },
  standing: {
    name: "Standing Entries",
    icon: Pin,
    ofContext: true,
    read: standingListed,
    panel: (from) => (
      <Show
        when={from.props.settings}
        fallback={
          // With Praxis out of reach the Standing Entries are the Offline Copy's.
          <Show
            when={from.props.settingsProblem === null && from.props.unreadZone}
            fallback={<Unread from={from} />}
          >
            {(zone) => <Standing timeZone={zone()} note={from.needsNetwork()} />}
          </Show>
        }
      >
        {(read) => <Standing timeZone={read().time_zone} />}
      </Show>
    ),
  },
  changes: {
    name: "Changes",
    icon: ChangesIcon,
    ofContext: true,
    panel: (from) =>
      withSettings(from, (settings) => (
        // Drawn afresh for each visit, as the browser's history can lead from one straight to
        // another, each with its own place to be gone back to.
        <Show when={settingsVisit() ?? "none"} keyed>
          <Changes
            timeZone={settings().time_zone}
            left={from.changesLeft}
            onShowRecord={from.props.onShowRecord}
          />
        </Show>
      )),
  },
  trash: {
    name: "Trash",
    icon: TrashIcon,
    ofContext: true,
    read: trashListed,
    panel: (from) =>
      withSettings(from, (settings) => (
        <Trash timeZone={settings().time_zone} onProblem={from.props.onProblem} />
      )),
  },
  "conversation-and-search": {
    name: "Conversation and search",
    icon: MessageCircle,
    ofContext: true,
    panel: (from) =>
      withSettings(from, () => (
        <ConversationAndSearch
          contextName={from.props.contextName}
          onProblem={from.props.onProblem}
        />
      )),
  },
  contexts: {
    name: "Contexts",
    icon: Layers,
    ofContext: false,
    value: (props) => contextsListed(props.contexts),
    panel: ({ props }) => (
      <Contexts
        contexts={props.contexts}
        onChanged={props.onContextChanged}
        onMade={props.onContextMade}
        onDeleted={props.onContextDeleted}
        onProblem={props.onProblem}
      />
    ),
  },
  connections: {
    name: "Connections",
    icon: Plug,
    ofContext: false,
    read: connectionsListed,
    panel: ({ props }) => <Connections contexts={props.contexts} onProblem={props.onProblem} />,
  },
  devices: {
    name: "Devices",
    icon: Smartphone,
    ofContext: false,
    read: devicesListed,
    panel: () => <Devices />,
  },
  spend: {
    name: "Spend",
    icon: Gauge,
    ofContext: false,
    value: spendListed,
    panel: () => <SpendSettings />,
  },
  backups: {
    name: "Backups and Export",
    icon: Archive,
    ofContext: false,
    read: backupsListed,
    panel: () => <BackupsAndExport />,
  },
};

/** The section Settings shows at an address: a desktop at /settings shows General, a phone none. */
const sectionShown = (section: Section | null): Section | null =>
  section ?? (onPhone() ? null : "general");

/**
 * Whether what Settings shows at an address says itself that the Context's settings could not be
 * read: each of the Context's sections does, and neither the Deployment's nor a phone's list of
 * sections, which leave it to the top of the screen.
 */
export function saysUnread(section: Section | null): boolean {
  const shown = sectionShown(section);
  return shown !== null && SHOWN[shown].ofContext;
}

/** "Settings", the heading of its list of sections. */
const SETTINGS_TITLE = "settings-title";

/**
 * Put the focus on the heading of what Settings shows as it is opened from the gear (section 8.6):
 * General's wider than a phone, the list of sections' on a phone, so the next Tab starts there.
 */
export function focusOpenedSettings() {
  document.getElementById(onPhone() ? SETTINGS_TITLE : sectionHeadingId("general"))?.focus();
}

/**
 * Settings, a screen of its own (section 8.6): its sections in two groups, the current Context's
 * and the Deployment's, listed beside the one shown on a desktop, where it opens on General, and
 * as a list of their own on a phone, each opening from it with what it holds now. Each section is
 * one of the screen's panels; with the Context's settings not read, those that need them say what
 * went wrong, or with no network that they need it, and the Standing Entries are then the Offline
 * Copy's.
 */
export function SettingsScreen(props: SettingsProps) {
  const shown = () => sectionShown(props.section);
  // What only a read of its own tells, read each time the phone's list of sections shows.
  const listed = readListed(useCallTool());
  createEffect(() => {
    if (onPhone() && shown() === null) void listed.read();
  });

  // The page's title names the place, the section shown and Settings, never a record or a
  // Context, and is the main screen's again once Settings is left (section 8.11).
  createEffect(() => {
    const section = shown();
    document.title =
      section === null ? SETTINGS_PAGE_TITLE : `${SHOWN[section].name} – ${SETTINGS_PAGE_TITLE}`;
  });
  onCleanup(() => {
    document.title = MAIN_PAGE_TITLE;
  });

  // Opening a section puts the focus on its heading; on a phone, going back to the list puts it on
  // the row of the section left (section 8.6). Settings opened afresh leaves the focus alone here:
  // from the gear, `focusOpenedSettings` takes it, and an address opened or reloaded keeps the page's.
  const links: Partial<Record<Section, HTMLAnchorElement>> = {};
  let heading: HTMLHeadingElement | undefined;
  createEffect(
    on(
      shown,
      (now, was) => {
        if (now !== null) heading?.focus();
        else if (was) links[was]?.focus();
      },
      { defer: true },
    ),
  );

  function SectionLink(link: { section: Section }) {
    const { name, icon: SectionIcon, value: known } = SHOWN[link.section];
    const valueId = createUniqueId();
    const value = () => {
      if (!onPhone()) return null;
      return known ? known(props) : (listed.values[link.section] ?? null);
    };
    return (
      <li>
        <a
          ref={(element) => {
            links[link.section] = element;
          }}
          href={sectionAddress(link.section)}
          class="settings-section-link"
          aria-current={shown() === link.section ? "page" : undefined}
          aria-describedby={value() ? valueId : undefined}
          onClick={(event) => followed(event, () => openSettings(link.section))}
        >
          <SectionIcon size={18} class="settings-section-icon" aria-hidden="true" />
          <span class="settings-section-name">{name}</span>
          {/* Read out after the section's name, which stays its name. */}
          <Show when={value()}>
            <span id={valueId} class="settings-section-value" aria-hidden="true">
              {value()}
            </span>
          </Show>
          <Show when={onPhone()}>
            <ChevronRight size={18} class="settings-section-icon" aria-hidden="true" />
          </Show>
        </a>
      </li>
    );
  }

  const from: ShownFrom = {
    props,
    needsNetwork: () => (
      <Show when={props.unreadZone}>This Context's settings and its Trash need the network.</Show>
    ),
    changesLeft: changesLeft(),
  };

  return (
    <div class="settings-screen">
      <Show when={!onPhone() || shown() === null}>
        <nav class="settings-sections" aria-label="Settings sections">
          {/* On the column title's line, as a peer's title is (DESIGN.md Layout). */}
          <div class="settings-sections-head">
            <h2 id={SETTINGS_TITLE} class="settings-title" tabIndex={-1}>
              Settings
            </h2>
          </div>
          <h3 class="settings-sections-heading">
            <span class="settings-accent-dot" aria-hidden="true" />
            {props.contextName}, this Context
          </h3>
          <ul>
            <For each={SECTIONS.filter((each) => SHOWN[each].ofContext)}>
              {(each) => <SectionLink section={each} />}
            </For>
          </ul>
          <h3 class="settings-sections-heading">Everything in Praxis</h3>
          <ul>
            <For each={SECTIONS.filter((each) => !SHOWN[each].ofContext)}>
              {(each) => <SectionLink section={each} />}
            </For>
          </ul>
        </nav>
      </Show>
      <Show when={shown()} keyed>
        {(section) => (
          <div class="settings-shown">
            <ShownSection.Provider
              value={{
                section,
                name: SHOWN[section].name,
                heading: (drawn) => {
                  // A section drawn again once its settings are read replaces the heading that
                  // held the focus: the new one takes it, so it is not left to the page.
                  const held = heading?.isConnected && document.activeElement === heading;
                  heading = drawn;
                  if (held) queueMicrotask(() => drawn.focus());
                },
              }}
            >
              {SHOWN[section].panel(from)}
            </ShownSection.Provider>
          </div>
        )}
      </Show>
    </div>
  );
}

/**
 * Read what the phone's list of sections shows of the sections a read of their own tells, each by
 * its section's read. A value whose read fails is shown as last read, or not at all; the last
 * read's answers win (CODING_STANDARDS.md, Reads and changes).
 */
function readListed(callTool: CallTool) {
  const [values, setValues] = createStore<Partial<Record<Section, string>>>({});
  const { read } = latestRead((current) =>
    Promise.all(
      SECTIONS.map(async (section) => {
        try {
          const value = await SHOWN[section].read?.(current, callTool);
          if (current() && value !== null && value !== undefined) setValues(section, value);
        } catch {
          // Not reached: what was read before stays, if anything was.
        }
      }),
    ),
  );
  return { values, read };
}
