import type { ContextObject } from "./index.ts";
import { type ContextStub, newContextObject } from "./routing.ts";

/**
 * The one way the Deployment object reaches a Context's object, for each call on the closed list
 * of ADR 0006 (lint/context-reach.grit). It keeps two rules for every one of them:
 *
 * - An answer lost is a value, "lost", never a throw: thrown inside a write, it would reset the
 *   Deployment object.
 * - An answer that came over RPC is copied into an object of the Deployment object's own before it
 *   is handed on, since one handed on as it came holds the runtime's disposer, which is then left
 *   undisposed.
 *
 * What a lost answer means, the words it is refused with, what a write undoes after one and
 * whether it asks again, stay with each write, since each differs on purpose.
 */

/** What the Deployment object asks of a Context's object (ADR 0006, SPEC section 9.2). */
export type Asked =
  | "make"
  | "makeFromExport"
  | "rename"
  | "spendCorrections"
  | "deleteForGood"
  | "beginMove"
  | "canTakeMove"
  | "takeMove"
  | "moveArrived"
  | "runTranscript"
  | "exportFile"
  | "endReplaced";

/** What a Context's object answers to what was asked of it. */
export type Answer<M extends Asked> = Awaited<ReturnType<ContextObject[M]>>;

/** What the Deployment object hears when the answer of a Context's object never reached it. */
export const LOST = "lost";
export type Lost = typeof LOST;

/** A Context's object as the Deployment object reaches it: each answer its own, or lost. */
export type ReachedContext = { readonly id: string } & {
  readonly [M in Asked]: (...asked: Parameters<ContextObject[M]>) => Promise<Answer<M> | Lost>;
};

/**
 * How what is asked reaches a Context's object, and its answer comes back: `ask` puts the
 * question to the object. Over the platform's RPC as deployed; in tests, an adapter that never
 * asks or drops the answer, as a test says (test/worker.ts). An answer lost is thrown here, as the
 * platform's RPC throws it, and is "lost" from the module on.
 */
export type Asking = <M extends Asked>(
  question: { object: string; asked: M },
  ask: () => Promise<Answer<M>>,
) => Promise<Answer<M>>;

/** The platform's RPC: the question is asked, and its answer is what comes back. */
export const overRpc: Asking = (_question, ask) => ask();

export type ContextReach = {
  /** The object of the Context with this id. */
  of(id: string): ReachedContext;
  /** A new Context's object, in the Deployment's jurisdiction; its id is the platform's. */
  made(): ReachedContext;
};

/** How the Deployment object reaches each Context's object, asking it as `asking` does. */
export function contextReach(env: Env, asking: Asking = overRpc): ContextReach {
  return {
    // The stub is had as it is asked, so an id the platform refuses is an answer lost too.
    of: (id) => reached(() => env.CONTEXT.get(env.CONTEXT.idFromString(id)), id, asking),
    made: () => {
      const { id, stub } = newContextObject(env);
      return reached(() => stub, id.toString(), asking);
    },
  };
}

function reached(stubOf: () => ContextStub, id: string, asking: Asking): ReachedContext {
  const reach =
    <M extends Asked>(asked: M) =>
    async (...args: Parameters<ContextObject[M]>): Promise<Answer<M> | Lost> => {
      // The stub's own types wrap each answer for RPC; the answer is the object's, owned below.
      type Asks = Record<M, (...args: Parameters<ContextObject[M]>) => Promise<Answer<M>>>;
      try {
        const object = stubOf() as unknown as Asks;
        return ownResult(await asking({ object: id, asked }, () => object[asked](...args)));
      } catch {
        return LOST;
      }
    };
  return {
    id,
    make: reach("make"),
    makeFromExport: reach("makeFromExport"),
    rename: reach("rename"),
    spendCorrections: reach("spendCorrections"),
    deleteForGood: reach("deleteForGood"),
    beginMove: reach("beginMove"),
    canTakeMove: reach("canTakeMove"),
    takeMove: reach("takeMove"),
    moveArrived: reach("moveArrived"),
    runTranscript: reach("runTranscript"),
    exportFile: reach("exportFile"),
    endReplaced: reach("endReplaced"),
  };
}

/**
 * An answer as an object of the Deployment object's own: its own fields, or items, in a fresh
 * object, and none of what the runtime put on it, as its disposer, which is a symbol's.
 */
function ownResult<T>(answer: T): T {
  if (Array.isArray(answer)) return Array.from(answer) as T;
  if (typeof answer === "object" && answer !== null) {
    return Object.fromEntries(Object.entries(answer)) as T;
  }
  return answer;
}
