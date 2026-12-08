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
import { type JourneysEnded, redBefore } from "./red-before";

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

/** Where the files are copied aside: a folder that does not yet exist, beside the test's repo. */
const aside = () => join(repo, "..", `${repo.split("/").pop()}-aside`);

/** These files, as they stand at the repo's first commit, with no Playwright args. */
const asked = (...files: string[]) => ({ rev: "HEAD", files, args: [], cwd: repo, aside: aside() });

/**
 * Journeys that end at once as given, keeping what `a.ts` held while they ran in `during.a`, so a
 * test ending on the file put back shows it was swapped first.
 */
function ending(ended: { code: number | null; failed?: string[] }, saw?: () => void) {
  const during = { a: "" };
  const start = () => {
    during.a = read("a.ts");
    saw?.();
    return { ended: Promise.resolve({ failed: [], ...ended }), interrupt() {} };
  };
  return { start, during };
}

test("a run with a journey failed is red, run on the file at the rev, and the file is put back", async () => {
  const { start, during } = ending({ code: 1, failed: ["e2e/a.spec.ts:3:1"] });
  const outcome = await redBefore(asked("a.ts"), start);
  expect(during.a).toBe("old a\n");
  expect(outcome).toEqual({ kind: "red", failed: ["e2e/a.spec.ts:3:1"] });
  expect(read("a.ts")).toBe("new a\n");
});

test("a run that passed is green, and the file is put back", async () => {
  const { start, during } = ending({ code: 0 });
  const outcome = await redBefore(asked("a.ts"), start);
  expect(during.a).toBe("old a\n");
  expect(outcome).toEqual({ kind: "green" });
  expect(read("a.ts")).toBe("new a\n");
});

test("a run that failed with no journey failed is neither red nor green", async () => {
  const { start, during } = ending({ code: 1 });
  const outcome = await redBefore(asked("a.ts"), start);
  expect(during.a).toBe("old a\n");
  expect(outcome).toEqual({ kind: "no journey failed", code: 1 });
  expect(read("a.ts")).toBe("new a\n");
});

test("a run that throws puts the file back, and the throw goes on", async () => {
  let during = "";
  const rejecting = () => {
    during = read("a.ts");
    return { ended: Promise.reject(new Error("crashed")), interrupt() {} };
  };
  await expect(redBefore(asked("a.ts"), rejecting)).rejects.toThrow("crashed");
  expect(during).toBe("old a\n");
  expect(read("a.ts")).toBe("new a\n");

  during = "";
  const throwing = () => {
    during = read("a.ts");
    throw new Error("never started");
  };
  await expect(redBefore(asked("a.ts"), throwing)).rejects.toThrow("never started");
  expect(during).toBe("old a\n");
  expect(read("a.ts")).toBe("new a\n");
});

test("a file new since the rev is taken away for the run and put back after", async () => {
  writeFileSync(join(repo, "b.ts"), "new b\n");
  let there = true;
  const { start } = ending({ code: 1, failed: ["e2e/b.spec.ts:1:1"] }, () => {
    there = existsSync(join(repo, "b.ts"));
  });
  const outcome = await redBefore(asked("a.ts", "b.ts"), start);
  expect(there).toBe(false);
  expect(outcome.kind).toBe("red");
  expect(read("b.ts")).toBe("new b\n");
  expect(read("a.ts")).toBe("new a\n");
});

