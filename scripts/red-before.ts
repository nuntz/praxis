import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { failuresIn, grouped } from "./journey-failures";

/**
 * Shows a journey goes red on the code before a change: each named file is written as it stands
 * at a rev, the journeys are run, and every file is put back, whatever way the run ends. A pull
 * request lists each new assertion shown red so (CODING_STANDARDS.md, on journeys that race).
 *
 *   bun scripts/red-before.ts <rev> <file>… -- <playwright args>
 *
 * It exits 0 only when the run was red, since red is what it is asked to show.
 */

/** What a run of the journeys ended with: its exit code and the journeys that failed in it. */
export interface Ran {
  code: number | null;
  failed: string[];
}

/** A run of the journeys under way. */
export interface Run {
  exited: Promise<Ran>;
  /** Asks the run to stop, as Ctrl+C in its terminal would. */
  interrupt(): void;
}

export interface Asked {
  rev: string;
  files: string[];
  /** Passed to `bun run test:e2e`. */
  args: string[];
  /** Somewhere in the repo; the files are named from here. */
  cwd: string;
  /**
   * A folder of its own the files are copied into while the run is out, so a run killed before
   * putting them back leaves them there. Taken away once every file is back.
   */
  aside: string;
}

/**
 * How the run went on the code before. A run that failed with no journey failed, as one whose
 * server never started or whose filter matched nothing, shows nothing red.
 */
export type Outcome =
  | { kind: "red"; failed: string[] }
  | { kind: "green" }
  | { kind: "no journey failed"; code: number | null }
  | { kind: "interrupted" };

