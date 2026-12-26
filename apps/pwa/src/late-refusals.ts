import { type Accessor, batch, createSignal, onCleanup } from "solid-js";
import { keptByContext } from "./by-context.ts";
import { changeKey, type NotMade, notDoneWords, offersAgain, sameChange } from "./late-words.ts";
import type { Opened } from "./open-key.ts";
import type { PageChange } from "./page-changes.ts";

/**
 * The late refusals of each Context (section 8.3): a change made from a Task's or a Project's page,
 * refused or left with no answer once neither a page of its record nor the page it was made from
 * is the one shown, or from the column, by a row or its line, once that is gone. Kept here, by
 * Context, and not by the pages or the column: a refusal can come once either has gone, as after a
 * switch of Context, and is said on coming back. A reload loses them.
 */

/** What was not done, then why. */
export type LateSaid = { what: string; why: string };

/** One late refusal, the same object for as long as it is said. */
export type LateRefusal = {
  /** The change refused, to send again. */
  change: PageChange;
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
   * Said on the line by its reason alone first, it is not announced again where it is said either.
   */
  readOut: Accessor<boolean>;
};

/** A change refused, with why. With `mayBeMade`, an earlier try of it had no answer. */
export type RefusedChange = { change: PageChange; why: NotMade; mayBeMade: boolean };

/** What the line said by its reason alone, said late since its column went. */
export type GoneLate = {
  /** One for each change it said was refused. */
  refusals: LateRefusal[];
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
  saysItsOwn: (of: Opened, from: Opened, why: string) => boolean;
};

/** One Context's late refusals. */
export type LateRefusals = {
  /** Those said now, in the order they came. */
  standing: Accessor<LateRefusal[]>;
  /** Called in a panel of pages' setup: its page is the one shown until it is disposed. */
  shows: (page: PageShown) => void;
  /**
   * Called as the Context is shown, until disposed: whether one coming now is seen, and announced
   * where it is said, Attention being shown. One that comes while its Context is not shown is
   * neither.
   */
  seenWhile: (attentionShown: () => boolean) => void;
  /** Whether one said still came, or was refused again, with Attention not shown since. */
  unseen: Accessor<boolean>;
  /** Attention is shown: every one said has been seen. */
  seen: () => void;
  /** What those that came unseen say, still to be read out: given once, to what reads them out. */
  takeUnsaid: () => LateSaid[];
  /** A change is sent from a page. */
  sent: (change: PageChange) => void;
  /**
   * Changes are sent by the line, as an undo or as the Try again of what it says was refused, which
   * is of these from now on, so that it is not overtaken by its own Try again.
   */
  sentByLine: (changes: PageChange[]) => void;
  /**
   * Whether the same change to the same record was sent again since this one, as a title typed anew:
   * tried again, it would put the older over the newer.
   */
  overtaken: (change: PageChange) => boolean;
  /**
   * A change made from the page of `from` was refused: said on that page or its record's, or late.
   * With `mayBeMade`, an earlier try of it had no answer.
   */
  refused: (change: PageChange, from: Opened, why: NotMade, mayBeMade?: boolean) => void;
  /**
   * A change from the column was refused, or several sent together, and the line says so by its
   * reason alone. Returns what to call as the column goes with the line saying it still: each is
   * late from then on, its Try again on its way or not (`out`), and marked and read out only if it
   * was not seen meanwhile.
   */
  saidOnLine: (each: RefusedChange[]) => (out: boolean) => GoneLate;
  /** The person's next change is sent from the column: every one said until now has been heard. */
  end: () => void;
  /** Its Try again is sent, or its answer is in. */
  setOut: (refusal: LateRefusal, out: boolean) => void;
  /** Its Try again was refused too: the new reason takes the old one's place. */
  refusedAgain: (refusal: LateRefusal, why: NotMade) => void;
  /** Its Try again could not be sent yet, and why: it stays offered. */
  notYet: (refusal: LateRefusal, why: string) => void;
  /** Its Try again was made, or its record found gone: it is said no more. */
  goes: (refusal: LateRefusal) => void;
};

/** A late refusal, and what changes it: the store's alone. */
type Kept = LateRefusal & {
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

/** A Context's late refusals, the same for each column drawn for it. */
export const lateRefusalsIn = keptByContext(createLateRefusals);

function createLateRefusals(): LateRefusals {
  const [standing, setStanding] = createSignal<Kept[]>([]);
  let shown: PageShown | null = null;
  let seenNow: (() => boolean) | null = null;
  // Those the line last said by its reason alone: seen as it is, whether they go late or not.
  let onLine: Kept[] = [];
  // The last sent of each change to each record, by its place in the order they were sent.
  const lastSent = new Map<string, number>();
  const sent = (change: PageChange) => void lastSent.set(changeKey(change.sent), change.order);
  const overtaken = (change: PageChange) =>
    (lastSent.get(changeKey(change.sent)) ?? 0) > change.order;
  const offered = (change: PageChange, why: NotMade) =>
    offersAgain(change.sent, why) && !overtaken(change);

  const kept = (refusal: LateRefusal) => standing().find((each) => each === refusal);

  /** One comes, or is refused again. */
  function comes(refusal: Kept) {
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
  function stand(refusal: Kept) {
    const { change } = refusal;
    const older = standing().find((each) => sameChange(each.change.sent, change.sent));
    if (older === undefined) setStanding((all) => [...all, refusal]);
    else if (older.change.order <= change.order) {
      setStanding((all) => all.map((each) => (each === older ? refusal : each)));
    }
  }

  function refused(change: PageChange, from: Opened, why: NotMade, mayBeMade = false) {
    if (shown?.saysItsOwn(change.sent.of, from, why.message)) return;
    stand(newlyRefused({ change, why, mayBeMade }));
  }

  /** A refusal come now, seen or not, that is not said late yet. */
  function newlyRefused({ change, why, mayBeMade }: RefusedChange): Kept {
    const maybe = mayBeMade || why.kind === "no answer";
    const refusal = lateRefusal(change, why, maybe, offered(change, why));
    comes(refusal);
    return refusal;
  }

  function goes(refusal: LateRefusal) {
    if (kept(refusal)) setStanding((all) => all.filter((each) => each !== refusal));
  }

  return {
    standing,
    shows(page) {
      shown = page;
      onCleanup(() => {
        if (shown === page) shown = null;
      });
    },
    seenWhile(attentionShown) {
      seenNow = attentionShown;
      onCleanup(() => {
        if (seenNow === attentionShown) seenNow = null;
      });
    },
    unseen: () => standing().some((each) => each.unseen()),
    seen() {
      batch(() => {
        for (const each of [...standing(), ...onLine]) each.setUnseen(false);
        // Drawn on the line, it is heard there.
        for (const each of onLine) each.setUnsaid(false);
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
    end: () => {
      if (standing().length > 0) setStanding([]);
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

function lateRefusal(change: PageChange, why: NotMade, maybe: boolean, offers: boolean): Kept {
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
