import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// `bun run ci` and the GitHub workflow each list the checks CI runs, one for a local run and one
// for a push. This holds the two to the same checks, so a check added to one runs in both. The
// pre-commit hook runs `bun run check:quick`, the checks of `ci` that take seconds, so a guard such
// as the direct-test guard speaks at the commit rather than at the end of the build; this holds
// each of its checks to being one `ci` runs too.

const repo = join(import.meta.dir, "..");

/**
 * What the workflow runs to set up, which a local run already has: the last release, which
 * lint/released.ts reads as origin/master here, comes in by `git fetch`, and Chromium for the
 * journeys by scripts/install-chromium.sh, which tries again when an apt mirror fails.
 */
const SETUP = [/^bun install\b/, /^bash scripts\/install-chromium\.sh$/, /^git fetch\b/];

/** A check by what it runs: a script's name, or a tool's, whatever its flags. */
function checkOf(command: string): string {
  const script = /^bun run (\S+)/.exec(command);
  if (script?.[1]) return script[1];
  return command.replace(/^bunx /, "").split(/\s+/)[0] ?? command;
}

/** The checks a script runs, in order: `ci` by default. */
function localChecks(packageJson: string, script = "ci"): string[] {
  const commands: string = JSON.parse(packageJson).scripts[script];
  return commands.split("&&").map((command) => checkOf(command.trim()));
}

/** The text of one job of the workflow, from its name to the next job's. */
function jobIn(workflow: string, job: string): string {
  const header = new RegExp(`^ {2}${job}:$`, "m").exec(workflow);
  if (header === null) throw new Error(`The workflow has no ${job} job.`);
  const rest = workflow.slice(header.index + header[0].length);
  const next = rest.search(/^ {2}[a-z][\w-]*:$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

/** A job's steps, each from its `- ` to the next one's. */
function stepsOf(job: string): string[] {
  return job.split(/^ {6}- /m).slice(1);
}

/**
 * The checks the workflow's jobs run, in order, leaving out their setup: the check job's, which
 * the deploy waits for, then the journeys', which run beside it. The deploy job checks nothing of
 * the code, and nor does a step or a job run only once another has failed, which reports what did.
 */
function workflowChecks(workflow: string): string[] {
  const jobs = [...workflow.matchAll(/^ {2}([a-z][\w-]*):$/gm)]
    .map((match) => match[1] ?? "")
    .filter((job) => job !== "deploy");
  return jobs
    .map((job) => jobIn(workflow, job))
    .filter((job) => !/^ {4}if: .*\bfailure\(\)/m.test(job))
    .flatMap(stepsOf)
    .filter((step) => !/^\s*if: .*\bfailure\(\)/m.test(step))
    .flatMap((step) => [...step.matchAll(/^\s*(?:- )?run: (.+)$/gm)])
    .map((match) => (match[1] ?? "").trim())
    .filter((command) => !SETUP.some((setup) => setup.test(command)))
    .map(checkOf);
}

/** What one runs and the other does not. */
function drift(local: string[], workflow: string[]): string[] {
  return [
    ...local
      .filter((check) => !workflow.includes(check))
      .map((check) => `${check} runs in bun run ci but in no step of .github/workflows/ci.yml`),
    ...workflow
      .filter((check) => !local.includes(check))
      .map((check) => `${check} runs in .github/workflows/ci.yml but not in bun run ci`),
  ];
}

describe("the CI guard", () => {
  test("bun run ci and the workflow run the same checks", () => {
    const local = localChecks(readFileSync(join(repo, "package.json"), "utf8"));
    const workflow = workflowChecks(readFileSync(join(repo, ".github/workflows/ci.yml"), "utf8"));

    expect(drift(local, workflow)).toEqual([]);
  });

  test("each check the pre-commit hook runs is one bun run ci runs", () => {
    const packageJson = readFileSync(join(repo, "package.json"), "utf8");
    const ci = localChecks(packageJson);

    expect(localChecks(packageJson, "check:quick").filter((check) => !ci.includes(check))).toEqual(
      [],
    );
  });

  test("fails a check in one and not the other, whatever its flags, and leaves the setup, the deploy and what reports a failure out", () => {
    const local = localChecks(
      JSON.stringify({
        scripts: { ci: "biome ci --colors=off . && bun run typecheck && bun run test:pwa" },
      }),
    );
    const workflow = workflowChecks(
      [
        "jobs:",
        "  check:",
        "    steps:",
        "      - run: bun install --frozen-lockfile",
        "      - name: Biome",
        "        run: bunx biome ci .",
        "      - run: bun run typecheck",
        "      - run: bash scripts/install-chromium.sh",
        "        run: bun run check:tickets",
        "",
        "  journeys:",
        "    steps:",
        "      - run: bun run test:e2e",
        "      - name: Report",
        "        if: failure() && github.event_name == 'push'",
        "        run: |",
        "          bun scripts/journey-failures.ts --retried test-results",
        "",
        "  journeys-red:",
        "    needs: journeys",
        "    if: failure() && github.event_name == 'push'",
        "    steps:",
        "      - name: Report",
        "        run: |",
        "          bun scripts/journey-failures.ts --retried test-results",
        "",
        "  deploy:",
        "    steps:",
        "      - run: bun run build",
        "      - run: pulumi up --cwd infra --yes",
      ].join("\n"),
    );

    expect(drift(local, workflow)).toEqual([
      expect.stringMatching(/^test:pwa runs in bun run ci but in no step/),
      expect.stringMatching(/^check:tickets runs in .*ci\.yml but not in bun run ci$/),
      expect.stringMatching(/^test:e2e runs in .*ci\.yml but not in bun run ci$/),
    ]);
  });
});