test("a file gone since the rev with its folder is written there for the run, and both go after", async () => {
  mkdirSync(join(repo, "gone"));
  writeFileSync(join(repo, "gone", "d.ts"), "old d\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "d");
  rmSync(join(repo, "gone"), { recursive: true });
  let during = "";
  const { start } = ending({ code: 0 }, () => {
    during = read("gone/d.ts");
  });
  expect(await redBefore(asked("gone/d.ts"), start)).toEqual({ kind: "green" });
  expect(during).toBe("old d\n");
  expect(existsSync(join(repo, "gone"))).toBe(false);
});

test("it refuses to start while a named file has staged changes, and touches nothing", async () => {
  git("add", "a.ts");
  writeFileSync(join(repo, "a.ts"), "newer a\n");
  let started = false;
  const { start } = ending({ code: 1 }, () => {
    started = true;
  });
  await expect(redBefore(asked("a.ts"), start)).rejects.toThrow("a.ts has staged changes");
  expect(started).toBe(false);
  expect(read("a.ts")).toBe("newer a\n");
  expect(git("diff", "--cached", "--name-only")).toBe("a.ts");
});

test("a rev git does not know is refused before any file is touched, never read as files new since it", async () => {
  const { start } = ending({ code: 1, failed: ["e2e/a.spec.ts:3:1"] });
  await expect(redBefore({ ...asked("a.ts"), rev: "mastr" }, start)).rejects.toThrow(
    "mastr is no commit git knows",
  );
  expect(read("a.ts")).toBe("new a\n");
});

test("a file outside the repo is refused", async () => {
  const { start } = ending({ code: 0 });
  await expect(redBefore(asked("../elsewhere.ts"), start)).rejects.toThrow(
    "../elsewhere.ts is outside the repo",
  );
});

test("a file named from a folder of the repo is copied aside by its path from the top", async () => {
  mkdirSync(join(repo, "sub"));
  let copied = "";
  const { start, during } = ending({ code: 0 }, () => {
    copied = readFileSync(join(aside(), "a.ts"), "utf8");
  });
  const outcome = await redBefore({ ...asked("../a.ts"), cwd: join(repo, "sub") }, start);
  expect(outcome).toEqual({ kind: "green" });
  expect(during.a).toBe("old a\n");
  expect(copied).toBe("new a\n");
  expect(read("a.ts")).toBe("new a\n");
});

test("a folder named as a file is refused, whether at the rev or in the tree", async () => {
  mkdirSync(join(repo, "kept"));
  writeFileSync(join(repo, "kept", "k.ts"), "k\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "kept");
  const { start } = ending({ code: 0 });
  await expect(redBefore(asked("kept"), start)).rejects.toThrow("kept is a folder");
  rmSync(join(repo, "kept"), { recursive: true });
  await expect(redBefore(asked("kept"), start)).rejects.toThrow("kept is a folder at HEAD");
  expect(existsSync(join(repo, "kept"))).toBe(false);
});

test("a name with a glob's marks in it is checked for staged changes as itself", async () => {
  writeFileSync(join(repo, "[id].ts"), "old id\n");
  writeFileSync(join(repo, "i.ts"), "old i\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "id");
  writeFileSync(join(repo, "[id].ts"), "new id\n");
  writeFileSync(join(repo, "i.ts"), "new i\n");
  git("add", "i.ts");
  let during = "";
  const { start } = ending({ code: 0 }, () => {
    during = read("[id].ts");
  });
  expect(await redBefore(asked("[id].ts"), start)).toEqual({ kind: "green" });
  expect(during).toBe("old id\n");
  expect(read("[id].ts")).toBe("new id\n");
});

test("the journeys are run with no retries, and asking for some is refused", async () => {
  let given: string[] = [];
  const outcome = await redBefore({ ...asked("a.ts"), args: ["e2e/a.spec.ts"] }, (args) => {
    given = args;
    return { ended: Promise.resolve({ code: 0, failed: [] }), interrupt() {} };
  });
  expect(outcome).toEqual({ kind: "green" });
  expect(given).toEqual(["e2e/a.spec.ts", "--retries=0"]);
  const { start } = ending({ code: 0 });
  await expect(redBefore({ ...asked("a.ts"), args: ["--retries=2"] }, start)).rejects.toThrow(
    "--retries",
  );
});

test("journey code named as a file, a journey or a helper it calls, is refused before any file is touched, since the run would show the journeys before it", async () => {
  mkdirSync(join(repo, "e2e/nested"), { recursive: true });
  writeFileSync(join(repo, "e2e/nested/rows.spec.ts"), "new journey\n");
  writeFileSync(join(repo, "e2e/fixtures.ts"), "new helper\n");
  const { start } = ending({ code: 0 });
  for (const journeyCode of ["e2e/nested/rows.spec.ts", "e2e/fixtures.ts"]) {
    await expect(redBefore(asked("a.ts", journeyCode), start)).rejects.toThrow(
      `${journeyCode} is journey code: name the files the change made, and the journeys run as they are now`,
    );
  }
  expect(read("a.ts")).toBe("new a\n");
});

test("it refuses a file that is neither at the rev nor in the tree, as a misspelt name would be", async () => {
  const { start } = ending({ code: 0 });
  await expect(redBefore(asked("a.ts", "a.tsx"), start)).rejects.toThrow(
    "a.tsx is neither at HEAD nor in the working tree",
  );
  expect(read("a.ts")).toBe("new a\n");
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  test(`a ${signal} is passed to the run, and once it stops every file is put back`, async () => {
    writeFileSync(join(repo, "b.ts"), "new b\n");
    const signals = new EventEmitter();
    let interrupted = 0;
    let stop = (_: JourneysEnded) => {};
    const running = redBefore(
      asked("a.ts", "b.ts"),
      () => {
        const ended = new Promise<JourneysEnded>((resolve) => {
          stop = resolve;
        });
        return { ended, interrupt: () => interrupted++ };
      },
      signals,
    );
    await Bun.sleep(0);
    signals.emit(signal);
    expect(interrupted).toBe(1);
    expect(read("a.ts")).toBe("old a\n");
    expect(existsSync(join(repo, "b.ts"))).toBe(false);
    stop({ code: 130, failed: ["e2e/a.spec.ts:3:1"] });
    expect(await running).toEqual({ kind: "interrupted" });
    expect(read("a.ts")).toBe("new a\n");
    expect(read("b.ts")).toBe("new b\n");
    expect(signals.eventNames()).toEqual([]);
  });
}

test("each file is copied aside while the run is out, mode and all, and the copies go once put back", async () => {
  mkdirSync(join(repo, "bin"));
  writeFileSync(join(repo, "bin", "c.sh"), "new c");
  chmodSync(join(repo, "bin", "c.sh"), 0o755);
  let copied = "";
  const { start } = ending({ code: 0 }, () => {
    copied =
      readFileSync(join(aside(), "a.ts"), "utf8") +
      readFileSync(join(aside(), "bin", "c.sh"), "utf8");
  });
  const outcome = await redBefore(asked("a.ts", "bin/c.sh"), start);
  expect(outcome).toEqual({ kind: "green" });
  expect(copied).toBe("new a\nnew c");
  expect(read("bin/c.sh")).toBe("new c");
  expect(statSync(join(repo, "bin", "c.sh")).mode & 0o777).toBe(0o755);
  expect(existsSync(aside())).toBe(false);
});
