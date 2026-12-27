# Praxis

A self-hosted, journal-centric personal task manager for one person, with an Agent that works on the same Journal.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/praxis-dark.png">
  <img alt="Praxis on a desktop, the Journal beside its side panel: the Journal shows an Entry with the Tasks made from it, one Waiting, one Delegated, one Overdue and one Finished; the side panel, on its Agent tab, shows the Conversation, the Agent answering what is due and recording a new Task." src="docs/screenshots/praxis-light.png">
</picture>

<sub>Every record in the screenshot is made up (`scripts/screenshot/seed.json`).</sub>

## What it is

You write in a Journal. Tasks, Projects and Persons are made from what you write and stay tied to it. An Agent works on the same Journal, and outside agents reach it over MCP.

- **The Journal is the only truth.** Anything worth keeping is an Entry or comes from one. A Task has no body and a Project no description: what there is to say about them is said in Entries.
- **Agentic-first, with one tool seam.** The screen, the Agent and outside agents call the same tools, and every change reports its Effects. Every capability is a tool before it is a screen.
- **Your words are kept as written.** The Agent records them verbatim, and nothing reads your words to guess at Tasks or links.
- **Safety is being able to put things back.** The Agent acts at once; Versions and the Trash take the place of confirmation prompts.
- **It runs on your own Cloudflare account**, and reaches the model with your own key.

[`PRODUCT.md`](PRODUCT.md) says more, [`SPEC.md`](SPEC.md) says exactly what is built, and [`docs/adr/`](docs/adr/) says why.

## A one-person tool

Praxis is built by one person for themselves, and every design decision is made for that one person: there are no accounts, no sharing and no roles. You are welcome to read it, fork it and run your own, but there is no promise of support, and issues and pull requests from outside may go unanswered.

## Run your own

A Deployment is one person's Praxis on their own Cloudflare account, deployed by the CI of their fork. [`docs/deployment.md`](docs/deployment.md) walks through it, starting with `bun run wizard`.

## Develop

With [Bun](https://bun.sh) installed:

```sh
bun install
bun run dev         # the screen and the Worker on http://localhost:8787, signed in as a test person
bun run check:quick # lint, types and the fast tests
bun run ci          # everything CI runs, the browser journeys included
```

Without a model key (`AGENT_API_KEY` in `apps/worker/.dev.vars`, which git ignores) there is no Agent, and the rest of Praxis works as normal.

`bun run screenshot` takes the screenshots above again, from the made-up records of `scripts/screenshot/seed.json`, with an Agent that answers from the same file and needs no key. Take them again when the screen changes visibly.

## The repository

| Where | What |
|---|---|
| [`apps/pwa`](apps/pwa) | The screen: an installable SolidJS PWA |
| [`apps/worker`](apps/worker) | The Cloudflare Worker: the tools, the Agent, MCP under `/mcp` |
| [`packages/domain`](packages/domain) | The domain rules and the tools' contracts, shared by both |
| [`e2e`](e2e) | The browser journeys (Playwright) |
| [`infra`](infra) | A Deployment's Cloudflare resources (Pulumi) |
| [`scripts`](scripts) | Tools for development, such as the real-phone loop and the screenshots |
| [`SPEC.md`](SPEC.md) | What Praxis does |
| [`PRODUCT.md`](PRODUCT.md) | Who it is for and what it stands for |
| [`DESIGN.md`](DESIGN.md) | The design system, binding for all UI code |
| [`GLOSSARY.md`](GLOSSARY.md) | What each word means |
| [`docs/adr`](docs/adr) | The decisions, and why |
| [`AGENTS.md`](AGENTS.md) | Where coding agents start |

## License

[Apache-2.0](LICENSE)
