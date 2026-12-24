import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  closeSettings,
  contextOfOwn,
  drawn,
  expect,
  heard,
  holdLiveChanges,
  holdNext,
  onPhone,
  openSettings,
  showSection,
  switchTo,
  test,
  timesSaid,
} from "./fixtures.ts";

// Each record's summary in Changes links to where the record is now: its place in the Context, or
// its item in the Trash, whose Back returns to Changes as it was left (section 8.6). Each journey
// has a Context of its own, so its change log is its own.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/** Changes, opened from the gear: its lines, and the links in one, or in them all. */
async function openChanges(page: Page) {
  return changesShown(await openSettings(page, "Changes"));
}

function changesShown(changes: Locator) {
  const lines = changes.getByTestId("change");
  return {
    changes,
    lines,
    line: (said: string) => lines.filter({ hasText: said }),
    links: changes.getByRole("list", { name: "Changes and reads" }).getByRole("link"),
    heading: changes.getByRole("heading", { name: "Changes", exact: true }),
  };
}

/** The Trash, shown at the item named, its Restore with the focus. */
async function shownInTrash(page: Page, words: string) {
  const trash = page.getByRole("region", { name: "Trash", exact: true });
  const item = trash.getByTestId("trash-item").filter({ hasText: words });
  await expect(item.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
  return item;
}

test("both lines of an Entry edited then deleted lead to its item in the Trash, and once it is restored to the Entry in the Journal", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes to the Trash");
  const { record } = await callContextTool(page, id, "record_entry", { words: "Paint the hall" });
  const edited = "Paint the hall green";
  await callContextTool(page, id, "edit_entry", {
    id: record.id,
    words: edited,
    version: record.version,
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  await page.goto("/");
  const { line } = await openChanges(page);
  const said = ["Entry edited", "Entry sent to the Trash"];
  for (const words of said) {
    await line(words).getByRole("link", { name: edited, exact: true }).click();
    await shownInTrash(page, edited);
    await page.goBack();
  }

  await callContextTool(page, id, "restore", { id: record.id });
  const entry = page.getByRole("region", { name: "Journal" }).locator(`[id="entry-${record.id}"]`);
  await closeSettings(page);
  for (const words of said) {
    const { line } = await openChanges(page);
    await line(words).getByRole("link", { name: edited, exact: true }).click();
    // Settings is left, as Done leaves it.
    await expect(page).toHaveURL("/");
    await expect(entry).toBeFocused();
    await drawn(page);
    await expect(entry).toBeFocused();
    await expect(entry).toBeInViewport();
  }
});

test("a Task's link opens its page in Attention, one whose Entry the Journal has not loaded too, a Project's its page, and a Person's the search narrowed to them, each leaving Settings", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes to their places");
  const old = "Return the drill";
  await callContextTool(page, id, "record_entry", {
    words: "Borrowed a drill",
    tasks: [{ title: old }],
  });
  // A page of the Journal is 50 Entries: with these the first is not among those read.
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, id, "record_entry", { words: `Filler ${at}` });
  }
  const recent = "Buy the paint";
  await callContextTool(page, id, "record_entry", { words: "Paint", tasks: [{ title: recent }] });
  const project = "Garage";
  await callContextTool(page, id, "create_project", { name: project });
  const { record: ana } = await callContextTool(page, id, "create_person", { name: "Ana" });
  // Their link is named as the change was logged, and the search by their name now.
  await callContextTool(page, id, "rename_person", { id: ana.id, name: "Ana Reyes" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const gear = page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });

  for (const named of [recent, project]) {
    const { changes } = await openChanges(page);
    await changes.getByRole("link", { name: named, exact: true }).click();
    const opened = attention.getByRole("dialog", { name: named });
    await expect(opened).toBeVisible();
    await expect(opened.getByRole("button", { name: "Back to Attention" })).toBeFocused();
    await expect(page).toHaveURL("/");
    await expect(gear).toBeVisible();
  }

  const { changes } = await openChanges(page);
  await changes.getByRole("button", { name: "Show earlier", exact: true }).click();
  await changes.getByRole("link", { name: old, exact: true }).click();
  await expect(attention.getByRole("dialog", { name: old })).toBeVisible();
  await expect(page).toHaveURL("/");

  const people = await openChanges(page);
  await people.line("Person made").getByRole("link", { name: "Ana", exact: true }).click();
  const journal = page.getByRole("region", { name: "Journal" });
  await expect(
    journal
      .getByRole("group", { name: "Narrow the search" })
      .getByRole("button", { name: "Person: Ana Reyes, remove" }),
  ).toBeVisible();
  await expect(
    journal.getByRole("searchbox", { name: "Search this Context", exact: true }),
  ).toBeFocused();
  await expect(page).toHaveURL("/");
});

