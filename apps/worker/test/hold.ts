/**
 * What a test holds, from both ends. The test keeps `hold`: `reached` settles once something waits
 * at it, and `release` lets it go. What is held calls `wait`.
 */
export function newHold(): {
  hold: { reached: Promise<void>; release: () => void };
  wait: () => Promise<void>;
} {
  let reach = () => {};
  let release = () => {};
  const reached = new Promise<void>((resolve) => {
    reach = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    hold: { reached, release },
    wait: () => {
      reach();
      return released;
    },
  };
}
