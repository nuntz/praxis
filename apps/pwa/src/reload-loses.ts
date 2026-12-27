import { createMemo, createRoot, createSignal, onCleanup } from "solid-js";

// What a reload would lose (section 8.8): one register of the screen, which every holder of work
// only this screen holds, unsaved and unsendable, joins with one call, `reloadLoses`, and the
// Release button's box reads live. The box never names a holder itself: each gives its own line.
// The screen with no network and no Offline Copy is one too, since the new screen opens with
// neither the Journal nor Attention until the network is back.

/** One thing only this screen holds, as its line in the box says it. */
export type Loss = {
  /** Its line's words. */
  says: string;
  /**
   * A thing a reload takes away only for a while, as the Journal with no network and no Offline
   * Copy: the box says it after the rest, apart.
   */
  forAWhile?: true;
  /**
   * What ends it, for a thing a reload ends rather than loses, as a Call: the box offers to end it
   * and reload, and its line goes on with `offer`.
   */
  ends?: { offer: string; end: () => Promise<void> };
};

/** What a holder holds now: its line, or lines, or null while it holds nothing a reload would lose. */
type Holding = () => Loss | string | string[] | null;

const [holders, setHolders] = createSignal<readonly Holding[]>([]);

/**
 * Join the register for as long as the caller's owner lives, as a component does while it is
 * shown: `holding` gives the holder's line while it holds something a reload would lose, and null
 * once it does not, read live. Called once, as the holder is made.
 */
export function reloadLoses(holding: Holding): void {
  setHolders((all) => [...all, holding]);
  onCleanup(() => setHolders((all) => all.filter((each) => each !== holding)));
}

/**
 * What a reload would lose now, each thing once, in the order its holder joined: two holders with
 * the same words, as two fields typed into in Settings, are one line.
 */
export const whatReloadLoses = createRoot(() =>
  createMemo(() => {
    const lines = new Map<string, Loss>();
    for (const holding of holders()) {
      const held = holding();
      if (held === null) continue;
      for (const each of Array.isArray(held) ? held : [held]) {
        const loss = typeof each === "string" ? { says: each } : each;
        if (!lines.has(loss.says)) lines.set(loss.says, loss);
      }
    }
    return [...lines.values()];
  }),
);

/** Where a line's thing is kept: in another Context, named, or in the one shown, which is not. */
export const keptIn = (context: string | null) => (context === null ? "" : ` in ${context}`);