test("a rule's fold, opened by its own words alone, links each Task in it, and one sent to the Trash with its Entry leads to that Entry's item", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes in a fold");
  const words = "Plan the move";
  const titles = ["Book the van", "Pack the books"];
  const { record } = await callContextTool(page, id, "record_entry", {
    words,
    tasks: titles.map((title) => ({ title })),
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  await page.goto("/");
  const { line } = await openChanges(page);
  const deleted = line("Entry sent to the Trash");
  const fold = deleted.getByText("and 2 Tasks sent to the Trash by a rule");
  const links = deleted.getByRole("group").getByRole("link");
  await expect(links).toHaveCount(0);
  await fold.click();
  await expect(links).toHaveText(titles);
  await fold.click();
  await expect(links).toHaveCount(0);
  await expect(page).toHaveURL("/settings/changes");
  await fold.click();
  await links.last().click();
  await shownInTrash(page, words);
});

test("a record in neither the Context nor the Trash says so at its link, and with Praxis not reached the link says that, each read out with the focus kept, and followed again it leads where the record is", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes to nowhere");
  const gone = "Sell the piano";
  const kept = "Tune the guitar";
  const { record } = await callContextTool(page, id, "record_entry", { words: gone });
  const { record: entry } = await callContextTool(page, id, "record_entry", { words: kept });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  const live = await holdLiveChanges(page);
  await page.goto("/");
  const { line } = await openChanges(page);
  const deleted = line("Entry sent to the Trash");
  await expect(deleted).toHaveCount(1);
  // Removed for good while the list shown is older than that.
  live.hold();
  await callContextTool(page, id, "remove_for_good", { id: record.id });
  const link = deleted.getByRole("link", { name: gone, exact: true });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(deleted).toContainText(`${gone}, no longer in this Context`);
  await expect(heard(page, `${gone} is no longer in this Context.`)).toBeVisible();
  await expect(link).toBeFocused();
  await expect(page).toHaveURL("/settings/changes");

  // Followed again it tries again, and says so again.
  const again = await timesSaid(page, `${gone} is no longer in this Context.`);
  await page.keyboard.press("Enter");
  await expect.poll(again).toBe(1);

  const made = line(kept);
  const keptLink = made.getByRole("link", { name: kept, exact: true });
  await page.context().setOffline(true);
  await keptLink.focus();
  await page.keyboard.press("Enter");
  await expect(made).toContainText(`${kept}, Praxis could not be reached`);
  await expect(heard(page, `${kept}: Praxis could not be reached.`)).toBeVisible();
  await expect(keptLink).toBeFocused();
  await expect(page).toHaveURL("/settings/changes");

  await page.context().setOffline(false);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("region", { name: "Journal" }).locator(`[id="entry-${entry.id}"]`),
  ).toBeFocused();
});

test("the last link followed wins, and one still out leads nowhere once Changes is narrowed or left", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes last followed");
  const [first, second] = ["Mow the lawn", "Trim the hedge"];
  await callContextTool(page, id, "record_entry", { words: first });
  const { record } = await callContextTool(page, id, "record_entry", { words: second });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  await page.goto("/");
  const reading = new RegExp(`/api/contexts/${id}/tools/get_entry$`);
  const { changes, line } = await openChanges(page);
  const link = line(first).getByRole("link", { name: first, exact: true });

  let held = await holdNext(page, reading);
  await link.click();
  await held.asked();
  await changes.getByRole("combobox", { name: "Made by" }).selectOption({ label: "You" });
  await held.release();
  await drawn(page);
  await expect(page).toHaveURL("/settings/changes");

  held = await holdNext(page, reading);
  await link.click();
  await held.asked();
  await line("Entry sent to the Trash").getByRole("link", { name: second, exact: true }).click();
  await shownInTrash(page, second);
  await held.release();
  await drawn(page);
  await expect(page).toHaveURL("/settings/trash");

  await showSection(page, "Changes");
  held = await holdNext(page, reading);
  await link.click();
  await held.asked();
  const general = await showSection(page, "General");
  await held.release();
  await drawn(page);
  await expect(general).toBeVisible();
  await expect(page).toHaveURL("/settings/general");
});

