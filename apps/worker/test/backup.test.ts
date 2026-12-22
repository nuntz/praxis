import { exportZip } from "@praxis/domain";
import { beforeEach, describe, expect, test } from "vitest";
import { loseNextAnswer } from "./answer-faults.ts";
import { emptyBucket, holdKeeping, keptBackups, putBeside, setBucketRefusing } from "./bucket.ts";
import { marked } from "./markers.ts";
import {
  atOnce,
  contextIn,
  contextWithItsDeployment,
  DAY,
  hand,
  newDeployment,
  value,
} from "./seam.ts";
import { mendSteps, wakeUnder } from "./upgrade-faults.ts";

// The daily Backup (sections 10.1, 10.3 and 10.5, ADR 0018): the Export's file, made by the system
// once a day into R2 on the person's account and deleted after 30 days, always on. The Worker's
// daily trigger asks the Deployment object for it, as `backUp` does here at the test's time.

// The tests of a file share its bucket, so each starts with it empty.
beforeEach(emptyBucket);

/** The text of each file a stored zip holds, by its path, read from its central directory. */
function readArchive(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const end = bytes.length - 22;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  for (let n = 0; n < count; n++) {
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const path = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    files.set(path, decoder.decode(bytes.subarray(start, start + size)));
    at += 46 + nameLength;
  }
  return files;
}

