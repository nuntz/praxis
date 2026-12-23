import type { Change, ToolResult } from "@praxis/domain";
import { type Accessor, batch, createSignal, onCleanup, onMount, untrack } from "solid-js";
import { type Current, latestRead } from "./latest-read.ts";
import { useLive } from "./live-context.ts";
import { needsNetwork, Unanswered, Unreachable, unreachableMessage } from "./tools.ts";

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
   * How a read failed, while `problem` says so: null while `problem` says what a write was refused,
   * said after the read's failure, or says nothing, so a view never offers to read again what a
   * write was refused.
   */
  failure: Accessor<ReadFailure | null>;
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
  /**
   * What a read the tool refused, or Praxis answered with no tool's answer, met is said no more,
   * though no read is shown, as a search the person changed after it failed so: whatever is said
   * over it, so it may be called before or after `endRefusal`. One unreachable stays said until a
   * read is shown, since only the network's return mends it. Nothing is read.
   */
  endFailure: () => void;
};

/**
 * How a read's failure is said, and so what the view is told: as unreachable (`unreachable`), in the
 * view's words for want of the network or Praxis's, what it keeps offline shown in its place; as a
 * read Praxis answered with no tool's answer (`unanswered`), in the view's own words for it; or as
 * the tool refused it (`refused`). Praxis answering with no tool's answer is unreachable all the
 * same (`Unanswered` is an `Unreachable`), and is said and told so, unless the view has its own
 * words for it (`unansweredSaid`, `failedSaid`).
 */
export type ReadFailure = "unreachable" | "unanswered" | "refused";

/** A view read in one answer through `followedRead()`, and how to show a write's answer in it. */
export type FollowedAnswer<V> = FollowedRead<V> & {
  /**
   * Show the view as a write made from it changed it, without reading it: a read still out
   * answers from before the write, so it is sent again (`latestRead()`'s `changed`). What a read
   * met is still said, since nothing was read.
   */
  amend: (update: (shown: V | null) => V | null) => void;
  /**
   * Read the view of another record than the one read before, as a record's page shows another:
   * what the reads of the one before met is said no more, though nothing is shown meanwhile but
   * what was. A refusal stays the view's to end (`endRefusal`). A paged view asked something else
   * keeps saying what the read before met until a read is shown (`readAnew`): what it asks is
   * still of the same list, where a page shows another record.
   */
  readAnother: () => Promise<void>;
};

/** A paged view read through `followedRead()`, and how to read the next page of earlier ones. */
export type FollowedPages<T, C = string, W = never> = FollowedRead<T[]> & {
  /**
   * Where the next page of earlier ones is read from, as the last page shown said: null once none
   * is left.
   */
  earlierFrom: Accessor<C | null>;
  /** Whether there are earlier pages to read. */
  more: Accessor<boolean>;
  /**
   * What the first page of the list shown says of the whole list, as a search found from words
   * alone says why: null while it says nothing, nothing is shown, or what is shown is offline's.
   */
  about: Accessor<W | null>;
  /** Read the next page of earlier ones, after those shown. */
  readEarlier: () => Promise<void>;
  /**
   * Read the view from its first page, as when it asks its tool something else, as Changes
   * narrowed to one caller: what is shown, and any read or page still out, answer what it asked
   * before. Nothing is shown meanwhile, unless the view keeps it shown (`keepShown`), as Search
   * dims the list of the words before until the new words' first page comes: kept, it stands for
   * no page read, and where its earlier pages are read from and what it said of itself stay with
   * it. What the read before met is said until a read is shown.
   */
  readAnew: (options?: { keepShown?: boolean }) => Promise<void>;
};