/** Each link's target at least this high, and none reaching into the one over it. */
async function apart(targets: Locator[], high: number, named: string) {
  const boxes = [];
  for (const target of targets) boxes.push(await boxOf(target));
  for (const [at, box] of boxes.entries()) {
    expect(box.height, `${named}, ${at + 1}`).toBeGreaterThanOrEqual(high - 0.1);
    const over = boxes[at - 1];
    if (over) expect(box.y, `${named}, ${at + 1}`).toBeGreaterThanOrEqual(over.y + over.height - 1);
  }
}

test("each change's link is a finger's target, 44px on a touch screen at any width, or a mouse's, apart from the next and from a fold's, and its ring is round its words", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes targets");
  const long =
    "Ask the landlord whether the boiler can be looked at before the end of the week, and by whom";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Oil",
    tasks: [{ title: "Book the van" }, { title: long }, { title: "Pack" }],
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  await page.goto("/");
  const { changes, line } = await openChanges(page);
  const deleted = line("Entry sent to the Trash");
  const fold = deleted.locator("summary");
  await fold.click();
  const links = deleted.getByRole("link");
  await expect(links).toHaveCount(4);
  const made = line("Entry made").getByRole("link");
  await expect(made).toHaveCount(4);

  const high = onPhone(testInfo) ? 44 : 40;
  const sizes = onPhone(testInfo)
    ? [
        { width: 390, height: 844 },
        { width: 320, height: 640 },
        { width: 844, height: 390 },
      ]
    : [{ width: 1280, height: 800 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect(links.first()).toBeVisible();
    const at = `at ${size.width}px`;
    await apart(await made.all(), high, `a change's own links ${at}`);
    const [entry, ...inFold] = await links.all();
    await apart([entry as Locator, fold, ...inFold], high, `with a fold ${at}`);
    expect(
      await changes.evaluate(({ parentElement: scrolls }) =>
        scrolls ? scrolls.scrollWidth - scrolls.clientWidth : null,
      ),
      `the section, sideways, ${at}`,
    ).toBe(0);
  }

  // The ring is the words' own, on their line, not the target's, and the list's box cuts none of it.
  await page.keyboard.press("Tab");
  const first = made.first();
  await first.focus();
  const ringed = first.locator("span");
  await expect(first).toHaveCSS("outline-style", "none");
  await expect(ringed).toHaveCSS("outline", "2px solid rgb(26, 29, 35)");
  const ring = await boxOf(ringed);
  const box = await boxOf(changes.getByRole("list", { name: "Changes and reads" }));
  expect(ring.height).toBeLessThan(30);
  // 2px drawn 2px off, whole inside the box that cuts what runs past it.
  expect(ring.x - 4).toBeGreaterThanOrEqual(box.x);
  expect(ring.y + ring.height + 4).toBeLessThanOrEqual(box.y + box.height);
});

