import {
  type AssistantMessage,
  createModels,
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { CompactionPolicy, JsonObject } from "@earendil-works/pi-durable";
import type { NoAgent } from "@praxis/domain";
import { personsWords } from "../src/agent.ts";
import { type AgentModel, DEFAULT_MODEL, PRICES, type RunRetry } from "../src/model.ts";
import { harnessFault, isHarnessFault } from "./harness-faults.ts";

// The model is one of the faked things (section 13). The fake is pi-ai's faux provider
// playing a script: fixed tool calls and words, through the real runtime loop in workerd. It runs
// in the isolate the Context objects run in, so a test scripts it before it sends a Message. What
// the Agent says or chooses is never asserted: only what its calls did. The Agent's evals, run by
// hand, put the real model in its place here (`useModel`, test/agent.eval.ts).

/** What the scripted model does with each request it is sent. */
export type Script = FauxResponseFactory;

let playingModel: AgentModel | NoAgent = "no_key";

/** The script playing now: one asked after another replaced it is asked by a Context it missed. */
let playing: object = {};

/** What each script asked after a newer one replaced it was asked by, in this test. */
const superseded: string[] = [];

/**
 * The scripts asked in this test after a newer one replaced them. A Context keeps the model it
 * was first asked with, so a script given once its Agent is open never reaches it: the test then
 * runs on the script it meant to replace.
 */
export function supersededScripts(): readonly string[] {
  return superseded;
}

/** Start a test with no script asked out of turn. */
export function forgetSuperseded(): void {
  superseded.length = 0;
}

/** The tools each request in this test removed or added again while not offering them. */
const unresolved: string[][] = [];

/**
 * The requests in this test the provider would refuse, as the tools each names that it does not
 * offer. The scripted model refuses them as Anthropic does (`tool_reference_unresolved`), and the
 * harness fails a test that sent one, which a Run answering the refusal would otherwise hide.
 */
export function unresolvedRequests(): readonly string[][] {
  return unresolved;
}

/** Start a test with no request the provider would refuse. */
export function forgetUnresolved(): void {
  unresolved.length = 0;
}

/** What Anthropic answers a request naming a tool it does not offer. */
const TOOL_UNRESOLVED = (name: string) =>
  `400 {"type":"error","error":{"type":"invalid_request_error","message":"tool_addition/tool_removal references unknown tool '${name}'","details":{"error_code":"tool_reference_unresolved"}}}`;

/**
 * The scripted model is asked again as the real one is, but at once: twice more, a millisecond
 * apart, so a test sees the asking again without waiting seconds for it.
 */
export const SCRIPTED_RETRY: RunRetry = { maxRetries: 2, baseDelayMs: 1, maxAgentDelayMs: 1 };

/** The scripted model is priced as the model it stands in for. */
const SCRIPTED_PRICE = PRICES[DEFAULT_MODEL] ?? {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
};

/**
 * Put the Agents of Contexts used from now on on a scripted model playing `script`, standing in
 * for the model the Deployment ships a price for. A Context keeps the model it was first asked
 * with, so script the model before the first Message.
 */
export function scriptModel(
  script: Script,
  {
    wordsPerSecond,
    contextWindow = 200_000,
    compaction,
    retry = SCRIPTED_RETRY,
  }: {
    wordsPerSecond?: number;
    contextWindow?: number;
    compaction?: Partial<CompactionPolicy>;
    retry?: RunRetry;
  } = {},
) {
  const faux = fauxProvider({
    provider: "scripted",
    models: [{ id: DEFAULT_MODEL, cost: SCRIPTED_PRICE, contextWindow }],
    // Streamed a few characters at a time, as a model writes, when a pace is given.
    ...(wordsPerSecond === undefined
      ? {}
      : { tokensPerSecond: wordsPerSecond, tokenSize: { min: 1, max: 1 } }),
  });
  const models = createModels();
  models.setProvider(faux.provider);
  // Each request takes the next response, and each puts the script back for the one after, so
  // it never runs out: a provider with no response left fails the request, as a model error.
  const mine = {};
  playing = mine;
  const step: Script = (...args) => {
    if (playing !== mine) superseded.push(lastWords(args[0]));
    faux.appendResponses([step]);
    const names = unresolvedTools(args[0]);
    if (names.length > 0) {
      unresolved.push(names);
      return fauxAssistantMessage([], {
        stopReason: "error",
        errorMessage: TOOL_UNRESOLVED(names[0] ?? ""),
      });
    }
    return asTheHarnessFault(() => script(...args));
  };
  faux.setResponses([step]);
  playingModel = {
    models,
    provider: "scripted",
    id: DEFAULT_MODEL,
    retry,
    ...(compaction === undefined ? {} : { compaction }),
  };
  return faux;
}

/**
 * A script's answer, with a throw or a rejection from the script kept as the harness's fault: the
 * runtime would take it for the model failing and end the Run so (CODING_STANDARDS.md, Outside
 * services). A fault the script named itself with `harnessFault` is kept already, and passed on.
 */
function asTheHarnessFault(play: () => ReturnType<Script>): ReturnType<Script> {
  const fault = (error: unknown) =>
    isHarnessFault(error)
      ? (error as Error)
      : harnessFault(
          `The scripted model's script threw: ${error instanceof Error ? error.message : String(error)}`,
        );
  try {
    const answer = play();
    return answer instanceof Promise
      ? answer.catch((error: unknown) => {
          throw fault(error);
        })
      : answer;
  } catch (error) {
    throw fault(error);
  }
}

/**
 * Put the Agents of Contexts used from now on on this model, as `scriptModel` puts them on a
 * script: the real one, for the Agent's evals run by hand (test/agent.eval.ts), never in CI.
 */
export function useModel(model: AgentModel): void {
  playing = {};
  playingModel = model;
}

/** No model: a Deployment whose configuration gives no key, which has no Agent. */
export function noModel(why: NoAgent = "no_key"): void {
  playingModel = why;
}

/** The model the Context objects of the tests run their Agent on, or why there is none. */
export function testModel(): AgentModel | NoAgent {
  return playingModel;
}

type ModelMessage = TranscriptContext["messages"][number];

/** The text of a message, of whatever role. */
export function textOf(message: ModelMessage | undefined): string {
  const content = message?.content;
  if (typeof content === "string") return content;
  return (content ?? []).map((block) => ("text" in block ? block.text : "")).join("");
}

/** The person's words in the newest Message the model was sent, without the Run's bearings. */
export function lastWords(context: TranscriptContext): string {
  const last = context.messages.findLast((message) => message.role === "user");
  return personsWords(textOf(last));
}

/** What a request offered the model and told it of itself: the tools it may call, and its preamble. */
export type Offered = { tools: Set<string>; preamble: string };

/**
 * What a request offered the model: the runtime puts both on its system messages, the tools as
 * `toolsAdded` and the prompt's sections under `sections`, never in `context.tools`.
 */
export function offeredIn(context: TranscriptContext): Offered {
  const system = context.messages.filter((message) => message.role === "system");
  return {
    tools: new Set(system.flatMap((message) => (message.toolsAdded ?? []).map(({ name }) => name))),
    preamble: system.map((message) => Object.values(message.sections ?? {}).join("\n")).join(""),
  };
}

/**
 * The tools a request's system messages remove or add again while they are not offered, replayed in
 * order: the provider refuses a request naming any (`tool_reference_unresolved`), so a request
 * the real model would refuse names some.
 */
export function unresolvedTools(context: TranscriptContext): string[] {
  const offered = new Set<string>();
  const unresolved: string[] = [];
  for (const message of context.messages) {
    if (message.role !== "system") continue;
    for (const { name } of message.toolsRemoved ?? []) {
      if (!offered.delete(name)) unresolved.push(name);
    }
    for (const { name } of message.toolsAdded ?? []) offered.add(name);
  }
  return unresolved;
}

/** The tool results the model has been given since the newest Message. */
function resultsSinceMessage(context: TranscriptContext): ModelMessage[] {
  const from = context.messages.findLastIndex((message) => message.role === "user");
  return context.messages.slice(from + 1).filter((message) => message.role === "toolResult");
}

/**
 * A script that answers each Message by making `calls` one after the other, each given what the
 * results so far said, then answers in words. A call is a tool's name and its input.
 */
export function calling(
  calls: ((results: string[]) => [string, JsonObject] | null)[],
  answer = "Done.",
): Script {
  return (context) => {
    const results = resultsSinceMessage(context).map(textOf);
    const next = calls[results.length]?.(results);
    if (!next) return fauxAssistantMessage(answer);
    return fauxAssistantMessage(fauxToolCall(...next), { stopReason: "toolUse" });
  };
}

/** A script that says `first` as it makes one call, then answers each Message with `answer`. */
export function sayingFirst(
  first: string,
  answer: string,
  call: [string, JsonObject] = ["list_tasks", {}],
): Script {
  return (context) =>
    context.messages.at(-1)?.role === "toolResult"
      ? fauxAssistantMessage(answer)
      : fauxAssistantMessage([fauxText(first), fauxToolCall(...call)], { stopReason: "toolUse" });
}

/**
 * A script that answers in these words only once `answer()` is called, so a test holds a Run going
 * while it calls something else.
 */
export function heldAnswer(words = "Done."): { script: Script; answer: () => void } {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const done = answering(words);
  return {
    script: async (...args) => {
      await answered;
      return done(...args);
    },
    answer,
  };
}

/** A script that answers every Message in these words, calling nothing. */
export function answering(words: string): Script {
  return () => fauxAssistantMessage(words);
}

/**
 * A script whose every answer costs about `dollars`: the scripted model counts a token for every
 * four characters it writes, and an output token is priced at 10 US dollars a million.
 */
export function answeringAtCost(dollars: number): Script {
  return answering("word ".repeat(Math.round((dollars / 10) * 1_000_000 * 0.8)));
}

/**
 * What Anthropic answers when it cannot answer for now: overloaded. Only waiting mends it, so a
 * Run asks again.
 */
export const UNAVAILABLE =
  '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}';

/** What Anthropic answers when the key is wrong. Asking again would not mend it. */
export const KEY_REFUSED =
  '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}';

/**
 * An error as Anthropic answers it, as the runtime passes it on: the HTTP status, then the body
 * it sent, or the body alone for one sent with no status, as during a stream.
 */
export function providerError(status: number | null, type: string, message: string): string {
  const body = JSON.stringify({
    type: "error",
    error: { type, message },
    request_id: "req_011CTqY7jRkxmTW2Qhx3o1vN",
  });
  return status === null ? body : `${status} ${body}`;
}

/**
 * What Anthropic answers a request it refuses as invalid, such as one naming a tool it was not
 * offered, with its message in `words`. Asking again would not mend it, nor would the key.
 */
export function refusedRequest(
  words = "Tool reference 'record_entry' not found in available tools.",
): string {
  return providerError(400, "invalid_request_error", words);
}

/** A refused request, in the provider's shape. */
export const REQUEST_REFUSED = refusedRequest();

/**
 * How pi-ai words an answer that never matched a tool's schema (stop reason
 * `schema_enforcement_failed`): test/model.test.ts holds these words to its own.
 */
export const NEVER_MATCHED =
  "Claude's output did not match a strict schema (schema_enforcement_failed); the request can be sent again";

/** A script whose every answer is the provider's error, in these words. */
export function failing(error: string): Script {
  return () => fauxAssistantMessage([], { stopReason: "error", errorMessage: error });
}

/** pi-ai's own sentence for a model that declines to answer and gives no explanation. */
export const DECLINED_WITHOUT_EXPLANATION = "The model refused to complete the request";

/**
 * The model declining to answer (stop reason `refusal`), as pi-ai passes it on: an error whose
 * text is the model's explanation, or its own sentence when there is none, with the provider's
 * stop reason kept beside it.
 */
export function declined(explanation?: string): AssistantMessage {
  return {
    ...fauxAssistantMessage([], {
      stopReason: "error",
      errorMessage: explanation ?? DECLINED_WITHOUT_EXPLANATION,
    }),
    rawStopReason: "refusal",
  };
}

/** A script whose every answer is the model declining to answer, with this explanation if any. */
export function declining(explanation?: string): Script {
  return () => declined(explanation);
}
