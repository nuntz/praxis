/**
 * The months whose spend this Context has to correct at the Deployment object (section 5.7): a
 * late end of a Call lowered what each counted, and the Deployment object keeps the higher of two
 * totals unless told it is a correction. Each is kept until the Deployment object takes it, and
 * then taken off, unless kept again meanwhile.
 */

/** A month to correct, as kept when it was read. */
export type SpendCorrection = { month: string; times_kept: number };

/** Keep each month as one to correct. */
export function keepCorrections(sql: SqlStorage, months: readonly string[]): void {
  for (const month of months) {
    sql.exec(
      `INSERT INTO spend_corrections (month, times_kept) VALUES (?, 1)
       ON CONFLICT (month) DO UPDATE SET times_kept = times_kept + 1`,
      month,
    );
  }
}

/** The months still to correct, oldest first. */
export function correctionsKept(sql: SqlStorage): SpendCorrection[] {
  return sql
    .exec<SpendCorrection>(`SELECT month, times_kept FROM spend_corrections ORDER BY month`)
    .toArray();
}

/** The Deployment object took this correction: it is off, unless kept again since it was read. */
export function correctionTaken(sql: SqlStorage, { month, times_kept }: SpendCorrection): void {
  sql.exec(`DELETE FROM spend_corrections WHERE month = ? AND times_kept = ?`, month, times_kept);
}

/** Whether a correction waits for the Deployment object. */
export function holdsCorrections(sql: SqlStorage): boolean {
  return sql.exec(`SELECT 1 FROM spend_corrections LIMIT 1`).toArray().length > 0;
}
