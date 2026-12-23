import type { Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  drawn,
  enterSearch,
  expect,
  holdAnswers,
  holdCall,
  openJournal,
  pickTime,
  test,
} from "./fixtures.ts";

// A search Praxis answers with an error, the network up, says it could not be done, with Try again
// (section 8.4): what was shown before stays dimmed and busy, its count not said for the newer
// words, until Try again's answer, and the line goes with that answer or with the person's next
// change. One the tool refuses says why in the tool's words, with no Try again, its line going as
// a failure's does. One that failed for
// want of the network says so and waits for the network, as `search-help.spec.ts` holds.

// Each journey's routes stand in for the server's answers, which a service worker claiming the
// page mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

const SEARCH = /\/tools\/search$/;

/** The words this run records, its own since other runs share the screen. */
function tagOf(testInfo: TestInfo): string {
  return `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
}

/**
 * The Journal opened on a Context of the journey's own holding two Entries, searched for the
 * journey's words, and Search's parts.
 */
async function searchedTwo(page: Page, testInfo: TestInfo) {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Not done");
  await callContextTool(page, context.id, "record_entry", { words: `Lantern wick ${tag}` });
  await callContextTool(page, context.id, "record_entry", { words: `Lantern oil ${tag}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  const status = found.getByRole("status");
  const excerpts = found.getByTestId("search-excerpt");
  await field.fill(tag);
  await expect(status).toHaveText("Found 2");
  return {
    tag,
    field,
    found,
    status,
    excerpts,
    shown: found.locator(".search-shown"),
    problem: found.getByRole("alert"),
    again: found.getByRole("alert").getByRole("button", { name: "Try again", exact: true }),
  };
}

/** Praxis answers each search with an error, the network up, until lifted. */
async function praxisErrs(page: Page) {
  await page.route(SEARCH, (route) => route.fulfill({ status: 500, body: "Internal error" }));
  return () => page.unroute(SEARCH);
}

/** The muted colour, as the field's placeholder takes it. */
function mutedOf(field: Element): string {
  return getComputedStyle(field, "::placeholder").color;
}

test("a search Praxis answers with an error says it could not be done, with Try again, which asks it again", async ({
  page,
}, testInfo) => {
  const { tag, field, status, excerpts, shown, problem, again } = await searchedTwo(page, testInfo);
  const lift = await praxisErrs(page);
  await field.fill(`wick ${tag}`);

  // Said as what it is, not as the network's want: what is shown is for the words before, dimmed
  // and busy, its count not said for the words in the field.
  await expect(problem).toHaveText("The search could not be done. Try again");
  await expect(again).toBeVisible();
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(excerpts).toHaveCount(2);
  await expect(excerpts.first()).toHaveCSS("color", await field.evaluate(mutedOf));
  await expect(status).not.toContainText("Found");

  // Praxis answering again, Try again asks the same words, and the line goes with the answer.
  await lift();
  await again.click();
  await expect(status).toHaveText("Found 1");
  await expect(excerpts).toHaveText([`Lantern wick ${tag}`]);
  await expect(shown).toHaveAttribute("aria-busy", "false");
  await expect(problem).toHaveCount(0);
  await expect(field).toHaveValue(`wick ${tag}`);
});

test("Show more found's page Praxis answers with an error is asked again by Try again, and the focus goes to the first hit it brought", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "More not done");
  // Fifty-one Tasks, one more than a page's fifty, so the list offers more.
  await callContextTool(page, context.id, "record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  const more = found.getByRole("button", { name: "Show more found" });
  const problem = found.getByRole("alert");
  const again = problem.getByRole("button", { name: "Try again", exact: true });
  await expect(hits).toHaveCount(50);
  const before = await found.getByTestId("search-excerpt").allTextContents();

  const lift = await praxisErrs(page);
  await more.click();
  await expect(problem).toHaveText("The search could not be done. Try again");
  await expect(hits).toHaveCount(50);

  // Praxis answering again, Try again asks the page Show more asked, not the first again.
  await lift();
  await again.click();
  await expect(hits).toHaveCount(51);
  await expect(problem).toHaveCount(0);
  await expect(more).toHaveCount(0);
  const after = await found.getByTestId("search-excerpt").allTextContents();
  const brought = hits.nth(after.findIndex((excerpt) => !before.includes(excerpt)));
  await expect(brought.getByRole("link")).toBeFocused();
});

