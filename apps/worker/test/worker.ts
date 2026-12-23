import { contextObject } from "../src/context-object.ts";
import type { Answer, Asked, Asking } from "../src/context-reach.ts";
import { deploymentObject } from "../src/deployment-object.ts";
import type { SpendReport } from "../src/spend-rows.ts";
import { CONTEXT_LADDER, DEPLOYMENT_LADDER } from "../src/steps/index.ts";
import { answerLost, askHeld } from "./answer-faults.ts";
import { refusableBucket } from "./bucket.ts";
import { harnessFault } from "./harness-faults.ts";
import { testMeaning } from "./meaning-fake.ts";
import { testModel } from "./model-fake.ts";
import { nextMoveFault } from "./move-faults.ts";
import { fakePush } from "./push-fake.ts";
import { befallCorrection, befallRunCheck, befallSpendReport } from "./spend-faults.ts";
import { ladderOf, testRelease } from "./upgrade-faults.ts";
import { testVoice } from "./voice-fake.ts";

// The Worker the tests run against: Praxis as deployed, but with each Context's Agent on the
// scripted model the test chose (test/model-fake.ts), so no test calls a real model, its meaning
// index on the fake (test/meaning-fake.ts), its Notifications sent to the fake push service
// (test/push-fake.ts), its Calls set up at the fake voice provider (test/voice-fake.ts), its Backups kept in a bucket a test can make refuse them
// (test/bucket.ts), a move into a Context made to fail as a test says (test/move-faults.ts), a
// correction of a month's spend, or the check before a Run, refused or held as a test says, and any
// other spend report held (test/spend-faults.ts), the answer
// to what the Deployment object asks of a Context lost on its way back, or the question held, by an adapter at the one
// module that asks it (src/context-reach.ts), as a test says (test/answer-faults.ts), and
// each object waking under the release a test names, with steps a test gives it
// (test/upgrade-faults.ts). The plugin runs it in the tests' own isolate, which is how a test
// scripts the model and reads what was pushed.

export { default } from "../src/index.ts";

/** The Worker's environment, under the release a test names. */
function underRelease(env: Env): Env {
  return { ...env, RELEASE: testRelease() } as Env;
}

/**
 * What the Deployment object asks of a Context's object, through an adapter that holds the question
 * or loses the answer as a test says: a move into a Context fails before it is asked, so the Context never takes the
 * unit, or after; any other call is asked, so the Context's object has done and written what was
 * asked, and its answer is dropped. A new call to a Context's object is covered with no more.
 */
const losingAnswers: Asking = async <M extends Asked>(
  { object, asked }: { object: string; asked: M },
  ask: () => Promise<Answer<M>>,
): Promise<Answer<M>> => {
  const fault = asked === "takeMove" ? nextMoveFault(object) : null;
  if (fault === "before") throw new Error("The move did not reach this Context");
  await askHeld(asked);
  const answer = await ask();
  const lost = answerLost(asked, object);
  if (fault === "after" || lost) {
    throw new Error(`The answer to ${asked} was lost`);
  }
  return answer;
};

const DeploymentObjectBase = deploymentObject(
  () => fakePush,
  (id) => ladderOf(DEPLOYMENT_LADDER, id),
  losingAnswers,
);

export class DeploymentObject extends DeploymentObjectBase {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, { ...underRelease(env), BACKUPS: refusableBucket(env.BACKUPS) });
  }

  /** A report that corrects a month is refused or held, and any other held, when the test says so. */
  override async takeSpendReport(report: SpendReport): Promise<void> {
    if (report.corrects === true) await befallCorrection();
    else await befallSpendReport();
    return super.takeSpendReport(report);
  }

  /** The check before a Run is refused or held, when the test says so. */
  override async beforeRun(
    ...asked: Parameters<InstanceType<typeof DeploymentObjectBase>["beforeRun"]>
  ) {
    await befallRunCheck();
    return super.beforeRun(...asked);
  }
}

/**
 * How far before the real now an alarm may be set: the runtime arms one a few milliseconds back
 * for work already due, as a scripted retry is. A test's time is days or years from the real one.
 */
const ALARM_SLACK = 60 * 1000;

/**
 * The platform fires an alarm by the real clock, and one set in the past fires at once. A Context's
 * object keeps its own clock, which a test sets, and arms the platform's alarm by the real clock
 * it stands from. One armed at a test's time unconverted would wake the object at the real time
 * while the test runs, starting a Brief or pruning by a date the test never set: that fails here.
 */
const ContextObjectBase = contextObject(testModel, testMeaning, testVoice, (id) =>
  ladderOf(CONTEXT_LADDER, id),
);

export class ContextObject extends ContextObjectBase {
  constructor(ctx: DurableObjectState, env: Env) {
    const setAlarm = ctx.storage.setAlarm.bind(ctx.storage);
    ctx.storage.setAlarm = (time, options) => {
      const at = typeof time === "number" ? time : time.getTime();
      if (at < Date.now() - ALARM_SLACK) {
        throw harnessFault(
          `A Context's alarm was set at ${new Date(at).toISOString()}, before the real now: an instant of the object's clock was given to the platform unconverted.`,
        );
      }
      return setAlarm(time, options);
    };
    super(ctx, underRelease(env));
  }
}
