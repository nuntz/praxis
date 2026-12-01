// Step 5 of a Context's object's upgrade ladder (section 11, ADR 0019). Released: never edited,
// dropped or squashed. A fix is a new step. It imports nothing, so nothing outside it can change
// what it does (lint/steps.test.ts).
//
// The months whose spend this Context has to correct at the Deployment object (section 5.7): a
// Call it ended for want of a sign of life whose late end, from the Device, lowers what the month
// counted, kept until the Deployment object takes it. Nothing kept them before this step, so there
// is nothing to fill.

export default function contextStep5(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS spend_corrections (
      -- The calendar month, YYYY-MM, UTC.
      month TEXT PRIMARY KEY,
      -- How many times it was kept, so one sent is taken off only while no later one is waiting.
      times_kept INTEGER NOT NULL
    );
  `);
}
