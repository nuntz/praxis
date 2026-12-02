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

/** Each object's id that answered nothing, and what it was asked from then on, in order. */
const unheard = new Map<string, Asked[]>();

/** The next call of this kind is done, and its answer lost on the way back. */
export function loseNextAnswer(call: Asked): void {
  lost.set(call, (lost.get(call) ?? 0) + 1);
}

/** Whether this call to the object with this id loses its answer, as the test set it. */
export function answerLost(call: Asked, id: string): boolean {
  unheard.get(id)?.push(call);
  const left = lost.get(call) ?? 0;
  if (left === 0) return false;
  lost.set(call, left - 1);
  if (!unheard.has(id)) unheard.set(id, [call]);
  return true;
}

/**
 * Each object whose answer was lost, by id, with what it was asked from the lost call on: how a
 * test reaches an object that the Deployment object never heard of, as one made unanswered.
 */
export function askedOfUnheard(): Map<string, Asked[]> {
  return new Map(unheard);
}

/** Nothing goes wrong from here on, for the next test. */
export function clearAnswerFaults(): void {
  lost.clear();
  unheard.clear();
}
