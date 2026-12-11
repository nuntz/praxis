import { afterAll, afterEach, beforeEach, expect } from "vitest";
import { MEANING_REMOVAL_BATCH } from "../src/meaning.ts";
import { clearAnswerFaults } from "./answer-faults.ts";
import { setBucketRefusing } from "./bucket.ts";
import { takeHarnessFaults } from "./harness-faults.ts";
import { captureConsole, forget, leakedMarkers } from "./markers.ts";
import {
  forgetMeanings,
  holdEmbedding,
  setMeaningFailing,
  setMeaningPresent,
  setRemovalBatch,
} from "./meaning-fake.ts";
import {
  answering,
  forgetSuperseded,
  forgetUnresolved,
  scriptModel,
  supersededScripts,
  unresolvedRequests,
} from "./model-fake.ts";
import { forgetOracleCalls, oracleCalls } from "./oracle.ts";
import { setPushFailing, setPushKeyed } from "./push-fake.ts";
import { timeoutShortOfCalls } from "./seam.ts";
import { clearSpendFaults } from "./spend-faults.ts";
import { clearUpgradeFaults } from "./upgrade-faults.ts";
import { resetVoice } from "./voice-fake.ts";

declare module "vitest" {
  interface TaskMeta {
    /** The calls the test made through the oracle, kept beside its time in .vitest/last-run.json. */
    oracleCalls?: number;
  }
}

captureConsole();

beforeEach(forget);

beforeEach(() => {
  setPushFailing(false);
  setPushKeyed(true);
  setBucketRefusing(false);
  setMeaningPresent(true);
  setMeaningFailing(false);
  setRemovalBatch(MEANING_REMOVAL_BATCH);
  forgetMeanings();
  holdEmbedding()();
  clearUpgradeFaults();
  clearSpendFaults();
  clearAnswerFaults();
  resetVoice();
});

// Every test starts with a Deployment that has a model, playing a script that only answers.
beforeEach(() => {
  forgetSuperseded();
  forgetUnresolved();
  scriptModel(answering("Noted."));
});

// Each call through the oracle reads the Context's tables around it, so a test that makes more
// than a page of them sets MANY_WRITES_TIMEOUT, else it passes here and times out on a CI runner
// under load. Registered first, so it runs last of the checks after a test (see below).
afterEach(({ task }) => {
  expect(timeoutShortOfCalls(oracleCalls(), task.timeout)).toBeNull();
});

afterEach(() => {
  expect(
    leakedMarkers(),
    "A marker seeded in words appeared in something logged or in a Notification",
  ).toEqual([]);
});

afterEach(() => {
  expect(
    supersededScripts(),
    "A Context asked a script this test had replaced: a Context keeps the model it was first asked with, so script once and switch inside the script, as heldAnswer() does",
  ).toEqual([]);
});

afterEach(() => {
  expect(
    unresolvedRequests(),
    "The model was asked to remove or add again a tool it was not offered, which the provider refuses (tool_reference_unresolved): a request filtered to fewer tools filters toolsRemoved as it does toolsAdded",
  ).toEqual([]);
});

// A fault thrown off a test's path is only logged, so the harness looks for one after each test,
// and once the file's last is done, after the alarms then due have fired, as they do at once.
function noHarnessFault() {
  expect(
    takeHarnessFaults(),
    "The harness found a fault of a fake or one of its guards, thrown where no test awaited it",
  ).toEqual([]);
}
afterEach(noHarnessFault);

// Hooks after a test run last first, one at a time, and the first to fail stops the rest: so the
// count is kept by the last registered, which runs first and fails nothing, and is checked by the
// first registered, above, which runs after every other check.
beforeEach(forgetOracleCalls);
afterEach(({ task }) => {
  task.meta.oracleCalls = oracleCalls();
});
afterAll(async () => {
  await new Promise((fired) => setTimeout(fired, 100));
  noHarnessFault();
});
