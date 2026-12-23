import { createModels, type Models, type Usage } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import type { CompactionPolicy } from "@earendil-works/pi-durable";
import type { NoAgent, RunFailure } from "@praxis/domain";

/**
 * The model the Agent runs on (section 5.6, ADR 0017): one model from one provider, reached
 * directly from the Worker with the person's own key. One of the faked things (section 13):
 * the real one is Anthropic's, and tests put a scripted model in its place. Either way it is
 * pi-ai's models holding the provider, and which of its models to ask.
 */
export interface AgentModel {
  readonly models: Models;
  readonly provider: string;
  /** The model's name, as the Deployment's configuration gives it and the Run record keeps it. */
  readonly id: string;
  /** How a Run asks it again when it cannot be reached. */
  readonly retry: RunRetry;
  /**
   * When the Conversation is compacted, over the runtime's defaults. The real model compacts it
   * above a fixed size well inside its window; a scripted one narrows its window, so a test fills
   * it in a few rounds.
   */
  readonly compaction?: Partial<CompactionPolicy>;
}

/**
 * How a Run asks the model again when it cannot be reached: a few times, each after twice the
 * wait of the last, so for seconds and no more, and then the Run fails (section 5.6). An answer
 * that only waiting mends is asked again; one that says the key is refused is not.
 */
export type RunRetry = { maxRetries: number; baseDelayMs: number; maxAgentDelayMs: number };

/** For the real model: after 1, 2 and 4 seconds, so a Run fails some 7 seconds in. */
export const RUN_RETRY: RunRetry = { maxRetries: 3, baseDelayMs: 1000, maxAgentDelayMs: 4000 };

/** What a model costs, in US dollars per million tokens. */
export type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

const SONNET_56_PRICE: Price = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };

/**
 * The models the code ships a price for, so every Run can be counted against the cap (ADR 0017).
 * Another model is a release.
 */
export const PRICES: Readonly<Record<string, Price>> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5-6": SONNET_56_PRICE,
};

/** The model a Deployment runs on when its configuration names none. */
export const DEFAULT_MODEL = "claude-sonnet-5-6";

/** What the tokens of a Run cost on a model, by the price table shipped with the code. */
export function costOf(model: string, usage: Pick<Usage, keyof Price>): number {
  const price = PRICES[model];
  if (!price) return 0;
  const dollars =
    usage.input * price.input +
    usage.output * price.output +
    usage.cacheRead * price.cacheRead +
    usage.cacheWrite * price.cacheWrite;
  return dollars / 1_000_000;
}

/** What the Deployment's configuration says of the model: a key, which is a secret, and a name. */
export type ModelConfiguration = { AGENT_API_KEY?: string; AGENT_MODEL?: string };

/** The model the configuration names, or the default when it names none. */
function configuredModel(env: ModelConfiguration): string {
  return env.AGENT_MODEL?.trim() || DEFAULT_MODEL;
}

/**
 * Why the configured model cannot be deployed, or null when it can: one with no price shipped with
 * the code fails the deploy with this reason (ADR 0017). `scripts/check-model.ts` runs it.
 */
export function unpricedModel(env: ModelConfiguration): string | null {
  const id = configuredModel(env);
  if (id in PRICES) return null;
  return `The configured model ${JSON.stringify(id)} has no price shipped with Praxis, so its Runs could not be counted against the spend cap. Name one of: ${Object.keys(PRICES).join(", ")}.`;
}

/**
 * The Agent's model as the Deployment's configuration names it, called with the person's own key,
 * or why there is no Agent: no key, or a model the code ships no price for, which is no Agent
 * rather than one whose Runs go uncounted. The key is read from the configuration and is never
 * kept in an object's storage.
 */
export function anthropicModel(env: ModelConfiguration): AgentModel | NoAgent {
  const key = env.AGENT_API_KEY?.trim();
  if (!key) return "no_key";
  const id = configuredModel(env);
  if (!(id in PRICES)) return "model_has_no_price";
  const models = createModels({
    authContext: {
      env: async (name) => (name === "ANTHROPIC_API_KEY" ? key : undefined),
      fileExists: async () => false,
    },
  });
  models.setProvider(praxisAnthropicProvider());
  // The runtime compacts above the window less `reserveTokens`, so this sets the size outright.
  const window = models.getModel("anthropic", id)?.contextWindow ?? 0;
  const compaction = {
    reserveTokens: window - COMPACT_ABOVE_TOKENS,
    keepRecentTokens: KEEP_RECENT_TOKENS,
  };
  return { models, provider: "anthropic", id, retry: RUN_RETRY, compaction };
}

/**
 * Pi 1.10 predates Sonnet 5.6. Use its own catalog entry once it ships one. Until then,
 * 5.6 shares 5.5's window, output limit, prices, and adaptive-thinking wire shape.
 * In particular, off: null keeps Pi from sending disabled thinking, and managed effort
 * enables prefix-mismatch handling when Praxis compacts or reshapes a Conversation.
 */
function praxisAnthropicProvider() {
  const provider = anthropicProvider();
  const known = provider.getModels();
  const id = "claude-sonnet-5-6";
  if (known.some((model) => model.id === id)) return provider;
  const previous = known.find((model) => model.id === "claude-sonnet-5-5");
  if (!previous) throw new Error("Pi's Anthropic catalog has neither Sonnet 5.5 nor Sonnet 5.6");
  const model = { ...previous, id, name: "Claude Sonnet 5.6", cost: SONNET_56_PRICE };
  return {
    ...provider,
    getModels: () => [...known, model],
    getAllModels: () => [...(provider.getAllModels?.() ?? known), model],
  };
}

