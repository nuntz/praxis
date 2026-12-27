import { createSignal } from "solid-js";

/**
 * What the screen keeps for each Context apart from what it draws: made as it is first asked for,
 * and the same for every column drawn for that Context since, however often the person switches to
 * another and back. A reload loses it, and it goes with its Context deleted.
 */

const forgetting: ((listed: string[]) => void)[] = [];

/** One thing kept for each Context, given by its id. */
export type ByContext<T> = ((context: string) => T) & {
  /** What is kept of every Context it was asked for, with its Context's id, read live. */
  all: () => [context: string, kept: T][];
};

export function keptByContext<T>(make: (context: string) => T): ByContext<T> {
  const kept = new Map<string, T>();
  // Counts each one made or forgotten, so that `all` is read live.
  const [changes, setChanges] = createSignal(0);
  const changed = () => setChanges((count) => count + 1);
  forgetting.push((listed) => {
    const gone = [...kept.keys()].filter((context) => !listed.includes(context));
    for (const context of gone) kept.delete(context);
    if (gone.length > 0) changed();
  });
  const of = (context: string) => {
    const known = kept.get(context);
    if (known !== undefined) return known;
    const made = make(context);
    kept.set(context, made);
    changed();
    return made;
  };
  return Object.assign(of, {
    all() {
      changes();
      return [...kept];
    },
  });
}

/** Everything kept of a Context no longer listed, as one deleted, goes with it. */
export function keepOnly(listed: string[]): void {
  for (const forget of forgetting) forget(listed);
}
