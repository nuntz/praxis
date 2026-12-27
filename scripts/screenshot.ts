import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import type { Effect, MessagesPage, PersonMessage } from "@praxis/domain";
import { answered, ask, isSeedCall, type SeedCall } from "./phone-loop";
import type { Exchange } from "./screenshot/exchange";

/**
 * The README's screenshots (docs/screenshots), taken again from the records of
 * scripts/screenshot/seed.json, made up for them: no read of a Deployment is replayed or copied in
 * (docs/phone-pages.md). It serves a build on a store of its own, behind the stand-in for Access,
 * with each Context's Agent on the screenshot Worker's model (apps/worker/test/screenshot-worker.ts),
 * which answers the seed's Conversation with its own words and needs no key. It writes the seed
 * into a new Context, then captures the desktop screen, the Journal beside the Conversation, in the
 * light theme and the dark.
 *
 *   bun run screenshot
 */

/** The made-up records a screenshot shows. */
export interface Seed {
  /** The name of the Context they are written into. */
  context: string;
  /** How the words of the Entry the Journal is scrolled to start. */
  journal: string;
  /** Written by the person's hand in this order, before the Conversation. */
  calls: SeedCall[];
  /** Sent by the person in this order, each answered before the next is sent: one at least. */
  conversation: [Exchange, ...Exchange[]];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isWords = (words: unknown): words is string => typeof words === "string" && words !== "";

const isExchange = (exchange: unknown): exchange is Exchange =>
  isObject(exchange) &&
  isWords(exchange.person) &&
  isWords(exchange.agent) &&
  (exchange.call === undefined || isSeedCall(exchange.call));

const FILLED = /^\$(?:day:([+-]\d+)|at:([+-]\d+) ([01]\d|2[0-3]):([0-5]\d)|made:(.+)|span:(.+))$/;

/** The day `days` from `today`, both written YYYY-MM-DD, in UTC. */
function dayFrom(today: string, days: number): Date {
  const day = new Date(`${today}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day;
}

/**
 * A seed call's input with each string that starts with `$` filled in, so the seed reads the same
 * on any day: `$day:±N` is the day N days from the capture day, `$at:±N HH:MM` that time on it in
 * UTC, the Context's time zone, `$made:<name>` the id of the record an earlier call made by that
 * name, `made` mapping each name to its id, and `$span:<text>` the anchor of the first span of the
 * input's `words` that is that text.
 */
export function filledIn<T>(input: T, today: string, made: ReadonlyMap<string, string>): T {
  const words = isObject(input) && typeof input.words === "string" ? input.words : "";
  const fill = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(fill);
    if (isObject(value)) {
      return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, fill(field)]));
    }
    if (typeof value !== "string" || !value.startsWith("$")) return value;
    const [, days, atDays, hours, minutes, name, spanned] = FILLED.exec(value) ?? [];
    if (days !== undefined) return dayFrom(today, Number(days)).toISOString().slice(0, 10);
    if (atDays !== undefined) {
      const at = dayFrom(today, Number(atDays));
      at.setUTCHours(Number(hours), Number(minutes));
      return at.toISOString();
    }
    if (name !== undefined) {
      const id = made.get(name);
      if (id === undefined) throw new Error(`no call before it made "${name}"`);
      return id;
    }
    if (spanned !== undefined) {
      const start = words.indexOf(spanned);
      if (start < 0) throw new Error(`the words hold no "${spanned}"`);
      return { start, end: start + spanned.length };
    }
    throw new Error(`"${value}" is none of $day:±N, $at:±N HH:MM, $made:<name> or $span:<text>`);
  };
  return fill(input) as T;
}

/** The seed a file holds, or an error saying what a seed is. */
export function seedOf(text: string): Seed {
  let seed: unknown;
  try {
    seed = JSON.parse(text);
  } catch {
    seed = null;
  }
  if (
    !isObject(seed) ||
    !isWords(seed.context) ||
    !isWords(seed.journal) ||
    !Array.isArray(seed.calls) ||
    !seed.calls.every(isSeedCall) ||
    !Array.isArray(seed.conversation) ||
    seed.conversation.length === 0 ||
    !seed.conversation.every(isExchange)
  ) {
    throw new Error(
      'a seed is { "context": its name, "journal": how the Entry the Journal shows starts, "calls": a list of { "tool", "input" }, "conversation": a list of one { "person", "agent", and optionally "call" } or more }',
    );
  }
  return seed as unknown as Seed;
}

const repo = resolve(import.meta.dir, "..");

/** Where the Worker listens: away from `bun run dev`'s port and the real-phone loop's. */
const PORT = 8840;

/** How long one of the seed's Messages may go unanswered before the capture stops. */
const ANSWERED_WITHIN_MS = 30_000;

/**
 * The Agent's answer to the person's Message, once its Run has ended. A Run that ended otherwise
 * than answered, or with a call that was not ok, fails the capture, so a seed out of step with the
 * tools never shows a failed call.
 */
async function answerTo(tool: (name: string, input: unknown) => Promise<unknown>, sent: string) {
  const until = Date.now() + ANSWERED_WITHIN_MS;
  while (Date.now() < until) {
    const page = (await tool("list_messages", {})) as MessagesPage;
    const answer = page.items.find(
      (message) => message.from === "agent" && message.answers === sent,
    );
    if (answer?.from === "agent" && answer.run.ended !== null) {
      const failed = answer.run.calls.filter((call) => call.result !== "ok");
      if (answer.run.ended !== "answered" || failed.length > 0) {
        throw new Error(
          `the Agent's Run ended ${answer.run.ended}, its calls ${JSON.stringify(answer.run.calls)}`,
        );
      }
      return answer;
    }
    const mine = page.items.find((message) => message.id === sent);
    if (mine?.from === "person" && mine.notice) {
      throw new Error(`the Agent failed to answer: ${JSON.stringify(mine.notice)}`);
    }
    await Bun.sleep(250);
  }
  throw new Error(`no answer within ${ANSWERED_WITHIN_MS / 1000}s`);
}

