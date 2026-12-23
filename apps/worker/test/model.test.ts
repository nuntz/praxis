import {
  fauxAssistantMessage,
  fauxToolCall,
  isRetryableAssistantError,
} from "@earendil-works/pi-ai";
// pi-ai imports its Anthropic client the first time a model is asked. Imported here, it loads before
// the tests, not inside the 5s of the first to ask, which it ran past in a full run under load.
import "@earendil-works/pi-ai/api/anthropic-messages";
import { mendedByWaiting } from "@praxis/domain";
import { describe, expect, inject, test } from "vitest";
import {
  type AgentModel,
  anthropicModel,
  costOf,
  PRICES,
  runFailure,
  unpricedModel,
} from "../src/model.ts";
import {
  providerError as answer,
  DECLINED_WITHOUT_EXPLANATION,
  KEY_REFUSED,
  lastWords,
  NEVER_MATCHED,
  REQUEST_REFUSED,
  scriptModel,
  testModel,
  UNAVAILABLE,
} from "./model-fake.ts";

// The model's one contract suite (section 13). In CI it runs against the scripted model only, so
// CI never calls a model. By hand it runs against the real one too, with the person's own key:
//
//   AGENT_API_KEY=… [AGENT_MODEL=…] bun run --cwd apps/worker test model
//
// It checks what the Agent's runtime needs of a model: words, tokens counted, and tool calls.

/** A tool the contract offers the model, shaped as a Context tool is. */
const RECORD = {
  name: "record_note",
  description: "Record a note in the person's words.",
  parameters: {
    type: "object",
    properties: { words: { type: "string" } },
    required: ["words"],
    additionalProperties: false,
  },
};

/** Ask the model, or, with `id`, a model of the same provider by that id, known to it or not. */
function ask(model: AgentModel, text: string, tools: (typeof RECORD)[] = [], id?: string) {
  const found = model.models.getModel(model.provider, model.id);
  if (!found) throw new Error(`The model ${model.provider}/${model.id} is not there`);
  return model.models.completeSimple(id === undefined ? found : { ...found, id }, {
    systemPrompt: "You are a terse assistant. Use a tool when asked to.",
    messages: [{ role: "user", content: text, timestamp: 0 }],
    tools,
  });
}

/** Anthropic's streamed answer that says nothing and ends for this stop reason. */
function endingWith(stopReason: string): Response {
  const events = [
    {
      type: "message_start",
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-sonnet-5-6",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 0 },
      },
    },
    {
      type: "message_delta",
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: 1 },
    },
    { type: "message_stop" },
  ];
  return new Response(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}

/**
 * The contract, run against one model. `refusedKey` gives what its provider says when it refuses
 * the key: for the real one, what it answers a key that is not one. `refusedRequest` gives what it
 * says when it refuses the request itself: for the real one, what it answers asked for a model it
 * does not know.
 */
function contract(
  name: string,
  model: () => AgentModel,
  refused: { key: () => Promise<string>; request: () => Promise<string> },
) {
  describe(`the model: ${name}`, () => {
    test("it is one the code ships a price for", () => {
      expect(PRICES[model().id]).toBeDefined();
    });

    test("it answers a Message in words, and says how many tokens it took", async () => {
      const answer = await ask(model(), "Say hello in one word.");

      expect(answer.stopReason).toBe("stop");
      expect(answer.content.some((block) => block.type === "text" && block.text.trim())).toBe(true);
      expect(answer.usage.input).toBeGreaterThan(0);
      expect(answer.usage.output).toBeGreaterThan(0);
    });

    test("the provider refusing the key, refusing the request, and being unavailable are told apart", async () => {
      expect(runFailure("model_error", await refused.key())).toBe("key_refused");
      expect(runFailure("model_error", await refused.request())).toBe("request_refused");
      expect(runFailure("model_error", UNAVAILABLE)).toBe("model_unavailable");
    });

    test("offered a tool and asked to use it, it calls it with input the schema takes", async () => {
      const answer = await ask(model(), "Use record_note to record: buy milk.", [RECORD]);

      expect(answer.stopReason).toBe("toolUse");
      const call = answer.content.find((block) => block.type === "toolCall");
      expect(call).toMatchObject({ name: "record_note", arguments: { words: expect.any(String) } });
    });
  });
}

