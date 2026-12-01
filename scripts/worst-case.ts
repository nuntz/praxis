import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { answered, type Piped, passedOn, passedOnTo } from "./phone-loop.ts";

/**
 * Praxis on this machine, filled with data to break the screen on (docs/worst-case.md): a dev tool
 * that never ships. It builds the screen, runs it behind the stand-in for Access as `bun run dev`
 * does, fills the local Deployment through the tools as the screen calls them, one Context for each
 * state, and serves the screen again with a small switch at the bottom of the page that opens it on
 * each state's Context, chosen in the address (`?data=worst`) so a reload keeps it. The switch is a
 * script of the page's own origin, so the screen's policy lets it run, and the screen's own code
 * does not change. All its names, addresses and words are made up, on example.com.
 *
 *   bun scripts/worst-case.ts [--port 8800] [--worker-port 8801] [--fresh]
 *
 * The Deployment is kept from run to run in .wrangler/worst-case, and filled only once: `--fresh`
 * empties it first, to fill it again from what this file says now.
 */

/** Each state the switch offers, by the key the address chooses it with, and its Context's name. */
export const STATES = [
  { key: "demo", name: "Demo" },
  { key: "worst", name: "Worst case" },
  { key: "empty", name: "Empty" },
  { key: "one", name: "One" },
  { key: "thousand", name: "1,000 Entries" },
] as const;

export type StateKey = (typeof STATES)[number]["key"];

/** A state as the switch knows it: its key, its name and its Context's id. */
export type StateShown = { key: StateKey; name: string; id: string };

/** Where the page fetches the switch from: a script of its own origin. */
export const SWITCH = "/__worst-case/switch.js";

/** The page with the switch added, run before the screen's own script. */
export function withSwitch(html: string): string {
  if (!html.includes("</head>")) return html;
  return html.replace("</head>", `<script src="${SWITCH}"></script></head>`);
}

/**
 * The switch: before the screen reads which Context it last showed, the state the address names
 * becomes that Context, so a reload keeps it; and once the page is drawn, a small `select` at its
 * bottom that opens the screen on another state. Its look is set through the CSSOM, which the
 * screen's policy allows where it refuses a style attribute.
 */
export function switchScript(states: StateShown[]): string {
  return `(() => {
  const states = ${JSON.stringify(states)};
  const asked = new URLSearchParams(location.search).get("data");
  const chosen = states.find((state) => state.key === asked);
  if (chosen) {
    try {
      localStorage.setItem("praxis.context", chosen.id);
    } catch {
      // With no storage the screen opens on its first Context.
    }
  }
  const draw = () => {
    const pick = document.createElement("select");
    pick.setAttribute("aria-label", "Worst-case data");
    for (const state of states) pick.add(new Option(state.name, state.key, false, state === chosen));
    if (!chosen) pick.add(new Option("Data…", "", true, true), 0);
    Object.assign(pick.style, {
      position: "fixed",
      left: "4px",
      bottom: "4px",
      zIndex: "2147483647",
      font: "11px system-ui, sans-serif",
      opacity: "0.85",
    });
    pick.addEventListener("change", () => {
      if (pick.value) location.search = "?data=" + pick.value;
    });
    document.body.append(pick);
  };
  if (document.body) draw();
  else addEventListener("DOMContentLoaded", draw);
})();
`;
}

/**
 * The words the states are made of, made up, every address and email on example.com. Kept apart
 * so a test holds them to that (worst-case.test.ts).
 */
