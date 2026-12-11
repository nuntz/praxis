import { takeHarnessFaults } from "./harness-faults.ts";
import { leakedMarkers } from "./markers.ts";
import { supersededScripts, unresolvedRequests } from "./model-fake.ts";
import { timeoutShortOfCalls } from "./seam.ts";

/**
 * The checks the harness makes after each Worker test (test/setup.ts), apart from the setup file,
 * which registers hooks when imported, so a harness test can run them itself. Every check runs
 * whichever fails, and each failure is given with what it found: a check added is one more entry
 * here, and cannot keep another from running.
 */
export function failedChecks(oracleCalls: number, timeout: number): string[] {
  const failures = [
    found(
      leakedMarkers(),
      "A marker seeded in words appeared in something logged or in a Notification",
    ),
    found(
      supersededScripts(),
      "A Context asked a script this test had replaced: a Context keeps the model it was first asked with, so script once and switch inside the script, as heldAnswer() does",
    ),
    found(
      unresolvedRequests(),
      "The model was asked to remove or add again a tool it was not offered, which the provider refuses (tool_reference_unresolved): a request filtered to fewer tools filters toolsRemoved as it does toolsAdded",
    ),
    harnessFaultFound(),
    // Each call through the oracle reads the Context's tables around it, so a test that makes more
    // than a page of them sets MANY_WRITES_TIMEOUT, else it passes here and times out on a CI
    // runner under load.
    timeoutShortOfCalls(oracleCalls, timeout),
  ];
  return failures.filter((failure) => failure !== null);
}

/**
 * The faults of a fake or a guard kept since this was last asked, which it then forgets. A fault
 * thrown off a test's path is only logged, so the harness looks for one after each test, and once
 * a file's last is done, after the alarms then due have fired, as they do at once.
 */
export function harnessFaultFound(): string | null {
  return found(
    takeHarnessFaults(),
    "The harness found a fault of a fake or one of its guards, thrown where no test awaited it",
  );
}

function found(wrong: readonly unknown[], means: string): string | null {
  return wrong.length === 0 ? null : `${means}: ${JSON.stringify(wrong)}`;
}
