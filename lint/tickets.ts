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
 * The ticket a pull request's title ends in, as "(#N)", when the pull request leaves it open: it
 * neither closes it nor has a body line starting "Part of #N", as a follow-up to a ticket that
 * stays open does. A title naming several tickets is not read.
 */
export function titleTicketLeftOpen({ title, body, closes }: PullRequest): number | null {
  const named = /\(#(\d+)\)$/.exec(title.trim());
  if (!named) return null;
  const ticket = Number(named[1]);
  if (closes.includes(ticket)) return null;
  if (new RegExp(`^Part of #${ticket}\\b`, "m").test(body)) return null;
  return ticket;
}

/**
 * The ticket a commit closes: the one its subject ends in, as "(#N)", read as a pull request's
 * title is, so a commit made before its pull request exists counts that ticket closed already. The
 * lines starting "#" that git puts before an edited message are not its subject.
 */
export function commitCloses(message: string): number | null {
  const lines = message.split("\n").filter((line) => !line.startsWith("#"));
  const [title = "", ...body] = lines;
  return titleTicketLeftOpen({ title, body: body.join("\n"), closes: [] });
}

/** The tickets given as about to be closed, each after `--closing`, which count as closed. */
export function ticketsClosing(args: string[]): number[] {
  const tickets: number[] = [];
  for (let at = 0; at < args.length; at += 2) {
    if (args[at] !== "--closing") {
      throw new Error(`${args[at]} is not an option: use --closing <n>`);
    }
    const ticket = args[at + 1];
    if (ticket === undefined || !/^\d+$/.test(ticket)) {
      throw new Error("--closing takes a ticket's number, such as --closing 52");
    }
    tickets.push(Number(ticket));
  }
  return tickets;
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
  let args = Bun.argv.slice(2);
  // From the commit-msg hook: a commit closing no ticket has nothing for the pre-commit run to miss.
  if (args[0] === "--message") {
    const file = args[1];
    if (file === undefined) throw new Error("--message takes the commit message's file");
    const ticket = commitCloses(await Bun.file(file).text());
    if (ticket === null) return;
    args = ["--closing", String(ticket)];
  }

  const files = Bun.spawnSync(["git", "ls-files", "*.ts", "*.tsx"]).stdout.toString().split("\n");
  const found: Placeholder[] = [];
  // The tests of this check name tickets as samples, not as placeholders.
  for (const file of files.filter((each) => each && each !== "lint/tickets.test.ts")) {
    // git still lists a file deleted and not yet staged.
    const text = Bun.file(file);
    if (await text.exists()) found.push(...placeholdersIn(file, await text.text()));
  }

  const closed = new Set(ticketsClosing(args));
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
