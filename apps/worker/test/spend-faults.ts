// What a test makes go wrong when a Context's object asks the Deployment object something of the
// month's spend (section 5.7), which the test Worker's DeploymentObject (test/worker.ts) reads: the
// plugin runs it in the tests' own isolate. A report that corrects a month's spend, or the check
// made before a Run starts, can be refused, as when the call between the two objects fails, or held
// until the test lets it go, so the test can change the Context while one is on its way. Any other
// spend report can be held, and is never refused.

/** What befalls a call: refused, or held until the test lets it go and then taken. */
type Fault = { kind: "refused" } | { kind: "held"; reached: () => void; release: Promise<void> };

/** What befalls the next calls of one kind, in order; `refused` is what one refused throws. */
function faultsAhead(refused: string) {
  const ahead: Fault[] = [];
  return {
    refuse(times: number): void {
      for (let time = 0; time < times; time += 1) ahead.push({ kind: "refused" });
    },
    hold(): { reached: Promise<void>; release: () => void } {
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
    },
    clear(): void {
      ahead.splice(0);
    },
    async befall(): Promise<void> {
      const fault = ahead.shift();
      if (fault === undefined) return;
      if (fault.kind === "refused") throw new Error(refused);
      fault.reached();
      await fault.release;
    },
  };
}

const corrections = faultsAhead("The correction did not reach the Deployment object");
const otherReports = faultsAhead("A spend report did not reach the Deployment object");
const runChecks = faultsAhead("The check before a Run did not reach the Deployment object");

/** The next `times` corrections fail to reach the Deployment object. */
export const refuseCorrections = corrections.refuse;

/**
 * Hold the next correction at the Deployment object until `release` lets it go; `reached`
 * settles once it is held, its sender waiting on it.
 */
export const holdCorrection = corrections.hold;

/** Befall the next correction as the test set it: throw if refused, wait if held. */
export const befallCorrection = corrections.befall;

/**
 * Hold the next spend report that corrects no month, as a Run sends once it has ended, as
 * `holdCorrection` does.
 */
export const holdSpendReport = otherReports.hold;

/** Befall the next spend report that corrects no month as the test set it. */
export const befallSpendReport = otherReports.befall;

/** The next `times` checks before a Run fail to reach the Deployment object. */
export const refuseRunChecks = runChecks.refuse;

/** Hold the next check before a Run at the Deployment object, as `holdCorrection` does. */
export const holdRunCheck = runChecks.hold;

/** Befall the next check before a Run as the test set it. */
export const befallRunCheck = runChecks.befall;

/** Nothing goes wrong from here on, for the next test. */
export function clearSpendFaults(): void {
  corrections.clear();
  otherReports.clear();
  runChecks.clear();
}