test("Back from the Trash shows Changes as it was left: its caller, its earlier page, the list read again and the fold open, with the focus on the link followed, and opened from the list of sections it reads afresh", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes left");
  const words = "Plan the move";
  const titles = ["Book the van", "Pack the books"];
  const { record } = await callContextTool(page, id, "record_entry", {
    words,
    tasks: titles.map((title) => ({ title })),
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  // A page is 50 changes: with these the two before are on the page before the newest.
  for (let at = 1; at <= 50; at++) {
    await callContextTool(page, id, "record_entry", { words: `Filler ${at}` });
  }
  await page.goto("/");
  const { changes, lines, line, heading } = await openChanges(page);
  const madeBy = changes.getByRole("combobox", { name: "Made by" });
  await madeBy.selectOption({ label: "You" });
  await expect(lines).toHaveCount(50);
  await changes.getByRole("button", { name: "Show earlier", exact: true }).click();
  await expect(lines).toHaveCount(52);
  const deleted = line("Entry sent to the Trash");
  await deleted.getByText("and 2 Tasks sent to the Trash by a rule").click();
  const link = deleted.getByRole("link", { name: "Pack the books", exact: true });
  await link.click();
  await shownInTrash(page, words);

  // Two pages' worth of changes came meanwhile, and the line followed is still found.
  const meanwhile = "Called the plumber";
  await callContextTool(page, id, "record_entry", { words: meanwhile });
  await page.goBack();
  await expect(page).toHaveURL("/settings/changes");
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();
  await expect(madeBy.getByRole("option", { selected: true })).toHaveText("You");
  await expect(line(meanwhile)).toHaveCount(1);
  await expect(line("Entry made Plan the move")).toHaveCount(1);
  await drawn(page);
  await expect(link).toBeFocused();

  // Opened any other way it reads afresh: from the list of sections, once left for the Trash again.
  await link.click();
  await shownInTrash(page, words);
  await showSection(page, "Changes");
  await expect(lines).toHaveCount(50);
  await expect(madeBy.getByRole("option", { selected: true })).toHaveText("Anyone");
  await expect(heading).toBeFocused();
  await drawn(page);
  await expect(heading).toBeFocused();
});

test("back from the Trash, a line gone from the list leaves the focus on the section's heading, and an item marked Remove for good is removed as Back leaves it", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes gone");
  const words = "A secret";
  const { record } = await callContextTool(page, id, "record_entry", { words });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  const kept = "Tune the guitar";
  const other = await callContextTool(page, id, "record_entry", { words: kept });
  await callContextTool(page, id, "delete_entry", { id: other.record.id });
  await page.goto("/");
  const { line, lines, links, heading } = await openChanges(page);

  // Marked in the Trash, it is removed as Back leaves it, and its summaries go with it: whichever
  // of the removal and the list comes first, the focus is on the heading.
  await line("Entry sent to the Trash").getByRole("link", { name: words, exact: true }).click();
  const item = await shownInTrash(page, words);
  await item.getByRole("button", { name: "Remove for good", exact: true }).click();
  const removed = page.waitForResponse(/\/tools\/remove_for_good$/);
  await page.goBack();
  expect((await (await removed).json()).ok).toBe(true);
  await expect(line("Entry removed for good: its words are gone")).toHaveCount(1);
  await expect(links).toHaveText([kept, kept]);
  await expect(heading).toBeFocused();

  // The log keeps a change 90 days: read again, the list no longer has the line followed.
  await line("Entry sent to the Trash").getByRole("link", { name: kept, exact: true }).click();
  await shownInTrash(page, kept);
  await page.route(new RegExp(`/api/contexts/${id}/tools/list_changes$`), async (route) => {
    const response = await route.fetch();
    const { value } = await response.json();
    const items = value.items.filter(({ tool }: { tool: string }) => tool !== "delete_entry");
    await route.fulfill({ response, json: { ok: true, value: { ...value, items } } });
  });
  await page.goBack();
  await expect(lines.filter({ hasText: `Entry made ${kept}` })).toHaveCount(1);
  await expect(line("Entry sent to the Trash")).toHaveCount(0);
  await drawn(page);
  await expect(heading).toBeFocused();
});

test("a reload and a switch of Context forget where Changes was left", async ({
  page,
}, testInfo) => {
  const other = await contextOfOwn(page, testInfo, "Changes elsewhere");
  const own = await contextOfOwn(page, testInfo, "Changes forgotten");
  const words = "Paint the hall";
  for (const { id } of [other, own]) {
    const { record } = await callContextTool(page, id, "record_entry", { words });
    await callContextTool(page, id, "delete_entry", { id: record.id });
  }
  await page.goto("/");
  const { changes, line, heading } = await openChanges(page);
  const chosen = changes
    .getByRole("combobox", { name: "Made by" })
    .getByRole("option", { selected: true });
  const leave = async () => {
    await changes.getByRole("combobox", { name: "Made by" }).selectOption({ label: "You" });
    await line("Entry sent to the Trash").getByRole("link", { name: words, exact: true }).click();
    await shownInTrash(page, words);
  };
  await leave();
  await page.reload();
  await expect(page.getByRole("region", { name: "Trash", exact: true })).toBeVisible();
  await page.goBack();
  await expect(line("Entry sent to the Trash")).toHaveCount(1);
  await expect(chosen).toHaveText("Anyone");

  // There and back, so the Context shown is the one it was left in.
  await leave();
  const shown = page.getByRole("region", { name: "Trash", exact: true }).getByTestId("trash-item");
  await switchTo(page, other.name);
  await expect(shown).toHaveCount(1);
  await switchTo(page, own.name);
  await expect(shown).toHaveCount(1);
  await page.goBack();
  await expect(line("Entry sent to the Trash")).toHaveCount(1);
  await expect(chosen).toHaveText("Anyone");
  await expect(heading).toBeFocused();
});
