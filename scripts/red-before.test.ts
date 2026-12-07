import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ran, redBefore } from "./red-before";

let repo: string;

function git(...args: string[]) {
  const out = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr}`);
  return out.stdout.trim();
}

/** A repo whose first commit holds `a.ts` as "old a", with "new a" in the working tree. */
beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "red-before-test-"));
  git("init", "--quiet");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  writeFileSync(join(repo, "a.ts"), "old a\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "base");
  writeFileSync(join(repo, "a.ts"), "new a\n");
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
  rmSync(aside(), { recursive: true, force: true });
});

const read = (file: string) => readFileSync(join(repo, file), "utf8");

/** Where the files are copied aside: a folder that does not yet exist, inside the test's. */
const aside = () => join(repo, "..", `${repo.split("/").pop()}-aside`);

test("a run with a journey failed is red, run on the file at the rev, and the file is put back", async () => {
  let seen = "";
  const outcome = await redBefore(
    { rev: "HEAD", files: ["a.ts"], args: [], cwd: repo, aside: aside() },
    () => {
      seen = read("a.ts");
      return {
        exited: Promise.resolve({ code: 1, failed: ["e2e/a.spec.ts:3:1"] }),
        interrupt() {},
      };
    },
  );
  expect(seen).toBe("old a\n");
  expect(outcome).toEqual({ kind: "red", failed: ["e2e/a.spec.ts:3:1"] });
  expect(read("a.ts")).toBe("new a\n");
});

/** A run that ends at once as given, and records the files it saw. */
function ending(ran: { code: number | null; failed?: string[] }, saw?: (file: string) => void) {
  return () => {
    saw?.(read("a.ts"));
    return { exited: Promise.resolve({ failed: [], ...ran }), interrupt() {} };
  };
}

test("a run that passed is green, and the file is put back", async () => {
  const outcome = await redBefore(
    { rev: "HEAD", files: ["a.ts"], args: [], cwd: repo, aside: aside() },
    ending({ code: 0 }),
  );
  expect(outcome).toEqual({ kind: "green" });
  expect(read("a.ts")).toBe("new a\n");
});

test("a run that failed with no journey failed is neither red nor green", async () => {
  const outcome = await redBefore(
    { rev: "HEAD", files: ["a.ts"], args: [], cwd: repo, aside: aside() },
    ending({ code: 1 }),
  );
  expect(outcome).toEqual({ kind: "no journey failed", code: 1 });
  expect(read("a.ts")).toBe("new a\n");
});

test("a run that throws puts the file back, and the throw goes on", async () => {
  const asked = { rev: "HEAD", files: ["a.ts"], args: [], cwd: repo, aside: aside() };
  const rejecting = () => ({ exited: Promise.reject(new Error("crashed")), interrupt() {} });
  await expect(redBefore(asked, rejecting)).rejects.toThrow("crashed");
  expect(read("a.ts")).toBe("new a\n");
  const throwing = () => {
    throw new Error("never started");
  };
  await expect(redBefore(asked, throwing)).rejects.toThrow("never started");
  expect(read("a.ts")).toBe("new a\n");
});

test("a file new since the rev is taken away for the run and put back after", async () => {
  writeFileSync(join(repo, "b.ts"), "new b\n");
  let there = true;
  const outcome = await redBefore(
    { rev: "HEAD", files: ["a.ts", "b.ts"], args: [], cwd: repo, aside: aside() },
    ending({ code: 1, failed: ["e2e/b.spec.ts:1:1"] }, () => {
      there = existsSync(join(repo, "b.ts"));
    }),
  );
  expect(there).toBe(false);
  expect(outcome.kind).toBe("red");
  expect(read("b.ts")).toBe("new b\n");
  expect(read("a.ts")).toBe("new a\n");
});

test("it refuses to start while a named file has staged changes, and touches nothing", async () => {
  git("add", "a.ts");
  writeFileSync(join(repo, "a.ts"), "newer a\n");
  let started = false;
  const asked = { rev: "HEAD", files: ["a.ts"], args: [], cwd: repo, aside: aside() };
  await expect(
    redBefore(asked, () => {
      started = true;
      return ending({ code: 1 })();
    }),
  ).rejects.toThrow("a.ts has staged changes");
  expect(started).toBe(false);
  expect(read("a.ts")).toBe("newer a\n");
  expect(git("diff", "--cached", "--name-only")).toBe("a.ts");
});

test("it refuses a file that is neither at the rev nor in the tree, as a misspelt name would be", async () => {
  const asked = { rev: "HEAD", files: ["a.ts", "a.tsx"], args: [], cwd: repo, aside: aside() };
  await expect(redBefore(asked, ending({ code: 0 }))).rejects.toThrow(
    "a.tsx is neither at HEAD nor in the working tree",
  );
  expect(read("a.ts")).toBe("new a\n");
});

test("an interrupt is passed to the run, and once it stops the file is put back", async () => {
  const signals = new EventEmitter();
  let interrupted = 0;
  let stop = (_: Ran) => {};
  const running = redBefore(
    { rev: "HEAD", files: ["a.ts"], args: [], cwd: repo, aside: aside() },
    () => {
      const exited = new Promise<Ran>((resolve) => {
        stop = resolve;
      });
      return { exited, interrupt: () => interrupted++ };
    },
    signals,
  );
  await Bun.sleep(0);
  signals.emit("SIGINT");
  expect(interrupted).toBe(1);
  expect(read("a.ts")).toBe("old a\n");
  stop({ code: 130, failed: ["e2e/a.spec.ts:3:1"] });
  expect(await running).toEqual({ kind: "interrupted" });
  expect(read("a.ts")).toBe("new a\n");
  expect(signals.listenerCount("SIGINT") + signals.listenerCount("SIGTERM")).toBe(0);
});

test("each file is copied aside while the run is out, mode and all, and the copies go once put back", async () => {
  mkdirSync(join(repo, "e2e"));
  writeFileSync(join(repo, "e2e", "c.sh"), "new c");
  chmodSync(join(repo, "e2e", "c.sh"), 0o755);
  let copied = "";
  const outcome = await redBefore(
    { rev: "HEAD", files: ["a.ts", "e2e/c.sh"], args: [], cwd: repo, aside: aside() },
    ending({ code: 0 }, () => {
      copied =
        readFileSync(join(aside(), "a.ts"), "utf8") +
        readFileSync(join(aside(), "e2e", "c.sh"), "utf8");
    }),
  );
  expect(outcome).toEqual({ kind: "green" });
  expect(copied).toBe("new a\nnew c");
  expect(read("e2e/c.sh")).toBe("new c");
  expect(statSync(join(repo, "e2e", "c.sh")).mode & 0o777).toBe(0o755);
  expect(existsSync(aside())).toBe(false);
});