/** Where the stop signals come from: the process, or a test's emitter. */
export interface Signals {
  on(signal: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(signal: "SIGINT" | "SIGTERM", listener: () => void): unknown;
}

function git(cwd: string, ...args: string[]): Buffer {
  const out = spawnSync("git", args, { cwd, maxBuffer: 1 << 30 });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.toString().trim()}`);
  return out.stdout;
}

/** A file's bytes as it stands at `rev`, or null where it did not exist. */
function atRev(cwd: string, rev: string, file: string): Buffer | null {
  const there = spawnSync("git", ["cat-file", "-e", `${rev}:./${file}`], { cwd });
  return there.status === 0 ? git(cwd, "show", `${rev}:./${file}`) : null;
}

/** Makes a file hold these bytes, or takes it away for null. */
function put(path: string, bytes: Buffer | null) {
  if (bytes === null) rmSync(path, { force: true });
  else writeFileSync(path, bytes);
}

/**
 * Puts each file back from its copy aside, or takes it away where it was not there, then takes the
 * copies away. A file that cannot be put back leaves the copies, and says where they are.
 */
function putBack(files: string[], there: boolean[], cwd: string, aside: string) {
  const unput: string[] = [];
  files.forEach((file, i) => {
    try {
      if (there[i]) copyFileSync(join(aside, file), join(cwd, file));
      else rmSync(join(cwd, file), { force: true });
    } catch (error) {
      unput.push(`${file}: ${(error as Error).message}`);
    }
  });
  if (unput.length > 0) {
    throw new Error(`Not put back, copies kept in ${aside}:\n${unput.join("\n")}`);
  }
  rmSync(aside, { recursive: true, force: true });
}

export async function redBefore(
  asked: Asked,
  start: (args: string[]) => Run,
  signals: Signals = process,
): Promise<Outcome> {
  const { rev, files, args, cwd, aside } = asked;
  for (const file of files) {
    // The index is left alone, so a staged change would stay staged under the old words.
    const staged = spawnSync("git", ["diff", "--cached", "--quiet", "--", file], { cwd });
    if (staged.status !== 0) throw new Error(`${file} has staged changes; commit or unstage them`);
  }
  const there = files.map((file) => existsSync(join(cwd, file)));
  const before = files.map((file) => atRev(cwd, rev, file));
  files.forEach((file, i) => {
    if (!there[i] && before[i] === null) {
      throw new Error(`${file} is neither at ${rev} nor in the working tree`);
    }
  });
  // A stop asked for while the run is out is passed to it, and the files are put back once it ends.
  let interrupted = false;
  let run: Run | undefined;
  const stop = () => {
    interrupted = true;
    run?.interrupt();
  };
  signals.on("SIGINT", stop);
  signals.on("SIGTERM", stop);
  // Copied with its mode, as a script's is, by copyFileSync.
  files.forEach((file, i) => {
    if (!there[i]) return;
    mkdirSync(dirname(join(aside, file)), { recursive: true });
    copyFileSync(join(cwd, file), join(aside, file));
  });
  try {
    files.forEach((file, i) => {
      put(join(cwd, file), before[i] ?? null);
    });
    run = start(args);
    const ran = await run.exited;
    if (interrupted) return { kind: "interrupted" };
    if (ran.code === 0) return { kind: "green" };
    if (ran.failed.length === 0) return { kind: "no journey failed", code: ran.code };
    return { kind: "red", failed: ran.failed };
  } finally {
    signals.off("SIGINT", stop);
    signals.off("SIGTERM", stop);
    putBack(files, there, cwd, aside);
  }
}

/**
 * `bun run test:e2e` with these args, in a process group of its own: Ctrl+C reaches this script
 * alone, which passes one SIGINT to the whole group, Playwright and its server both, and puts the
 * files back once it has stopped. Its output folder is named, so its failures are read from there.
 */
function journeys(root: string, args: string[]): Run {
  const stamp = `red-before-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const child = Bun.spawn(["bun", "run", "test:e2e", ...args], {
    cwd: root,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
    detached: true,
    env: { ...process.env, PRAXIS_E2E_RUN: stamp },
  });
  const output = join(root, process.env.CI ? "test-results" : `test-results/${stamp}`);
  const exited = child.exited.then((code): Ran => {
    const failures = existsSync(output) ? failuresIn(output) : [];
    const failed = grouped(failures).map(({ key, repeats }) => `${key}  (${repeats.join(" ")})`);
    return { code, failed };
  });
  return {
    exited,
    interrupt() {
      try {
        process.kill(-child.pid, "SIGINT");
      } catch {
        // The group has gone already: the run is ending of itself.
      }
    },
  };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const dash = argv.indexOf("--");
  const [rev, ...files] = dash === -1 ? argv : argv.slice(0, dash);
  const args = dash === -1 ? [] : argv.slice(dash + 1);
  if (!rev || files.length === 0) {
    console.error("bun scripts/red-before.ts <rev> <file>… -- <playwright args>");
    process.exit(2);
  }
  const root = git(process.cwd(), "rev-parse", "--show-toplevel").toString().trim();
  const aside = mkdtempSync(join(tmpdir(), "red-before-"));
  console.log(`[red-before] ${files.join(", ")} as at ${rev}; copies aside in ${aside}`);
  try {
    const outcome = await redBefore({ rev, files, args, cwd: process.cwd(), aside }, (a) =>
      journeys(root, a),
    );
    console.log(`[red-before] ${files.length === 1 ? "the file is" : "every file is"} back`);
    if (outcome.kind === "red") {
      console.log(`[red-before] red on ${rev}:\n${outcome.failed.map((f) => `  ${f}`).join("\n")}`);
      process.exit(0);
    }
    if (outcome.kind === "green") {
      console.log(`[red-before] green on ${rev}: every journey run passed`);
      process.exit(1);
    }
    if (outcome.kind === "interrupted") {
      console.log("[red-before] interrupted: neither red nor green");
      process.exit(130);
    }
    console.log(
      `[red-before] neither red nor green: the run exited ${outcome.code} with no journey failed`,
    );
    process.exit(2);
  } catch (error) {
    console.error(`[red-before] ${(error as Error).message}`);
    // A refusal copied nothing; a file not put back left its copy, and the folder stays.
    try {
      rmdirSync(aside);
    } catch {}
    process.exit(2);
  }
}
