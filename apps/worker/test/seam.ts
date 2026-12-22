import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  type Accent,
  type Caller,
  type ContextMade,
  type DeploymentToolName,
  type DeploymentToolOutput,
  type Held,
  isHeld,
  LIVE_QUERY,
  type LiveChanges,
  type LiveMessage,
  PAGE_SIZE,
  type ToolName,
  type ToolOutput,
  type ToolResult,
  tools,
} from "@praxis/domain";
import { RUNTIME_TABLES } from "../src/agent.ts";
import { reachContext } from "../src/routing.ts";
import { clearBeforeChecks } from "./after-test.ts";
import { leftBehind, throughDeploymentOracle, throughOracle, wakeThroughOracle } from "./oracle.ts";
import { addSteps, failingStep } from "./upgrade-faults.ts";

export const hand: Caller = { kind: "hand" };
export const agent: Caller = { kind: "agent" };
export const clock: Caller = { kind: "clock" };
export const connection = { kind: "connection", id: "claude-code", name: "Claude Code" } as const;
export const readOnlyConnection = {
  kind: "read_only_connection",
  id: "reader",
  name: "Reader",
} as const;
export const everyCaller = [hand, agent, clock, connection, readOnlyConnection];

export const DAY = 24 * 60 * 60 * 1000;

/**
 * How long a test that fills more than a page through the oracle may take: each of its many
 * calls, a read as much as a write, is judged by the oracle, whose snapshots read every record
 * and the words index, so each costs more as the records held grow. The Standing Entries paging
 * test took 4.1s of the default 5s beside busy loops and timed out on a CI runner. Each such test
 * sets it (CODING_STANDARDS.md), which `test/setup.ts` checks after each test.
 */
export const MANY_WRITES_TIMEOUT = 30_000;

/**
 * What is wrong with a test's timeout for the calls it made through the oracle, or null: more
 * than a page of them needs `MANY_WRITES_TIMEOUT` at least. The calls are counted, not guessed
 * from the source, so a test that makes many records in few calls keeps the default.
 */
export function timeoutShortOfCalls(calls: number, timeout: number): string | null {
  // A timeout of 0 is none at all, to Vitest.
  if (calls <= PAGE_SIZE || timeout === 0 || timeout >= MANY_WRITES_TIMEOUT) return null;
  return `This test made ${calls} calls through the oracle, more than a page of ${PAGE_SIZE}, on a timeout of ${timeout}ms: set MANY_WRITES_TIMEOUT from test/seam.ts as its own timeout (CODING_STANDARDS.md).`;
}

/** A test's way into a Deployment object, as `newDeployment` gives it. */
export type Deployment = ReturnType<typeof newDeployment>;

/**
 * A fresh Deployment object, at a time the test sets, holding no Context until one is made, or
 * the one with an id a fixture laid an earlier release's tables in (test/dump.ts).
 * Its tools are called as a named caller, and a Context in it is reached the way the Worker
 * reaches one: the Deployment object says which object it is, and every call to that object
 * goes through the oracle. Tests in a file share storage, every binding's, and each file has its
 * own: so each makes its own objects by a fresh id, and a test of the bucket empties it first.
 */
