# Worst-case data

`scripts/worst-case.ts` fills a local Deployment with data to break the screen on, and serves the screen on it. It is a dev tool and never ships. Reach for it when a change to the Journal, its composer or a row could break on long, odd or many records, and to look again at what #190 mended.

    bun scripts/worst-case.ts [--port 8800] [--worker-port 8801] [--fresh]

It builds the screen, runs it behind the stand-in for Access on `--worker-port` as `bun run dev` does, with the Worker on the next port up, and fills the Deployment through the tools as the screen calls them. It then serves the screen at `http://127.0.0.1:8800/?data=worst`, passing the live channel's WebSocket on. A small select at the bottom left of the page opens the screen on another state. The state is chosen in the address (`?data=<key>`), so a reload keeps it; the select is a script of the page's own origin, added to the page as it is served, so the screen's policy lets it run and the screen's own code does not change.

The Deployment is kept in `.wrangler/worst-case` and filled only once: `--fresh` empties it, to fill it again from what the script says now. Its Worker has no key for the model, so there is no Agent; everything else works. All its names, addresses and words are made up, every address and email on `example.com` (`scripts/worst-case.test.ts` holds them to it).

## The states

Each state is a Context of its own.

| Key | Context | What it holds |
|---|---|---|
| `demo` | Demo | A plausible few days: five Entries, two with a Task, in a Project, one with a Mention. |
| `worst` | Worst case | Every value #190 found a break with, below. |
| `empty` | Empty | Nothing: the empty Journal, Attention and Conversation. |
| `one` | One | One of each: an Entry with one Task, in one Project, mentioning one Person. Checks no plural slips. |
| `thousand` | 1,000 Entries | 1,000 short Entries, three hours apart over about four months, so the Journal loads 50 at a time across many days. |

The Worst case Context holds:

- an unbreakable email and address, and a Person with a long name, mentioned, and a Project with a long name referenced;
- a pasted Entry of 2,000 characters, and Markdown at its limits: three heading levels, a list ten deep, a nested quote, a code block and a table wider than any column, and raw HTML, a footnote, strikethrough, a rule and a task-list box, all shown as typed;
- Entries in Arabic, Vietnamese and Chinese, each mentioning a Person named in that script; one of emoji; one of a single letter; one with runs of spaces; and one with an image on a host that does not answer;
- Tasks in every state: `Renew`, with a Due Date and a Defer Date; one waiting on a Task and two long-named Projects; one Overdue and Recurring; one Delegated to the long-named Person; one Deferred; one Dropped; one Finished; and one in every state at once;
- an Entry with six Follow-ups, a Follow-up to an Entry since deleted, and a Mention of a Person since deleted;
- a Standing Entry, and an Entry edited by a Connection named `Claude Desktop on Aleksandra's work laptop (Northwind Industries Holdings)`;
- last, an Entry whose long first line sits just above the composer.

A Follow-up and a Project's aim set together in the composer are the screen's state, not the Deployment's: follow up an Entry, then choose "Write its next Task" on the Project `Regional data residency for the EU, UK and Switzerland contract templates`, which has no open Task.

`e2e/worst-case.spec.ts` keeps the values that showed each break of #190 as journeys.
