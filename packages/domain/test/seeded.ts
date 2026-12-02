/**
 * A seeded source of numbers in [0, 1) (mulberry32), so every run draws the same: what a test over
 * orderings or edits draws from (CODING_STANDARDS.md, Reads and changes).
 */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * How long a test that draws from seeded() may take: many runs of many steps, well inside the
 * default 5s on a laptop and past it on a slow CI runner, as the seeded undo test in
 * apps/worker/test/standing.test.ts was once at 6.3s. Each such test sets it (CODING_STANDARDS.md).
 */
export const SEEDED_TIMEOUT = 60_000;