export function newDeployment(startAt = "2026-11-15T09:00:00.000Z", existing?: string) {
  const id =
    existing === undefined ? env.DEPLOYMENT.newUniqueId() : env.DEPLOYMENT.idFromString(existing);
  // Taken afresh for each call: a stub held across an object woken again is broken.
  const deployment = () => env.DEPLOYMENT.get(id);
  const time = { now: Date.parse(startAt) };
  const contextOf = (id: string) => env.CONTEXT.get(env.CONTEXT.idFromString(id));
  // Every call goes through the oracle, which holds a write's reach into a Context to its Effects.
  const callAny = (caller: Caller, tool: string, input: unknown, device?: string) =>
    throughDeploymentOracle(deployment(), contextOf, {
      caller,
      tool,
      input,
      arrivedAt: time.now,
      ...(device === undefined ? {} : { device }),
    });

  return {
    /** The Deployment object's id. */
    id: id.toString(),
    /** Move the Deployment's clock on, and every Context's in it. */
    advance(ms: number) {
      time.now += ms;
    },
    call<N extends DeploymentToolName>(caller: Caller, tool: N, input: unknown) {
      return callAny(caller, tool, input) as Promise<ToolResult<DeploymentToolOutput[N]>>;
    },
    /** Call a Deployment tool as the hand from the screen on a Device, as its header names it. */
    callFrom<N extends DeploymentToolName>(device: string, tool: N, input: unknown) {
      return callAny(hand, tool, input, device) as Promise<ToolResult<DeploymentToolOutput[N]>>;
    },
    /** For calling a Deployment tool the registry may not have, by any name. */
    callAny,
    /** Make the daily Backup at the time the test has set, as the Worker's daily trigger asks. */
    backUp() {
      return deployment().backUp(time.now);
    },
    /**
     * Delete a Context's object for good as `delete_context` asks it to, with the Deployment object
     * never hearing it was done, as when the answer is lost on the way back.
     */
    deleteObjectUnheard(id: string) {
      return contextOf(id).deleteForGood();
    },
    /**
     * Call a Deployment tool past the oracle, for a call a test makes lose an answer on its way,
     * as a move whose Context took the unit and never said so: what changed is then not what the
     * call returned, which the oracle would rightly fail.
     */
    callUnjudged<N extends DeploymentToolName>(caller: Caller, tool: N, input: unknown) {
      return deployment().call({ caller, tool, input, arrivedAt: time.now }) as Promise<
        ToolResult<DeploymentToolOutput[N]>
      >;
    },
    /**
     * Call a Context's tool past the oracle, for one on its way in as its Context is deleted: what
     * went meanwhile is not what the call changed.
     */
    callUnjudgedIn(id: string, caller: Caller, tool: string, input: unknown) {
      return contextOf(id).call({ caller, tool, input, arrivedAt: time.now }) as Promise<
        ToolResult<unknown>
      >;
    },
    /**
     * Have a Context's object take a unit out for a move as `move_record` asks it to, with the
     * Deployment object never hearing it was done, as when the answer is lost on the way back.
     */
    beginMoveUnheard(
      from: string,
      asked: { record: { kind: "entry" | "project"; id: string }; unit: string[]; to: string },
    ) {
      return contextOf(from).beginMove(
        { id: crypto.randomUUID(), ...asked },
        { caller: hand, at: time.now },
      );
    },
    /**
     * Fire a Context's alarm at the time the test has set, retired or not, as the platform fires
     * every object's: a retired Context is reached by no request.
     */
    fireAlarmOf(id: string) {
      return wakeThroughOracle(contextOf(id), time.now);
    },
    /**
     * Run the alarm the platform has scheduled for a Context, retired or not, as the platform
     * would, by the real clock. False when none is scheduled.
     */
    runScheduledAlarmOf(id: string) {
      return runDurableObjectAlarm(contextOf(id));
    },
    /** What a Context deleted still holds: its tables, its alarm, its part of the meaning index. */
    leftBehindOf(id: string) {
      return leftBehind(contextOf(id));
    },
    /** Wait until a Context's meaning index has taken in its queue, retired or not, as far as it goes. */
    meaningSettledOf(id: string) {
      return contextOf(id).meaningSettled();
    },
    /**
     * Wake a Context's object again, as when it is evicted and the next thing reaches it, under the
     * release the test names: it climbs its ladder as it wakes (section 11).
     */
    wakeAgain(id: string) {
      return wakeAgain(contextOf(id));
    },
    /** When the platform fires a Context's alarm, by the real clock, or null with none set. */
    alarmOf(id: string): Promise<number | null> {
      return runInDurableObject(contextOf(id), (_, state) => state.storage.getAlarm());
    },
    /**
     * Hold the answer to the next `count` reads its object makes of a Context's alarm, each as it
     * stood when read, until `release`; `reached` settles once one is held.
     */
    async holdAlarmReads(id: string, count = Number.POSITIVE_INFINITY) {
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let left = count;
      let held = () => {};
      const reached = new Promise<void>((resolve) => {
        held = resolve;
      });
      clearBeforeChecks(() => release());
      await runInDurableObject(contextOf(id), (_, { storage }) => {
        const getAlarm = storage.getAlarm.bind(storage);
        storage.getAlarm = async () => {
          const at = await getAlarm();
          if (left > 0) {
            left -= 1;
            held();
            await released;
          }
          return at;
        };
      });
      return { reached, release: () => release() };
    },
    /**
     * Hold the next commit a Context's Agent's runtime begins until `release`, as one slow to land;
     * `reached` settles once it is held.
     */
    async holdNextCommit(id: string) {
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held = () => {};
      const reached = new Promise<void>((resolve) => {
        held = resolve;
      });
      clearBeforeChecks(() => release());
      await runInDurableObject(contextOf(id), (_, { storage }) => {
        const transaction = storage.transaction.bind(storage);
        storage.transaction = async (closure) => {
          storage.transaction = transaction;
          held();
          await released;
          return transaction(closure);
        };
      });
      return { reached, release: () => release() };
    },
    /**
     * The alarm of a Context as it stood when its Agent's runtime next began a commit, which is what
     * wakes an object evicted right after: `alarm` settles once it has begun one.
     */
    async alarmAtNextCommit(id: string): Promise<{ alarm: Promise<number | null> }> {
      let began = (_: number | null) => {};
      const alarm = new Promise<number | null>((resolve) => {
        began = resolve;
      });
      await runInDurableObject(contextOf(id), (_, { storage }) => {
        const transaction = storage.transaction.bind(storage);
        storage.transaction = async (closure) => {
          storage.transaction = transaction;
          began(await storage.getAlarm());
          return transaction(closure);
        };
      });
      return { alarm };
    },
    /** Leave a Context with a Conversation its runtime cannot open, once its object wakes again. */
    leaveRuntimeUnopenable(id: string) {
      return leaveRuntimeUnopenable(contextOf(id));
    },
    /**
     * Leave a Context with a Run its runtime opens on and cannot take up, once its object wakes
     * again: the live state of its Conversation as a later release would have kept it.
     */
    async leaveLiveStateNewer(id: string) {
      await runInDurableObject(contextOf(id), (_, state) => {
        const changed = state.storage.sql.exec(
          `UPDATE "${RUNTIME_TABLES}document_revisions" SET version = 99
           WHERE document_id IN (SELECT id FROM "${RUNTIME_TABLES}documents" WHERE kind = 'pi.live')`,
        ).rowsWritten;
        if (changed === 0) throw new Error("The runtime keeps no live state of the Conversation");
      });
    },
    /**
     * Leave a Context with every Run going as one whose submission the runtime no longer has, once
     * its object wakes again.
     */
    async loseSubmissions(id: string) {
      await runInDurableObject(contextOf(id), (_, state) => {
        const changed = state.storage.sql.exec(
          `UPDATE runs SET submission = submission + 1000000 WHERE ended IS NULL`,
        ).rowsWritten;
        if (changed === 0) throw new Error("No Run is going in the Context");
      });
    },
    /** Wake this Deployment's own object again, as `wakeAgain` does a Context's. */
    wakeItselfAgain() {
      return wakeAgain(deployment());
    },
    /**
     * Have a Context's object stuck on its upgrade (section 11), as when a step of the release
     * fails: it wakes again with one that does at the top of its ladder.
     */
    stickOnUpgrade(id: string) {
      addSteps(id, failingStep);
      return wakeAgain(contextOf(id));
    },
    /** The Context with this id, reached through the Deployment object as the Worker does. */
    context(id: string) {
      return contextHandle(time, () => reachContext(env, deployment(), id));
    },
  };
}

