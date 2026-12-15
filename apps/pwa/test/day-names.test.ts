import { describe, expect, test } from "bun:test";
import { datedDay } from "../src/day-names.ts";

// A dated day as the Journal's caption names it, and the weeks ahead head theirs (DESIGN.md), in
// the runner's own locale, so only its parts are asserted: the weekday whole, the month short, and
// the year only for another year than today's.

describe("datedDay", () => {
  test("a day of today's year is named by its whole weekday, its day and its short month", () => {
    const said = datedDay("2026-12-31", "2026-12-14");
    expect(said).toContain("Thursday");
    expect(said).toContain("31");
    expect(said).toContain("Dec");
    expect(said).not.toContain("December");
    expect(said).not.toContain("2026");
  });

  test("a day of another year is named with it", () => {
    const said = datedDay("2027-01-02", "2026-12-14");
    expect(said).toContain("Saturday");
    expect(said).toContain("Jan");
    expect(said).toContain("2027");
  });

  test("today and yesterday are dated too, since a day ahead is never either", () => {
    expect(datedDay("2026-12-14", "2026-12-14")).toContain("Monday");
    expect(datedDay("2026-12-13", "2026-12-14")).toContain("Sunday");
  });
});
