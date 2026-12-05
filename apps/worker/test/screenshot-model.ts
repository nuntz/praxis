import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { Exchange } from "../../../scripts/screenshot/exchange.ts";
import { NOTHING_TO_RAISE } from "../src/agent.ts";
import { harnessFault } from "./harness-faults.ts";
import { lastWords, type Script } from "./model-fake.ts";

const CLOCK_STARTED = /^The clock started this Run/;

/**
 * The model of the README's screenshots: it answers the person's words with the answer the
 * exchange holding them gives, making its call first if it has one, so the Conversation shows none of a
 * journey's script. A Brief or a Review has nothing to raise. Words no exchange holds are the
 * harness's fault, never the model's error, so a seed out of step with its Conversation stops the
 * capture rather than showing a failed Run.
 */
export function screenshotScript(exchanges: readonly Exchange[]): Script {
  return (context) => {
    const words = lastWords(context).trim();
    if (CLOCK_STARTED.test(words)) return fauxAssistantMessage(NOTHING_TO_RAISE);
    const exchange = exchanges.find((each) => each.person === words);
    if (!exchange) throw harnessFault(`The screenshot's seed has no answer to "${words}"`);
    if (!exchange.call || context.messages.at(-1)?.role === "toolResult") {
      return fauxAssistantMessage(exchange.agent);
    }
    return fauxAssistantMessage(fauxToolCall(exchange.call.tool, exchange.call.input), {
      stopReason: "toolUse",
    });
  };
}
