// What a test makes go wrong when the Deployment object asks something of a Context's object, which
// the test Worker's adapter for what it asks (test/worker.ts) reads: the plugin runs it in the
// tests' own isolate. The object does what it was asked and its answer is lost on the way back,
// as when the call between the two objects fails, so the Deployment object hears nothing and is
// asked again. Or the question waits on its way there until the test lets it go, so the test can do
// something in the Context once a Deployment write has begun.

import type { Asked } from "../src/context-reach.ts";

/** For each call, how many of the next lose their answer. */
const lost = new Map<Asked, number>();

type Hold = { reached: () => void; release: Promise<void> };

/** For each call, the holds the next of them wait at, in order. */
const held = new Map<Asked, Hold[]>();

/**
 * Hold the next call of this kind before it reaches the Context's object, until `release`; `reached`
 * settles once it is held. What the Context asks of the Deployment object from then on waits for
 * the write that makes the call, as it does whenever a write is going.
 */
export function holdNextAsk(call: Asked): { reached: Promise<void>; release: () => void } {
  let reached = () => {};
  let release = () => {};
  const reaching = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  held.set(call, [...(held.get(call) ?? []), { reached, release: released }]);
  return { reached: reaching, release };
}

/** Wait while the test holds this call, if it does. */
export async function askHeld(call: Asked): Promise<void> {
  const hold = held.get(call)?.shift();
  if (hold === undefined) return;
  hold.reached();
  await hold.release;
}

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
  held.clear();
  unheard.clear();
}
