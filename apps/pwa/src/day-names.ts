import { type Day, utcMidnight } from "@praxis/domain";

/** How a day's weekday is written: in full in a caption, shortened beside a time. */
export type Weekday = "long" | "short";

/** Whether a day is of today's year, or of another, which is then written with it. */
type Year = "thisYear" | "anotherYear";

/**
 * Days as the Device's locale writes them, in each year's form: the month and day, with the
 * weekday when one is given, and the year for another year than today's. A Day is a date, read at
 * its midnight in UTC, so it has no zone of its own.
 */
export function dayFormats(weekday?: Weekday): Record<Year, Intl.DateTimeFormat> {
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
 * A dated day, its weekday and its date, by how its weekday is written and whether the day is of
 * another year than today's.
 */
const dated: Record<Weekday, Record<Year, Intl.DateTimeFormat>> = {
  long: dayFormats("long"),
  short: dayFormats("short"),
};

/** The year a day falls in. */
export const yearOf = (day: Day) => new Date(utcMidnight(day)).getUTCFullYear();

/**
 * A day dated as the Journal's caption names one: its weekday, whole unless asked short, its day
 * and its short month, "Thursday 31 Dec", with the year only for another year than today's,
 * "Saturday 2 Jan 2027", in the Device's locale. The weeks ahead head their days so, since a day
 * ahead is never today.
 */
export function datedDay(day: Day, today: Day, weekday: Weekday = "long"): string {
  return dated[weekday][yearOf(day) === yearOf(today) ? "thisYear" : "anotherYear"].format(
    utcMidnight(day),
  );
}
