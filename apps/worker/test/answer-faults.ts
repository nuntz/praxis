// What a test makes go wrong when the Deployment object asks something of a Context's object, which
// the test Worker's ContextObject (test/worker.ts) reads: the plugin runs it in the tests' own
// isolate. The object does what it was asked and its answer is lost on the way back, as when the
// call between the two objects fails, so the Deployment object hears nothing and is asked again.

/** The calls the Deployment object makes to a Context's object whose answer a test can lose. */
export type Asked =
  | "make"
  | "rename"
  | "beginMove"
  | "deleteForGood"
  | "runTranscript"
  | "exportFile";

/** For each call, how many of the next lose their answer. */
const lost = new Map<Asked, number>();

/** The next call of this kind is done, and its answer lost on the way back. */
export function loseNextAnswer(call: Asked): void {
  lost.set(call, (lost.get(call) ?? 0) + 1);
}

/** Whether this call's answer is lost, as the test set it. */
export function answerLost(call: Asked): boolean {
  const left = lost.get(call) ?? 0;
  if (left === 0) return false;
  lost.set(call, left - 1);
  return true;
}

/** Nothing goes wrong from here on, for the next test. */
export function clearAnswerFaults(): void {
  lost.clear();
}
