/**
 * Where a run of the journeys keeps its output. Playwright empties the folder as a run starts, so
 * a local run keeps its own, named for the run (`PRAXIS_E2E_RUN`), and a failure's trace outlives
 * the runs made after it to reproduce it. In CI the workflow uploads the one folder.
 * `scripts/red-before.ts` reads a run's failures from here.
 */
export function outputFolder(run: string, ci: boolean): string {
  return ci ? "test-results" : `test-results/${run}`;
}
