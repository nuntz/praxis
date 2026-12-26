/** Whether a read still stands: false once a later read or a change overtook it. */
export type Current = () => boolean;

/**
 * A read whose last answer wins (CODING_STANDARDS.md, Reads and changes). Each read is numbered:
 * `current()` turns false once a later read is sent or the screen changes what the read shows, and
 * the read drops its answer then, checking `current()` after each wait and before showing
 * anything. A read whose answer a change overtook is sent again, with the same arguments, since
 * that answer is from before the change. The one way to invalidate a read is another read or
 * `changed()`, so no answer is ever dropped without a read to replace it.
 */
export type LatestRead<A extends unknown[]> = {
  /** Read, dropping the answer of any read still out. */
  read: (...args: A) => Promise<void>;
  /**
   * What the read shows changed, by a write of the screen's own or one the live channel brought: a
   * read still out answers from before it, so it is sent again.
   */
  changed: () => void;
};

export function latestRead<A extends unknown[] = []>(
  read: (current: Current, ...args: A) => Promise<unknown>,
): LatestRead<A> {
  let reads = 0;
  let changes = 0;

  async function send(...args: A): Promise<void> {
    reads += 1;
    const mine = reads;
    const before = changes;
    await read(() => mine === reads && changes === before, ...args);
    // Overtaken by a change and by no later read: read again, or the answer from before stands.
    if (mine === reads && changes !== before) await send(...args);
  }

  return {
    read: send,
    changed() {
      changes += 1;
    },
  };
}

/** What one read of its own finds, which no other overtakes: for an answer asked for once. */
export async function readAlone<T>(read: (current: Current) => Promise<T>): Promise<T> {
  let found!: T;
  await latestRead(async (current) => {
    found = await read(current);
  }).read();
  return found;
}

/** Reads of one record at a time, and what tells them a record changed. */
export type LatestReadEach = ((id: string) => Promise<void>) & {
  /**
   * The record changed, by a write of the screen's own or one the live channel brought: a read of
   * it still out answers from before, so it is sent again, as `changed()` has it for one read.
   */
  changed: (id: string) => void;
};

/**
 * A read of one record at a time, as the Journal reads an Entry or a Task a change named: the last
 * read of a record wins, as `latestRead()` has it, and a read of another record drops nothing. A
 * read waited on ends as the last read of its record does, showing it or failing with its error:
 * overtaken, its answer dropped or its call failed, it waits on the read that overtook it, so what
 * waits on it acts on the record as now shown, not as it was, and throws when the last read did. A
 * record is forgotten once no read of it is out.
 */
export function latestReadEach(
  read: (current: Current, id: string) => Promise<unknown>,
): LatestReadEach {
  const each = new Map<string, RecordReads>();
  const readOne = async (id: string) => {
    const known = each.get(id);
    const latest = known?.latest ?? latestRead((current) => read(current, id));
    const mine = latest.read();
    const reads = known ?? { latest, out: 0, lastSent: mine };
    if (known) known.lastSent = mine;
    else each.set(id, reads);
    reads.out += 1;
    try {
      // Overtaken, its answer dropped or its call failed, the read that overtook it is waited on,
      // and any sent while it is, until the last: a failure of that one is every waiter's, as the
      // record went unshown, and a change that waits on it is caught up on (`live.ts`).
      let waited = mine;
      for (;;) {
        const failed = await waited.then(
          () => null,
          (error: unknown) => ({ error }),
        );
        if (reads.lastSent !== waited) {
          waited = reads.lastSent;
          continue;
        }
        if (failed) throw failed.error;
        return;
      }
    } finally {
      reads.out -= 1;
      if (reads.out === 0) each.delete(id);
    }
  };
  return Object.assign(readOne, { changed: (id: string) => each.get(id)?.latest.changed() });
}

/** The reads of one record still out: the one that wins, how many are waited on, the last sent. */
type RecordReads = { latest: LatestRead<[]>; out: number; lastSent: Promise<void> };
