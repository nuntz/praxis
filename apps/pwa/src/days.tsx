import { addDays, type Day, dayIn, utcMidnight } from "@praxis/domain";
import { createMemo, createSignal, Show } from "solid-js";
import { shortDay } from "./short-day.ts";

/** How a day's weekday is written: in full in a caption, shortened beside a time. */
type Weekday = "long" | "short";

/** Whether a day is of today's year, or of another, which is then written with it. */
type Year = "thisYear" | "anotherYear";

/**
 * Days as the Device's locale writes them, in each year's form: the month and day, with the
 * weekday when one is given, and the year for another year than today's. A Day is a date, read at
 * its midnight in UTC, so it has no zone of its own.
 */
function dayFormats(weekday?: Weekday): Record<Year, Intl.DateTimeFormat> {
  const format = (year: Year) =>
    new Intl.DateTimeFormat(undefined, {
      ...(weekday === undefined ? {} : { weekday }),
      month: "short",
      day: "numeric",
      ...(year === "anotherYear" ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });
  return { thisYear: format("thisYear"), anotherYear: format("anotherYear") };
}

/**
 * A day older than yesterday, its weekday and its date, by how its weekday is written and whether
 * the day is of another year than today's.
 */
const dated: Record<Weekday, Record<Year, Intl.DateTimeFormat>> = {
  long: dayFormats("long"),
  short: dayFormats("short"),
};

/**
 * The time now by this Device's clock, moved on every minute, so that today, wherever the screen
 * reckons it, moves on at midnight with nothing else changing.
 */
const [now, setNow] = createSignal(Date.now());
setInterval(() => setNow(Date.now()), 60 * 1000);

/** Today in a time zone, the Context's, moving on at its midnight: one today for the screen. */
export function todayIn(zone: string): Day {
  return dayIn(now(), zone);
}

/** The year a day falls in. */
const yearOf = (day: Day) => new Date(utcMidnight(day)).getUTCFullYear();

/**
 * "Today", "Yesterday", or the weekday and the date, with a year only for another year than
 * today's, against today. A day has no zone of its own.
 */
function dayLabel(day: Day, today: Day, weekday: Weekday = "long"): string {
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  const format = dated[weekday][yearOf(day) === yearOf(today) ? "thisYear" : "anotherYear"];
  return format.format(utcMidnight(day));
}

/**
 * A day's caption, over the list of what was made on it, in a time zone, the Context's: "Today",
 * "Yesterday", or its weekday and date, moving on at midnight there. It is a heading of its own,
 * out of the list, so the list counts its items alone, and names the list by its `id`.
 */
export function DayCaption(props: { day: Day; timeZone: string; id: string }) {
  return (
    <div class="day">
      <h3 class="day-label" id={props.id}>
        {dayLabel(props.day, todayIn(props.timeZone))}
      </h3>
    </div>
  );
}

/** A range of days, its ends' months and days, by whether either day is of another year. */
const ranged = dayFormats();

/**
 * A range of days, both ends included, as the Device's locale writes it: "Nov 3 – 9", or one day
 * alone when both ends are the same, with a year only when either is of another year than today's.
 */
export function daysSaid(from: Day, to: Day, today: Day): string {
  const year = yearOf(today);
  const format = ranged[yearOf(from) === year && yearOf(to) === year ? "thisYear" : "anotherYear"];
  return format.formatRange(utcMidnight(from), utcMidnight(to));
}

/**
 * When something was made, where no day's caption is over it, as in what a search finds: its day
 * as the Journal's captions reckon it in a zone, the Context's, with the weekday shortened, then
 * the time of day there, "Today · 4:41 PM" or "Wed, Nov 18 · 7:55 PM". It moves on at midnight
 * there, as today does.
 */
export function dayAndTimeIn(zone: string): (at: string) => string {
  const timeOfDay = new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: zone });
  return (at) => {
    const instant = new Date(at).getTime();
    const day = dayLabel(dayIn(instant, zone), todayIn(zone), "short");
    return `${day} · ${timeOfDay.format(instant)}`;
  };
}

/**
 * When an Entry was made, as its page's header says it: its day in a zone, the Context's, as a
 * Task's mark says a day, with the year only for another year than today's there, then the time of
 * day there, "28 Nov, 4:00 PM". Short, so a narrow phone shows it whole.
 */
export function markDayAndTimeIn(zone: string): (at: string) => string {
  const timeOfDay = new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: zone });
  const markDay = markDayIn(zone);
  return (at) => `${markDay(at)}, ${timeOfDay.format(new Date(at).getTime())}`;
}

/**
 * The day something was made on in a zone, the Context's, as a Task's mark says a day: "28 Nov",
 * with the year only for another year than today's there, as an Entry is named with its day.
 */
export function markDayIn(zone: string): (at: string) => string {
  return (at) => shortDay(dayIn(new Date(at).getTime(), zone), todayIn(zone));
}

/**
 * The days a column of the Journal or the Conversation is parted into (section 8.1): a caption
 * before the first item of each day, by the Context's time zone, the zone its times are shown in.
 * "Today" and "Yesterday" are against the Context's today, which moves on at its midnight. Until
 * the zone is known, nothing is parted.
 */
export function partIntoDays(timeZone: () => string | undefined) {
  const today = createMemo(() => {
    const zone = timeZone();
    return zone === undefined ? undefined : todayIn(zone);
  });

  function dayOf(at: string | number | undefined): Day | undefined {
    const zone = timeZone();
    if (zone === undefined || at === undefined) return undefined;
    return dayIn(new Date(at).getTime(), zone);
  }

  /**
   * The caption of the day an item made at `at` falls on, as an item of its list, where the one
   * before it, made at `before`, fell on another day or there is none. An item whose time is not
   * known starts no day. The Journal's days are captioned by `DayCaption` instead, out of the list.
   */
  function DayStart(props: {
    at: string | number | undefined;
    before: string | number | undefined;
  }) {
    const label = createMemo(() => {
      const day = dayOf(props.at);
      const against = today();
      if (day === undefined || against === undefined) return null;
      if (props.before !== undefined && dayOf(props.before) === day) return null;
      return dayLabel(day, against);
    });
    return (
      <Show when={label()}>
        {(shown) => (
          <li class="day">
            <h3 class="day-label">{shown()}</h3>
          </li>
        )}
      </Show>
    );
  }

  return { DayStart };
}
