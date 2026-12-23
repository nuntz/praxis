import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Locator } from "@playwright/test";
import type { SearchHit } from "@praxis/domain";
import {
  accepted,
  boxOf,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  enterSearch,
  entryAction,
  expect,
  heard,
  holdCall,
  holdLiveChanges,
  holdNext,
  MUTED,
  onPhone,
  openJournal,
  outlineCut,
  pickTime,
  routeOnce,
  showTab,
  test,
} from "./fixtures.ts";

test("the person searches the Journal, sees the excerpt as typed, opens the Entry and no longer finds it once deleted", async ({
  page,
}, testInfo) => {
  // Every run shares one Journal, in parallel and repeated, so each run's words are its own.
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const words = `Asked about the **storage unit** ${tag}`;

  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  await composer.fill(words);
  await journal.getByRole("button", { name: "Record" }).click();
  const entry = journal.getByTestId("entry").filter({ hasText: tag });
  await expect(entry).toBeVisible();

  const search = await enterSearch(page);
  await search.fill(`storage ${tag}`);
  const hit = journal.getByTestId("search-hit");
  await expect(hit).toHaveCount(1);
  // The excerpt is the words as typed, never rendered as Markdown, with what matched marked.
  await expect(hit.getByTestId("search-excerpt")).toHaveText(words);
  await expect(hit.locator("mark")).toHaveText(["storage", tag]);
  await expect(hit.locator("strong")).toHaveCount(0);
  await expect(entry).toBeHidden();
  // It is spaced as the Journal's Entry is at each width, so its words wrap where they do there:
  // 16px by 12px on a desktop and 12px by 16px on a phone, its time 8px over its words.
  const body = hit.locator(".search-hit-body");
  await expect(body).toHaveCSS("padding", onPhone(testInfo) ? "12px 16px" : "16px 12px");
  await expect(body).toHaveCSS("row-gap", "8px");

  // Opening it suspends the search and brings the Entry into view in the Journal; Back returns to
  // the search, which Escape ends.
  await hit.getByRole("link").click();
  await expect(entry).toBeFocused();
  await page.goBack();
  await expect(search).toHaveValue(`storage ${tag}`);
  await search.fill(tag);
  await expect(hit).toHaveCount(1);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(hit).toHaveCount(0);

  // Sent to the Trash, it is found no more.
  await (await entryAction(entry, "Delete", testInfo)).click();
  await expect(entry).toHaveCount(0);
  await enterSearch(page);
  await search.fill(tag);
  await expect(journal.getByText("Nothing found")).toBeVisible();
  await expect(hit).toHaveCount(0);
});

/** Two frames on, by when the column has heard of every change of size the Entries shown made. */
function nextFrames(): Promise<void> {
  return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
}

test("an Entry or a Task opened from search, older than the screen holds, is brought into view with the focus on it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Found older");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const older = `The shed's hinge squeaks ${tag}`;
  const title = `Oil the hinge ${tag}`;
  await call("record_entry", { words: older, tasks: [{ title }] });
  // Enough newer Entries that the older one sits well above what the column shows.
  for (let at = 0; at < 16; at += 1) {
    await call("record_entry", {
      words: `Later note ${at}, a few lines long so that each one takes room in the column.\n\nA second paragraph.\n\nAnd a third.`,
    });
  }

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: older });
  const hit = journal.getByTestId("search-hit");

  const search = await enterSearch(page);
  await search.fill(`squeaks ${tag}`);
  await expect(hit).toHaveCount(1);
  await hit.getByRole("link").click();
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
  // Still in view once the column has heard the Entries shown again, its hold on its newest let go.
  await page.evaluate(nextFrames);
  await expect(entry).toBeInViewport();

  // Scrolled back to the newest, the column holds it again: an Entry arriving comes into view.
  await journal.getByTestId("entry").last().scrollIntoViewIfNeeded();
  await expect(entry).not.toBeInViewport();
  const newest = `Arrived after ${tag}`;
  await call("record_entry", { words: newest });
  await expect(journal.getByTestId("entry").filter({ hasText: newest })).toBeInViewport();

  // A Task found opens on its Entry, in view too, pressed by the keyboard, the search back by Back.
  await page.goBack();
  await expect(search).toHaveValue(`squeaks ${tag}`);
  await search.fill(`Oil ${tag}`);
  const task = entry
    .getByRole("list", { name: "Tasks" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("checkbox", { name: title }) });
  const link = hit.getByRole("link", { name: new RegExp(`^Task, ${title} `) });
  await expect(link).toBeVisible();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(task).toBeFocused();
  await expect(task).toBeInViewport();
  await page.evaluate(nextFrames);
  await expect(task).toBeInViewport();
});