/** What every view gives `followedRead()`, however it reads. */
type ViewOptions<V> = {
  /**
   * Whether the current Context's live channel moves the view: it does, unless it says. A
   * Deployment's view, as its Devices are, says false, since no Context's channel brings its
   * changes, and so does a view another moves, as an Entry's Versions are read again as the Entry
   * shown changes: it is read at once, not once the channel is ready, and again only when it asks
   * (`read`), and it may be shown outside any Context.
   */
  followsLive?: boolean;
  /** Which changes the live channel brings read the view again: every change, unless it says. */
  readAgainOn?: (change: Change) => boolean;
  /**
   * Whether the live channel moves the view now: it does, unless it says. While it does not, as
   * Search kept suspended, neither a change nor the channel's word to read afresh reads it; the
   * view reads again when it asks (`read`).
   */
  followsNow?: () => boolean;
  /**
   * With no network, what to show in its place, or null to say it is unreachable. Asked only of the
   * read whose answer would be shown.
   */
  offline?: () => V | null;
  /**
   * The words said when a read never reached the tool for want of the network, and nothing is
   * shown offline, as the Trash says it needs the network: Praxis's own unless the view says.
   */
  unreachedSaid?: string;
  /**
   * The words said when a read fails but for want of the network, as the tool refused it or Praxis
   * answered with no tool's answer, as Attention says it could not be read: what the tool or
   * Praxis said, unless the view says. A view that says shows what it keeps offline only for want
   * of the network, never for an answer with no tool's.
   */
  failedSaid?: string;
  /**
   * The words said when Praxis answered a read with no tool's answer, as a server error, in a view
   * that says what the tool refused in the tool's own words, as Search says it could not be done.
   * As with `failedSaid`, which says both, such a read is no want of the network. A view setting
   * both says these words for such a read, and `failedSaid`'s for what the tool refused.
   */
  unansweredSaid?: string;
  /**
   * Where a failure the tool answered a read with is said, when not as the view's `problem`: an
   * Entry's Versions hand it to the Entry's page. Counted among the failures all the same.
   */
  failureSaidBy?: (message: string) => void;
  /** Each answer shown, and whether it was the one `offline` gave. */
  onShown?: (offline: boolean) => void;
  /**
   * Each read's failure said, and how it failed, as Search asks again once the network is back
   * what never reached the tool for want of it. Told with the failure counted.
   */
  onFailed?: (failure: ReadFailure) => void;
};

/** What a view read in one answer gives `followedRead()`. */
export type OneAnswer<V> = ViewOptions<V> & {
  /**
   * Read the view: one call to its tool, or several, as every page of a list the view shows
   * whole, which stop once `current()` is false, since a later read overtook this one.
   */
  read: (current: Current) => Promise<ToolResult<V>>;
};

/**
 * One page of a paged view, and where the next is read from: a tool's cursor, as `Page` has it, or
 * one of the view's own, as a page read from two tools goes on from where each stopped.
 */
export type PageFrom<T, C = string, W = never> = {
  items: T[];
  next_cursor: C | null;
  /** What the page says of the whole list, kept from a list's first page alone (`about`). */
  about?: W;
};

/** What a paged view gives `followedRead()`: its list, shown offline too, read a page at a time. */
export type Paged<T, C = string, W = never> = ViewOptions<T[]> & {
  /** Read one page of the view: from its start for a null cursor. */
  page: (cursor: C | null) => Promise<ToolResult<PageFrom<T, C, W>>>;
};