export const WORDS = {
  /** The Connection whose edit's mark the toolbar covered (#190). */
  connection: "Claude Desktop on Aleksandra's work laptop (Northwind Industries Holdings)",
  longPerson: "Maximiliana Alexandra Wolfeschlegelsteinhausen-Bergerdorff",
  email: "aleksandra.konstantinopoulou-northwind-industries-holdings@procurement.example.com",
  address:
    "https://contracts.example.com/regional/eu-uk-ch/templates/data-residency/v2026-11/annex-b-supplementary-measures-final-final-v3.pdf",
  residency: "Regional data residency for the EU, UK and Switzerland contract templates",
  onboarding: "Supplier onboarding and due diligence questionnaire for Northwind Industries",
  arabic: "اتصل بنور الهدى عبد الرحمن بخصوص العقد الجديد قبل يوم الخميس",
  arabicPerson: "نور الهدى عبد الرحمن",
  vietnamese:
    "Gọi cho chị Nguyễn Thị Phương Thảo về hợp đồng mới trước thứ Năm, nhớ mang theo bản nháp.",
  vietnamesePerson: "Nguyễn Thị Phương Thảo",
  chinese: "下周四之前给王小明打电话，讨论新合同的数据驻留条款，并确认欧盟、英国和瑞士的模板。",
  chinesePerson: "王小明",
  emoji: "Launch day 🚀🎉 team lunch 🍜🍣🥟, thanks to everyone 👩🏽‍💻👨🏿‍🔬🧑‍🚀 and the 🇨🇭 office",
  spaces: "Spaces    between     words,          and   a  run    at the end      ",
  image:
    "The whiteboard after the workshop:\n\n![The whiteboard after the workshop](https://images.example.com/workshop/whiteboard-missing.jpg)",
  markdown: [
    "# The contract review",
    "## What we agreed",
    "### And what we did not",
    "A paragraph with **strong**, *emphasis*, `code that is quite long for a span of code in a sentence`, a [link](https://www.example.com/a/very/long/path/that/goes/on/and/on) and a bare address https://docs.example.com/unbreakable/path/segment/that/never/ends/with/a/space.",
    "",
    "- One",
    "  - Two",
    "    - Three",
    "      - Four",
    "        - Five",
    "          - Six",
    "            - Seven",
    "              - Eight",
    "                - Nine",
    "                  - Ten levels deep",
    "",
    "> A quote",
    "> > inside a quote",
    "",
    "```",
    "const residency = { eu: ['de', 'fr', 'nl'], uk: ['gb'], ch: ['ch'] }; // a line far wider than any column on any screen",
    "```",
    "",
    "| Region | Clause | Owner | Due | Amount | Notes |",
    "| :--- | :---: | --- | ---: | ---: | --- |",
    "| EU | 4.2(b) | Aleksandra Konstantinopoulou | 3 Dec 2026 | $1,500.00 | Standard contractual clauses, the 2021 set |",
    "| UK | 7.1 | Priya Raman | 14 Jan 2027 | £12,000.00 | International data transfer addendum |",
    "| CH | — | — | — | — | Waiting on the FDPIC's guidance |",
    "",
    "Typed as typed: <b>raw HTML</b>, a footnote[^1], ~~struck~~, and a rule:",
    "",
    "---",
    "",
    "- [ ] a task-list box",
  ].join("\n"),
  /** The newest Entry, its first line long, just above the composer. */
  newest:
    "The first line of the newest Entry runs on and on without a break so that it reaches past the end of the column beside the composer at every width, as a pasted paragraph does\nand a second line after it.",
} as const;

/** A pasted Entry of 2,000 characters, the most the screen was tried with. */
export function pasted(): string {
  const sentence =
    "Pasted from the minutes: the parties agree that personal data stays in the region named in Annex B unless the controller agrees otherwise in writing. ";
  return sentence.repeat(Math.ceil(2000 / sentence.length)).slice(0, 2000);
}

/**
 * A write's answer, as the screen reads it, and what the fills read of what it wrote: a record's id,
 * an Entry's version and Tasks, and a Connection's name and address.
 */
type Answer = { record: Written };
type Written = {
  id: string;
  version: number;
  name: string;
  address: string;
  tasks: { id: string; title: string }[];
};

/** A tool of a Context or of the Deployment, called as the screen calls it. */
type ToolCaller = (tool: string, input: Record<string, unknown>) => Promise<Answer>;

