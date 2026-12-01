// What a test makes go wrong when a Context's object sends the Deployment object a report that
// corrects a month's spend (section 5.7), which the test Worker's DeploymentObject (test/worker.ts)
// reads: the plugin runs it in the tests' own isolate. A correction can be refused, as when the
// call between the two objects fails, or held until the test lets it go, so the test can change
// the Context while one is on its way. Other spend reports are never touched.

/** What befalls a correction: refused, or held until the test lets it go and then taken. */
type Fault = { kind: "refused" } | { kind: "held"; reached: () => void; release: Promise<void> };

/** What befalls the next corrections, in order. */
const ahead: Fault[] = [];

/** The next `times` corrections fail to reach the Deployment object. */
export function refuseCorrections(times: number): void {
  for (let time = 0; time < times; time += 1) ahead.push({ kind: "refused" });
}

/**
 * Hold the next correction at the Deployment object until `release` lets it go; `reached`
 * settles once it is held, its sender waiting on it.
 */
export function holdCorrection(): { reached: Promise<void>; release: () => void } {
  let reached = () => {};
  let release = () => {};
  const reaching = new Promise<void>((resolve) => {
    reached = resolve;
  });
  ahead.push({
    kind: "held",
    reached,
    release: new Promise((resolve) => {
      release = resolve;
    }),
  });
  return { reached: reaching, release };
}

/** Nothing goes wrong from here on, for the next test. */
export function clearSpendFaults(): void {
  ahead.splice(0);
}

/** Befall the next correction as the test set it: throw if refused, wait if held. */
export async function befallCorrection(): Promise<void> {
  const fault = ahead.shift();
  if (fault === undefined) return;
  if (fault.kind === "refused")
    throw new Error("The correction did not reach the Deployment object");
  fault.reached();
  await fault.release;
}
