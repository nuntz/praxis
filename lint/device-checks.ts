/**
 * A pull request that changes the screen's styles lists the checks it needs on a real device, as
 * `docs/phone-pages.md` says, under a heading "On a real device" in its body, one box each, and
 * merges only once each box is ticked, or says "Put off:" and why, as a check left for production
 * or skipped by the person's choice. CI runs it on a pull request, again as its body is edited, with its number
 * as `PULL_REQUEST`; with none, as on master, there is nothing to check.
 */

/** The files whose change asks for checks on a real device. */
export const styleFiles = ["apps/pwa/src/styles.css"];

/** A pull request as this check reads it: the files it changes and its body. */
export type PullRequest = { files: string[]; body: string };

/** A pull request as `gh pr view --json files,body` gives it. */
export function pullRequestFrom(view: string): PullRequest {
  const { files, body } = JSON.parse(view) as { files: { path: string }[]; body: string };
  return { files: files.map((file) => file.path), body };
}

/** The boxes under the body's heading "On a real device", to the next heading: each line's words. */
export function deviceBoxes(body: string): { ticked: boolean; words: string }[] | null {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{1,6}\s+On a real device\s*$/.test(line));
  if (start === -1) return null;
  const boxes: { ticked: boolean; words: string }[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    const box = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
    if (box) boxes.push({ ticked: box[1] !== " ", words: (box[2] ?? "").trim() });
  }
  return boxes;
}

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
    .filter((box) => !box.ticked && !/^Put off:\s*\S/.test(box.words))
    .map((box) => `Not yet checked on a real device: "${box.words}". ${boxForms}`);
}

/** The two forms a box under "## On a real device" lets the pull request merge in. */
const boxForms =
  'Under the heading "## On a real device", each box is either "- [x] <the check>", once done, or "- [ ] Put off: <the check>, and why".';

async function main() {
  const pullRequest = process.env.PULL_REQUEST;
  if (!pullRequest) {
    console.log("No pull request: no checks on a real device to count.");
    return;
  }
  const view = Bun.spawnSync(["gh", "pr", "view", pullRequest, "--json", "files,body"]);
  if (view.exitCode !== 0) {
    throw new Error(`gh could not read pull request ${pullRequest}: ${view.stderr}`);
  }
  const left = deviceChecksLeft(pullRequestFrom(view.stdout.toString()));
  for (const line of left) console.error(line);
  if (left.length > 0) process.exit(1);
  console.log("The checks on a real device are done or put off, or none is asked.");
}

if (import.meta.main) await main();
