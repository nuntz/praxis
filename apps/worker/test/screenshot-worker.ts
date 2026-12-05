import seed from "../../../scripts/screenshot/seed.json" with { type: "json" };
import { contextObject } from "../src/context-object.ts";
import { testMeaning } from "./meaning-fake.ts";
import { scriptModel, testModel } from "./model-fake.ts";
import { screenshotScript } from "./screenshot-model.ts";
import { testVoice } from "./voice-fake.ts";

// The Worker the README's screenshots are taken against (scripts/screenshot.ts): Praxis as
// deployed, with each Context's Agent on the screenshot model, which answers the seed's
// Conversation with its own words and needs no key. Never deployed.

export { DeploymentObject, default } from "../src/index.ts";

scriptModel(screenshotScript(seed.conversation));

export const ContextObject = contextObject(testModel, testMeaning, testVoice);
