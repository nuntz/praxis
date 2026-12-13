import type { Change, Page, ToolResult } from "@praxis/domain";
import { type Accessor, batch, createSignal, onCleanup, onMount, untrack } from "solid-js";
import { type Current, latestRead } from "./latest-read.ts";
import { useLive } from "./live-context.ts";
import { Unreachable, unreachableMessage } from "./tools.ts";

/** A view read through `followedRead()`: as it is shown, what went wrong, and how to read it again. */
export type FollowedRead<V> = {
  /**
   * The view as each read gave it, or as `offline` did: a new value each time, so each read shown
   * is an event to what follows it, the same answer twice included.
   */
  answered: Accessor<V | null>;
  /**
   * What went wrong, the last said of what a read found and what a write made from the view was
   * refused. A read's is said until a read is shown. A refusal is said until the person's next
   * change ends it (`endRefusal`): a read landing meanwhile, as a change made elsewhere brings, or
   * failing, never takes away what the person's tap said.
   */
  problem: Accessor<string | null>;
  /**
   * How many times a read, or a write made from the view, has said something went wrong: changed
   * by each, the same words as the last included, so each reaches what follows it.
   */
  failures: Accessor<number>;
  /** Say what a write made from the view was refused, or clear it. */
  setProblem: (message: string | null) => void;
  /** Read the view again, as after a change made from it, or a page shut. */
  read: () => Promise<void>;
  /**
   * The person made a change, accepted or kept Unsent: what a write was refused is said no more.
   * Nothing is read: a change in reads the view itself.
   */
  endRefusal: () => void;
};

/** A paged view read through `followedRead()`, and how to read the next page of earlier ones. */
export type FollowedPages<T> = FollowedRead<T[]> & {
  /** Whether there are earlier pages to read. */
  more: Accessor<boolean>;
  /** Read the next page of earlier ones, after those shown. */
  readEarlier: () => Promise<void>;
};

/** What every view gives `followedRead()`, however it reads. */
type ViewOptions<V> = {
  /** Which changes the live channel brings read the view again: every change, unless it says. */
  readAgainOn?: (change: Change) => boolean;
  /**
   * With no network, what to show in its place, or null to say it is unreachable. Asked only of the
   * read whose answer would be shown.
   */
  offline?: () => V | null;
  /** Each answer shown, and whether it was the one `offline` gave. */
  onShown?: (offline: boolean) => void;
};

/** What a view read in one answer gives `followedRead()`. */
export type OneAnswer<V> = ViewOptions<V> & {
  /** Read the view: one call to its tool. */
  read: () => Promise<ToolResult<V>>;
};

/** What a paged view gives `followedRead()`: its list, shown offline too, read a page at a time. */
export type Paged<T> = ViewOptions<T[]> & {
  /** Read one page of the view: from its start for a null cursor. */
  page: (cursor: string | null) => Promise<ToolResult<Page<T>>>;
};

/**
 * A view's read, followed, so a view keeps the rules of a read by reading through this rather than
 * by copying them (CODING_STANDARDS.md, Reads and changes):
 *
 * - The last read wins (`latestRead()`), and a read that never reached the tool says so, unless
 *   the view has something to show offline.
 * - It reads once `live.ready` settles, so a change made meanwhile is either read or brought, again
 *   on each change the view says moves it, and afresh when the live channel says to.
 * - A read's failure is kept apart from a write's refusal, and each is counted.
 *
 * A paged view is read afresh as many pages as are shown, and the next page of earlier ones when
 * asked, each page dropped once a later read overtakes it. A read afresh and an earlier page
 * asked of each other's way are read as one, afresh with one page more, so neither the change
 * nor the page asked for is lost. What is shown offline has no pages: once the network is back, it
 * is read afresh from the first.
 *
 * Saying a refusal and ending one stay the view's (`setProblem`, `endRefusal`): its writes do not go
 * through this.
 */
export function followedRead<V>(options: OneAnswer<V>): FollowedRead<V>;
export function followedRead<T>(options: Paged<T>): FollowedPages<T>;
export function followedRead<V, T>(
  options: OneAnswer<V> | Paged<T>,
): FollowedRead<V> | FollowedPages<T> {
  if ("page" in options) return followPages(options);
  const { readEarlier: _, ...followed } = follow(options, async (current, shown) => {
    const result = await options.read();
    if (current()) shown(result);
  });
  return followed;
}