/**
 * The size the real model's Conversation is compacted above, whatever its window (section 5.1).
 * Briefs and Reviews come hours apart, after the prompt cache has expired, so each Run writes its
 * whole Conversation to the cache again: this bounds what a cold Run costs.
 */
const COMPACT_ABOVE_TOKENS = 80_000;

/** About how much of the latest Conversation a compaction keeps as it was: about one Review. */
const KEEP_RECENT_TOKENS = 20_000;

/**
 * What the provider says when it refuses the key rather than being unavailable: the key is wrong
 * or not allowed (401, 403), the account is out of credit, or it has reached the spend limit set
 * with the provider. Asking again does not mend these, and the person can (section 5.6). Read only
 * where the provider's answer has neither a status nor a type to tell it by.
 */
const KEY_REFUSED =
  /(?<![a-z0-9])(?:401|403)(?![a-z0-9])|authentication_error|permission_error|x-api-key|credit balance|billing|usage limits?/i;

/** The statuses and error types the provider refuses the key with (section 5.6). */
const KEY_REFUSED_STATUSES = new Set([401, 402, 403]);
const KEY_REFUSED_TYPES = new Set(["authentication_error", "permission_error", "billing_error"]);

/**
 * The provider's own sentences for an account out of credit or at its spend limit, which it
 * answers as a 400 invalid request. Whole sentences, since the message of a refused request can
 * quote the request, and so any word of the key's.
 */
const OUT_OF_CREDIT = /credit balance is too low|reached your specified (?:api )?usage limits?/i;

/** The provider's error types for a request it refuses, for an answer that has no status. */
const REQUEST_REFUSED_TYPES = new Set([
  "invalid_request_error",
  "not_found_error",
  "request_too_large",
]);

/**
 * Why a Run failed, from how the runtime says it ended (section 5.6), and the stop reason the
 * provider gave the Run's last answer, as it named it (`rawStopReason`). The model declining to
 * answer comes first, by that stop reason, since the runtime's detail is then the model's
 * explanation, which can quote the person and is never read (ADR 0010); or by pi-ai's own
 * sentence for one with no explanation, which quotes nothing. Then the provider refusing the key,
 * by its status, its error's type, or its sentences for low credit, since it answers that as a
 * 400. Then the provider refusing the request itself: it answered with a 4xx, other than a rate
 * limit (429) or a timeout (408), which waiting mends, or, with no status, with the type of such
 * a refusal. Everything else, an answer of 5xx or none at all, is the model not being reached, and
 * so is an answer that never matched a tool's schema (`schema_enforcement_failed`), since asking
 * again can mend it. The shapes `detail` comes in are in `docs/pi-durable.md`.
 */
export function runFailure(reason: string, detail: unknown, rawStopReason?: string): RunFailure {
  if (reason !== "model_error") return "model_unavailable";
  if (rawStopReason === DECLINED_STOP_REASON || detail === DECLINED_WITHOUT_EXPLANATION)
    return "model_declined";
  if (typeof detail !== "string") return "model_unavailable";
  const { status, type } = providerAnswer(detail);
  if (status === undefined && type === undefined) {
    return KEY_REFUSED.test(detail) ? "key_refused" : "model_unavailable";
  }
  if (
    (status !== undefined && KEY_REFUSED_STATUSES.has(status)) ||
    (type !== undefined && KEY_REFUSED_TYPES.has(type)) ||
    OUT_OF_CREDIT.test(detail)
  ) {
    return "key_refused";
  }
  const refused =
    status === undefined
      ? type !== undefined && REQUEST_REFUSED_TYPES.has(type)
      : status >= 400 && status < 500 && !WAITED_OUT.has(status);
  return refused ? "request_refused" : "model_unavailable";
}

/** The provider's stop reason for a model that declined to answer, as it names it. */
const DECLINED_STOP_REASON = "refusal";

/** pi-ai's own sentence for a model that declined to answer and gave no explanation. */
const DECLINED_WITHOUT_EXPLANATION = "The model refused to complete the request";

/** The provider's 4xx answers that waiting mends: a timeout (408) and a rate limit (429). */
const WAITED_OUT = new Set([408, 429]);

/**
 * The provider's HTTP status and its error's type, from the runtime's detail of how a call
 * failed, where they are there: the status just before the answer's body, which the runtime may
 * put words of its own in front of, or that it leads with when there is no body, and the type in
 * that body. Neither holds words, so both may be logged (ADR 0010); the answer's message, which
 * can quote the request, is never read out of it.
 */
export function providerAnswer(detail: unknown): { status?: number; type?: string } {
  if (typeof detail !== "string") return {};
  const body = detail.indexOf("{");
  const status =
    body === -1
      ? /^(\d{3})(?![0-9])/.exec(detail)?.[1]
      : /(?:^|[^0-9])(\d{3})\s*$/.exec(detail.slice(0, body))?.[1];
  const type = errorType(detail);
  return {
    ...(status === undefined ? {} : { status: Number(status) }),
    ...(type === undefined ? {} : { type }),
  };
}

/** The type of the provider's error, as its body names it, when that is a name and no words. */
function errorType(detail: string): string | undefined {
  const start = detail.indexOf("{");
  const end = detail.lastIndexOf("}");
  if (start === -1 || end < start) return undefined;
  let body: unknown;
  try {
    body = JSON.parse(detail.slice(start, end + 1));
  } catch {
    return undefined;
  }
  const type = (body as { error?: { type?: unknown } } | null)?.error?.type;
  return typeof type === "string" && ERROR_TYPE.test(type) ? type : undefined;
}

/** An error's type as the provider names one, such as `invalid_request_error`: a name, no words. */
const ERROR_TYPE = /^[a-z][a-z0-9_]{0,63}$/;