test("Show more found's page that failed is still asked by Try again when the list, read again for a change made while that page was out, fails too", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "More failed twice");
  // Fifty-one Tasks, one more than a page's fifty, so the list offers more.
  const { record: chores } = await callContextTool(page, context.id, "record_entry", {
    words: "Chores",
    tasks: Array.from({ length: 51 }, (_, at) => ({ title: `Chore ${at + 1} ${tag}` })),
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await (await enterSearch(page)).fill(tag);
  const found = journal.getByRole("region", { name: "Found" });
  const hits = found.getByTestId("search-hit");
  const more = found.getByRole("button", { name: "Show more found" });
  const problem = found.getByRole("alert");
  await expect(hits).toHaveCount(50);
  const before = await found.getByTestId("search-excerpt").allTextContents();

  const lift = await praxisErrs(page);
  const morePage = await holdCall(page, SEARCH, (route) =>
    route.fulfill({ status: 500, body: "Internal error" }),
  );
  await more.click();
  await morePage.asked();
  const [first] = chores.tasks as { id: string }[];
  await callContextTool(page, context.id, "set_task_dates", {
    id: first?.id,
    due_date: "2099-01-05",
  });
  const readAgain = page.waitForResponse(
    (response) =>
      SEARCH.test(response.url()) && response.request().postDataJSON().cursor === undefined,
  );
  morePage.letGo();
  await readAgain;
  await drawn(page);
  await expect(problem).toHaveText("The search could not be done. Try again");
  await expect(hits).toHaveCount(50);

  await lift();
  await problem.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(hits).toHaveCount(51);
  await expect(problem).toHaveCount(0);
  const after = await found.getByTestId("search-excerpt").allTextContents();
  const brought = hits.nth(after.findIndex((excerpt) => !before.includes(excerpt)));
  await expect(brought.getByRole("link")).toBeFocused();
});

test("after a search Praxis could not do, a change of the words or of a chip asks the new search, and the line goes with its answer", async ({
  page,
}, testInfo) => {
  const { tag, field, status, excerpts, shown, problem, again } = await searchedTwo(page, testInfo);

  // The words changed.
  let lift = await praxisErrs(page);
  await field.fill(`wick ${tag}`);
  await expect(problem).toHaveText("The search could not be done. Try again");
  await lift();
  await field.fill(`oil ${tag}`);
  await expect(status).toHaveText("Found 1");
  await expect(excerpts).toHaveText([`Lantern oil ${tag}`]);
  await expect(problem).toHaveCount(0);

  // A chip set.
  lift = await praxisErrs(page);
  await field.fill(`wick ${tag}`);
  await expect(problem).toHaveText("The search could not be done. Try again");
  await lift();
  await pickTime(page, "Last 7 days");
  await expect(status).toContainText("Found 1");
  await expect(excerpts).toHaveText([`Lantern wick ${tag}`]);
  await expect(problem).toHaveCount(0);

  // Left failed, so the accessibility check sees the line, its Try again and what it dims.
  await praxisErrs(page);
  await field.fill(tag);
  await expect(problem).toHaveText("The search could not be done. Try again");
  await expect(again).toBeVisible();
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(status).not.toContainText("Found");
});

