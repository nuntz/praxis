import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { outputFolder } from "../e2e/output-folder";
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
export interface JourneysEnded {
  code: number | null;
  failed: string[];
}

/** A run of the journeys under way. */
export interface JourneysRunning {
  ended: Promise<JourneysEnded>;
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

/** The signals that stop the run: Ctrl+C, a kill, and the terminal closed. */
const stopSignals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
type StopSignal = (typeof stopSignals)[number];

/** Where the stop signals come from: the process, or a test's emitter. */
export interface Signals {
  on(signal: StopSignal, listener: () => void): unknown;
  off(signal: StopSignal, listener: () => void): unknown;
}

/**
 * One named file: its name as given, its path from the repo's top (which names its copy aside),
 * its path on disk, whether the tree holds it now, and its bytes at the rev, if any.
 */
interface Swapped {
  file: string;
  fromTop: string;
  path: string;
  there: boolean;
  before: Buffer | null;
  /** The first folder made to write it for the run, taken away with it after. */
  made?: string | undefined;
}

function git(cwd: string, ...args: string[]): Buffer {
  const out = spawnSync("git", args, { cwd, maxBuffer: 1 << 30 });
  if (out.status !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.toString().trim()}`);
  return out.stdout;
}

/** A file's bytes as it stands at `rev`, or null where it did not exist; a folder is refused. */
function atRev(top: string, rev: string, named: { file: string; fromTop: string }) {
  const kind = spawnSync("git", ["cat-file", "-t", `${rev}:${named.fromTop}`], { cwd: top });
  if (kind.status !== 0) return null;
  if (kind.stdout.toString().trim() !== "blob") {
    throw new Error(`${named.file} is a folder at ${rev}; name each file in it`);
  }
  return git(top, "show", `${rev}:${named.fromTop}`);
}

/**
 * Each file as asked, refused while it has staged changes, since only the working tree is put
 * back and a staged change would no longer match what ran; while it is neither at the rev nor in
 * the tree, as a misspelt name would be; while it is a folder or outside the repo; or while it is
 * journey code under e2e/, a journey or a helper it calls, which runs as it is now since its
 * assertion is what the run shows red: put back, the run would show the journey before it, green
 * as the code before was, or failing to load. A rev git does not know is refused first, as every
 * file would otherwise read as new since it. Nothing is touched yet.
 */
function swapsOf({ rev, files, cwd }: Asked): Swapped[] {
  const top = git(cwd, "rev-parse", "--show-toplevel").toString().trim();
  const known = spawnSync("git", ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], { cwd });
  if (known.status !== 0) throw new Error(`${rev} is no commit git knows; fetch it or mend it`);
  const here = realpathSync(cwd);
  return files.map((file) => {
    const path = resolve(here, file);
    const fromTop = relative(top, path);
    if (fromTop === "" || fromTop.startsWith("..") || isAbsolute(fromTop)) {
      throw new Error(`${file} is outside the repo`);
    }
    if (fromTop.startsWith(`e2e${sep}`)) {
      throw new Error(
        `${file} is journey code: name the files the change made, and the journeys run as they are now`,
      );
    }
    // Literal, so a name with a glob's marks in it, as `[id].ts`, matches itself alone.
    const literal = `:(literal)${fromTop}`;
    const staged = spawnSync("git", ["diff", "--cached", "--quiet", "--", literal], { cwd: top });
    if (staged.status === 1) throw new Error(`${file} has staged changes; commit or unstage them`);
    if (staged.status !== 0) {
      throw new Error(`git diff --cached: ${staged.stderr.toString().trim()}`);
    }
    const there = existsSync(path);
    if (there && statSync(path).isDirectory()) {
      throw new Error(`${file} is a folder; name each file in it`);
    }
    const before = atRev(top, rev, { file, fromTop });
    if (!there && before === null) {
      throw new Error(`${file} is neither at ${rev} nor in the working tree`);
    }
    return { file, fromTop, path, there, before };
  });
}

/**
 * The run's args with no retries: a journey that failed and then passed on its retry, as CI's
 * config allows, would otherwise read as red.
 */
function journeyArgs(args: string[]): string[] {
  if (args.some((arg) => arg.startsWith("--retries"))) {
    throw new Error("--retries is not asked for here: each journey runs once, so a failure is red");
  }
  return [...args, "--retries=0"];
}

/** Writes the file as it stood at the rev, or takes it away where it did not exist then. */
function writeBefore(swapped: Swapped) {
  if (swapped.before === null) {
    rmSync(swapped.path, { force: true });
    return;
  }
  swapped.made = mkdirSync(dirname(swapped.path), { recursive: true });
  writeFileSync(swapped.path, swapped.before);
}

/**
 * Puts each file back from its copy aside, or takes it away where it was not there, then takes the
 * copies away. A file that cannot be put back leaves the copies, and says where they are.
 */
function putBack(swaps: Swapped[], aside: string) {
  const unput: string[] = [];
  for (const swapped of swaps) {
    try {
      if (swapped.there) copyFileSync(join(aside, swapped.fromTop), swapped.path);
      else rmSync(swapped.made ?? swapped.path, { recursive: true, force: true });
    } catch (error) {
      unput.push(`${swapped.file}: ${(error as Error).message}`);
    }
  }
  if (unput.length > 0) {
    throw new Error(`Not put back, copies kept in ${aside}:\n${unput.join("\n")}`);
  }
  rmSync(aside, { recursive: true, force: true });
}

export async function redBefore(
  asked: Asked,
  start: (args: string[]) => JourneysRunning,
  signals: Signals = process,
): Promise<Outcome> {
  const { aside } = asked;
  const args = journeyArgs(asked.args);
  const swaps = swapsOf(asked);
  // Copied with its mode, as a script's is, by copyFileSync.
  for (const { fromTop, path, there } of swaps) {
    if (!there) continue;
    mkdirSync(dirname(join(aside, fromTop)), { recursive: true });
    copyFileSync(path, join(aside, fromTop));
  }
  // A stop asked for while the run is out is passed to it, and the files are put back once it
  // ends. One asked for after, as a second Ctrl+C while they are put back, is let go by.
  let interrupted = false;
  let over = false;
  let running: JourneysRunning | undefined;
  const stop = () => {
    if (over) return;
    interrupted = true;
    running?.interrupt();
  };
  for (const signal of stopSignals) signals.on(signal, stop);
  // Each way out of the run is caught, so the files are put back before it goes on.
  let ending: { outcome: Outcome } | { thrown: unknown };
  try {
    for (const swapped of swaps) writeBefore(swapped);
    running = start(args);
    const ended = await running.ended;
    ending = { outcome: outcomeOf(ended, interrupted) };
  } catch (thrown) {
    ending = { thrown };
  }
  over = true;
  try {
    putBack(swaps, aside);
  } catch (error) {
    if ("outcome" in ending) throw error;
    // It carries why the run failed too, which it would otherwise hide.
    throw new Error(`${(error as Error).message}\nThe run had failed: ${String(ending.thrown)}`);
  } finally {
    for (const signal of stopSignals) signals.off(signal, stop);
  }
  if ("thrown" in ending) throw ending.thrown;
  return ending.outcome;
}

function outcomeOf(ended: JourneysEnded, interrupted: boolean): Outcome {
  if (interrupted) return { kind: "interrupted" };
  if (ended.code === 0) return { kind: "green" };
  if (ended.failed.length === 0) return { kind: "no journey failed", code: ended.code };
  return { kind: "red", failed: ended.failed };
}

/**
 * `bun run test:e2e` with these args, in a process group of its own: Ctrl+C reaches this script
 * alone, which passes one SIGINT to the whole group, Playwright and its server both, and puts the
 * files back once it has stopped. Its run is named, so its failures are read from its folder.
 */
function startJourneys(root: string, args: string[]): JourneysRunning {
  const run = `red-before-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const child = Bun.spawn(["bun", "run", "test:e2e", ...args], {
    cwd: root,
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
    detached: true,
    env: { ...process.env, PRAXIS_E2E_RUN: run },
  });
  const output = join(root, outputFolder(run, !!process.env.CI));
  const ended = child.exited.then((code): JourneysEnded => {
    const failures = existsSync(output) ? failuresIn(output) : [];
    const failed = grouped(failures).map(({ key, repeats }) => `${key}  (${repeats.join(" ")})`);
    return { code, failed };
  });
  return {
    ended,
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
      startJourneys(root, a),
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