contract(
  "scripted",
  () => {
    // Scripted to do what the contract asks, as a model would.
    scriptModel((context) =>
      lastWords(context).includes("record_note")
        ? fauxAssistantMessage(fauxToolCall("record_note", { words: "buy milk" }), {
            stopReason: "toolUse",
          })
        : fauxAssistantMessage("Hello."),
    );
    const scripted = testModel();
    if (typeof scripted === "string") throw new Error("No scripted model");
    return scripted;
  },
  { key: async () => KEY_REFUSED, request: async () => REQUEST_REFUSED },
);

const real = inject("realModel");
if (real) {
  const configured = (key: string) => {
    const found = anthropicModel({ AGENT_API_KEY: key, AGENT_MODEL: real.model });
    if (typeof found === "string") throw new Error(`No model to run against: ${found}`);
    return found;
  };
  contract("real", () => configured(real.key), {
    key: async () => (await ask(configured("sk-ant-not-a-key"), "Hello.")).errorMessage ?? "",
    request: async () =>
      (await ask(configured(real.key), "Hello.", [], "claude-not-a-model")).errorMessage ?? "",
  });
}

describe("when the real model's Conversation is compacted (section 5.1)", () => {
  test.each(Object.keys(PRICES))(
    "on %s, once it passes 80,000 tokens, keeping about the last 20,000",
    (id) => {
      const configured = anthropicModel({ AGENT_API_KEY: "sk-ant-test", AGENT_MODEL: id });
      if (typeof configured === "string") throw new Error(`No model ${id}: ${configured}`);
      const window = configured.models.getModel(configured.provider, configured.id)?.contextWindow;
      if (window === undefined) throw new Error(`pi-ai gives no window for ${id}`);
      expect(window).toBeGreaterThan(80_000);
      // The runtime compacts above the model's window less the room it keeps free.
      expect(window - (configured.compaction?.reserveTokens ?? window)).toBe(80_000);
      expect(configured.compaction?.keepRecentTokens).toBe(20_000);
    },
  );
});

describe("why a Run failed, from the provider's answer", () => {
  test.each([
    [answer(400, "invalid_request_error", "Tool reference 'x' not found in available tools.")],
    [answer(404, "not_found_error", "model: claude-not-a-model")],
    [answer(413, "request_too_large", "Request exceeds the maximum allowed number of bytes.")],
    // Its message quotes the request, which may hold any words, those of a refused key too.
    [answer(400, "invalid_request_error", "Tool reference 'billing_lookup' not found.")],
    [answer(400, "invalid_request_error", "messages.0: 'room 403, usage limit' is not valid.")],
    // The runtime may say first what it was doing when the provider refused it.
    [`Compaction failed: Summarization failed: ${answer(400, "invalid_request_error", "No.")}`],
    // An error sent during a stream has a body and no status.
    [answer(null, "invalid_request_error", "Tool reference 'x' not found in available tools.")],
  ])("a request the provider refuses is refused, which no wait mends: %s", (said) => {
    expect(runFailure("model_error", said)).toBe("request_refused");
  });

  test.each([
    [answer(401, "authentication_error", "invalid x-api-key")],
    [answer(403, "permission_error", "Your API key does not have permission to use this model.")],
    [
      answer(
        400,
        "invalid_request_error",
        "Your credit balance is too low to access the Anthropic API.",
      ),
    ],
    [answer(400, "invalid_request_error", "You have reached your specified API usage limits.")],
    [answer(402, "billing_error", "There is an issue with your payment method.")],
  ])("the key the provider refuses is refused, even as a 400: %s", (said) => {
    expect(runFailure("model_error", said)).toBe("key_refused");
  });

  test.each([
    [answer(408, "timeout_error", "Request timed out.")],
    [answer(429, "rate_limit_error", "Number of request tokens has exceeded your rate limit.")],
    [answer(500, "api_error", "Internal server error")],
    [answer(529, "overloaded_error", "Overloaded")],
    [answer(null, "overloaded_error", "Overloaded")],
    ["fetch failed"],
  ])("the model not reached, which waiting mends, is unavailable: %s", (said) => {
    expect(runFailure("model_error", said)).toBe("model_unavailable");
  });

  test.each([
    ["I won't help with that."],
    // Its explanation may hold any words, those of a refused key or a refused request too.
    ["I can't discuss billing for room 403."],
    [answer(400, "invalid_request_error", "No.")],
    [DECLINED_WITHOUT_EXPLANATION],
  ])("a model that declined to answer, by the provider's stop reason, declined: %s", (said) => {
    expect(runFailure("model_error", said, "refusal")).toBe("model_declined");
  });

  test("a model that declined with no explanation declines by pi-ai's own sentence alone", () => {
    expect(runFailure("model_error", DECLINED_WITHOUT_EXPLANATION)).toBe("model_declined");
  });

  test("an answer that ended otherwise is not read as declined", () => {
    expect(runFailure("model_error", "fetch failed", "end_turn")).toBe("model_unavailable");
    expect(runFailure("model_error", "billing", undefined)).toBe("key_refused");
  });
});