/** A paged view's read, followed as `followedRead()` says. */
function followPages<T>(options: Paged<T>): FollowedPages<T> {
  // Where the next page of earlier ones is read from, null once every page is shown.
  const [earlierFrom, setEarlierFrom] = createSignal<string | null>(null);
  // What the tool's pages gave, as last shown: none while what `offline` gave is.
  let listed: T[] = [];
  // A read afresh asked and none shown since, so the list may be older than a change; and an
  // earlier page asked and neither shown nor failed since, so a read afresh overtaking it reads it.
  let afreshOwed = false;
  let earlierOwed = false;

  /** A list shown, and where its next page of earlier ones is read from: nothing is owed. */
  function listedNow(items: T[], cursor: string | null) {
    listed = items;
    afreshOwed = false;
    earlierOwed = false;
    setEarlierFrom(cursor);
  }

  const followed = follow<T[]>(
    {
      ...options,
      // What is shown offline has no pages, and stands for no page read.
      onShown(offline) {
        if (offline) listedNow([], null);
        options.onShown?.(offline);
      },
    },
    async (current, shown, failed, earlier) => {
      if (earlier) earlierOwed = true;
      else afreshOwed = true;
      // What this read owes, as it is sent: a later read may owe more.
      const afresh = afreshOwed;
      const oneMore = earlierOwed;
      const from = untrack(earlierFrom);
      if (!afresh && from === null) {
        earlierOwed = false;
        return;
      }
      const showing = listed;
      const items = afresh ? [] : [...showing];
      let cursor = afresh ? null : from;
      /**
       * Read the page from `cursor`: false once it failed or a later read overtook it. A page that
       * failed, refused or never reaching the tool, ends the earlier page owed; a read afresh owed
       * stays owed, and is read at the next change or read afresh. What is shown offline stands
       * for the whole list, so an earlier page alone that never reached the tool says so, and the
       * pages shown stay.
       */
      async function next(): Promise<boolean> {
        let result: ToolResult<Page<T>>;
        try {
          result = await options.page(cursor);
        } catch (error) {
          if (!current()) throw error;
          earlierOwed = false;
          if (afresh) throw error;
          failed(unreachableMessage(error));
          return false;
        }
        if (!current()) return false;
        if (!result.ok) {
          earlierOwed = false;
          shown(result);
          return false;
        }
        items.push(...result.value.items);
        cursor = result.value.next_cursor;
        return true;
      }
      // Afresh, as many pages as are shown, then the next if asked; else only the next.
      do {
        if (!(await next())) return;
      } while (afresh && cursor !== null && items.length < showing.length);
      if (afresh && oneMore && cursor !== null && !(await next())) return;
      batch(() => {
        listedNow(items, cursor);
        shown({ ok: true, value: items });
      });
    },
  );
  return { ...followed, more: () => earlierFrom() !== null };
}

/**
 * What `followedRead()` keeps for any view. `readWith` reads the view, afresh or the next page of
 * earlier ones, and hands `shown` its tool's answer, or a failed page's, only while `current()`;
 * what never reached the tool it throws, for what the view shows offline, or says by `failed`.
 */
function follow<V>(
  options: ViewOptions<V>,
  readWith: (
    current: Current,
    shown: (result: ToolResult<V>) => void,
    failed: (message: string) => void,
    earlier: boolean,
  ) => Promise<void>,
): FollowedRead<V> & { readEarlier: () => Promise<void> } {
  const live = useLive();
  const [answered, setAnswered] = createSignal<V | null>(null, { equals: false });
  // What the last read found wrong and what the last write was refused, each with its place among
  // the failures, so the one said last shows, and each goes on its own.
  type Fault = { message: string; at: number };
  const [readFault, setReadFault] = createSignal<Fault | null>(null);
  const [refusal, setRefusal] = createSignal<Fault | null>(null);
  const [failures, setFailures] = createSignal(0);
  const problem = () => {
    const [read, write] = [readFault(), refusal()];
    const last = read && write ? (read.at > write.at ? read : write) : (read ?? write);
    return last?.message ?? null;
  };

  /** A failure said now, counted among the failures. */
  function faultNow(message: string): Fault {
    const at = untrack(failures) + 1;
    setFailures(at);
    return { message, at };
  }
  const setProblem = (message: string | null) =>
    setRefusal(message === null ? null : faultNow(message));
  const readFailed = (message: string) => setReadFault(faultNow(message));

  /** Show a view, what the view keeps beside it changed with it (`onShown`). */
  function show(view: V, offline: boolean) {
    batch(() => {
      setReadFault(null);
      options.onShown?.(offline);
      setAnswered(() => view);
    });
  }

  const latest = latestRead(async (current, earlier: boolean) => {
    try {
      await readWith(
        current,
        (result) => (result.ok ? show(result.value, false) : readFailed(result.error.message)),
        readFailed,
        earlier,
      );
    } catch (error) {
      if (!current()) return;
      const held = error instanceof Unreachable ? (options.offline?.() ?? null) : null;
      if (held === null) return readFailed(unreachableMessage(error));
      show(held, true);
    }
  });
  const read = () => latest.read(false);

  onMount(async () => {
    await live.ready;
    await read();
  });
  onCleanup(
    live.listen({
      async changed(change) {
        if (options.readAgainOn?.(change) ?? true) await read();
      },
      readAfresh: read,
    }),
  );

  return {
    answered,
    problem,
    failures,
    setProblem,
    read,
    endRefusal: () => setRefusal(null),
    readEarlier: () => latest.read(true),
  };
}
