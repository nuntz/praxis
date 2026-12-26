/**
 * What the screen keeps for each Context apart from what it draws: made as it is first asked for,
 * and the same for every column drawn for that Context since, however often the person switches to
 * another and back. A reload loses it, and it goes with its Context deleted.
 */

const forgetting: ((listed: string[]) => void)[] = [];

/** One thing kept for each Context, given by its id. */
export function keptByContext<T>(make: () => T): (context: string) => T {
  const kept = new Map<string, T>();
  forgetting.push((listed) => {
    for (const context of kept.keys()) {
      if (!listed.includes(context)) kept.delete(context);
    }
  });
  return (context) => {
    const known = kept.get(context);
    if (known !== undefined) return known;
    const made = make();
    kept.set(context, made);
    return made;
  };
}

/** Everything kept of a Context no longer listed, as one deleted, goes with it. */
export function keepOnly(listed: string[]): void {
  for (const forget of forgetting) forget(listed);
}