describe("the daily Backup", () => {
  test("is the Export's file, kept in the bucket under the day it was made, holding every Context, retired ones too", async () => {
    const deployment = newDeployment("2026-11-15T03:00:00.000Z");
    const { id: work } = await contextIn(deployment, "Work");
    const { id: home } = await contextIn(deployment, "Home");
    const words = marked("Call Ana about the roof: café, 屋根 🏠");
    atOnce(await deployment.context(home).call(hand, "record_entry", { words }));
    await deployment.call(hand, "retire_context", { id: home });

    await deployment.backUp();

    const exported = value(await deployment.call(hand, "make_export", {}));
    const kept = await keptBackups();
    expect([...kept.keys()]).toEqual(["praxis-export-2026-11-15.zip"]);
    const backup = kept.get("praxis-export-2026-11-15.zip") ?? new Uint8Array();
    expect(backup).toEqual(exportZip(exported));
    const files = readArchive(backup);
    expect([...files.keys()]).toEqual([
      "deployment.json",
      `contexts/${work}.json`,
      `contexts/${home}.json`,
    ]);
    expect(JSON.parse(files.get(`contexts/${home}.json`) ?? "null").entries).toEqual([
      expect.objectContaining({ words }),
    ]);
  });

  test("is deleted once it is 30 days old, by the Backup made that day", async () => {
    const { deployment } = await contextWithItsDeployment("2026-11-15T03:00:00.000Z");
    await deployment.backUp();
    deployment.advance(29 * DAY);
    await deployment.backUp();
    expect([...(await keptBackups()).keys()]).toEqual([
      "praxis-export-2026-11-15.zip",
      "praxis-export-2026-12-14.zip",
    ]);

    deployment.advance(DAY);
    await deployment.backUp();

    expect([...(await keptBackups()).keys()]).toEqual([
      "praxis-export-2026-12-14.zip",
      "praxis-export-2026-12-15.zip",
    ]);
  });

  test("is deleted on its 30th day in UTC, though that day's Backup is made a few seconds earlier in the day than it was", async () => {
    // The trigger's time is not the same to the second for ever: these are two production had.
    const { deployment } = await contextWithItsDeployment("2026-11-20T03:00:45.413Z");
    expect(await deployment.backUp()).toBe("made");
    deployment.advance(30 * DAY - 3_413);

    await deployment.backUp();

    expect([...(await keptBackups()).keys()]).toEqual(["praxis-export-2026-12-20.zip"]);
  });

  test("is kept on its 29th day in UTC, though that day's Backup is made later in the day than it was", async () => {
    const { deployment } = await contextWithItsDeployment("2026-11-20T03:00:42.000Z");
    await deployment.backUp();
    deployment.advance(29 * DAY + 20 * 60 * 60 * 1000);

    await deployment.backUp();

    expect([...(await keptBackups()).keys()]).toEqual([
      "praxis-export-2026-11-20.zip",
      "praxis-export-2026-12-19.zip",
    ]);
  });

  test("leaves alone what in the bucket does not say when it was made, and still deletes the Backup that is 30 days old", async () => {
    const { deployment } = await contextWithItsDeployment("2026-11-15T03:00:00.000Z");
    expect(await deployment.backUp()).toBe("made");
    await putBeside("no-made-at.txt");
    await putBeside("unreadable-made-at.txt", "a while ago");
    deployment.advance(30 * DAY);

    await deployment.backUp();

    expect([...(await keptBackups()).keys()]).toEqual([
      "no-made-at.txt",
      "praxis-export-2026-12-15.zip",
      "unreadable-made-at.txt",
    ]);
  });

  test("none made for three days since the first Context was made is a standing Notice in every Context, tried or not, until one is made", async () => {
    const deployment = newDeployment("2026-11-15T03:00:00.000Z");
    const { context: work } = await contextIn(deployment, "Work");
    deployment.advance(DAY);
    const { context: home } = await contextIn(deployment, "Home");
    setBucketRefusing(true);
    expect(await deployment.backUp()).toBe("failed");
    // The daily trigger fires on no other day.
    deployment.advance(2 * DAY - 60_000);
    expect(value(await work.call(hand, "list_notices", {})).items).toEqual([]);

    deployment.advance(60_000);

    const notice = { kind: "no_backup", last_made: null };
    expect(value(await work.call(hand, "list_notices", {})).items).toEqual([notice]);
    expect(value(await home.call(hand, "list_notices", {})).items).toEqual([notice]);
    expect(value(await deployment.call(hand, "get_last_backup", {}))).toEqual({ made_at: null });

    setBucketRefusing(false);
    await deployment.backUp();

    expect(value(await work.call(hand, "list_notices", {})).items).toEqual([]);
  });

  test("none succeeding for three days since the last one made is a standing Notice saying when that was", async () => {
    const { deployment, context: work } = await contextWithItsDeployment(
      "2026-11-15T03:00:00.000Z",
    );
    await deployment.backUp();
    setBucketRefusing(true);
    deployment.advance(DAY);
    expect(await deployment.backUp()).toBe("failed");
    // A day the daily trigger did not fire at all counts as one that failed.
    deployment.advance(2 * DAY - 60_000);
    expect(value(await work.call(hand, "list_notices", {})).items).toEqual([]);

    deployment.advance(60_000);

    expect(value(await work.call(hand, "list_notices", {})).items).toEqual([
      { kind: "no_backup", last_made: "2026-11-15T03:00:00.000Z" },
    ]);
  });

  test("fails while a Context's object does not answer, rather than leave it out", async () => {
    const deployment = newDeployment();
    await contextIn(deployment, "Work");
    loseNextAnswer("exportFile");

    expect(await deployment.backUp()).toBe("failed");
    expect(await deployment.backUp()).toBe("made");
  });

  test("is deleted on its 30th day in UTC by the Backup tried that day, even one that fails, a few seconds earlier in the day than it was made", async () => {
    const { deployment } = await contextWithItsDeployment("2026-11-20T03:00:45.413Z");
    expect(await deployment.backUp()).toBe("made");
    setBucketRefusing(true);
    deployment.advance(30 * DAY - 3_413);

    expect(await deployment.backUp()).toBe("failed");

    expect([...(await keptBackups()).keys()]).toEqual([]);
  });
});

