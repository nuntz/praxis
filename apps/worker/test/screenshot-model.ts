import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { JsonObject } from "@earendil-works/pi-durable";
import { NOTHING_TO_RAISE } from "../src/agent.ts";
import { lastWords, type Script } from "./model-fake.ts";

/** One exchange of a screenshot's Conversation, as scripts/screenshot/seed.json holds it. */
export interface ScreenshotLine {
  person: string;
  /** A call the Agent makes before it answers. */
  call?: { tool: string; input: JsonObject };
  agent: string;
}

const CLOCK_STARTED = /^The clock started this Run/;

/**
 * The model of the README's screenshots: it answers the person's words with the answer `lines`
 * give for them, making the line's call first if it has one, so the Conversation shows none of a
 * journey's script. A Brief or a Review has nothing to raise. Words no line holds throw, which
 * `scriptModel` keeps as the harness's fault, never the model's error, so a seed out of step with
 * its Conversation stops the capture rather than showing a failed Run.
 */
export function screenshotScript(lines: readonly ScreenshotLine[]): Script {
  return (context) => {
    const words = lastWords(context).trim();
    if (CLOCK_STARTED.test(words)) return fauxAssistantMessage(NOTHING_TO_RAISE);
    const line = lines.find((each) => each.person === words);
    if (!line) throw new Error(`The screenshot's seed has no answer to "${words}"`);
    if (!line.call || context.messages.at(-1)?.role === "toolResult") {
      return fauxAssistantMessage(line.agent);
    }
    return fauxAssistantMessage(fauxToolCall(line.call.tool, line.call.input), {
      stopReason: "toolUse",
    });
  };
}