test("the person finds an Entry by what it means, though it shares no word with the search", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;

  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  // The journeys' meaning index says a molar and a dentist mean alike (journey-worker.ts).
  await composer.fill(`The molar aches again ${tag}`);
  await journal.getByRole("button", { name: "Record" }).click();
  await expect(journal.getByTestId("entry").filter({ hasText: tag })).toBeVisible();

  const search = await enterSearch(page);
  // Other runs' Entries are found too, so this one is picked out by its tag.
  const hit = journal.getByTestId("search-hit").filter({ hasText: tag });
  // Found by meaning shortly after it is saved, not at once: each try asks afresh.
  await expect(async () => {
    await search.fill("");
    await search.fill("dentist");
    await expect(hit).toHaveCount(1, { timeout: 1000 });
  }).toPass();
  // Nothing in it matched the words, so nothing is marked.
  await expect(hit.locator("mark")).toHaveCount(0);
});

test("an Entry found only by meaning is set apart under Close in meaning, folded while another holds the words and open when none does", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Close");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // The journeys' meaning index says a lantern, a lamp, a torch and a beacon mean alike
  // (journey-worker.ts).
  await call("record_entry", { words: "Bought a lantern for the shed" });
  await call("record_entry", { words: "The lamp flickers at night" });
  await call("record_entry", { words: "Packed a torch and spare batteries" });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const search = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  const headings = found.getByRole("heading");
  const entries = found.getByRole("region", { name: /^Entries / });
  const close = found.getByRole("region", { name: /^Close in meaning / });
  // Found by meaning shortly after they are saved, not at once: each try asks afresh.
  await expect(async () => {
    await search.fill("");
    await search.fill("lantern");
    await expect(headings).toHaveText(["Entries 1", "Close in meaning 2"], { timeout: 1000 });
  }).toPass();

  // The Entry that holds the word is found by its meaning too, and is listed once, with the words.
  await expect(entries.getByTestId("search-excerpt")).toHaveText(["Bought a lantern for the shed"]);
  await expect(close).toContainText("These hold none of the words, but are about something close.");
  // Something holds the words, so what meaning alone found is folded.
  const fold = close.getByRole("button", { name: "Show 2 Entries" });
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(close.getByRole("listitem")).toHaveCount(0);
  // What it controls is there, hidden, while it is folded.
  const folded = page.locator(`#${await fold.getAttribute("aria-controls")}`);
  await expect(folded).toHaveCount(1);
  await expect(folded).toBeHidden();

  // One tap unfolds it, the hits in the tool's order, nothing in them marked.
  await fold.click();
  await expect(close.getByRole("button", { name: "Hide 2 Entries" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const { items } = await call("search", { words: "lantern" });
  await expect(close.getByTestId("search-excerpt")).toHaveText(
    (items as SearchHit[])
      .filter((hit) => hit.excerpt.matches.length === 0)
      .map((hit) => hit.excerpt.text),
  );
  await expect(close.locator("mark")).toHaveCount(0);
  await expect(found.getByTestId("search-hit")).toHaveCount(3);
  await expect(folded).toBeVisible();

  // New words fold it again.
  await search.fill("lamp");
  await expect(entries.getByTestId("search-excerpt")).toHaveText(["The lamp flickers at night"]);
  await expect(close.getByRole("button", { name: "Show 2 Entries" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  // Nothing holds these words, so what meaning found is shown open, with no fold.
  await search.fill("beacon");
  await expect(headings).toHaveText(["Close in meaning 3"]);
  await expect(close).toContainText("These hold none of the words, but are about something close.");
  await expect(close.getByRole("button")).toHaveCount(0);
  await expect(close.getByTestId("search-hit")).toHaveCount(3);
});

/** The kinds a search finds, each with its group's heading, in the order the screen shows them. */
const GROUPS = [
  ["project", "Projects"],
  ["person", "Persons"],
  ["task", "Tasks"],
  ["entry", "Entries"],
] as const;

/** An outside agent with a Connection's address pasted into it, signed in as the person. */
async function connectTo(address: string): Promise<Client> {
  const client = new Client(
    { name: "a browser journey", version: "1" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(address)));
  return client;
}

/** A time of day as the Device's locale writes it, en-US in the journeys. */
const TIME = /\d{1,2}:\d{2}\s[AP]M/.source;

/**
 * Whether the styles served turn iOS's long-press callout off on `target`. Chromium drops
 * `-webkit-touch-callout` as it reads a stylesheet, so no computed style tells it: the rules that
 * set it are found in the stylesheet's own text and matched against the element.
 */
function opensNoCallout(target: Locator): Promise<boolean> {
  return target.evaluate(async (element) => {
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
    const sheets = await Promise.all(links.map(async (link) => (await fetch(link.href)).text()));
    return [...sheets.join("\n").matchAll(/([^{}]+)\{([^{}]*)\}/g)].some(
      ([, selector = "", declared = ""]) =>
        /-webkit-touch-callout:\s*none/.test(declared) && element.matches(selector),
    );
  });
}

test("what a search finds is grouped by kind in a fixed order, what matched is marked, and each hit says when and by whom", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Found");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const garden = (await call("create_project", { name: `Garden ${tag}` })).record;
  await call("create_person", { name: `Alice ${tag}` });
  await call("record_entry", { words: "Errands", tasks: [{ title: `Ring the roofer ${tag}` }] });
  await call("record_entry", {
    words: `The roof leaked ${tag}`,
    made_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  });
  await call("record_entry", { words: `Back then ${tag}`, made_at: "2024-03-05T15:30:00Z" });
  const outside = `Roofer's agent ${crypto.randomUUID().slice(0, 8)}`;
  const { record: connection } = await callDeploymentTool(page, "create_connection", {
    name: outside,
    context_id: context.id,
    reading_only: false,
  });

  await page.goto("/");
  const client = await connectTo(new URL(connection.address, page.url()).href);
  await client.callTool({ name: "record_entry", arguments: { words: `Quoted for ${tag}` } });
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const headings = found.getByRole("heading");
  await expect(headings).toHaveText(["Projects 1", "Persons 1", "Tasks 1", "Entries 3"]);

  // Within its group, each hit keeps the place the tool gave it.
  const { items } = await call("search", { words: tag });
  for (const [kind, title] of GROUPS) {
    const group = found.getByRole("region", { name: new RegExp(`^${title} `) });
    await expect(group.getByTestId("search-excerpt")).toHaveText(
      (items as SearchHit[]).filter((hit) => hit.kind === kind).map((hit) => hit.excerpt.text),
    );
  }

  // What matched is marked on the match token, in ink at 600: in a title as in an Entry's words.
  const marks = found.locator("mark");
  await expect(marks).toHaveText(Array(6).fill(tag));
  await expect(marks.first()).toHaveCSS("background-color", "rgb(255, 229, 138)");
  await expect(marks.first()).toHaveCSS("font-weight", "600");

  // A hit says when it was made as the Journal's days do, in the Context's zone, with a year only
  // for an earlier year, then its Author when that is not the person.
  const entry = (words: string) =>
    found.getByRole("region", { name: /^Entries / }).getByRole("link", { name: new RegExp(words) });
  await expect(entry("The roof leaked")).toHaveAccessibleName(
    new RegExp(`^Entry, Yesterday · ${TIME} The roof leaked ${tag}$`),
  );
  await expect(entry("Back then")).toHaveAccessibleName(
    `Entry, Tue, Mar 5, 2024 · 3:30 PM Back then ${tag}`,
  );
  await expect(entry("Quoted for")).toHaveAccessibleName(
    new RegExp(`^Entry, Today · ${TIME} · ${outside} Quoted for ${tag}$`),
  );
  await expect(
    found.getByRole("region", { name: /^Tasks / }).getByRole("link"),
  ).toHaveAccessibleName(new RegExp(`^Task, Ring the roofer ${tag} Today · ${TIME}$`));
  // A Project found says a tap leads to everything in it, then its time and its marks, each drawn
  // and each in its name, so the name says what a tap does as the row does.
  const project = found.getByRole("region", { name: /^Projects / }).getByRole("button");
  await expect(project).toHaveAccessibleName(
    new RegExp(
      `^Project, Garden ${tag} Everything in it · Today · ${TIME} · Open · Needs a next Task or finishing$`,
    ),
  );
  // Attention's flag is one phrase, so it moves to the next line whole, its words never parted.
  const flagLines = await project.locator(".task-mark.flag").evaluate((flag) => {
    const words = document.createRange();
    words.selectNodeContents(flag);
    return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
  });
  expect(flagLines).toBe(1);
  await expect(project.getByText("Everything in it", { exact: true })).toBeVisible();
  await expect(project.locator("time")).toBeVisible();
  await expect(project.locator("time")).toHaveText(new RegExp(`^Today · ${TIME}$`));
  // A Person found says a tap leads to everything about them, in place of its time.
  const person = found.getByRole("region", { name: /^Persons / }).getByRole("button");
  await expect(person).toHaveAccessibleName(`Person, Alice ${tag} Everything about them`);
  await expect(person.getByText("Everything about them", { exact: true })).toBeVisible();
  await expect(person.locator("time")).toHaveCount(0);

  // A long press on what opens a hit, of any kind, selects none of its words and opens no callout.
  for (const [kind, title] of GROUPS) {
    const group = found.getByRole("region", { name: new RegExp(`^${title} `) });
    const narrows = kind === "project" || kind === "person";
    const opener = group.getByRole(narrows ? "button" : "link").first();
    await expect(opener, kind).toHaveCSS("user-select", "none");
    expect(await opensNoCallout(opener), kind).toBe(true);
  }

  // What is found follows what changes: a Project renamed away from the words leaves, and its
  // heading with it, since a kind with nothing found has none.
  await call("rename_project", { id: garden.id, name: "Orchard" });
  await expect(headings).toHaveText(["Persons 1", "Tasks 1", "Entries 3"]);
});

test("one Show more found ends the list, and what it brings joins its kind's group", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Paged");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // Fifty-one Tasks and a Project: more than a page's fifty, so whichever place the Project takes,
  // a Task is on the next page.
  await call("create_project", { name: `Shed ${tag}` });
  const { record: chores } = await call("record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  await expect(hits).toHaveCount(50);
  const more = found.getByRole("button", { name: "Show more found" });
  // One button, after every group.
  await expect(found.locator("section:last-of-type ~ button")).toHaveText(["Show more found"]);

  const before = await found.getByTestId("search-excerpt").allTextContents();
  await more.click();
  await expect(hits).toHaveCount(52);
  await expect(found.getByRole("heading")).toHaveText(["Projects 1", "Tasks 51"]);
  await expect(more).toHaveCount(0);
  // The last page brought, the button goes, and the focus it held is on the first hit it brought,
  // in the list's order, on what opens it: so the next Tab goes on from there.
  const after = await found.getByTestId("search-excerpt").allTextContents();
  const brought = hits.nth(after.findIndex((excerpt) => !before.includes(excerpt)));
  await expect(
    brought.getByRole("link").or(brought.getByRole("button", { name: /^Project, / })),
  ).toBeFocused();

  // A Task finished from the page Show more brought keeps that page shown: the list follows the
  // change where it stands, and never goes back to its first page. The last Task in the tool's
  // order is on the second page, wherever the Project fell.
  const tasks = found.getByRole("region", { name: /^Tasks / });
  const chore = await tasks.getByTestId("search-excerpt").last().textContent();
  if (!chore) throw new Error("The last Task found has a title");
  const task = (chores.tasks as { id: string; title: string }[]).find((t) => t.title === chore);
  if (!task) throw new Error("The last Task found is one of the Chores");
  await found.getByRole("button", { name: `Finish “${chore}”`, exact: true }).click();
  await expect(found.getByRole("button", { name: `Reopen “${chore}”`, exact: true })).toBeVisible();
  // A change from elsewhere, brought by the live channel after the finish's own: once it shows,
  // the finish's has been followed too.
  await call("rename_task", { id: task.id, title: `${chore} again` });
  await expect(
    found.getByRole("button", { name: `Reopen “${chore} again”`, exact: true }),
  ).toBeVisible();
  await expect(hits).toHaveCount(52);
});

test("each Show more found, whether it stays for a page after it or goes, hands the focus to the first hit its page brought, its ring drawn whole", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Paged thrice");
  // A hundred and one Tasks: two pages of fifty, and a third with the last.
  await callContextTool(page, context.id, "record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 101 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  await expect(hits).toHaveCount(50);
  const more = found.getByRole("button", { name: "Show more found" });

  /** Show more pressed from the keyboard: the first hit its page brought, in the list's order. */
  const pressMore = async (count: number) => {
    const before = await found.getByTestId("search-excerpt").allTextContents();
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(hits).toHaveCount(count);
    const after = await found.getByTestId("search-excerpt").allTextContents();
    return hits.nth(after.findIndex((excerpt) => !before.includes(excerpt))).getByRole("link");
  };

  // A page after it remains, so the button stays, pushed below by the hits it brought: the focus
  // it held is on the first of them, scrolled only as far as its ring needs to be drawn whole.
  const second = await pressMore(100);
  await expect(more).toBeVisible();
  await expect(second).toBeFocused();
  expect(await outlineCut(second), "the first hit the second page brought, its ring cut").toBe(0);

  // The last page brought, the button goes, and the focus is on the first hit it brought.
  const third = await pressMore(101);
  await expect(more).toHaveCount(0);
  await expect(third).toBeFocused();
  expect(await outlineCut(third), "the first hit the last page brought, its ring cut").toBe(0);
});

test("Show more found that brings nothing to show leaves the focus on the last hit shown, never on the page", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Paged out");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // Fifty-one Tasks, one more than a page's fifty.
  const { record: chores } = await call("record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });

  const changes = await holdLiveChanges(page);

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  await expect(hits).toHaveCount(50);

  // The one Task the first page left out is deleted before the next page is asked for, and the
  // change is held from the screen, so the list is not read again for it and the next page brings
  // nothing. A read again for it out as Show more is pressed would read the page with it.
  const shown = await found.getByTestId("search-excerpt").allTextContents();
  const left = (chores.tasks as { id: string; title: string }[]).find(
    (task) => !shown.includes(task.title),
  );
  if (!left) throw new Error("One Task is on the next page");
  changes.hold();
  await call("delete_task", { id: left.id });
  const more = found.getByRole("button", { name: "Show more found" });
  await more.click();
  await expect(more).toHaveCount(0);
  const last = hits.last().getByRole("link");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();

  changes.release();
  await expect(hits).toHaveCount(50);
});

test("Show more found pressed while a change's read is out, that read in first, brings its page with the list read afresh and still hands the focus to the first hit it brought", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Paged and changed");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // Fifty-one Tasks, one more than a page's fifty.
  const { record: chores } = await call("record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  await expect(hits).toHaveCount(50);
  const before = await found.getByTestId("search-excerpt").allTextContents();

  // The read of a change made elsewhere is held, and Show more, pressed meanwhile, reads the list
  // afresh and its page with it. That read is held too, so the change's comes in first, overtaken.
  const address = /\/tools\/search$/;
  const changeRead = await holdNext(page, address);
  const [first] = chores.tasks as { id: string }[];
  await call("set_task_dates", { id: first?.id, due_date: "2099-01-05" });
  await changeRead.asked();
  const moreRead = await holdNext(page, address);
  const more = found.getByRole("button", { name: "Show more found" });
  await more.click();
  await moreRead.asked();
  await changeRead.release();
  await expect(hits).toHaveCount(50);
  await expect(more).toBeFocused();
  await moreRead.release();

  await expect(hits).toHaveCount(51);
  await expect(more).toHaveCount(0);
  const after = await found.getByTestId("search-excerpt").allTextContents();
  const broughtWords = after.find((excerpt) => !before.includes(excerpt));
  if (!broughtWords) throw new Error("The page brought one Task");
  const brought = hits.filter({ hasText: broughtWords }).getByRole("link");
  await expect(brought).toBeFocused();

  // Read again for another change, the list leaves the focus there.
  const other = (chores.tasks as { id: string; title: string }[]).find(
    (task) => task.title !== broughtWords,
  );
  await call("rename_task", { id: other?.id, title: `Renamed ${tag}` });
  await expect(hits.filter({ hasText: `Renamed ${tag}` })).toHaveCount(1);
  await expect(brought).toBeFocused();
});

test("a Task finished from its round control stays finished as a list the server read before the finish comes in after it", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Read before finished");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const chore = `Oil the hinge ${tag}`;
  const { record } = await call("record_entry", {
    words: "Chores",
    tasks: [{ title: chore }, { title: `Sweep the porch ${tag}` }],
  });
  const [, other] = record.tasks as { id: string }[];
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  await expect(found.getByTestId("search-hit")).toHaveCount(2);

  // Pressed, the finish is held short of the server while a change made elsewhere has the list
  // read, and that answer, the Task open in it, is held until the finish is answered.
  const finishing = await holdCall(page, /\/tools\/finish_task$/);
  await found.getByRole("button", { name: `Finish “${chore}”`, exact: true }).click();
  await finishing.asked();
  const address = /\/tools\/search$/;
  const before = await holdNext(page, address);
  await call("set_task_dates", { id: other?.id, due_date: "2099-01-05" });
  await before.served();
  const after = await holdNext(page, address);
  await accepted(page, "finish_task", async () => finishing.letGo());
  const reopen = found.getByRole("button", { name: `Reopen “${chore}”`, exact: true });
  await expect(reopen).toBeVisible();

  // The finish's own change is read after it, and held, so nothing mends what that answer shows.
  await before.release();
  await after.asked();
  await expect(reopen).toBeVisible();
  await after.release();
  await expect(reopen).toBeVisible();
});

test("a Task finished from its round control and reopened elsewhere before the finish is answered shows open, a new search out as that answer comes", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Reopened before answered");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const chore = `Oil the hinge ${tag}`;
  const { record } = await call("record_entry", { words: "Chores", tasks: [{ title: chore }] });
  const [task] = record.tasks as { id: string }[];
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  await expect(found.getByTestId("search-hit")).toHaveCount(1);

  // The finish is in and its answer held; the list read for its change is held too, so nothing
  // newer is shown as that answer comes.
  const searches = /\/tools\/search$/;
  const finishing = await holdNext(page, /\/tools\/finish_task$/);
  const changeRead = await holdNext(page, searches);
  const finish = found.getByRole("button", { name: `Finish “${chore}”`, exact: true });
  await finish.click();
  await finishing.served();
  await changeRead.asked();
  // Reopened elsewhere, and heard by the screen, whose Journal reads the Task for it.
  const heardReopen = page.waitForResponse(
    async (response) =>
      /\/tools\/get_task$/.test(response.url()) &&
      (await response.json()).value?.state?.is === "open",
  );
  await call("reopen_task", { id: task?.id });
  await heardReopen;

  // The search asked anew finds the Task open, and the finish's answer comes while it is out.
  const newSearch = await holdNext(page, searches);
  await pickTime(page, "Last 7 days");
  await newSearch.served();
  await finishing.release();
  await newSearch.release();
  await expect(finish).toBeVisible();
  await expect(finish).toBeEnabled();
  await changeRead.release();
  await expect(finish).toBeVisible();
});

test("a Task reopened from its round control while Show more's page is out stays open as that page joins the list", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Paged and finished");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // Fifty-one Tasks, one more than a page's fifty.
  const { record: chores } = await call("record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });
  // The Reopen's change is held from the screen, so no read of it mends what the page shows.
  const changes = await holdLiveChanges(page);

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  await expect(hits).toHaveCount(50);
  const chore = await found.getByTestId("search-excerpt").first().textContent();
  const task = (chores.tasks as { id: string; title: string }[]).find((t) => t.title === chore);
  if (!chore || !task) throw new Error("The first Task found is one of the Chores");
  const finish = found.getByRole("button", { name: `Finish “${chore}”`, exact: true });
  const reopen = found.getByRole("button", { name: `Reopen “${chore}”`, exact: true });
  await call("finish_task", { id: task.id });
  await expect(reopen).toBeVisible();

  // Show more's page, asked before the Reopen, comes in after the Reopen's answer.
  const morePage = await holdNext(page, /\/tools\/search$/);
  await found.getByRole("button", { name: "Show more found" }).click();
  await morePage.asked();
  changes.hold();
  await reopen.click();
  await expect(finish).toBeVisible();
  await morePage.release();
  await expect(hits).toHaveCount(51);
  await expect(finish).toBeVisible();

  changes.release();
  await expect(finish).toBeVisible();
});

test("a Task found says where it stands as Attention does, is finished and reopened from its round control, and opens from its title", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Standing");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const titles = {
    open: `Post the parcel ${tag}`,
    finished: `Paid the deposit ${tag}`,
    recurring: `Weekly review ${tag}`,
    waiting: `Waiting for the quote ${tag}`,
    delegated: `Mow the lawn ${tag}`,
    deferred: `Book the dentist ${tag}`,
    overdue: `Renew the passport ${tag}`,
    dropped: `Old plan ${tag}`,
  };
  const { record: entry } = await call("record_entry", {
    words: "Errands",
    tasks: Object.values(titles).map((title) => ({ title })),
  });
  const [open, finished, recurring, waiting, delegated, deferred, overdue, dropped] = (
    entry.tasks as { id: string }[]
  ).map(({ id }) => id);
  const alice = (await call("create_person", { name: "Alice Moreau" })).record;
  await call("finish_task", { id: finished });
  await call("set_task_dates", { id: recurring, due_date: "2099-01-05" });
  await call("set_recurrence", {
    id: recurring,
    recurrence: { kind: "weeks", every: 1, on: ["monday"] },
  });
  await call("wait_on", { id: waiting, on: { kind: "task", id: open } });
  await call("delegate_task", { id: delegated, person_id: alice.id });
  await call("set_task_dates", { id: deferred, defer_date: "2099-01-10" });
  await call("set_task_dates", { id: overdue, due_date: "2025-01-10" });
  await call("drop_task", { id: dropped });
  const kitchen = (await call("create_project", { name: `Kitchen ${tag}` })).record;
  await call("move_task", { id: open, project_id: kitchen.id });
  const shed = (await call("create_project", { name: `Shed ${tag}` })).record;
  await call("finish_project", { id: shed.id });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const search = await enterSearch(page);
  await search.fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const tasks = found.getByRole("region", { name: /^Tasks / });
  const link = (title: string) => tasks.getByRole("link", { name: new RegExp(`^Task, ${title} `) });
  const made = `Today · ${TIME}`;

  // Each state that holds is a mark after its time, as Attention marks it, and its marks are heard
  // apart by a comma, the dot between them drawn and not heard.
  await expect(link(titles.open)).toHaveAccessibleName(
    new RegExp(`^Task, ${titles.open} ${made}$`),
  );
  for (const [title, marks] of [
    [titles.finished, "Finished"],
    [titles.recurring, "Due 5 Jan 2099, Recurring"],
    [titles.waiting, `Waiting on ${titles.open}`],
    // Delegated today, its day is said without this year's number, as Attention says it.
    [titles.delegated, "Delegated to Alice Moreau since \\d+ \\w+"],
    [titles.deferred, "Deferred until 10 Jan 2099"],
    [titles.overdue, "Due 10 Jan 2025, Overdue"],
    [titles.dropped, "Dropped"],
  ] as const) {
    await expect(link(title)).toHaveAccessibleName(
      new RegExp(`^Task, ${title} ${made} · ${marks}$`),
    );
  }
  // A finished one is muted and struck through; one open is neither.
  const title = (of: string) => link(of).getByTestId("search-excerpt");
  await expect(title(titles.finished)).toHaveCSS("text-decoration-line", "line-through");
  await expect(title(titles.open)).toHaveCSS("text-decoration-line", "none");

  // A Project found says where it stands, and while open its count of actionable Tasks.
  const projects = found.getByRole("region", { name: /^Projects / }).getByTestId("search-hit");
  const kitchenHit = projects.filter({ hasText: "Kitchen" });
  await expect(kitchenHit).toContainText("Open");
  await expect(kitchenHit).toContainText("1 actionable");
  await expect(kitchenHit).not.toContainText("Needs a next Task or finishing");
  const shedHit = projects.filter({ hasText: "Shed" });
  await expect(shedHit).toContainText("Finished");
  await expect(shedHit).not.toContainText("actionable");

  // Its round control is the Task row's: a 20px circle with a 2px `muted` border, on a 44px
  // target on a phone, and once Finished an `ink` dot inside it, never a check.
  const finish = found.getByRole("button", { name: `Finish “${titles.open}”`, exact: true });
  const reopen = found.getByRole("button", { name: `Reopen “${titles.open}”`, exact: true });
  const circle = (control: Locator) => control.locator(".search-tick-circle");
  expect(await boxOf(circle(finish))).toMatchObject({ width: 20, height: 20 });
  await expect(circle(finish)).toHaveCSS("border-top-width", "2px");
  await expect(circle(finish)).toHaveCSS("border-top-color", MUTED);
  await expect(circle(finish)).toHaveCSS("background-image", "none");
  if (onPhone(testInfo)) {
    const target = await boxOf(finish);
    expect(target.width).toBe(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
  }

  // It finishes it, said once in Attention's words, and the Task waiting on it is released.
  await finish.click();
  await expect(reopen).toBeFocused();
  await expect(heard(page, `Finished “${titles.open}”.`)).toHaveCount(1);
  expect(await boxOf(circle(reopen))).toMatchObject({ width: 20, height: 20 });
  await expect(circle(reopen)).toHaveCSS(
    "background-image",
    /^radial-gradient\(rgb\(26, 29, 35\) /,
  );
  await expect(reopen.locator("svg")).toHaveCount(0);
  await expect(link(titles.open)).toHaveAccessibleName(
    new RegExp(`^Task, ${titles.open} ${made} · Finished$`),
  );
  await expect(title(titles.open)).toHaveCSS("text-decoration-line", "line-through");
  await expect(link(titles.waiting)).toHaveAccessibleName(
    new RegExp(`^Task, ${titles.waiting} ${made}$`),
  );
  // With no open Task, Attention's flag shows and the count is left out.
  await expect(kitchenHit).toContainText("Needs a next Task or finishing");
  await expect(kitchenHit).not.toContainText("actionable");
  // Attention shows the released Task as newly actionable.
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(
    attention.getByRole("region", { name: "Newly actionable", exact: true }),
  ).toContainText(titles.waiting);
  await showTab(page, testInfo, "Journal");

  // On a finished one it reopens it, said as Attention says it.
  await reopen.click();
  await expect(finish).toBeFocused();
  await expect(heard(page, `Reopened “${titles.open}”.`)).toHaveCount(1);
  await expect(heard(page, `Finished “${titles.open}”.`)).toHaveCount(0);
  await expect(circle(finish)).toHaveCSS("background-image", "none");
  await expect(link(titles.open)).toHaveAccessibleName(
    new RegExp(`^Task, ${titles.open} ${made}$`),
  );
  expect((await call("get_task", { id: open })).state.is).toBe("open");

  // Its title opens it in the Journal, and finishes nothing.
  await link(titles.open).click();
  await expect(journal.getByRole("checkbox", { name: titles.open, exact: true })).not.toBeChecked();
  expect((await call("get_task", { id: open })).state.is).toBe("open");
});

test("a change refused from a hit stays said as reads land and fail, until the person's next change from Search or a new query", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Refused");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const titles = { paid: `Paid the deposit ${tag}`, post: `Post the parcel ${tag}` };
  const { record: entry } = await call("record_entry", {
    words: "Errands",
    tasks: [{ title: titles.paid }, { title: titles.post }],
  });
  const [paid, post] = (entry.tasks as { id: string }[]).map(({ id }) => id);
  await call("finish_task", { id: paid });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const search = await enterSearch(page);
  await search.fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const alert = found.getByRole("alert");
  const finishPost = (title: string) =>
    found.getByRole("button", { name: `Finish “${title}”`, exact: true });
  const reopenPaid = found.getByRole("button", { name: `Reopen “${titles.paid}”`, exact: true });
  const refused = "Not reopened, for this journey.";
  const refuseReopen = () =>
    routeOnce(page, /\/tools\/reopen_task$/, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
    );

  await refuseReopen();
  await reopenPaid.click();
  await expect(alert).toHaveText(refused);

  // A change made elsewhere is read, and leaves what the Reopen was told.
  await call("rename_task", { id: post, title: `${titles.post} again` });
  await expect(finishPost(`${titles.post} again`)).toBeVisible();
  await expect(alert).toHaveText(refused);

  // A read that fails says so; the next read shown ends what it said, and the refusal is said again.
  const failedRead = "Not read, for this journey.";
  await routeOnce(page, /\/tools\/search$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: failedRead } } }),
  );
  await call("rename_task", { id: post, title: `${titles.post} once more` });
  await expect(alert).toHaveText(failedRead);
  await call("rename_task", { id: post, title: titles.post });
  await expect(finishPost(titles.post)).toBeVisible();
  await expect(alert).toHaveText(refused);

  // The person's next change from Search ends it.
  await finishPost(titles.post).click();
  await expect(found.getByRole("button", { name: `Reopen “${titles.post}”` })).toBeVisible();
  await expect(alert).toHaveCount(0);

  // So does a new query.
  await refuseReopen();
  await reopenPaid.click();
  await expect(alert).toHaveText(refused);
  await search.fill(`deposit ${tag}`);
  await expect(alert).toHaveCount(0);
});