describe("the daily Backup, while a Context is stuck on its upgrade", () => {
  test("carries on for the other Contexts, and keeps the last that holds it past its 30 days until it upgrades, as its Notice says", async () => {
    const deployment = newDeployment("2026-11-15T03:00:00.000Z");
    const { id: work } = await contextIn(deployment, "Work");
    const { id: home } = await contextIn(deployment, "Home");
    await deployment.backUp();
    await deployment.stickOnUpgrade(home);
    deployment.advance(DAY);

    expect(await deployment.backUp()).toBe("made");

    const kept = await keptBackups();
    const files = readArchive(kept.get("praxis-export-2026-11-16.zip") ?? new Uint8Array());
    expect([...files.keys()]).toEqual(["deployment.json", `contexts/${work}.json`]);
    expect(
      JSON.parse(files.get("deployment.json") ?? "null").contexts.map(
        ({ name }: { name: string }) => name,
      ),
    ).toEqual(["Work"]);
    const notice = {
      kind: "context_stuck",
      context: "Home",
      release: "unreleased",
      backup_kept: "2026-11-15T03:00:00.000Z",
    };
    expect(value(await deployment.context(work).call(hand, "list_notices", {})).items).toEqual([
      notice,
    ]);

    deployment.advance(30 * DAY);
    await deployment.backUp();
    expect([...(await keptBackups()).keys()]).toEqual([
      "praxis-export-2026-11-15.zip",
      "praxis-export-2026-12-16.zip",
    ]);

    // Upgraded under a release that mends it, the Backup holds it again, and the one kept for it
    // goes with the others its age.
    mendSteps(home);
    wakeUnder("release-that-mends-it");
    await deployment.wakeAgain(home);
    deployment.advance(DAY);
    await deployment.backUp();

    expect([...(await keptBackups()).keys()]).toEqual([
      "praxis-export-2026-12-16.zip",
      "praxis-export-2026-12-17.zip",
    ]);
    expect(value(await deployment.context(work).call(hand, "list_notices", {})).items).toEqual([]);
  });

  test("keeps the last Backup that held it, though an earlier one finished after it", async () => {
    const deployment = newDeployment("2026-11-15T03:00:00.000Z");
    const { id: work } = await contextIn(deployment, "Work");
    const { id: home } = await contextIn(deployment, "Home");
    const { reached, release } = holdKeeping();
    const earlier = deployment.backUp();
    await reached;
    deployment.advance(DAY);
    // The later one is kept while the earlier waits, which finishes after it.
    await deployment.backUp();
    release();
    await earlier;
    await deployment.stickOnUpgrade(home);
    deployment.advance(DAY);
    await deployment.backUp();

    expect(value(await deployment.context(work).call(hand, "list_notices", {})).items).toEqual([
      expect.objectContaining({ context: "Home", backup_kept: "2026-11-16T03:00:00.000Z" }),
    ]);
  });

  test("an Export the person makes is refused, since it is always the whole Deployment", async () => {
    const deployment = newDeployment("2026-11-15T03:00:00.000Z");
    await contextIn(deployment, "Work");
    const { id: home } = await contextIn(deployment, "Home");
    await deployment.stickOnUpgrade(home);

    expect(await deployment.call(hand, "make_export", {})).toMatchObject({
      ok: false,
      error: { code: "refused", in_the_way: [{ kind: "context", id: home, summary: "Home" }] },
    });
  });
});

describe("get_last_backup", () => {
  test("says when the last Backup was made, and that none has been before the first", async () => {
    const { deployment } = await contextWithItsDeployment("2026-11-15T03:00:00.000Z");
    expect(value(await deployment.call(hand, "get_last_backup", {}))).toEqual({ made_at: null });

    await deployment.backUp();
    deployment.advance(DAY);
    await deployment.backUp();
    deployment.advance(60_000);

    expect(value(await deployment.call(hand, "get_last_backup", {}))).toEqual({
      made_at: "2026-11-16T03:00:00.000Z",
    });
  });
});