function caller(origin: string, path: string): ToolCaller {
  return async (tool, input) => {
    const answer = await fetch(`${origin}${path}/tools/${tool}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const result = (await answer.json()) as
      | { ok: true; value: Answer }
      | { ok: false; error: { message: string } };
    if (!result.ok) throw new Error(`${tool} was refused: ${result.error.message}`);
    return result.value;
  };
}

/** A day, `days` from today in `zone`, as a date field gives it. */
function dayFrom(days: number, zone: string): string {
  const at = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);
}

/** When an Entry was made, `hours` ago, as `made_at` takes it. */
function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

/** Each state's filling, given its Context's tools, the Deployment's, and the Context. */
type Fill = (
  call: ToolCaller,
  deployment: ToolCaller,
  context: { id: string; origin: string },
) => Promise<void>;

const FILLS: Record<StateKey, Fill> = {
  empty: async () => {},
  one: async (call) => {
    const { record: priya } = await call("create_person", { name: "Priya Raman" });
    const { record: garden } = await call("create_project", { name: "Garden" });
    const { record } = await call("record_entry", {
      words: "Planted the tulips with Priya.\n[] Water the bulbs",
      tasks: [{ title: "Water the bulbs" }],
      links: [{ to: { kind: "person", id: priya.id } }],
    });
    const [water] = record.tasks;
    await call("move_task", { id: water?.id, project_id: garden.id });
  },
  demo: async (call) => {
    const { record: priya } = await call("create_person", { name: "Priya Raman" });
    const { record: kitchen } = await call("create_project", { name: "Kitchen renovation" });
    const entries: { words: string; tasks?: string[]; hours: number }[] = [
      { words: "Started the week with a long walk by the river.", hours: 72 },
      {
        words: "Met Priya about the kitchen plans.\n[] Get three quotes for the worktop",
        tasks: ["Get three quotes for the worktop"],
        hours: 50,
      },
      { words: "Read two chapters of the book on gardens. Notes to come.", hours: 30 },
      {
        words: "The plumber can come on Thursday.\n[] Clear the cupboard under the sink",
        tasks: ["Clear the cupboard under the sink"],
        hours: 6,
      },
      { words: "Quiet evening. Called Mum.", hours: 1 },
    ];
    for (const entry of entries) {
      const { record } = await call("record_entry", {
        words: entry.words,
        tasks: entry.tasks?.map((title) => ({ title })),
        made_at: hoursAgo(entry.hours),
        ...(entry.words.includes("Priya")
          ? { links: [{ to: { kind: "person", id: priya.id } }] }
          : {}),
      });
      for (const task of record.tasks) {
        await call("move_task", { id: task.id, project_id: kitchen.id });
      }
    }
  },
  thousand: async (call) => {
    const said = [
      "Tidied the desk and filed the receipts.",
      "Long call with the bank about the transfer.",
      "Ran 5 km before work; legs heavy.",
      "Ideas for the talk: start with the failure, not the fix.",
      "Bought bread, eggs and coffee.",
    ];
    const at = Array.from({ length: 1000 }, (_, index) => index);
    // A few at a time, oldest first, three hours apart, so the days are many and each is short.
    for (let from = 0; from < at.length; from += 8) {
      await Promise.all(
        at.slice(from, from + 8).map((index) =>
          call("record_entry", {
            words: `${index + 1} of 1,000. ${said[index % said.length]}`,
            made_at: hoursAgo((1000 - index) * 3),
          }),
        ),
      );
    }
  },
  worst: async (call, deployment, { id, origin }) => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const person = async (name: string) => (await call("create_person", { name })).record;
    const project = async (name: string) => (await call("create_project", { name })).record;
    const entry = async (words: string, more: Record<string, unknown> = {}) =>
      (await call("record_entry", { words, ...more })).record;
    const mention = (to: { id: string }) => ({ to: { kind: "person", id: to.id } });

    const longPerson = await person(WORDS.longPerson);
    const arabicPerson = await person(WORDS.arabicPerson);
    const vietnamesePerson = await person(WORDS.vietnamesePerson);
    const chinesePerson = await person(WORDS.chinesePerson);
    const priya = await person("Priya Raman");
    const residency = await project(WORDS.residency);
    const onboarding = await project(WORDS.onboarding);

    // Unbreakable addresses and emails, a long name, a pasted Entry, Markdown at its limits.
    await entry(`Send the annex to ${WORDS.email} and file it at ${WORDS.address}`, {
      links: [mention(longPerson), { to: { kind: "project", id: residency.id } }],
      made_at: hoursAgo(80),
    });
    await entry(pasted(), { made_at: hoursAgo(78) });
    await entry(WORDS.markdown, { made_at: hoursAgo(76) });

    // Words in other scripts, emoji, one letter, runs of spaces, an image that does not load.
    await entry(WORDS.arabic, { links: [mention(arabicPerson)], made_at: hoursAgo(54) });
    await entry(WORDS.vietnamese, { links: [mention(vietnamesePerson)], made_at: hoursAgo(53) });
    await entry(WORDS.chinese, { links: [mention(chinesePerson)], made_at: hoursAgo(52) });
    await entry(WORDS.emoji, { made_at: hoursAgo(51) });
    await entry("a", { made_at: hoursAgo(50) });
    await entry(WORDS.spaces, { made_at: hoursAgo(49) });
    await entry(WORDS.image, { made_at: hoursAgo(48) });

    // A Task in every state, and in every state at once.
    const titles = [
      "Renew",
      "Send the countersigned agreement to procurement",
      "Get the signed contract back from Northwind Industries legal",
      "Pay the annual licence, Overdue and Recurring",
      "Draft the reply, Delegated",
      "Read the new guidance, Deferred",
      "Book a room for the workshop, Dropped",
      "Print the agenda, Finished",
      "Everything at once: Overdue, Recurring, Waiting, Delegated and Deferred",
    ];
    const contracts = await entry(`Contracts\n${titles.map((title) => `[] ${title}`).join("\n")}`, {
      tasks: titles.map((title) => ({ title })),
      made_at: hoursAgo(30),
    });
    const [renew, sending, signed, licence, reply, guidance, room, agenda, everything] =
      contracts.tasks.map((task) => task.id);
    const dates = (task: string | undefined, due: number | null, defer: number | null) =>
      call("set_task_dates", {
        id: task,
        ...(due === null ? {} : { due_date: dayFrom(due, zone) }),
        ...(defer === null ? {} : { defer_date: dayFrom(defer, zone) }),
      });
    await dates(renew, 30, 20);
    for (const waitedOn of [
      { kind: "task", id: signed },
      { kind: "project", id: residency.id },
      { kind: "project", id: onboarding.id },
    ]) {
      await call("wait_on", { id: sending, on: waitedOn });
    }
    await dates(licence, -3, null);
    await call("set_recurrence", { id: licence, recurrence: { kind: "days", every: 30 } });
    await call("delegate_task", { id: reply, person_id: longPerson.id });
    await dates(guidance, null, 14);
    await call("drop_task", { id: room });
    await call("finish_task", { id: agenda });
    await dates(everything, -2, 10);
    await call("set_recurrence", {
      id: everything,
      recurrence: { kind: "weeks", every: 1, on: ["monday"] },
    });
    await call("wait_on", { id: everything, on: { kind: "task", id: signed } });
    await call("delegate_task", { id: everything, person_id: priya.id });

    // An Entry with six Follow-ups, a Follow-up to a deleted Entry, a deleted Person still linked.
    const followed = await entry("The kick-off, and what came of it", { made_at: hoursAgo(26) });
    for (const at of [1, 2, 3, 4, 5, 6]) {
      await entry(`Follow-up ${at} of 6 to the kick-off`, {
        follow_up_to: followed.id,
        made_at: hoursAgo(26 - at),
      });
    }
    const gone = await entry("An Entry deleted since, followed up before it went", {
      made_at: hoursAgo(18),
    });
    await entry("This follows up an Entry now in the Trash", {
      follow_up_to: gone.id,
      made_at: hoursAgo(17),
    });
    await call("delete_entry", { id: gone.id });
    const leaving = await person("Jordan Example, deleted since");
    await entry("Lunch with Jordan, before they left", {
      links: [mention(leaving)],
      made_at: hoursAgo(16),
    });
    await call("delete_person", { id: leaving.id });

    // A Standing Entry, and an Entry edited by a Connection with a long name.
    const standing = await entry("Always write dates as 3 Dec, never 12/3.", {
      made_at: hoursAgo(12),
    });
    await call("mark_standing", { id: standing.id });
    const { record: connection } = await deployment("create_connection", {
      name: WORDS.connection,
      context_id: id,
      reading_only: false,
    });
    const client = new Client(
      { name: "worst-case data", version: "1" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await client.connect(new StreamableHTTPClientTransport(new URL(connection.address, origin)));
    const wrote = async (tool: string, args: Record<string, unknown>) => {
      const answer = await client.callTool({ name: tool, arguments: args });
      if (answer.isError) throw new Error(`${tool} was refused, for the Connection`);
      return (answer.structuredContent as { value: Answer }).value.record;
    };
    const notes = await wrote("record_entry", { words: "Notes from the call with Northwind" });
    await wrote("edit_entry", {
      id: notes.id,
      words: "Notes from the call with Northwind Industries, edited",
      version: notes.version,
    });
    await client.close();

    await entry(WORDS.newest);
  },
};

/** Each state's Context, made and filled if the Deployment has none of that name yet. */
async function filled(origin: string): Promise<StateShown[]> {
  const deployment = caller(origin, "/api/deployment");
  const listed = (await (
    await fetch(`${origin}/api/deployment/tools/list_contexts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
  ).json()) as { value: { items: { id: string; name: string; retired: boolean }[] } };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const shown: StateShown[] = [];
  for (const state of STATES) {
    const found = listed.value.items.find((context) => context.name === state.name);
    if (found) {
      shown.push({ ...state, id: found.id });
      continue;
    }
    console.log(`[worst-case] filling ${state.name}`);
    const { record } = await deployment("create_context", {
      name: state.name,
      time_zone: zone,
      accent: "blue",
    });
    await FILLS[state.key](caller(origin, `/api/contexts/${record.id}`), deployment, {
      id: record.id,
      origin,
    });
    shown.push({ ...state, id: record.id });
  }
  return shown;
}

