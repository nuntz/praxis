import type { Day } from "@praxis/domain";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A day short, as every Task's and Project's mark says it, in Attention, its weeks ahead, the
 * Journal, search and the pages: "3 Dec", with the year, "3 Dec 2027", only when it is not today's.
 * One form whatever the Device's locale, which would say "Dec 3" in one place and "3 Dec" in
 * another, and no locale's, since a locale's month can be four letters ("Sept"). A Day is a date
 * and has no zone of its own.
 */
export function shortDay(day: Day, today: Day): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return `${date} ${MONTHS[month - 1]}${sameYear ? "" : ` ${year}`}`;
}
