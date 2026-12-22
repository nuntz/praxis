/**
 * A pull request that changes the screen's styles lists the checks it needs on a real device, as
 * `docs/phone-pages.md` says, under a heading "On a real device" in its body, one box each, and
 * merges only once each box is ticked, or says "Put off:" and why, as a check left for production
 * or skipped by the person's choice. CI runs it on a pull request, again as its body is edited, with its number
 * as `PULL_REQUEST`. A run started by hand on a branch (`workflow_dispatch`) checks that branch's
 * open pull request, since its `check` stands for the same commit; with none, as on master, there
 * is nothing to check.
 */

/** The files whose change asks for checks on a real device. */
export const styleFiles = ["apps/pwa/src/styles.css"];

/** A pull request as this check reads it: the files it changes and its body. */
export type PullRequest = { files: string[]; body: string };

/**
 * A pull request from its body, as `gh pr view --json body` gives it, and its files, one a line,
 * as `gh api --paginate` lists them all: `gh pr view --json files` gives only the first 100.
 */
export function pullRequestFrom(view: string, fileLines: string): PullRequest {
  const { body } = JSON.parse(view) as { body: string };
  return { files: fileLines.split("\n").filter(Boolean), body };
}

/** A heading's level, or null for a line that is no heading. */
function headingLevel(line: string): number | null {
  const heading = /^(#{1,6})\s/.exec(line);
  return heading ? (heading[1] ?? "").length : null;
}

/**
 * The boxes under the body's heading "On a real device", to the next heading at its level or
 * above, its own sub-headings included: each box's words. A box is any list item GitHub draws as
 * one, bulleted with `-`, `*` or `+` or numbered; lines in a fenced code block are neither boxes
 * nor headings.
 */
export function deviceBoxes(body: string): { ticked: boolean; words: string }[] | null {
  let fenced = false;
  let level: number | null = null;
  const boxes: { ticked: boolean; words: string }[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const heading = headingLevel(line);
    if (level === null) {
      if (heading !== null && /^#{1,6}\s+On a real device\s*$/.test(line)) level = heading;
      continue;
    }
    if (heading !== null && heading <= level) break;
    const box = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s*(.*)$/.exec(line);
    if (box) boxes.push({ ticked: box[1] !== " ", words: (box[2] ?? "").trim() });
  }
  return level === null ? null : boxes;
}

/** A box put off as its form asks: "Put off:", the check, a comma, and why. */
const putOff = /^Put off:\s*[^,]*\S[^,]*,\s*\S/;

/** What stands in the way of merging, one line each: none once the checks are done or put off. */
export function deviceChecksLeft({ files, body }: PullRequest): string[] {
  const styles = files.filter((file) => styleFiles.includes(file));
  if (styles.length === 0) return [];
  const boxes = deviceBoxes(body);
  const changed = styles.join(", ");
  if (boxes === null || boxes.length === 0) {
    return [
      `${changed} changes, so the body lists the checks on a real device (docs/phone-pages.md). ${boxForms}`,
    ];
  }
  return boxes
    .filter((box) => !box.ticked && !putOff.test(box.words))
    .map((box) => `Not yet checked on a real device: "${box.words}". ${boxForms}`);
}

/** The two forms a box under "## On a real device" lets the pull request merge in. */
const boxForms =
  'Under the heading "## On a real device", each box is either "- [x] <the check>", once done, or "- [ ] Put off: <the check>, and why".';

/** What `gh` prints, or a throw saying what it could not do. */
function gh(what: string, ...args: string[]): string {
  const run = Bun.spawnSync(["gh", ...args]);
  if (run.exitCode !== 0) throw new Error(`gh could not ${what}: ${run.stderr}`);
  return run.stdout.toString().trim();
}

/** The pull request to check: the one CI names, or the open one of a branch run by hand. */
function pullRequestToCheck(): string {
  const named = process.env.PULL_REQUEST;
  if (named) return named;
  const branch = process.env.GITHUB_REF_NAME;
  if (process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" || !branch) return "";
  return gh(
    `find the open pull request of ${branch}`,
    "pr",
    "list",
    "--head",
    branch,
    "--state",
    "open",
    "--json",
    "number",
    "--jq",
    ".[0].number // empty",
  );
}

async function main() {
  const pullRequest = pullRequestToCheck();
  if (!pullRequest) {
    console.log("No pull request: no checks on a real device to count.");
    return;
  }
  const view = gh(`read pull request ${pullRequest}`, "pr", "view", pullRequest, "--json", "body");
  const files = gh(
    `list the files of pull request ${pullRequest}`,
    "api",
    "--paginate",
    `repos/{owner}/{repo}/pulls/${pullRequest}/files`,
    "--jq",
    ".[].filename",
  );
  const left = deviceChecksLeft(pullRequestFrom(view, files));
  for (const line of left) console.error(line);
  if (left.length > 0) process.exit(1);
  console.log("The checks on a real device are done or put off, or none is asked.");
}

if (import.meta.main) await main();