/** The screen served again, with the switch added, and the rest passed on to the stand-in. */
function serveWithSwitch(port: number, standIn: number, states: StateShown[]) {
  const upstreamHost = `localhost:${standIn}`;
  const script = switchScript(states);
  Bun.serve<Piped>({
    hostname: "127.0.0.1",
    port,
    websocket: passedOn,
    async fetch(request, server) {
      const url = new URL(request.url);
      if (url.pathname === SWITCH) {
        return new Response(script, {
          headers: { "content-type": "text/javascript", "cache-control": "no-store" },
        });
      }
      const body = ["GET", "HEAD"].includes(request.method) ? null : await request.arrayBuffer();
      return passedOnTo(upstreamHost, { request, url, server, body }, withSwitch);
    },
  });
}

if (import.meta.main) {
  const repo = resolve(import.meta.dir, "..");
  const { values } = parseArgs({
    options: {
      port: { type: "string", default: "8800" },
      "worker-port": { type: "string", default: "8801" },
      fresh: { type: "boolean", default: false },
      store: { type: "string", default: join(repo, ".wrangler/worst-case") },
    },
  });
  const port = Number(values.port);
  const standIn = Number(values["worker-port"]);
  const store = resolve(values.store);
  if (values.fresh) rmSync(store, { recursive: true, force: true });
  mkdirSync(store, { recursive: true });
  const built = spawnSync("bun", ["run", "build"], {
    cwd: join(repo, "apps/pwa"),
    stdio: "inherit",
  });
  if (built.status !== 0) throw new Error("The screen did not build");
  const worker: ChildProcess = spawn(
    "bun",
    ["scripts/access-stand-in.ts", "--port", String(standIn), "--persist-to", store],
    { cwd: join(repo, "apps/worker"), stdio: ["ignore", "ignore", "inherit"] },
  );
  // However it ends, a fill refused included, the stand-in and its Worker end with it.
  process.on("exit", () => worker.kill());
  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
  const origin = `http://localhost:${standIn}`;
  await answered(`${origin}/`, 120_000);
  const states = await filled(origin);
  serveWithSwitch(port, standIn, states);
  console.log(`[worst-case] at http://127.0.0.1:${port}/?data=worst`);
  for (const state of states) console.log(`[worst-case]   ?data=${state.key}  ${state.name}`);
}