/**
 * Run `during` as under a later release that changed the declaration of the tool `name`: its
 * description says more. An object woken meanwhile declares it so to the runtime. The declarations
 * are fixed in the code, so this writes the one the test isolate holds, and puts it back after.
 */
export async function underChangedDeclaration(
  name: ToolName,
  during: () => Promise<void>,
): Promise<void> {
  const declared: { description: string } = tools[name];
  const before = declared.description;
  declared.description = `${before} Changed by a later release.`;
  try {
    await during();
  } finally {
    declared.description = before;
  }
}

/**
 * Leave a Context's object with runtime tables its runtime will not open, as a release whose
 * runtime does not know their version would: it keeps the version its own tables are at.
 */
export async function leaveRuntimeUnopenable(stub: DurableObjectStub): Promise<void> {
  await runInDurableObject(stub, (_, state) => {
    const sql = state.storage.sql;
    const [versions] = sql
      .exec<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ? AND name LIKE '%schema%'`,
        `${RUNTIME_TABLES}%`,
      )
      .toArray();
    if (versions === undefined) throw new Error("The runtime keeps no version of its tables");
    sql.exec(`UPDATE "${versions.name}" SET version = 99`);
  });
}

/**
 * Wake an object again: its instance is thrown away, its storage kept, and the next thing to reach
 * it makes a new one, which climbs its ladder as it wakes (section 11). The stub given is broken
 * from then on: reach the object by a new one.
 */
export async function wakeAgain(stub: DurableObjectStub): Promise<void> {
  try {
    // The reason the Vitest pool gives when it disposes of an instance itself, whose line workerd
    // logs for each task the abort breaks the pool leaves out. Any other reason is logged as an
    // uncaught exception, over a hundred lines a run of upgrade.test.ts that say nothing.
    await runInDurableObject(stub, (_, state) => state.abort("Instance dispose"));
  } catch {
    // Thrown by the abort itself.
  }
}

/**
 * A fresh Context, made by the hand in a Deployment of its own with this name and time zone, in
 * UTC unless one is given, and reached through the Deployment object.
 */
export function newContext(
  startAt = "2026-11-15T09:00:00.000Z",
  made: ContextMade & { accent?: Accent } = { name: "Personal", time_zone: "UTC" },
) {
  const deployment = newDeployment(startAt);
  const context = deployment
    .call(hand, "create_context", { accent: "blue", ...made })
    .then((result) => deployment.context(value(result).record.id));
  return {
    advance: deployment.advance,
    fireAlarm: () => context.then((reached) => reached.fireAlarm()),
    runScheduledAlarm: () => context.then((reached) => reached.runScheduledAlarm()),
    call<N extends ToolName>(caller: Caller, tool: N, input: unknown) {
      return context.then((reached) => reached.call(caller, tool, input));
    },
    callAny(caller: Caller, tool: string, input: unknown) {
      return context.then((reached) => reached.callAny(caller, tool, input));
    },
    listen: (address?: string) => context.then((reached) => reached.listen(address)),
    runsEnded: () => context.then((reached) => reached.runsEnded()),
    meaningSettled: () => context.then((reached) => reached.meaningSettled()),
  };
}

/**
 * A fresh Context made by the hand in a Deployment of its own, as `contextIn` makes one, with that
 * Deployment: for a test that calls a Deployment tool about it, or that reaches its object.
 */
export async function contextWithItsDeployment(
  startAt = "2026-11-15T09:00:00.000Z",
  name = "Work",
) {
  const deployment = newDeployment(startAt);
  return { deployment, ...(await contextIn(deployment, name)) };
}

/**
 * A Context made by the hand in this Deployment, in UTC and blue unless told otherwise, with its id
 * and its record, and reached as the Worker reaches one: for a test that makes more than one in a
 * Deployment, or that does something in the Deployment before making one.
 */
export async function contextIn(
  deployment: Deployment,
  name = "Work",
  settings: { time_zone?: string; accent?: Accent } = {},
) {
  const made = await deployment.call(hand, "create_context", {
    name,
    time_zone: "UTC",
    accent: "blue",
    ...settings,
  });
  const { record } = value(made);
  return { id: record.id, record, context: deployment.context(record.id) };
}

/** A Context's object as a test reaches it, once the Deployment object has said which it is. */
function contextHandle(time: { now: number }, reach: () => ReturnType<typeof reachContext>) {
  const callAny = async (caller: Caller, tool: string, input: unknown) => {
    const reached = await reach();
    if (!reached.ok) return reached;
    return throughOracle(reached.value, { caller, tool, input, arrivedAt: time.now });
  };
  const stub = async () => {
    const reached = await reach();
    if (!reached.ok) throw new Error(`No Context reached: ${reached.error.message}`);
    return reached.value;
  };

  return {
    /** Fire the Context's alarm at the time the test has set. */
    async fireAlarm() {
      return wakeThroughOracle(await stub(), time.now);
    },
    /**
     * Run the alarm the platform has scheduled, as the platform would, by the real clock.
     * False when none is scheduled. It runs at the object's own time, which the oracle cannot
     * know, so it holds nothing to forgetting what left the Context: a test of that fires the
     * alarm with `fireAlarm`.
     */
    async runScheduledAlarm() {
      return runDurableObjectAlarm(await stub());
    },
    call<N extends ToolName>(caller: Caller, tool: N, input: unknown) {
      return callAny(caller, tool, input) as Promise<ToolResult<ToolOutput[N]>>;
    },
    /** For calling a tool the registry may not have, by any name. */
    callAny,
    /**
     * Wait until every Run in the Context has ended and its record says how: a Run goes on after
     * `send_message` answers, and the screen learns it ended on the live channel.
     */
    async runsEnded() {
      return (await stub()).runsEnded();
    },
    /**
     * Wait until the Context's meaning index has taken in what its writes queued, as far as it
     * goes: an Entry is found by meaning shortly after it is saved, not at once.
     */
    async meaningSettled() {
      return (await stub()).meaningSettled();
    },
    /** Open a live channel to the Context's object, as the screen does (section 9.5). */
    /** Open a live channel as the screen does, or at another address, as an earlier screen's. */
    async listen(address?: string) {
      return listenTo(await stub(), address);
    },
  };
}

/**
 * Where the screen opens a Context's live channel, asking for an answer a piece at a time and the
 * Run's tool calls counted.
 */
const LIVE_ADDRESS = `/live?${LIVE_QUERY}`;

/**
 * A live channel open on a Context's object. What it carries is read in order with `next`, and
 * `closed` settles with the code and reason when the object closes it.
 */
async function listenTo(stub: DurableObjectStub, address = `https://praxis.test${LIVE_ADDRESS}`) {
  const response = await stub.fetch(address, {
    headers: { upgrade: "websocket" },
  });
  const socket = response.webSocket;
  if (!socket) throw new Error(`The object did not open a live channel: ${response.status}`);
  socket.accept();

  const arrived: LiveMessage[] = [];
  const waiting: ((message: LiveMessage) => void)[] = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as LiveMessage;
    const waiter = waiting.shift();
    if (waiter) waiter(message);
    else arrived.push(message);
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    socket.addEventListener("close", ({ code, reason }) => resolve({ code, reason })),
  );

  return {
    /** The next message the channel carries, once it arrives. */
    next(): Promise<LiveMessage> {
      const message = arrived.shift();
      if (message) return Promise.resolve(message);
      return new Promise((resolve) => waiting.push(resolve));
    },
    /** The next message carrying changes, skipping what the Conversation sends. */
    async nextChanges(): Promise<LiveChanges> {
      for (;;) {
        const message = await this.next();
        if (message.kind === "changes") return message;
      }
    },
    /** Send something up the channel, which nothing is meant to travel. */
    send(data: string) {
      socket.send(data);
    },
    closed,
    close() {
      socket.close(1000, "Done");
    },
  };
}

/** The value of a success, failing the test on an error. */
export function value<T>(result: ToolResult<T>): T {
  if (!result.ok)
    throw new Error(`Expected success, got ${result.error.code}: ${result.error.message}`);
  return result.value;
}

/**
 * The value of a write that ran at once, failing the test on an error or on a Held Change left in
 * its place (section 4.7).
 */
export function atOnce<T extends object>(result: ToolResult<T>): Exclude<T, Held> {
  const got = value(result);
  if (isHeld(got)) throw new Error("Expected the change made at once, got a Held Change");
  return got as Exclude<T, Held>;
}

/** The Held Change a held call left, failing the test on an error or on a change made at once. */
export function left<T extends object>(result: ToolResult<T>): Held {
  const got = value(result);
  if (!isHeld(got)) throw new Error("Expected a Held Change left, got the change made at once");
  return got;
}
