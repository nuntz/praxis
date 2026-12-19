import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import type { StandingNotice } from "@praxis/domain";
import {
  callContextTool,
  callDeploymentTool,
  drawn,
  expect,
  holdNext,
  lastShown,
  makeContext,
  onPhone,
  openSettings,
  sentTo,
  sharedContext,
  test,
} from "./fixtures.ts";

// An Export (section 10.1, ADR 0018): the person makes one in the Deployment's settings and keeps
// a zip of Praxis's own JSON files, one for the Deployment and one per Context. A Backup is the
// same file, made by the system each day, and the settings say when the last one was.

/** The paths an archive holds, from its central directory, and each stored file's text. */
function readArchive(bytes: Buffer): Map<string, string> {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const files = new Map<string, string>();
  for (let n = 0; n < count; n++) {
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const local = bytes.readUInt32LE(at + 42);
    const path = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    files.set(path, bytes.toString("utf8", start, start + size));
    at += 46 + nameLength;
  }
  return files;
}

test("the person makes an Export in settings and keeps a zip of the whole Deployment", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const work = await makeContext(page, { name: `Export ${tag}`, time_zone: "UTC", accent: "moss" });
  const words = `Kept in the Export ${tag}`;
  await callContextTool(page, work.id, "record_entry", { words });

  await page.goto("/");
  const section = (await openSettings(page, "Backups and Export")).getByRole("region", {
    name: "Export",
  });
  const downloaded = page.waitForEvent("download");
  await section.getByRole("button", { name: "Make an Export" }).click();
  const download = await downloaded;

  expect(download.suggestedFilename()).toMatch(/^praxis-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const files = readArchive(await readFile(await download.path()));
  const deployment = JSON.parse(files.get("deployment.json") ?? "null");
  expect(deployment).toMatchObject({ format: "praxis-export", format_version: 2 });
  expect(deployment.contexts).toContainEqual(
    expect.objectContaining({ id: work.id, name: work.name, file: `contexts/${work.id}.json` }),
  );
  const context = JSON.parse(files.get(`contexts/${work.id}.json`) ?? "null");
  expect(context.entries).toEqual([expect.objectContaining({ words })]);
});

test("an Export that cannot be made is said under its group, and its button keeps the focus while it is out, a press meanwhile sending nothing", async ({
  page,
}) => {
  let answer: () => void = () => {};
  await page.route(/\/tools\/make_export$/, async (route) => {
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    await route.abort();
  });
  await page.goto("/");
  const section = (await openSettings(page, "Backups and Export")).getByRole("region", {
    name: "Export",
  });
  // "Make an Export", or "Making the Export…" while it is out.
  const make = section.getByRole("button", { name: /^Mak(e|ing)/ });
  const sent = sentTo(page, "make_export");
  await make.focus();
  await page.keyboard.press("Enter");
  await expect(make).toHaveText("Making the Export…");
  await expect(make).toBeDisabled();
  // A browser drops the focus of a control as it draws it disabled, not before.
  await drawn(page);
  await expect(make).toBeFocused();
  await expect(make).toHaveCSS("filter", "opacity(0.5)");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent.length).toBe(1);
  answer();

  await expect(section.getByRole("alert")).toHaveCount(1);
  await expect(make).toBeEnabled();
  await drawn(page);
  await expect(make).toBeFocused();
  expect(sent).toHaveLength(1);
});

test("the Deployment's settings say when the last Backup was made", async ({ page }) => {
  // wrangler dev fires the daily trigger when asked (--test-scheduled, playwright.config.ts).
  expect((await page.request.get("/__scheduled?cron=0+3+*+*+*")).ok()).toBe(true);
  // Nothing waits on the trigger, so the journey waits for the Backup before settings read it.
  await expect
    .poll(async () => (await callDeploymentTool(page, "get_last_backup", {})).made_at)
    .not.toBeNull();

  await page.goto("/");
  const section = await openSettings(page, "Backups and Export");
  const backups = section.getByRole("region", { name: "Backups" });

  // The row is titled by a name, its day and time on its right, as this Device writes them.
  await expect(backups.getByText("Last Backup", { exact: true })).toBeVisible();
  const { made_at } = await callDeploymentTool(page, "get_last_backup", {});
  await expect(backups.getByTestId("last-backup")).toHaveText(
    await page.evaluate(
      (at) =>
        new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
          Date.parse(at),
        ),
      made_at as string,
    ),
  );
});

