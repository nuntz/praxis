import { type Accessor, batch, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import {
  type Changed,
  type ChangeSent,
  changeKey,
  type NotMade,
  notDoneWords,
  offersAgain,
  sameChange,
} from "./late-words.ts";
import type { Opened } from "./open-key.ts";
import type { PageChange } from "./page-changes.ts";

/**
 * The late refusals of each Context (section 8.3): a change made from a Task's or a Project's page,
 * refused or left with no answer once neither a page of its record nor the page it was made from
 * is the one shown, or from the column, by a row or its line, once that is gone. Kept here, by
 * Context, and not by the pages or the column: a refusal can come once either has gone, as after a
 * switch of Context, and is said on coming back. A reload loses them. The Journal's are kept by the
 * same rules, beside its line (`journal-line.ts`), with no Try again.
 */

/** What was not done, then why. */
export type LateSaid = { what: string; why: string };

/** A change as a refusal of it is kept: what was asked, and its place among those sent. */
export type SentInOrder = { sent: ChangeSent<Changed>; order: number };

/** One late refusal, the same object for as long as it is said. */
export type LateRefusal<C extends SentInOrder = PageChange> = {
  /** The change refused, to send again where that is offered. */
  change: C;
  /** What it says: a new object each time it is refused, the same words too. */
  says: Accessor<LateSaid>;
  /** With no answer to one of its tries, it may have been made, whatever a later one is told. */
  mayBeMade: Accessor<boolean>;
  /** Whether Try again is offered. */
  again: Accessor<boolean>;
  /** Its Try again is on its way. */
  out: Accessor<boolean>;
  /**
   * It came, or was refused again, unseen: the screen's region reads it out, wherever it is said.
   * Said by its reason alone first, or drawn somewhere else since, it is not announced again either.
   */
  readOut: Accessor<boolean>;
};

/** A change refused, with why. With `mayBeMade`, an earlier try of it had no answer. */
export type RefusedChange<C extends SentInOrder = PageChange> = {
  change: C;
  why: NotMade;
  mayBeMade: boolean;
};

/** A refusal said by its reason alone where its change was made, in a column still drawn. */
export type SaidAlone = {
  /** It is said there no more, another thing said in its place or what it was said on closed. */
  ended: () => void;
  /** Whether it is of this change to this record. */
  isOf: (change: ChangeSent<Changed>) => boolean;
};

/** What the line said by its reason alone, said late since its column went. */
export type GoneLate<C extends SentInOrder = PageChange> = {
  /** One for each change it said was refused. */
  refusals: LateRefusal<C>[];
  /**
   * The change sent from the column while the line said it is in: each goes, but for one refused
   * again since, which came after that change.
   */
  end: () => void;
};

/** The page now shown over Attention, where a refusal of its own is said as the page's. */
export type PageShown = {
  /**
   * Say why a change to `of`, made from the page of `from`, was refused, where the page shown is
   * one of `of`'s or the page of `from`: whether it was.
   */
  saysItsOwn: (of: Changed, from: Changed, why: string) => boolean;
};

/** One Context's late refusals, Attention's or the Journal's. */
export type LateRefusals<C extends SentInOrder = PageChange> = {
  /** Those said now, in the order they came. */
  standing: Accessor<LateRefusal<C>[]>;
  /** Called in a panel of pages' setup: its page is the one shown until it is disposed. */
  shows: (page: PageShown) => void;
  /**
   * Say why a change to a record, made from the Journal, was refused late, where that record's own
   * page is the one shown, its column in view: whether it was. On one out of view, as behind a
   * phone's Journal tab, it would be said to nobody.
   */
  saidOnItsPage: (of: Opened, why: NotMade) => boolean;
  /**
   * Called as the Context is shown, until disposed: whether one coming now is seen, and announced
   * where it is said, their column being shown. One that comes while its Context is not shown is
   * neither.
   */
  seenWhile: (columnShown: () => boolean) => void;
  /** Whether one said still came, or was refused again, with their column not shown since. */
  unseen: Accessor<boolean>;
  /** Their column is shown: every one said has been seen. */
  seen: () => void;
  /** What those that came unseen say, still to be read out: given once, to what reads them out. */
  takeUnsaid: () => LateSaid[];
  /** A change is sent from a page. */
  sent: (change: C) => void;
  /**
   * Changes are sent by the line, as an undo or as the Try again of what it says was refused, which
   * is of these from now on, so that it is not overtaken by its own Try again.
   */
  sentByLine: (changes: C[]) => void;
  /**
   * Whether the same change to the same record was sent again since this one, as a title typed anew:
   * tried again, it would put the older over the newer.
   */
  overtaken: (change: C) => boolean;
  /**
   * A change made from the page of `from` was refused: said on that page or its record's, or late.
   * With `mayBeMade`, an earlier try of it had no answer.
   */
  refused: (change: C, from: Changed, why: NotMade, mayBeMade?: boolean) => void;
  /**
   * A change from the column was refused, or several sent together, and the line says so by its
   * reason alone. Returns what to call as the column goes with the line saying it still: each is
   * late from then on, its Try again on its way or not (`out`), and marked and read out only if it
   * was not seen meanwhile.
   */
  saidOnLine: (each: RefusedChange<C>[]) => (out: boolean) => GoneLate<C>;
  /**
   * A change was refused and is said by its reason alone where it was made, several places each
   * saying their own: late once the column goes (`columnGoes`), unless it is said no more by then.
   */
  saidAlone: (refused: RefusedChange<C>) => SaidAlone;
  /**
   * The column goes: what is said by its reason alone still is late from now on, and none said there
   * is announced again as it is drawn on coming back.
   */
  columnGoes: () => void;
  /** Those said are drawn somewhere else from now on, where none is announced again. */
  drawnElsewhere: () => void;
  /** The person's next change is sent from the column: every one said until now has been heard. */
  end: () => void;
  /**
   * The person's next change is sent from a column that ends them only once it is in: call what it
   * gives then. Each one said as it was sent goes, by its reason alone too, whether late since or not.
   */
  endOnceIn: () => () => void;
  /**
   * What a change asked for is so already, with nothing made: a refusal of the same change to the
   * same record is said no more, by its reason alone or late.
   */
  soAlready: (change: ChangeSent<Changed>) => void;
  /** Its Try again is sent, or its answer is in. */
  setOut: (refusal: LateRefusal<C>, out: boolean) => void;
  /** Its Try again was refused too: the new reason takes the old one's place. */
  refusedAgain: (refusal: LateRefusal<C>, why: NotMade) => void;
  /** Its Try again could not be sent yet, and why: it stays offered. */
  notYet: (refusal: LateRefusal<C>, why: string) => void;
  /** Its Try again was made, or its record found gone: it is said no more. */
  goes: (refusal: LateRefusal<C>) => void;
};

/** A late refusal, and what changes it: the store's alone. */
type Kept<C extends SentInOrder> = LateRefusal<C> & {
  /** How many times it was sent and refused, not counting a Try again that could not be sent. */
  timesRefused: number;
  setSays: (says: LateSaid) => void;
  setAgain: (again: boolean) => void;
  setOut: (out: boolean) => void;
  setMayBeMade: (mayBeMade: boolean) => void;
  unseen: Accessor<boolean>;
  setUnseen: (unseen: boolean) => void;
  unsaid: Accessor<boolean>;
  setUnsaid: (unsaid: boolean) => void;
  setReadOut: (readOut: boolean) => void;
};

/** A Context's late refusals in Attention, the same for each column drawn for it. */
export const lateRefusalsIn = keptByContext(() => createLateRefusals<PageChange>());

/** The late refusals of one column of a Context, each with Try again unless `tryAgain` is false. */
export function createLateRefusals<C extends SentInOrder>({
  tryAgain = true,
} = {}): LateRefusals<C> {
  const [standing, setStanding] = createSignal<Kept<C>[]>([]);
  let shown: PageShown | null = null;
  let seenNow: (() => boolean) | null = null;
  // Those the line last said by its reason alone: seen as it is, whether they go late or not.
  let onLine: Kept<C>[] = [];
  // Those said by their reason alone where each was made, until their column goes.
  const alone = new Set<Kept<C>>();
  // The last sent of each change to each record, by its place in the order they were sent.
  const lastSent = new Map<string, number>();
  const sent = (change: C) => void lastSent.set(changeKey(change.sent), change.order);
  const overtaken = (change: C) => (lastSent.get(changeKey(change.sent)) ?? 0) > change.order;
  const offered = (change: C, why: NotMade) =>
    tryAgain && offersAgain(change.sent, why) && !overtaken(change);

  const kept = (refusal: LateRefusal<C>) => standing().find((each) => each === refusal);

  /** One comes, or is refused again. */
  function comes(refusal: Kept<C>) {
    const unseen = !seenNow?.();
    batch(() => {
      refusal.setUnseen(unseen);
      refusal.setUnsaid(unseen);
      refusal.setReadOut(unseen);
    });
  }

  /**
   * Say a refusal late. A newer one of the same change to the same record takes the older's place;
   * one of a change sent before the one said is said already by it.
   */
  function stand(refusal: Kept<C>) {
    const { change } = refusal;
    const older = standing().find((each) => sameChange(each.change.sent, change.sent));
    if (older === undefined) setStanding((all) => [...all, refusal]);
    else if (older.change.order <= change.order) {
      setStanding((all) => all.map((each) => (each === older ? refusal : each)));
    }
  }

  function refused(change: C, from: Changed, why: NotMade, mayBeMade = false) {
    if (shown?.saysItsOwn(change.sent.of, from, why.message)) return;
    stand(newlyRefused({ change, why, mayBeMade }));
  }

  /** A refusal come now, seen or not, that is not said late yet. */
  function newlyRefused({ change, why, mayBeMade }: RefusedChange<C>): Kept<C> {
    const maybe = mayBeMade || why.kind === "no answer";
    const refusal = lateRefusal(change, why, maybe, offered(change, why));
    comes(refusal);
    return refusal;
  }

  function goes(refusal: LateRefusal<C>) {
    if (kept(refusal)) setStanding((all) => all.filter((each) => each !== refusal));
  }

  function drawnElsewhere() {
    batch(() => {
      for (const each of standing()) each.setReadOut(true);
    });
  }

  return {
    standing,
    shows(page) {
      shown = page;
      onCleanup(() => {
        if (shown === page) shown = null;
      });
    },
    saidOnItsPage: (of, why) =>
      seenNow?.() === true && shown?.saysItsOwn(of, of, why.message) === true,
    seenWhile(columnShown) {
      seenNow = columnShown;
      onCleanup(() => {
        if (seenNow === columnShown) seenNow = null;
      });
    },
    unseen: () => standing().some((each) => each.unseen()),
    seen() {
      batch(() => {
        for (const each of [...standing(), ...onLine, ...alone]) each.setUnseen(false);
        // Drawn on the line, or where it was made, it is heard there.
        for (const each of [...onLine, ...alone]) each.setUnsaid(false);
      });
    },
    takeUnsaid() {
      const unsaid = standing().filter((each) => each.unsaid());
      batch(() => {
        for (const each of unsaid) each.setUnsaid(false);
      });
      return unsaid.map((each) => each.says());
    },
    sent,
    sentByLine(changes) {
      for (const change of changes) {
        sent(change);
        const tried = onLine.find((each) => sameChange(each.change.sent, change.sent));
        if (tried) tried.change = change;
      }
    },
    overtaken,
    refused,
    saidOnLine(each) {
      const refusals = each.map(newlyRefused);
      onLine = refusals;
      return (out) => {
        if (onLine === refusals) onLine = [];
        batch(() => {
          for (const refusal of refusals) {
            refusal.setReadOut(true);
            refusal.setOut(out);
            // Sent again since from its record's page, as put in another Project.
            if (overtaken(refusal.change)) refusal.setAgain(false);
            stand(refusal);
          }
        });
        const times = refusals.map((refusal) => refusal.timesRefused);
        return {
          refusals,
          end() {
            const notSince = refusals.filter((each, at) => each.timesRefused === times[at]);
            batch(() => notSince.forEach(goes));
          },
        };
      };
    },
    saidAlone(refusal) {
      const said = newlyRefused(refusal);
      alone.add(said);
      return {
        ended: () => void alone.delete(said),
        isOf: (change) => sameChange(said.change.sent, change),
      };
    },
    columnGoes() {
      batch(() => {
        for (const refusal of alone) stand(refusal);
        drawnElsewhere();
      });
      alone.clear();
    },
    drawnElsewhere,
    end: () => {
      if (standing().length > 0) setStanding([]);
    },
    endOnceIn() {
      const heard = [...standing(), ...alone];
      return () =>
        batch(() => {
          for (const each of heard) {
            alone.delete(each);
            goes(each);
          }
        });
    },
    soAlready(change) {
      for (const each of alone) if (sameChange(each.change.sent, change)) alone.delete(each);
      standing()
        .filter((each) => sameChange(each.change.sent, change))
        .forEach(goes);
    },
    setOut: (refusal, out) => kept(refusal)?.setOut(out),
    refusedAgain(refusal, why) {
      const mayBeMade = refusal.mayBeMade() || why.kind === "no answer";
      const said = kept(refusal);
      // Ended by the person's next change, or replaced, while its Try again was out: refused since,
      // it is said as any refusal that comes now.
      if (!said) return refused(refusal.change, refusal.change.sent.of, why, mayBeMade);
      if (why.kind !== "not sent") said.timesRefused += 1;
      batch(() => {
        said.setMayBeMade(mayBeMade);
        said.setSays({ what: notDoneWords(said.change.sent, mayBeMade), why: why.message });
        said.setAgain(offered(said.change, why));
        comes(said);
      });
    },
    notYet(refusal, why) {
      const said = kept(refusal);
      if (!said) return;
      batch(() => {
        said.setSays({ what: said.says().what, why });
        // A new reason, announced as any other: where it is said, though the last was read out.
        comes(said);
      });
    },
    goes,
  };
}

function lateRefusal<C extends SentInOrder>(
  change: C,
  why: NotMade,
  maybe: boolean,
  offers: boolean,
): Kept<C> {
  const [says, setSays] = createSignal({
    what: notDoneWords(change.sent, maybe),
    why: why.message,
  });
  const [mayBeMade, setMayBeMade] = createSignal(maybe);
  const [again, setAgain] = createSignal(offers);
  const [out, setOut] = createSignal(false);
  const [unseen, setUnseen] = createSignal(false);
  const [unsaid, setUnsaid] = createSignal(false);
  const [readOut, setReadOut] = createSignal(false);
  return {
    change,
    timesRefused: 1,
    says,
    setSays,
    mayBeMade,
    setMayBeMade,
    again,
    setAgain,
    out,
    setOut,
    unseen,
    setUnseen,
    unsaid,
    setUnsaid,
    readOut,
    setReadOut,
  };
}