test("after a search Praxis could not do, the person's next change of the words or of a chip takes the line away while the newer search is out", async ({
  page,
}, testInfo) => {
  const { tag, field, status, excerpts, shown, problem } = await searchedTwo(page, testInfo);

  // The words changed: the line goes as the newer search is sent, what is shown dimmed and busy
  // for it, its count not said for the newer words, until its answer comes.
  let lift = await praxisErrs(page);
  await field.fill(`wick ${tag}`);
  await expect(problem).toHaveText("The search could not be done. Try again");
  await lift();
  let held = await holdAnswers(page, "search");
  await field.fill(`oil ${tag}`);
  await held.sent({ words: `oil ${tag}` });
  await expect(problem).toHaveCount(0);
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(excerpts.first()).toHaveCSS("color", await field.evaluate(mutedOf));
  await expect(status).not.toContainText("Found");
  await held.stop();
  await expect(status).toHaveText("Found 1");
  await expect(excerpts).toHaveText([`Lantern oil ${tag}`]);

  // A chip set: so too.
  lift = await praxisErrs(page);
  await field.fill(`wick ${tag}`);
  await expect(problem).toHaveText("The search could not be done. Try again");
  await lift();
  held = await holdAnswers(page, "search");
  await pickTime(page, "Last 7 days");
  await held.sent({ words: `wick ${tag}` });
  await expect(problem).toHaveCount(0);
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(excerpts.first()).toHaveCSS("color", await field.evaluate(mutedOf));
  await expect(status).not.toContainText("Found");
  await held.stop();
  await expect(status).toContainText("Found 1");
  await expect(excerpts).toHaveText([`Lantern wick ${tag}`]);
});

test("a search the tool refuses says why in the tool's own words, with no Try again, and what is shown stays dimmed but not busy", async ({
  page,
}, testInfo) => {
  const tag = tagOf(testInfo);
  const context = await contextOfOwn(page, testInfo, "Refused search");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  const garden = (await call("create_project", { name: `Garden ${tag}` })).record;
  await call("record_entry", {
    words: `Seeds sown ${tag}`,
    links: [{ to: { kind: "project", id: garden.id } }],
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  const status = found.getByRole("status");
  const excerpts = found.getByTestId("search-excerpt");
  const shown = found.locator(".search-shown");
  const problem = found.getByRole("alert");
  await journal
    .getByRole("group", { name: "Narrow the search" })
    .getByRole("button", { name: "Project", exact: true })
    .click();
  await journal
    .getByRole("dialog", { name: "Project" })
    .getByRole("option", { name: garden.name })
    .click();
  await expect(status).toHaveText(`Everything in ${garden.name}, newest first`);
  await expect(excerpts).toHaveText([`Seeds sown ${tag}`]);

  // The Project sent to the Trash elsewhere, a newer search with it is refused, and says why as
  // the tool says it: the same words asked again would be refused again, so there is no Try again.
  await call("delete_project", { id: garden.id });
  await field.fill(`seeds ${tag}`);
  await expect(problem).toHaveText("No such Project in this Context.");
  await expect(problem.getByRole("button")).toHaveCount(0);
  // Nothing is out or asked again: what is shown stays for the search before, dimmed, but is not
  // said to be busy.
  await expect(excerpts).toHaveCount(1);
  await expect(excerpts.first()).toHaveCSS("color", await field.evaluate(mutedOf));
  await expect(shown).toHaveAttribute("aria-busy", "false");
  await expect(status).not.toContainText("Found");

  // Its line goes as a failure's does: at the person's next change of the words, the newer search
  // out, dimmed and busy, and refused again with the Project still in the Trash, it says so again.
  let held = await holdAnswers(page, "search");
  await field.fill(`sown ${tag}`);
  await held.sent({ words: `sown ${tag}` });
  await expect(problem).toHaveCount(0);
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(excerpts.first()).toHaveCSS("color", await field.evaluate(mutedOf));
  await held.stop();
  await expect(problem).toHaveText("No such Project in this Context.");

  // So too at a change of a chip.
  held = await holdAnswers(page, "search");
  await pickTime(page, "Last 7 days");
  await held.sent({ words: `sown ${tag}` });
  await expect(problem).toHaveCount(0);
  await expect(shown).toHaveAttribute("aria-busy", "true");
  await expect(excerpts.first()).toHaveCSS("color", await field.evaluate(mutedOf));
  await held.stop();
  await expect(problem).toHaveText("No such Project in this Context.");

  // And with the answer, with no change of the person's: the Project brought back from the Trash
  // elsewhere, the search is read again as the change comes, and what it finds is shown.
  await call("restore", { id: garden.id });
  await expect(status).toContainText("Found 1");
  await expect(excerpts).toHaveText([`Seeds sown ${tag}`]);
  await expect(shown).toHaveAttribute("aria-busy", "false");
  await expect(problem).toHaveCount(0);
});