/**
 * The screen is told these are the standing Notices: the shared Deployment makes a Backup whenever
 * a journey asks, and failing them for real would reach every other journey's screen.
 */
async function noticesAre(page: Page, items: StandingNotice[]) {
  await page.route(/\/list_notices$/, async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ok: true, value: { items } } });
  });
}

/** The note a section opens with. */
const note = (section: Locator) => section.locator(".settings-note").first();

test("while no Backup has been made for three days, Backups and Export opens by offering an Export", async ({
  page,
}) => {
  const lastMade = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
  await noticesAre(page, [{ kind: "no_backup", last_made: lastMade }]);
  await page.goto("/");
  const section = await openSettings(page, "Backups and Export");

  const day = await page.evaluate(
    (at) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(at),
    Date.parse(lastMade),
  );
  await expect(note(section)).toHaveText(`No Backup since ${day}. An Export keeps a copy now.`);
  // Make an Export is the section's one button, and so its one solid one.
  await expect(section.getByRole("button")).toHaveCount(1);
  await expect(section.getByRole("button", { name: "Make an Export" })).not.toHaveClass(/quiet/);
  // It is said in the section's own words: the Notice shows in Attention only.
  await expect(section.getByTestId("standing-notice")).toHaveCount(0);
});

test("while none has ever been made for three days, Backups and Export says none was", async ({
  page,
}) => {
  await noticesAre(page, [{ kind: "no_backup", last_made: null }]);
  await page.goto("/");
  const section = await openSettings(page, "Backups and Export");

  await expect(note(section)).toHaveText("No Backup yet. An Export keeps a copy now.");
});

test("with a Backup made in the last three days, Backups and Export opens on what it is for", async ({
  page,
}) => {
  await noticesAre(page, []);
  await page.goto("/");
  const section = await openSettings(page, "Backups and Export");

  await expect(note(section)).toHaveText(
    /^Praxis backs up the whole Deployment by itself each day\./,
  );
});

test.describe("the last Backup's row", () => {
  // Its answers stand in for the server's, and a request from a page the service worker controls
  // goes past them.
  test.use({ serviceWorkers: "block" });

  const day = 24 * 60 * 60 * 1000;
  const cases: { having: string; ago: number | null; overdue: boolean }[] = [
    { having: "a Backup made", ago: day / 24, overdue: false },
    { having: "none yet", ago: null, overdue: false },
    { having: "none recent", ago: 4 * day, overdue: true },
  ];
  for (const { having, ago, overdue } of cases) {
    test(`with ${having}, ends by saying that one restores only into a Deployment that holds nothing yet`, async ({
      page,
    }, testInfo) => {
      const made_at = ago === null ? null : new Date(Date.now() - ago).toISOString();
      await page.route(/\/tools\/get_last_backup$/, (route) =>
        route.fulfill({ json: { ok: true, value: { made_at } } }),
      );
      await noticesAre(page, overdue ? [{ kind: "no_backup", last_made: made_at }] : []);
      await page.goto("/");
      const section = await openSettings(page, "Backups and Export");
      const backups = section.getByRole("region", { name: "Backups" });
      await expect(backups.getByTestId("last-backup")).toHaveText(
        made_at === null ? "None yet" : /\d:\d\d/,
      );

      await expect(backups.locator(".settings-row-note")).toHaveText(
        "Praxis makes one each day by itself, the same file as an Export, and keeps each for 30 days in the Deployment's R2 bucket, on your own Cloudflare account. It restores only into a Deployment that holds nothing yet.",
      );

      if (!onPhone(testInfo)) return;
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        expect(
          // What scrolls is the box the section is in.
          await section.evaluate(({ parentElement: scrolls }) =>
            scrolls ? scrolls.scrollWidth - scrolls.clientWidth : null,
          ),
          `${width}px, sideways`,
        ).toBe(0);
      }
    });
  }
});