test("at 320px a hit's line stays inside its card, a mark longer than a line wrapping within itself, at a large text size too", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "320px is a phone's width.");
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Long names");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // A Project with no open Task, whose line ends on Attention's flag.
  await call("create_project", { name: `Garden ${tag}` });
  const titles = {
    delegated: `Mow the lawn ${tag}`,
    waiting: `Waiting for the quote ${tag}`,
    // A name with no space in it, as a pasted address is.
    waitedOn: `quotes.example.com/${tag}/${tag}`,
  };
  const { record: entry } = await call("record_entry", {
    words: "Errands",
    tasks: Object.values(titles).map((title) => ({ title })),
  });
  const [delegated, waiting, waitedOn] = (entry.tasks as { id: string }[]).map(({ id }) => id);
  const person = (
    await call("create_person", {
      name: `Maximiliane Alexandra von Hohenzollern-Sigmaringen ${tag}`,
    })
  ).record;
  await call("delegate_task", { id: delegated, person_id: person.id });
  await call("wait_on", { id: waiting, on: { kind: "task", id: waitedOn } });

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const search = await enterSearch(page);
  await search.fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const tasks = found.getByRole("region", { name: /^Tasks / });
  await expect(found.getByRole("region", { name: /^Projects / })).toContainText(
    "Needs a next Task or finishing",
  );
  // How far the furthest of the line's parts reaches past its card, or past the screen should a
  // part too wide widen its card, in px: none does at most 0.
  const pastCards = () =>
    found.getByRole("listitem").evaluateAll((cards) =>
      Math.max(
        ...cards.map((card) => {
          const end = Math.min(card.getBoundingClientRect().right, window.innerWidth);
          const parts = [...card.querySelectorAll(".search-hit-meta *, .search-made *")];
          return Math.max(...parts.map((part) => part.getBoundingClientRect().right - end));
        }),
      ),
    );

  // A mark naming someone or something longer than a line takes more than one, within its card.
  for (const [title, mark] of [
    [titles.delegated, "Delegated to Maximiliane"],
    [titles.waiting, "Waiting on quotes.example.com"],
  ] as const) {
    const named = tasks
      .getByRole("listitem")
      .filter({ hasText: title })
      .locator(".search-hit-meta > .task-mark")
      .filter({ hasText: mark });
    const lines = await named.evaluate((part) => {
      const words = document.createRange();
      words.selectNodeContents(part);
      return new Set([...words.getClientRects()].map((line) => Math.round(line.top))).size;
    });
    expect(lines).toBeGreaterThan(1);
  }
  expect(await pastCards()).toBeLessThanOrEqual(0);

  // At twice the text size, as a phone at its largest text setting draws it, a part that no longer
  // fits a line, Attention's flag too, wraps within itself rather than run past the card.
  // Set on each line and each of its parts, which a mark's own font would keep from the line's, and
  // by script, since the screen's CSP refuses a style sheet added to the page.
  await found
    .locator(".search-hit-meta, .search-hit-meta *, .search-made, .search-made *")
    .evaluateAll((parts) => {
      for (const part of parts) (part as HTMLElement).style.fontSize = "26px";
    });
  expect(await pastCards()).toBeLessThanOrEqual(0);
});

test("at 720px a placeholder too long for the field ends in an ellipsis rather than being cut mid-word", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The width in between is set on the desktop's Device.");
  await contextOfOwn(page, testInfo, "A Context named past the field");
  await page.setViewportSize({ width: 720, height: 800 });
  await page.goto("/");
  const field = page.getByRole("searchbox", { name: "Search this Context" });

  await expect(field).toBeVisible();
  await expect(field).toHaveCSS("text-overflow", "ellipsis");
});