/**
 * A view's read, followed, so a view keeps the rules of a read by reading through this rather than
 * by copying them (CODING_STANDARDS.md, Reads and changes):
 *
 * - The last read wins (`latestRead()`), and a read that never reached the tool says so, unless
 *   the view has something to show offline.
 * - It reads once `live.ready` settles, so a change made meanwhile is either read or brought, again
 *   on the changes the view says move it, and afresh when the live channel says to; a
 *   Deployment's view, which no Context's channel moves, reads at once (`followsLive`).
 * - The live channel never waits for the read of a change. A change that comes while one is out drops nothing:
 *   that read is shown as it lands, though it may be from before the change, and one more is sent
 *   once it has ended, shown or failed, for all the changes that came meanwhile. Shown so, it is
 *   replaced whole by the read owed, so a steady run of changes never keeps the view from showing
 *   one. The view's own read (`read`), and one afresh as the channel says to, is sent at once and
 *   drops any still out: sent after every change heard, it leaves nothing owed.
 * - A read's failure is kept apart from a write's refusal, and each is counted. A read that never
 *   reached the tool is said in the view's words (`unreachedSaid`), and a failure the tool answered
 *   where the view says (`failureSaidBy`); the view is told of each, and how it failed
 *   (`onFailed`).
 * - A view read in one answer shows a write's answer in place of a read (`amend`), and a read
 *   still out is sent again. One that reads another record says no more what the reads of the one
 *   before met (`readAnother`).
 *
 * A paged view is read afresh as many pages as are shown, and the next page of earlier ones when
 * asked, each page dropped once a later read overtakes it. An earlier page asked while a read
 * afresh is out, or the view's own read afresh sent while an earlier page is, reads both as one,
 * afresh with one page more, so neither what changed nor the page asked for is lost. An earlier
 * page out when a change comes is shown first, then read afresh with those before it, as any read
 * out is. What is shown offline has no pages: once the network is back, it is read afresh from the
 * first. A view that asks its tool something else reads anew from its
 * first page, nothing shown meanwhile, or what was shown kept until it comes, as Search keeps the
 * hits of the words before (`readAnew`). A page is the view's to make, its cursor too, as Changes
 * reads one from two tools, and what its first page says of the whole list (`about`).
 *
 * Saying a refusal and ending one stay the view's (`setProblem`, `endRefusal`): its writes do not go
 * through this.
 */
export function followedRead<V>(options: OneAnswer<V>): FollowedAnswer<V>;
export function followedRead<T, C = string, W = never>(
  options: Paged<T, C, W>,
): FollowedPages<T, C, W>;
export function followedRead<V, T, C, W>(
  options: OneAnswer<V> | Paged<T, C, W>,
): FollowedAnswer<V> | FollowedPages<T, C, W> {
  if ("page" in options) return followPages(options);
  const {
    readEarlier: _,
    forget: __,
    ...followed
  } = follow(options, async (current, shown) => {
    const result = await options.read(current);
    if (current()) shown(result);
  });
  return followed;
}

/** A paged view's read, followed as `followedRead()` says. */
function followPages<T, C, W>(options: Paged<T, C, W>): FollowedPages<T, C, W> {
  // Where the next page of earlier ones is read from, null once every page is shown.
  const [earlierFrom, setEarlierFrom] = createSignal<C | null>(null);
  // What the first page of the list shown said of the whole list.
  const [about, setAbout] = createSignal<W | null>(null);
  // What the tool's pages gave, as last shown: none while what `offline` gave is.
  let listed: T[] = [];
  // A read afresh asked and none shown since, so the list may be older than a change; and an
  // earlier page asked and neither shown nor failed since, so a read afresh overtaking it reads it.
  let afreshOwed = false;
  let earlierOwed = false;

  /**
   * A list shown, where its next page of earlier ones is read from, and what its first page said of
   * it: nothing is owed.
   */
  function listedNow(items: T[], cursor: C | null, said: W | null) {
    listed = items;
    afreshOwed = false;
    earlierOwed = false;
    setEarlierFrom(() => cursor);
    setAbout(() => said);
  }

  // A page of the tool's is what the next read afresh counts, so nothing is shown but what a read
  // gave: a paged view has no `amend`.
  const {
    amend: _,
    readAnother: __,
    forget,
    ...followed
  } = follow<T[]>(
    {
      ...options,
      // What is shown offline has no pages, and stands for no page read.
      onShown(offline) {
        if (offline) listedNow([], null, null);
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
      // Read afresh, the list is what its first page says; an earlier page leaves what was said.
      let said = afresh ? null : untrack(about);
      /**
       * Read the page from `cursor`: false once it failed or a later read overtook it. A page that
       * failed, refused or never reaching the tool, ends the earlier page owed; a read afresh owed
       * stays owed, and is read at the next change or read afresh. What is shown offline stands
       * for the whole list, so an earlier page alone that never reached the tool says so, and the
       * pages shown stay.
       */
      async function next(): Promise<boolean> {
        let result: ToolResult<PageFrom<T, C, W>>;
        try {
          result = await options.page(cursor);
        } catch (error) {
          if (!current()) throw error;
          earlierOwed = false;
          if (afresh) throw error;
          failed(error);
          return false;
        }
        if (!current()) return false;
        if (!result.ok) {
          earlierOwed = false;
          shown(result);
          return false;
        }
        if (cursor === null) said = result.value.about ?? null;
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
        listedNow(items, cursor, said);
        shown({ ok: true, value: items });
      });
    },
  );
  return {
    ...followed,
    earlierFrom,
    more: () => earlierFrom() !== null,
    about,
    readAnew(anew) {
      // Nothing listed before the read is sent, so it reads the first page alone, and no earlier
      // page still out is owed: it asked of what the view asked before.
      if (anew?.keepShown) {
        listed = [];
        earlierOwed = false;
      } else {
        batch(() => {
          listedNow([], null, null);
          forget();
        });
      }
      return followed.read();
    },
  };
}

