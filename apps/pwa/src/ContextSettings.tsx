import {
  FIRST_TIMES,
  type Message,
  namedZone,
  type Settings,
  type ToolResult,
  type Weekday,
  weekdays,
} from "@praxis/domain";
import {
  createComputed,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { ChangeButton, SettingRow, SettingsGroup, SwitchInput } from "./design/SettingRows.tsx";
import { deviceTimeZone } from "./device.ts";
import { focusIn, focusInView, handFocusAsItGoes } from "./hand-focus.ts";
import { latestRead } from "./latest-read.ts";
import { focusOnMarking, MarkedLine, marksSentOnLeaving } from "./leaving.tsx";
import { useLive } from "./live-context.ts";
import { SettingsLink } from "./SettingsLink.tsx";
import { type SectionChanges, SettingsSection, sectionChanges } from "./SettingsSection.tsx";
import { SettlingField } from "./SettlingField.tsx";
import { TimeZonePicker } from "./TimeZonePicker.tsx";
import { useCallTool } from "./tools.ts";

/**
 * A change to the current Context's settings, sent through the section's queue, then shown as the
 * settings it answered with: every tool that changes them answers as `set_time_zone` does. It holds
 * nothing: the control that sent it says so itself while it is out, and the rest send after it.
 * `send` is given the settings as the changes before it left them, held here since it may be sent
 * once the section has gone, which the screen's settings no longer reach. One that chooses a value
 * names its `field`, so a later choice there that goes through ends what the one before met. Says
 * whether it went through.
 */
function changeSettings(
  changes: SectionChanges,
  shown: () => Settings,
  onChanged: (settings: Settings) => void,
) {
  let held = shown();
  createComputed(() => {
    held = shown();
  });
  return async (
    at: string,
    send: (held: Settings) => Promise<ToolResult<{ record: Settings }>>,
    field?: string,
  ) => {
    const changed = await changes.change(at, () => send(held), {
      holds: false,
      ...(field === undefined ? {} : { field }),
    });
    if (changed === null) return false;
    held = changed.record;
    onChanged(changed.record);
    return true;
  };
}

/**
 * What a control last asked for while its answer is out, shown in place of what the settings hold:
 * the answer to one asked before it does not take it back. Asked twice, one value is asked anew.
 */
function lastAsked<T>() {
  const [asked, setAsked] = createSignal<{ value: T } | null>(null);
  return {
    value: () => asked()?.value ?? null,
    async whileOut<R>(value: T, send: () => Promise<R>): Promise<R> {
      const ask = { value };
      setAsked(ask);
      try {
        return await send();
      } finally {
        if (asked() === ask) setAsked(null);
      }
    },
  };
}

/**
 * General, in Settings: the current Context's time zone, picked from the list of zones (section
 * 8.6). Travel changes nothing by itself: when this Device is in another time zone, both are shown
 * here with one tap to switch, and nowhere else is it raised.
 */
export function GeneralSettings(props: {
  settings: Settings;
  onChanged: (settings: Settings) => void;
}) {
  const callTool = useCallTool();
  const changes = sectionChanges();
  const { problemAt } = changes;
  const change = changeSettings(changes, () => props.settings, props.onChanged);
  const device = deviceTimeZone();
  // Named as this browser names it, so one zone known by two names is not told apart.
  const differs = createMemo(() => namedZone(props.settings.time_zone) !== device);
  const zoneId = createUniqueId();
  let toDeviceZone: HTMLButtonElement | undefined;
  // The row to switch goes once the two zones are the same: the focus its button held goes to the
  // Context's zone (section 8.4).
  handFocusAsItGoes(
    () => !differs(),
    () => toDeviceZone,
    () => document.getElementById(zoneId),
  );

  // Through the field or the button, the zone last asked for is the one that stands.
  const asked = lastAsked<string>();
  const setZone = (zone: string) =>
    asked.whileOut(zone, () =>
      change("time-zone", () => callTool("set_time_zone", { time_zone: zone }), "time zone"),
    );

  return (
    <SettingsSection
      note={
        <>Today, due dates and every time shown in {props.settings.name} are in its time zone.</>
      }
    >
      <SettingsGroup heading="Time zone" problem={problemAt("time-zone")}>
        <SettingRow
          title="This Context"
          id={zoneId}
          labels
          control={(ids) => (
            <TimeZonePicker
              id={ids.id}
              describedBy={ids.describedBy}
              value={props.settings.time_zone}
              asked={asked.value()}
              onPick={setZone}
            />
          )}
        />
        <Show when={differs()}>
          <SettingRow
            title="This Device"
            description="Where this Device is now"
            control={() => (
              <>
                <span data-testid="device-time-zone">{device}</span>
                <ChangeButton ref={toDeviceZone} onPress={() => setZone(device)}>
                  Use {device}
                </ChangeButton>
              </>
            )}
          />
        </Show>
      </SettingsGroup>
    </SettingsSection>
  );
}

/**
 * Brief and Review, in Settings: when each comes, in the Context's time zone, or off, and the one
 * Notification switch for both (sections 5.4, 8.6 and 8.7).
 */
export function BriefAndReview(props: {
  settings: Settings;
  onChanged: (settings: Settings) => void;
}) {
  const callTool = useCallTool();
  const changes = sectionChanges();
  const { problemAt } = changes;
  const change = changeSettings(changes, () => props.settings, props.onChanged);

  // The time each comes at, kept while it is off so switching it on brings it back.
  const [briefTime, setBriefTime] = createSignal(
    props.settings.brief_time ?? FIRST_TIMES.brief_time,
  );
  const [reviewTime, setReviewTime] = createSignal(
    props.settings.review_time ?? FIRST_TIMES.review_time,
  );
  const briefOn = () => props.settings.brief_time !== null;
  const reviewOn = () => props.settings.review_time !== null;

  const turnBrief = (on: boolean) =>
    change("brief", () => callTool("set_brief_time", { time: on ? briefTime() : null }));
  const turnReview = (on: boolean) =>
    change("review", () => callTool("set_review_time", { time: on ? reviewTime() : null }));
  // A time picked as its switch is turned off leaves it off: it is the one kept for it.
  const setBriefAt = (time: string) =>
    change(
      "brief",
      ({ brief_time }) => callTool("set_brief_time", { time: brief_time === null ? null : time }),
      "brief time",
    );
  const setReviewAt = (time: string) =>
    change(
      "review",
      ({ review_time }) =>
        callTool("set_review_time", { time: review_time === null ? null : time }),
      "review time",
    );
  const askedDay = lastAsked<Weekday>();
  /** The Review's day, with its time as the changes before it leave it, a time just sent among them. */
  const setReviewDay = (day: Weekday) =>
    askedDay.whileOut(day, () =>
      change(
        "review",
        ({ review_time }) => callTool("set_review_time", { day, time: review_time }),
        "review day",
      ),
    );

  // What is off cannot be changed: a Time or a Day that goes off under the focus, as Tab reached it
  // with its switch's change still out, hands it to that switch (section 8.4).
  const briefId = createUniqueId();
  const briefTimeId = createUniqueId();
  const reviewId = createUniqueId();
  const reviewDayId = createUniqueId();
  const reviewTimeId = createUniqueId();
  const focusedOf = (...ids: string[]) =>
    ids.map((id) => document.getElementById(id)).find((field) => focusIn(field));
  handFocusAsItGoes(
    () => !briefOn(),
    () => focusedOf(briefTimeId),
    () => document.getElementById(briefId),
  );
  handFocusAsItGoes(
    () => !reviewOn(),
    () => focusedOf(reviewDayId, reviewTimeId),
    () => document.getElementById(reviewId),
  );

  return (
    <SettingsSection
      note={
        <>
          The Agent looks over {props.settings.name} on its own and leaves what it finds in the
          Conversation. Times are in {props.settings.time_zone}, this Context's time zone.
        </>
      }
    >
      <SettingsGroup heading="Brief, each day" problem={problemAt("brief")}>
        <SettingRow
          title="Daily Brief"
          id={briefId}
          description="What is due and what came up, each morning"
          labels
          control={(ids) => (
            <SwitchInput
              id={ids.id}
              aria-describedby={ids.describedBy}
              checked={briefOn()}
              onTurn={turnBrief}
            />
          )}
        />
        <SettingRow
          title="Time"
          id={briefTimeId}
          labels
          control={(ids) => (
            <SettlingField
              id={ids.id}
              type="time"
              value={props.settings.brief_time ?? briefTime()}
              disabled={!briefOn()}
              onSettle={async (time) => {
                if (time === "") return;
                setBriefTime(time);
                await setBriefAt(time);
              }}
            />
          )}
        />
      </SettingsGroup>
      <SettingsGroup heading="Review, each week" problem={problemAt("review")}>
        <SettingRow
          title="Weekly Review"
          id={reviewId}
          description="What went quiet, and what to look at next week"
          labels
          control={(ids) => (
            <SwitchInput
              id={ids.id}
              aria-describedby={ids.describedBy}
              checked={reviewOn()}
              onTurn={turnReview}
            />
          )}
        />
        <SettingRow
          title="Day"
          id={reviewDayId}
          labels
          control={(ids) => (
            <select
              id={ids.id}
              value={askedDay.value() ?? props.settings.review_day}
              disabled={!reviewOn()}
              onChange={(event) => void setReviewDay(event.currentTarget.value as Weekday)}
            >
              <For each={weekdays}>
                {(day) => <option value={day}>{weekdayName(day, "long")}</option>}
              </For>
            </select>
          )}
        />
        <SettingRow
          title="Time"
          id={reviewTimeId}
          labels
          control={(ids) => (
            <SettlingField
              id={ids.id}
              type="time"
              value={props.settings.review_time ?? reviewTime()}
              disabled={!reviewOn()}
              onSettle={async (time) => {
                if (time === "") return;
                setReviewTime(time);
                await setReviewAt(time);
              }}
            />
          )}
        />
      </SettingsGroup>
      {/* One switch for both, beside their times (ADR 0013). A Device is sent one only while
        Notifications are switched on there too, in Devices. */}
      <SettingsGroup heading="Notifications" problem={problemAt("notifications")}>
        <SettingRow
          title="Tell my Devices when the Brief or the Review is ready"
          description={
            <>
              Each Device whose Notifications are on,{" "}
              <SettingsLink section="devices">in Devices</SettingsLink>
            </>
          }
          labels
          control={(ids) => (
            <SwitchInput
              id={ids.id}
              aria-describedby={ids.describedBy}
              checked={props.settings.notifications}
              onTurn={(on) => change("notifications", () => callTool("set_notifications", { on }))}
            />
          )}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/** What the Conversation marked to be cleared says until the section is left (ADR 0028). */
const CLEARED_ON_LEAVING = "Cleared when you leave Conversation and search.";

/**
 * What a screen that has read no Message clears up to, so the Device's clock plays no part: before
 * any Message, as one that cannot be opened, which shows none, is cleared (section 5.8).
 */
const NONE_READ = new Date(0).toISOString();

/**
 * Conversation and search, in Settings: the rare, heavy actions on the current Context, clearing
 * its Conversation and rebuilding its search index (section 8.6). Clearing cannot be put back, so
 * Clear only marks it, and the Conversation is cleared as the section is left (ADR 0028), unless a
 * Message came after the newest the screen had read as the section opened: then nothing is, and
 * the screen's notice says so.
 */
export function ConversationAndSearch(props: {
  contextName: string;
  /** Says what the screen must say once the section is no longer shown to say it. */
  onProblem: (message: string) => void;
}) {
  const callTool = useCallTool();
  const { change, problemAt } = sectionChanges();
  const newest = newestMessage();
  // Marked by the time of the newest Message read as the section opened: one at most.
  const clearing = marksSentOnLeaving<string>({
    sends: (marked) =>
      [...marked].map((upTo) => () => callTool("clear_conversation", { up_to: upTo })),
    inWords: (marked) => (marked.size === 0 ? null : "the Conversation to clear"),
    unsent: { nothing: "Praxis could not be reached: the Conversation was not cleared." },
    onProblem: (message) => props.onProblem(message),
  });
  const everyMessage = createUniqueId();
  let clearButton: HTMLButtonElement | undefined;
  // Marked, the focus goes to its Keep it, which gives it back to Clear.
  const keepRef = focusOnMarking(() => clearing.any());

  // What the last rebuild of the meaning index said, until the screen is left.
  const [rebuilding, setRebuilding] = createSignal<string | null>(null);

  async function rebuild() {
    const rebuilt = await change("search", () => callTool("rebuild_search_index", {}), {
      holds: false,
    });
    if (rebuilt === null) return;
    const count = rebuilt.entries_to_embed;
    setRebuilding(
      `Rebuilding from ${count} ${count === 1 ? "Entry" : "Entries"}. Search finds by words alone until it is done.`,
    );
  }

  return (
    <SettingsSection
      note={
        <>
          The Conversation with the Agent in {props.contextName}, and the index its search finds by
          meaning with.
        </>
      }
    >
      {/* The Conversation's text is kept until the person clears it, all at once (section 5.8). */}
      <SettingsGroup heading="Conversation">
        <SettingRow
          title={<span id={everyMessage}>Every Message</span>}
          description="Clearing drops every Message, and what the Agent quoted of records since removed for good with them, unless one has come since you opened this section: then nothing is cleared, so you see it first. The Journal, its changes and the Run records stay as they are. It cannot be undone."
          control={() => (
            <Show
              when={!clearing.any()}
              fallback={
                <MarkedLine
                  says={CLEARED_ON_LEAVING}
                  of={everyMessage}
                  onKeep={() => {
                    clearing.clear();
                    if (clearButton) focusInView(clearButton);
                  }}
                  keepRef={keepRef}
                />
              }
            >
              <button
                ref={clearButton}
                type="button"
                class="quiet"
                // Nothing to clear until a Message is read: none yet, or none read.
                disabled={newest.at() === null}
                onClick={() => {
                  const upTo = newest.at();
                  if (upTo !== null) clearing.mark(upTo, true);
                }}
              >
                Clear the Conversation
              </button>
            </Show>
          )}
        />
      </SettingsGroup>
      {/* The meaning index is derived and kept outside the Context, so it can always be thrown
        away and made again from the Journal (section 9.4). */}
      <SettingsGroup
        heading="Search by meaning"
        problem={problemAt("search")}
        below={
          <p class="settings-said" role="status">
            {rebuilding() ?? ""}
          </p>
        }
      >
        <SettingRow
          title="The index"
          description="Derived from the Journal, so it can always be made again from it"
          control={() => (
            <ChangeButton class="quiet" onPress={rebuild}>
              Rebuild from the Journal
            </ChangeButton>
          )}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

/**
 * The time of the newest Message the screen has read in the Conversation, as `clear_conversation`
 * takes it, so the Device's clock plays no part: a Message from the person when it was sent, a
 * Brief or a Review when it was taken. Settings takes the main screen's place, so what the person
 * was shown is what was there as the section opened: it is read then, never followed down the live
 * channel, and a Message that comes while the section is open makes a Clear refused, so the person
 * sees it first. Read again on rejoining only while none was read. Null with none read, or once the
 * Conversation is cleared. A Conversation that cannot be opened, or that has no model to open it
 * with, shows none, and is cleared all the same, which is how one is mended (section 11): up to
 * before any Message (`NONE_READ`).
 */
function newestMessage() {
  const callTool = useCallTool();
  const live = useLive();
  const [at, setAt] = createSignal<string | null>(null);
  const newestPage = latestRead(async (current) => {
    try {
      const page = await callTool("list_messages", {});
      if (!current() || !page.ok) return;
      // One that cannot be opened, or that has no model to open it with, shows none, and is cleared
      // whole (sections 5.8 and 11).
      if (page.value.agent !== "available") return setAt(NONE_READ);
      const times = page.value.items.flatMap((message: Message) =>
        message.from === "person" ? [message.at] : message.clock ? [message.clock.taken] : [],
      );
      setAt(times.sort().at(-1) ?? null);
    } catch {
      // Unread, there is nothing to clear up to.
    }
  });
  onMount(async () => {
    await live.ready;
    await newestPage.read();
  });
  onCleanup(
    live.listen({
      cleared: () => setAt(null),
      rejoined: () => {
        if (at() === null) void newestPage.read();
      },
    }),
  );
  return { at };
}

/** A day of the week as the Device's language names it, in full or shortened. */
export function weekdayName(day: Weekday, width: "long" | "short"): string {
  // 2026-11-16 was a Monday, and the days run from Monday.
  const monday = Date.UTC(2026, 10, 16);
  return new Intl.DateTimeFormat(undefined, { weekday: width, timeZone: "UTC" }).format(
    monday + weekdays.indexOf(day) * 24 * 60 * 60 * 1000,
  );
}

/** The Context's time zone by the place it is named for, as the phone's list of sections shows it. */
export function generalListed(settings: Settings): string {
  const zone = settings.time_zone;
  return (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");
}

/**
 * When the Brief and the Review come, as in "7:00 AM · Sun", or that neither does, as the phone's
 * list of sections shows it.
 */
export function briefAndReviewListed(settings: Settings): string {
  const brief = settings.brief_time === null ? [] : [timeOfDay(settings.brief_time)];
  const review = settings.review_time === null ? [] : [weekdayName(settings.review_day, "short")];
  return [...brief, ...review].join(" · ") || "Off";
}

/** A time of day, "HH:MM", as the Device's language writes it. */
function timeOfDay(time: string): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(Date.UTC(1970, 0, 1, hours, minutes));
}
