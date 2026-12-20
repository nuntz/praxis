import type { Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  closeSettings,
  contextOfOwn,
  drawn,
  drawnAsPill,
  entryAction,
  expect,
  holdCall,
  holdNext,
  lastShown,
  makeContext,
  openJournal,
  openSettings,
  outlineCut,
  test,
} from "./fixtures.ts";

// The person marks an Entry standing from the Journal, sees the full list for the Context in its
// settings, and unmarks it there (sections 5.5 and 8.6). A Context of the journey's own, so its
// Standing Entries are its own.

// A call held is held by a route, and a request from a page the service worker controls goes past it
// once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

test("the person marks an Entry standing, sees it with the Standing Entries, and unmarks it", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, {
    name: `Habits ${testInfo.project.name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, id);
  const [kept, other] = [`No meetings before ten ${tag}`, `Bought a kettle ${tag}`];
  for (const words of [kept, other]) await callContextTool(page, id, "record_entry", { words });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: kept });
  // Its Standing mark is always shown, and its action says what a tap does to it.
  const mark = entry.getByText("Standing", { exact: true });
  await expect(mark).toHaveCount(0);

  const marking = page.waitForResponse(/\/tools\/mark_standing$/);
  await (await entryAction(entry, "Mark Standing", testInfo)).click();
  expect((await (await marking).json()).ok).toBe(true);
  await expect(mark).toBeVisible();
  await expect(await entryAction(entry, "Unmark Standing", testInfo)).toBeVisible();

  const standing = await openSettings(page, "Standing Entries");
  const listed = standing.getByTestId("standing-entry");
  await expect(listed).toHaveCount(1);
  await expect(listed).toContainText(kept);
  await expect(standing.getByTestId("standing-size")).toHaveText(
    `${kept.length} of 10,000 characters`,
  );

  const unmarking = page.waitForResponse(/\/tools\/unmark_standing$/);
  await listed.getByRole("button", { name: "Unmark", exact: true }).click();
  expect((await (await unmarking).json()).ok).toBe(true);
  await expect(standing.getByText("No Entry is standing.")).toBeVisible();

  // The Journal hears of it on the live channel: the Entry stays, no longer standing.
  await closeSettings(page);
  await openJournal(page, testInfo);
  await expect(entry).toHaveCount(1);
  await expect(mark).toHaveCount(0);
  await expect(await entryAction(entry, "Mark Standing", testInfo)).toBeVisible();
});

/** The Standing Entries of a Context of the journey's own, marked from words given newest first. */
async function standingOf(page: Page, testInfo: TestInfo, newestFirst: string[]) {
  const { id } = await contextOfOwn(page, testInfo, "Habits");
  const ids = new Map<string, string>();
  for (const words of newestFirst.toReversed()) {
    const { record } = await callContextTool(page, id, "record_entry", { words });
    await callContextTool(page, id, "mark_standing", { id: record.id });
    ids.set(words, record.id);
  }
  await page.goto("/");
  const standing = await openSettings(page, "Standing Entries");
  const rows = standing
    .getByRole("list", { name: "Standing Entries", exact: true })
    .getByRole("listitem");
  await expect(rows).toHaveCount(newestFirst.length);
  return {
    id,
    ids,
    standing,
    rows,
    unmark: (words: string) =>
      rows.filter({ hasText: words }).getByRole("button", { name: "Unmark", exact: true }),
    said: standing.getByRole("status"),
    again: standing.getByRole("button", { name: "Mark standing again", exact: true }),
  };
}

test("an Entry unmarked from the keyboard is said no longer standing where it stood, and Mark standing again brings it back there", async ({
  page,
}, testInfo) => {
  const [newest, between, oldest] = ["Call before visiting", "Repaint the hallway", "No meetings"];
  const { id, rows, unmark, said, again } = await standingOf(page, testInfo, [
    newest,
    between,
    oldest,
  ]);
  for (const words of [newest, between, oldest]) {
    await expect(unmark(words)).toHaveAccessibleDescription(words);
  }

  await unmark(between).focus();
  await page.keyboard.press("Enter");
  await expect(said).toHaveText(`“${between}” is no longer standing.`);
  await expect(said).toBeFocused();
  await expect(rows).toContainText([newest, `“${between}” is no longer standing.`, oldest]);
  await expect(rows).toHaveCount(3);

  // The way back is the next stop, and says which Entry it is for.
  await page.keyboard.press("Tab");
  await expect(again).toBeFocused();
  await expect(again).toHaveAccessibleDescription(`“${between}” is no longer standing.`);
  await drawnAsPill(again, testInfo, "Mark standing again");
  await page.keyboard.press("Enter");
  await expect(unmark(between)).toBeFocused();
  await expect(said).toHaveCount(0);
  await expect(rows).toContainText([newest, between, oldest]);
  await expect(rows).toHaveCount(3);
  const { items } = await callContextTool(page, id, "list_entries", { standing: true });
  expect(items.map((entry: { words: string }) => entry.words)).toEqual([newest, between, oldest]);

  // A change made elsewhere reads the list again, and leaves the focus where it was.
  const { record } = await callContextTool(page, id, "record_entry", { words: "Made elsewhere" });
  await callContextTool(page, id, "mark_standing", { id: record.id });
  await expect(rows).toHaveCount(4);
  await expect(unmark(between)).toBeFocused();
});

test("Mark standing again refused, as the Standing Entries hold too much, says why under the list, and the line and its button stay", async ({
  page,
}, testInfo) => {
  const [kept, unmarked] = ["No meetings before ten", "Repaint the hallway"];
  const { id, rows, unmark, said, again, standing } = await standingOf(page, testInfo, [
    kept,
    unmarked,
  ]);
  await unmark(unmarked).click();
  await expect(said).toBeFocused();

  // Marked elsewhere meanwhile, an Entry takes the room there was.
  const long = "Measure twice. ".repeat(665).trim();
  const { record } = await callContextTool(page, id, "record_entry", { words: long });
  await callContextTool(page, id, "mark_standing", { id: record.id });
  await expect(rows).toHaveCount(3);

  await again.focus();
  await page.keyboard.press("Enter");
  await expect(standing.getByRole("alert")).toContainText("Unmark or shorten a Standing Entry");
  await expect(said).toHaveText(`“${unmarked}” is no longer standing.`);
  await expect(again).toBeEnabled();
  await expect(again).toBeFocused();
  // Where it stood, last, the refusal under the list.
  await expect(rows.last()).toContainText(`“${unmarked}” is no longer standing.`);
  const list = await boxOf(standing.getByRole("list", { name: "Standing Entries", exact: true }));
  const alert = await boxOf(standing.getByRole("alert"));
  expect(alert.y).toBeGreaterThanOrEqual(list.y + list.height);
});

test("the line of an Entry unmarked goes at the person's next act, and the last Entry's is said too, with none left", async ({
  page,
}, testInfo) => {
  const [first, last] = ["No meetings before ten", "Repaint the hallway"];
  const { rows, unmark, said, standing } = await standingOf(page, testInfo, [first, last]);
  await unmark(first).click();
  await expect(said).toHaveText(`“${first}” is no longer standing.`);

  const out = await holdCall(page, /\/tools\/unmark_standing$/);
  await unmark(last).focus();
  await page.keyboard.press("Enter");
  await out.asked();
  await expect(said).toHaveCount(0);
  out.letGo();
  await expect(said).toHaveText(`“${last}” is no longer standing.`);
  await expect(said).toBeFocused();
  await expect(rows).toHaveCount(1);
  await expect(standing.getByText("No Entry is standing.", { exact: true })).toBeVisible();
});

test("an Entry unmarked is said where it stood though the list is read without it before the answer is in", async ({
  page,
}, testInfo) => {
  const [first, second, third] = ["Call before visiting", "Repaint the hallway", "No meetings"];
  const { rows, unmark, said } = await standingOf(page, testInfo, [first, second, third]);
  const answer = await holdNext(page, /\/tools\/unmark_standing$/);
  await unmark(second).focus();
  await page.keyboard.press("Enter");
  // The live channel brings the change first, and the row goes.
  await expect(rows).toHaveCount(2);
  await answer.release();
  await expect(said).toHaveText(`“${second}” is no longer standing.`);
  await expect(said).toBeFocused();
  await expect(rows).toContainText([first, `“${second}” is no longer standing.`, third]);
});

test("an Entry marked standing again elsewhere before its unmarking's answer is in keeps its row, and is not said to stand no longer", async ({
  page,
}, testInfo) => {
  const [first, second] = ["Call before visiting", "Repaint the hallway"];
  const { id, ids, rows, unmark, said } = await standingOf(page, testInfo, [first, second]);
  const answer = await holdNext(page, /\/tools\/unmark_standing$/);
  await unmark(first).focus();
  await page.keyboard.press("Enter");
  // The live channel brings the unmarking first, then the mark made elsewhere.
  await expect(rows).toHaveCount(1);
  await callContextTool(page, id, "mark_standing", { id: ids.get(first) });
  await expect(rows).toHaveCount(2);
  await answer.release();
  await expect(unmark(first)).toBeFocused();
  await drawn(page);
  await expect(rows).toContainText([first, second]);
  await expect(said).toHaveCount(0);
});

test("an Entry unmarked and marked standing again elsewhere before the list is read once is a row again as soon as it is", async ({
  page,
}, testInfo) => {
  const [first, second] = ["Call before visiting", "Repaint the hallway"];
  const { id, ids, rows, unmark, said } = await standingOf(page, testInfo, [first, second]);
  const listing = /\/tools\/list_entries$/;
  const answer = await holdNext(page, /\/tools\/unmark_standing$/);
  // The read the unmarking brings, held before it reaches the server, finds both made, as the one
  // the mark brings after it does.
  let read = 0;
  page.on("requestfinished", (request) => {
    if (listing.test(request.url())) read += 1;
  });
  const both = await holdCall(page, listing);
  await unmark(first).focus();
  await page.keyboard.press("Enter");
  await both.asked();
  await callContextTool(page, id, "mark_standing", { id: ids.get(first) });
  both.letGo();
  await expect.poll(() => read).toBe(2);
  await drawn(page);
  await expect(rows).toHaveCount(2);
  await answer.release();
  await expect(unmark(first)).toBeFocused();
  await expect(said).toHaveCount(0);
  await expect(rows).toContainText([first, second]);
});

test("an Entry unmarked, then marked standing elsewhere, is a row again with no line beside it, its Unmark taking the focus the line held", async ({
  page,
}, testInfo) => {
  const [first, second] = ["Call before visiting", "Repaint the hallway"];
  const { id, ids, rows, unmark, said } = await standingOf(page, testInfo, [first, second]);
  const again = () => callContextTool(page, id, "mark_standing", { id: ids.get(first) });
  await unmark(first).focus();
  await page.keyboard.press("Enter");
  await expect(said).toBeFocused();
  await again();
  await expect(rows).toContainText([first, second]);
  await expect(said).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await expect(unmark(first)).toBeFocused();

  // The focus moved on from the line stays where it went.
  await page.keyboard.press("Enter");
  await expect(said).toBeFocused();
  await unmark(second).focus();
  await again();
  await expect(said).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  await drawn(page);
  await expect(unmark(second)).toBeFocused();
});

test("an Entry marked standing again and edited elsewhere before the answer is in keeps its newer words", async ({
  page,
}, testInfo) => {
  const [first, second] = ["Call before visiting", "Repaint the hallway"];
  const { id, ids, rows, unmark, said, again } = await standingOf(page, testInfo, [first, second]);
  await unmark(first).click();
  await expect(said).toBeFocused();
  const answer = await holdNext(page, /\/tools\/mark_standing$/);
  await again.press("Enter");
  // The live channel lists it before the answer, then as edited.
  await expect(rows).toHaveCount(2);
  await expect(unmark(first)).toBeFocused();
  const entry = await callContextTool(page, id, "get_entry", { id: ids.get(first) });
  const newer = "Write before visiting";
  await callContextTool(page, id, "edit_entry", {
    id: ids.get(first),
    words: newer,
    version: entry.version,
  });
  await expect(rows).toContainText([newer, second]);
  await answer.release();
  await drawn(page);
  await expect(rows).toContainText([newer, second]);
  await expect(unmark(newer)).toBeFocused();
});

test("a tall Entry unmarked from its foot says so in view, its ring drawn whole, and marked standing again puts its Unmark in view", async ({
  page,
}, testInfo) => {
  const tall = Array.from({ length: 60 }, (_, at) => `Step ${at + 1} of the routine.`).join("\n\n");
  const after = Array.from({ length: 12 }, (_, at) => `Kept in mind ${at + 1}.`);
  const { unmark, said, again } = await standingOf(page, testInfo, [tall, ...after]);
  await unmark("Step 60").focus();
  await page.keyboard.press("Enter");
  await expect(said).toBeFocused();
  await drawn(page);
  expect(await outlineCut(said), "the line's ring").toBe(0);
  await again.press("Enter");
  await expect(unmark("Step 60")).toBeFocused();
  await drawn(page);
  expect(await outlineCut(unmark("Step 60")), "Unmark's ring").toBe(0);
});

test("of two Entries unmarked one after the other, the first one's line leaves the focus on the second's Unmark, which keeps it once refused", async ({
  page,
}, testInfo) => {
  const [first, second] = ["Call before visiting", "Repaint the hallway"];
  const { rows, standing, unmark, said } = await standingOf(page, testInfo, [first, second]);
  // The hold set last takes the first call.
  const refused = await holdCall(page, /\/tools\/unmark_standing$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
  );
  const out = await holdCall(page, /\/tools\/unmark_standing$/);
  await unmark(first).focus();
  await page.keyboard.press("Enter");
  await out.asked();
  await unmark(second).focus();
  await page.keyboard.press("Enter");
  out.letGo();
  await refused.asked();
  await expect(said).toHaveText(`“${first}” is no longer standing.`);
  await drawn(page);
  await expect(unmark(second)).toBeFocused();
  refused.letGo();
  await expect(standing.getByRole("alert")).toHaveText("Not now.");
  await expect(unmark(second)).toBeFocused();
  await expect(rows).toHaveCount(2);
});