test.describe("an Export made is said", () => {
  // Its answers are held and refused by routes, which a request from a page the service worker
  // controls goes past.
  test.use({ serviceWorkers: "block" });

  const asked = /\/tools\/make_export$/;

  /** Press Enter on the button that makes an Export: the name the browser is given its file under. */
  async function madeWith(page: Page, make: Locator) {
    const downloaded = page.waitForEvent("download");
    await make.press("Enter");
    const name = (await downloaded).suggestedFilename();
    expect(name).toMatch(/^praxis-export-\d{4}-\d{2}-\d{2}\.zip$/);
    return name;
  }

  test("under its group with its file's name, the focus on the button, until another is asked for, and not for one refused", async ({
    page,
  }) => {
    await page.goto("/");
    const section = (await openSettings(page, "Backups and Export")).getByRole("region", {
      name: "Export",
    });
    // "Make an Export", or "Making the Export…" while it is out.
    const make = section.getByRole("button", { name: /^Mak(e|ing)/ });
    const said = section.getByRole("status");

    const first = await madeWith(page, make);
    await expect(said).toHaveText(`The Export is made: ${first}.`);
    await drawn(page);
    await expect(make).toBeFocused();

    await page.route(
      asked,
      (route) =>
        route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
      { times: 1 },
    );
    await make.press("Enter");
    await expect(section.getByRole("alert")).toHaveText("Not now.");
    await expect(section.getByText("The Export is made")).toHaveCount(0);

    await expect(said).toHaveText(`The Export is made: ${await madeWith(page, make)}.`);
    await expect(section.getByRole("alert")).toHaveCount(0);
    const held = await holdNext(page, asked);
    const again = madeWith(page, make);
    await held.asked();
    await expect(make).toHaveText("Making the Export…");
    await expect(section.getByText("The Export is made")).toHaveCount(0);
    await held.release();
    await expect(said).toHaveText(`The Export is made: ${await again}.`);
    await expect(make).toBeFocused();
  });

  test("beside the button in a Context's Delete form, which keeps the name typed", async ({
    page,
  }, testInfo) => {
    const name = `Kept ${crypto.randomUUID().slice(0, 8)}`;
    const old = await makeContext(page, { name, time_zone: "UTC", accent: "slate" });
    await callDeploymentTool(page, "retire_context", { id: old.id });
    await lastShown(page, (await sharedContext(page)).id);
    await page.goto("/");
    const contexts = await openSettings(page, "Contexts");
    await contexts.getByRole("button", { name: `More for ${name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Delete…", exact: true }).click();
    const form = contexts.getByRole("form", { name: `Delete ${name}` });
    const typed = form.getByRole("textbox", { name: `Type ${name} to delete it` });
    await typed.fill(name);

    const make = form.getByRole("button", { name: /^Mak(e|ing)/ });
    const file = await madeWith(page, make);
    const said = form.getByRole("status");
    await expect(said).toHaveText(`The Export is made: ${file}.`);
    await expect(make).toBeFocused();
    await expect(typed).toHaveValue(name);
    await expect(form.getByRole("button", { name: `Delete ${name} for good` })).toBeEnabled();

    // Beside the button, or under it on a phone, where it has no room there.
    const button = await make.boundingBox();
    const line = await said.boundingBox();
    if (!button || !line) throw new Error("The button or what was said is not drawn");
    if (onPhone(testInfo)) expect(line.y).toBeGreaterThanOrEqual(button.y + button.height);
    else expect(line.x).toBeGreaterThanOrEqual(button.x + button.width);
  });
});
