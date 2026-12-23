import { afterAll, afterEach, beforeEach, expect } from "vitest";
import { MEANING_REMOVAL_BATCH } from "../src/meaning.ts";
import { failedChecks, harnessFaultFailure, runRegisteredClears } from "./after-test.ts";
import { clearAnswerFaults } from "./answer-faults.ts";
import { setBucketRefusing } from "./bucket.ts";
import { captureConsole, forget } from "./markers.ts";
import {
  forgetMeanings,
  holdEmbedding,
  holdRemoval,
  setMeaningFailing,
  setMeaningPresent,
  setRemovalBatch,
} from "./meaning-fake.ts";
import { answering, forgetSuperseded, forgetUnresolved, scriptModel } from "./model-fake.ts";
import { forgetOracleCalls, oracleCalls } from "./oracle.ts";
import { setPushFailing, setPushKeyed } from "./push-fake.ts";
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
  holdRemoval().release();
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

beforeEach(forgetOracleCalls);

// The count is kept before the checks, so a test they fail keeps it too, in .vitest/last-run.json.
// What a test set off on purpose is cleared before them, whatever its assertions found.
afterEach(({ task }) => {
  task.meta.oracleCalls = oracleCalls();
  runRegisteredClears();
  expect(failedChecks(oracleCalls(), task.timeout), "Checks after the test failed").toEqual([]);
});

// And once a file's last test is done, after the alarms then due have fired, as they do at once.
afterAll(async () => {
  await new Promise((fired) => setTimeout(fired, 100));
  expect(harnessFaultFailure()).toBeNull();
});
