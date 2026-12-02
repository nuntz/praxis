import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A test that draws from seeded() runs many orderings or edits, well inside the default 5s on a
// laptop and past it on a slow CI runner, so it sets SEEDED_TIMEOUT (CODING_STANDARDS.md). This
// holds each file that draws from it to one SEEDED_TIMEOUT for each draw: a test calls seeded()
// itself, or a helper of its file does once for each test that runs it.

const repo = join(import.meta.dir, "..");

/** How many of a file's draws from seeded() have no SEEDED_TIMEOUT beside them. */
function untimed(source: string): number {
  if (!/import \{[^}]*\bseeded\b[^}]*\} from "[^"]*\/seeded\.ts"/.test(source)) return 0;
  const draws = source.match(/\bseeded\(/g)?.length ?? 0;
  const timeouts = source.match(/\btimeout: SEEDED_TIMEOUT\b/g)?.length ?? 0;
  return Math.max(0, draws - timeouts);
}

describe("a test drawing from seeded()", () => {
  test("sets SEEDED_TIMEOUT for each draw, in every file that draws", () => {
    // This file draws nothing: its own samples below name seeded() only as text.
    const files = Bun.spawnSync(["git", "ls-files", "*.test.ts"], { cwd: repo })
      .stdout.toString()
      .split("\n")
      .filter((file) => file && file !== "lint/seeded-timeout.test.ts");
    const short = files
      .map((file) => ({ file, untimed: untimed(readFileSync(join(repo, file), "utf8")) }))
      .filter((each) => each.untimed > 0);

    expect(files.length).toBeGreaterThan(0);
    expect(short).toEqual([]);
  });

  test("goes red on a draw with no timeout, and leaves a seeded() of a file's own alone", () => {
    const imported = 'import { SEEDED_TIMEOUT, seeded } from "../../domain/test/seeded.ts";';
    const timed = 'test("a", { timeout: SEEDED_TIMEOUT }, () => seeded(1));';
    const bare = 'test("b", () => seeded(2));';

    expect(untimed([imported, timed].join("\n"))).toBe(0);
    expect(untimed([imported, timed, bare].join("\n"))).toBe(1);
    expect(untimed(["async function seeded() {}", bare].join("\n"))).toBe(0);
  });
});