/** Write the seed into a new Context of the Deployment at `origin`, through the person's hand. */
async function written(origin: string, seed: Seed) {
  const { record: context } = (await ask(`${origin}/api/deployment/tools/create_context`, {
    name: seed.context,
    time_zone: "UTC",
    accent: "blue",
  })) as { record: { id: string } };
  const tool = (name: string, input: unknown) =>
    ask(`${origin}/api/contexts/${context.id}/tools/${name}`, input);
  const { today } = (await tool("get_settings", {})) as { today: string };
  const made = new Map<string, string>();
  for (const call of seed.calls) {
    const input = filledIn(call.input, today, made);
    const result = (await tool(call.tool, input).catch((error: Error) => {
      throw new Error(`${call.tool} ${JSON.stringify(input)}: ${error.message}`);
    })) as { effects?: Effect[] };
    for (const effect of result.effects ?? []) {
      if (effect.what === "made") made.set(effect.summary, effect.id);
    }
  }
  for (const exchange of seed.conversation) {
    const { message } = (await tool("send_message", { words: exchange.person })) as {
      message: PersonMessage;
    };
    await answerTo(tool, message.id);
  }
}

/**
 * Scroll the Journal so the Entry whose words start as `starts` begins under its day's caption,
 * which the Journal's scroll padding leaves room for, and settle once the scroll is drawn, two
 * frames on. A Journal with no such Entry fails the capture.
 */
const journalSettledAt = (starts: string) => `new Promise((settled, failed) => {
  const starts = ${JSON.stringify(starts)};
  const entry = [...document.querySelectorAll(".entry-days .entry")].find((each) =>
    [...each.querySelectorAll("p")].some((words) => words.textContent.startsWith(starts)),
  );
  if (!entry) return failed(new Error("the Journal shows no Entry whose words start " + starts));
  entry.scrollIntoView({ block: "start" });
  requestAnimationFrame(() => requestAnimationFrame(() => settled(true)));
})`;

/**
 * The desktop screen at `origin`, captured in each theme to docs/screenshots: into `taken` first,
 * then both copied over the old ones, so a capture that fails leaves no new image beside an old.
 */
async function captured(origin: string, seed: Seed, taken: string) {
  const themes = ["light", "dark"] as const;
  const browser = await chromium.launch();
  try {
    for (const theme of themes) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        colorScheme: theme,
        timezoneId: "UTC",
      });
      await page.goto(origin);
      // Drawn once Attention, which the side panel opens on, lists its rows, and the Conversation,
      // behind the side panel's Agent tab at this width, shows the person's last Message.
      await page.locator(".attention-list li").first().waitFor();
      const sidePanel = page.getByRole("navigation", { name: "Side panel" });
      await sidePanel.getByRole("button", { name: /^Agent/ }).click();
      const [last] = seed.conversation.slice(-1) as [Exchange];
      await page.getByText(last.person).last().waitFor();
      await page.evaluate("document.fonts.ready.then(() => true)");
      await page.evaluate(journalSettledAt(seed.journal));
      const path = join(taken, `praxis-${theme}.png`);
      await page.screenshot({ path, animations: "disabled", caret: "hide" });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  for (const theme of themes) {
    const file = join(repo, "docs/screenshots", `praxis-${theme}.png`);
    copyFileSync(join(taken, `praxis-${theme}.png`), file);
    console.log(`[screenshot] ${file}`);
  }
}

if (import.meta.main) {
  // Read before the build, so a seed that is no seed stops the run before it starts.
  const seed = seedOf(readFileSync(join(repo, "scripts/screenshot/seed.json"), "utf8"));
  const built = spawnSync("bun", ["run", "build"], {
    cwd: join(repo, "apps/pwa"),
    stdio: "inherit",
  });
  if (built.status !== 0) throw new Error("the screen did not build");
  const origin = `http://localhost:${PORT}`;
  // Something already answering there would be seeded and captured in place of this run's Worker.
  const taken = await fetch(origin).then(
    () => true,
    () => false,
  );
  if (taken) throw new Error(`port ${PORT} is taken: stop what listens there, then run this again`);
  const store = mkdtempSync(join(tmpdir(), "praxis-screenshot-"));
  mkdirSync(join(repo, "docs/screenshots"), { recursive: true });
  const worker = Bun.spawn(
    [
      "bun",
      "scripts/access-stand-in.ts",
      "--port",
      String(PORT),
      "--persist-to",
      store,
      "test/screenshot-worker.ts",
    ],
    { cwd: join(repo, "apps/worker"), stdin: "ignore", stdout: "ignore", stderr: "inherit" },
  );
  // The store is removed once the Worker has let go of it, so a failure's own error is what shows.
  const stopped = async () => {
    worker.kill();
    await worker.exited;
    try {
      rmSync(store, { recursive: true, force: true });
    } catch (error) {
      console.error(`[screenshot] ${store} left behind: ${(error as Error).message}`);
    }
  };
  process.once("SIGINT", () => stopped().then(() => process.exit(130)));
  try {
    await answered(`${origin}/`, 120_000);
    await written(origin, seed);
    await captured(origin, seed, store);
  } finally {
    await stopped();
  }
}
