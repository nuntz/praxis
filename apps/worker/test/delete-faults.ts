// What a test makes go wrong when the Deployment object asks a Context's object to delete itself
// for good, which the test Worker's ContextObject (test/worker.ts) reads: the plugin runs it in the
// tests' own isolate. The object can delete itself and its answer be lost on the way back, as when
// the call between the two objects fails, so `delete_context` hears nothing and is asked again.

/** How many of the next deletions lose their answer. */
let lost = 0;

/** The next deletion is done, and its answer lost on the way back to the Deployment object. */
export function loseNextDeleteAnswer(): void {
  lost += 1;
}

/** Whether this deletion's answer is lost, as the test set it. */
export function deleteAnswerLost(): boolean {
  if (lost === 0) return false;
  lost -= 1;
  return true;
}

/** Nothing goes wrong from here on, for the next test. */
export function clearDeleteFaults(): void {
  lost = 0;
}