describe("the deploy's check of the configured model", () => {
  test("a model the code ships no price for fails it, naming the model and the ones priced", () => {
    expect(unpricedModel({ AGENT_MODEL: "claude-haiku-4-5" })).toBe(
      'The configured model "claude-haiku-4-5" has no price shipped with Praxis, so its Runs could not be counted against the spend cap. Name one of: claude-sonnet-5-5, claude-sonnet-5-6.',
    );
  });

  test("the default, or a model priced, passes it", () => {
    expect(unpricedModel({})).toBeNull();
    expect(unpricedModel({ AGENT_MODEL: " claude-sonnet-5-5 " })).toBeNull();
    expect(unpricedModel({ AGENT_MODEL: " claude-sonnet-5-6 " })).toBeNull();
  });
});

describe("Sonnet 5.6 in the Anthropic provider", () => {
  /** The Agent's model as a Deployment that names none runs it, and Pi's own entry for it. */
  function deployedDefault() {
    const agent = anthropicModel({ AGENT_API_KEY: "test-key" });
    if (typeof agent === "string") throw new Error(agent);
    const model = agent.models.getModel(agent.provider, agent.id);
    if (!model) throw new Error(`Pi has no entry for ${agent.id}`);
    return { agent, model };
  }

  test("the deployed default sends an adaptive request with the Agent's tools", async () => {
    const { agent, model } = deployedDefault();
    expect(agent.id).toBe("claude-sonnet-5-6");
    expect(model.contextWindow).toBe(1_000_000);
    expect(agent.compaction).toEqual({ reserveTokens: 920_000, keepRecentTokens: 20_000 });

    const requests: { headers: Headers; body: unknown }[] = [];
    await agent.models.completeSimple(
      model,
      {
        systemPrompt: "Use the tool when asked.",
        messages: [{ role: "user", content: "Record buy milk.", timestamp: 0 }],
        tools: [RECORD],
      },
      {
        maxRetries: 0,
        fetch: async (input, init) => {
          const request = new Request(input, init);
          requests.push({ headers: request.headers, body: await request.json() });
          return Response.json(
            { type: "error", error: { type: "invalid_request_error" } },
            {
              status: 400,
            },
          );
        },
      },
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.get("anthropic-beta")).toContain(
      "thinking-binding-controls-2026-08-01",
    );
    expect(requests[0]?.body).toMatchObject({
      model: "claude-sonnet-5-6",
      stream: true,
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      tools: expect.arrayContaining([expect.objectContaining({ name: RECORD.name })]),
    });
    expect(requests[0]?.body).not.toHaveProperty("fallbacks");
    expect(
      costOf(agent.id, { input: 1000, output: 100, cacheRead: 1000, cacheWrite: 1000 }),
    ).toBeCloseTo(0.0056);
  });

  test("an answer that never matched a tool's schema is one the runtime asks for again", async () => {
    const { agent, model } = deployedDefault();

    const answer = await agent.models.completeSimple(
      model,
      { messages: [{ role: "user", content: "Record buy milk.", timestamp: 0 }], tools: [RECORD] },
      { maxRetries: 0, fetch: async () => endingWith("schema_enforcement_failed") },
    );

    expect(answer).toMatchObject({
      stopReason: "error",
      rawStopReason: "schema_enforcement_failed",
      errorMessage: NEVER_MATCHED,
    });
    expect(isRetryableAssistantError(answer)).toBe(true);
    const failure = runFailure("model_error", answer.errorMessage, answer.rawStopReason);
    expect(failure).toBe("model_unavailable");
    expect(mendedByWaiting(failure)).toBe(true);
  });
});
