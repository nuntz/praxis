/**
 * A comment naming a ticket, such as "nothing is counted yet (#N)" with N the ticket's number, is
 * a placeholder: it stands until that ticket is built, and the ticket's work replaces it. This finds each placeholder in the
 * code and fails while one names a closed ticket, so none outlives its ticket. CI runs it with a
 * token for `gh`; run it by hand with `bun run check:tickets`. Before closing a ticket, run it with
 * `--closing <n>`, which counts that ticket closed already, and clear what it names. On a pull
 * request CI gives its number as `PULL_REQUEST`, and the tickets it closes count closed already:
 * a comment naming one fails the pull request, rather than reopening the ticket once it merges. A
 * pull request whose title ends in a ticket, as "(#N)", fails too unless it closes that ticket or
 * has a body line starting "Part of #N". Before that pull request exists, the commit-msg hook runs
 * it with `--message <file>`, counting the ticket a commit's subject ends in as closing.
 */

/** A ticket named in a comment, where. */
export type Placeholder = { file: string; line: number; ticket: number };

/** The comment on a line: after `//` at its start or after a space, or a block comment's line. */
function commentOf(line: string): string | null {
  const trimmed = line.trim();
  if (/^(\/\*|\*|\{\/\*)/.test(trimmed)) return trimmed;
  const slashes = /(?:^|\s)\/\/(.*)$/.exec(line);
  return slashes?.[1] ?? null;
}

/** Each ticket a source file's comments name, as `#N` after a space or an opening bracket. */
export function placeholdersIn(file: string, source: string): Placeholder[] {
  return source.split("\n").flatMap((text, index) => {
    const comment = commentOf(text);
    if (comment === null) return [];
    return [...comment.matchAll(/(?<=^|[\s(])#(\d+)\b/g)].map((match) => ({
      file,
      line: index + 1,
      ticket: Number(match[1]),
    }));
  });
}

/** A pull request's title, body, and the tickets it closes once merged. */
export type PullRequest = { title: string; body: string; closes: number[] };

/** A pull request as `gh pr view --json title,body,closingIssuesReferences` gives it. */
export function pullRequestFrom(view: string): PullRequest {
  const { title, body, closingIssuesReferences } = JSON.parse(view) as {
    title: string;
    body: string;
    closingIssuesReferences: { number: number }[];
  };
  return { title, body, closes: closingIssuesReferences.map((ticket) => ticket.number) };
}

/**
 * The ticket a title ends in, as "(#N)", unless a body line starts "Part of #N", as a follow-up to
 * a ticket that stays open does. A title naming several tickets is not read.
 */
function titleTicket(title: string, body: string): number | null {
  const named = /\(#(\d+)\)$/.exec(title.trim());
  if (!named) return null;
  const ticket = Number(named[1]);
  if (new RegExp(`^Part of #${ticket}\\b`, "m").test(body)) return null;
  return ticket;
}

/** The ticket a pull request's title ends in, when the pull request does not close it. */
export function titleTicketLeftOpen({ title, body, closes }: PullRequest): number | null {
  const ticket = titleTicket(title, body);
  return ticket !== null && !closes.includes(ticket) ? ticket : null;
}

/**
 * The ticket a commit closes: the one its subject ends in, read as a pull request's title is, so
 * a commit made before its pull request exists counts that ticket closed already. The message is
 * read as git's cleanup leaves it: each line's end trimmed, the comment lines starting "#" left
 * out, and the subject the first line not blank.
 */
export function commitCloses(message: string): number | null {
  const lines = message
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => !line.startsWith("#"));
  const subject = lines.findIndex((line) => line !== "");
  if (subject === -1) return null;
  return titleTicket(lines[subject] ?? "", lines.slice(subject + 1).join("\n"));
}

/**
 * What the check is given: the tickets about to be closed, each after `--closing`, and, after
 * `--message`, the file of a commit's message, as the commit-msg hook gives it.
 */
export type Options = { closing: number[]; message: string | null };

/** The check's options, refused when one is not known or lacks its value. */
export function optionsOf(args: string[]): Options {
  const options: Options = { closing: [], message: null };
  for (let at = 0; at < args.length; at += 2) {
    const value = args[at + 1];
    if (args[at] === "--closing") {
      if (value === undefined || !/^\d+$/.test(value)) {
        throw new Error("--closing takes a ticket's number, such as --closing 52");
      }
      options.closing.push(Number(value));
    } else if (args[at] === "--message") {
      if (value === undefined) throw new Error("--message takes the commit message's file");
      if (options.message !== null) throw new Error("one --message at a time");
      options.message = value;
    } else {
      throw new Error(`${args[at]} is not an option: use --closing <n> or --message <file>`);
    }
  }
  return options;
}

/**
 * Whether a placeholder can still wait on a ticket in this state, as `gh issue view` gives it: an
 * open one alone. A pull request comes back MERGED, and named in a comment it is history, which
 * the commit that made it already keeps.
 */
export function waitsOn(state: string): boolean {
  return state === "OPEN";
}

async function main(): Promise<void> {
  const options = optionsOf(Bun.argv.slice(2));
  const closed = new Set(options.closing);
  if (options.message !== null) {
    const ticket = commitCloses(await Bun.file(options.message).text());
    // A commit closing no ticket has nothing for the pre-commit run to have missed.
    if (ticket === null && closed.size === 0) return;
    if (ticket !== null) closed.add(ticket);
  }

  const files = Bun.spawnSync(["git", "ls-files", "*.ts", "*.tsx"]).stdout.toString().split("\n");
  const found: Placeholder[] = [];
  // The tests of this check name tickets as samples, not as placeholders.
  for (const file of files.filter((each) => each && each !== "lint/tickets.test.ts")) {
    // git still lists a file deleted and not yet staged.
    const text = Bun.file(file);
    if (await text.exists()) found.push(...placeholdersIn(file, await text.text()));
  }

  const pullRequest = process.env.PULL_REQUEST;
  let leftOpen: number | null = null;
  if (pullRequest) {
    const view = Bun.spawnSync([
      "gh",
      "pr",
      "view",
      pullRequest,
      "--json",
      "title,body,closingIssuesReferences",
    ]);
    if (view.exitCode !== 0) {
      throw new Error(`gh could not read pull request ${pullRequest}: ${view.stderr}`);
    }
    const pull = pullRequestFrom(view.stdout.toString());
    for (const ticket of pull.closes) closed.add(ticket);
    leftOpen = titleTicketLeftOpen(pull);
  }
  for (const ticket of new Set(found.map((each) => each.ticket))) {
    if (closed.has(ticket)) continue;
    const view = Bun.spawnSync(["gh", "issue", "view", String(ticket), "--json", "state"]);
    if (view.exitCode !== 0) throw new Error(`gh could not read #${ticket}: ${view.stderr}`);
    if (!waitsOn(JSON.parse(view.stdout.toString()).state)) closed.add(ticket);
  }

  const stale = found.filter((each) => closed.has(each.ticket));
  for (const { file, line, ticket } of stale) {
    console.error(
      `${file}:${line} names #${ticket}, which is closed, closing or a merged pull request: do what it waited for, or drop the history.`,
    );
  }
  console.log(
    `${found.length} placeholders, naming ${new Set(found.map((f) => f.ticket)).size} tickets.`,
  );
  if (leftOpen !== null) {
    console.error(
      `The title ends in (#${leftOpen}), but the pull request does not close #${leftOpen}: add "Closes #${leftOpen}" to its body, or a line starting "Part of #${leftOpen}" if the ticket stays open.`,
    );
  }
  if (stale.length > 0 || leftOpen !== null) process.exit(1);
}

if (import.meta.main) await main();