/**
 * What `followedRead()` keeps for any view. `readWith` reads the view, afresh or the next page of
 * earlier ones, and hands `shown` its tool's answer, or a failed page's, only while `current()`;
 * what never reached the tool it throws, for what the view shows offline, or hands to `failed`.
 */
function follow<V>(
  options: ViewOptions<V>,
  readWith: (
    current: Current,
    shown: (result: ToolResult<V>) => void,
    failed: (error: unknown) => void,
    earlier: boolean,
  ) => Promise<void>,
): FollowedAnswer<V> & { readEarlier: () => Promise<void>; forget: () => void } {
  const live = (options.followsLive ?? true) ? useLive() : null;
  const follows = () => options.followsNow?.() ?? true;
  const [answered, setAnswered] = createSignal<V | null>(null, { equals: false });
  // What the last read found wrong and what the last write was refused, each with its place among
  // the failures, so the one said last shows, and each goes on its own; a read's with how it failed.
  type Fault = { message: string; at: number };
  const [readFault, setReadFault] = createSignal<(Fault & { failure: ReadFailure }) | null>(null);
  const [refusal, setRefusal] = createSignal<Fault | null>(null);
  const [failures, setFailures] = createSignal(0);
  /** The fault said last, so the one shown. */
  const lastSaid = () => {
    const [read, write] = [readFault(), refusal()];
    return read && write ? (read.at > write.at ? read : write) : (read ?? write);
  };
  const problem = () => lastSaid()?.message ?? null;
  const failure = () => {
    const read = readFault();
    return read !== null && lastSaid() === read ? read.failure : null;
  };

  /**
   * A failure said now, counted among the failures: said and counted together (`batch`), so what
   * follows the count reads the failure counted.
   */
  function faultNow(say: (fault: Fault) => void, message: string) {
    batch(() => {
      const at = untrack(failures) + 1;
      setFailures(at);
      say({ message, at });
    });
  }
  const setProblem = (message: string | null) =>
    message === null ? setRefusal(null) : faultNow(setRefusal, message);
  /**
   * A read's failure, told to the view (`onFailed`) with how it failed: the view's to say, unless
   * it hands on one the tool refused (`failureSaidBy`).
   */
  function readFailed(message: string, failure: ReadFailure) {
    const saidBy = failure === "refused" ? options.failureSaidBy : undefined;
    batch(() => {
      faultNow(
        saidBy ? () => saidBy(message) : (fault) => setReadFault({ ...fault, failure }),
        message,
      );
      options.onFailed?.(failure);
    });
  }
  /** A read that never reached the tool: for want of the network, unless Praxis answered it. */
  const unreachedFailed = (error: unknown) =>
    readFailed(
      unreached(options, error),
      failedOtherwise(options, error) ? "unanswered" : "unreachable",
    );

  /** Show a view, what the view keeps beside it changed with it (`onShown`). */
  function show(view: V, offline: boolean) {
    batch(() => {
      setReadFault(null);
      options.onShown?.(offline);
      setAnswered(() => view);
    });
  }

  // The last read sent, while it is out, and whether the live channel brought a change since a read
  // afresh was sent, so one more is owed once that last one ends.
  let lastSent: Promise<void> | null = null;
  let oneMoreOwed = false;

  const latest = latestRead(async (current, earlier: boolean) => {
    // Sent after every change heard so far, a read afresh holds them all. An earlier page alone
    // holds none, so what is owed stays owed.
    if (!earlier) oneMoreOwed = false;
    try {
      await readWith(
        current,
        (result) =>
          result.ok
            ? show(result.value, false)
            : readFailed(options.failedSaid ?? result.error.message, "refused"),
        unreachedFailed,
        earlier,
      );
    } catch (error) {
      if (!current()) return;
      // In a view that says in its own words that Praxis answered with no tool's answer
      // (`unansweredSaid`, `failedSaid`), what it keeps offline stands in for a read only for want
      // of the network: such an answer is a read that failed.
      const offline = error instanceof Unreachable && !failedOtherwise(options, error);
      const held = offline ? (options.offline?.() ?? null) : null;
      if (held === null) return unreachedFailed(error);
      show(held, true);
    }
  });
  /** Send a read, dropping any still out, and once it has ended, shown or failed, the one owed. */
  async function send(earlier: boolean): Promise<void> {
    const mine = latest.read(earlier);
    lastSent = mine;
    try {
      await mine;
    } finally {
      if (lastSent === mine) {
        lastSent = null;
        if (oneMoreOwed && follows()) readUnwaited();
        oneMoreOwed = false;
      }
    }
  }
  /**
   * Read the view for a change the live channel brought, which never waits for it: a fault it throws, which is no
   * failure to say and which no one is waiting for, ends here.
   */
  function readUnwaited() {
    void send(false).catch(() => {});
  }
  const read = () => send(false);

  onMount(async () => {
    if (live) await live.ready;
    await read();
  });
  if (live) {
    const unlisten = live.listen({
      changed(change) {
        if (!follows() || !(options.readAgainOn?.(change) ?? true)) return;
        // With a read out, one more is owed, however many changes come. Sent at once instead, each
        // change's read would drop the one before it, and a steady run of them would show none.
        if (lastSent !== null) oneMoreOwed = true;
        else readUnwaited();
      },
      // Waited on, as each listener's read afresh is: they go one after another, so what the last
      // says of the Offline Copy is what the screen says.
      async readAfresh() {
        if (follows()) await read();
      },
    });
    onCleanup(() => {
      unlisten();
      oneMoreOwed = false;
    });
  }

  return {
    answered,
    problem,
    failure,
    failures,
    setProblem,
    read,
    endRefusal: () => setRefusal(null),
    endFailure: () => setReadFault((fault) => (fault?.failure === "unreachable" ? fault : null)),
    amend(update) {
      latest.changed();
      setAnswered((shown) => update(shown));
    },
    readAnother() {
      setReadFault(null);
      return read();
    },
    readEarlier: () => send(true),
    // Nothing shown, until the next read is.
    forget: () => setAnswered(null),
  };
}

/**
 * What a view says of a read that never reached the tool: in its own words for want of the network,
 * and in its words for a read that failed (`unansweredSaid`, `failedSaid`) where Praxis answered
 * with no tool's answer.
 */
function unreached(options: ViewOptions<unknown>, error: unknown): string {
  const failed = unansweredSaid(options);
  if (error instanceof Unanswered && failed !== undefined) return failed;
  const said = options.unreachedSaid;
  return said === undefined ? unreachableMessage(error) : needsNetwork(error, said);
}

/**
 * Whether a read that never reached the tool failed but for want of the network: Praxis answered it
 * with no tool's answer, in a view that says so in its own words.
 */
function failedOtherwise(options: ViewOptions<unknown>, error: unknown): boolean {
  return error instanceof Unanswered && unansweredSaid(options) !== undefined;
}

/** The view's words for a read Praxis answered with no tool's answer, if it has its own. */
function unansweredSaid(options: ViewOptions<unknown>): string | undefined {
  return options.unansweredSaid ?? options.failedSaid;
}
