import { takeHarnessFaults } from "./harness-faults.ts";
import { leakedMarkers } from "./markers.ts";
import { supersededScripts, unresolvedRequests } from "./model-fake.ts";
import { timeoutShortOfCalls } from "./seam.ts";

/**
 * The checks the harness makes after each Worker test (test/setup.ts), apart from the setup file,
 * which registers hooks when imported, so a harness test can run them itself. Every check runs
 * whichever fails, and each failure is given with what it found: a check added is one more entry
 * here, its state cleared in the setup file's beforeEach, and cannot keep another from running.
 */
export function failedChecks(oracleCalls: number, timeout: number): string[] {
  const failures = [
    failure(
      leakedMarkers(),
      "A marker seeded in words appeared in something logged or in a Notification",
    ),
    failure(
      supersededScripts(),
      "A Context asked a script this test had replaced: a Context keeps the model it was first asked with, so script once and switch inside the script, as heldAnswer() does",
    ),
    failure(
      unresolvedRequests(),
      "The model was asked to remove or add again a tool it was not offered, which the provider refuses (tool_reference_unresolved): a request filtered to fewer tools filters toolsRemoved as it does toolsAdded",
    ),
    harnessFaultFailure(),
    timeoutShortOfCalls(oracleCalls, timeout),
  ];
  return failures.filter((found) => found !== null);
}

/**
 * The failure for the faults of fakes or guards kept since this was last asked, null if none,
 * which it then forgets: a fault thrown off a test's path is only logged, so it is looked for here.
 */
export function harnessFaultFailure(): string | null {
  return failure(
    takeHarnessFaults(),
    "The harness found a fault of a fake or one of its guards, thrown where no test awaited it",
  );
}

/** A check's failure, with what it found, or null if it found nothing. */
function failure(findings: readonly unknown[], message: string): string | null {
  return findings.length === 0 ? null : `${message}: ${JSON.stringify(findings)}`;
}
