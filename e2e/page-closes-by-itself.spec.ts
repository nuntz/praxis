import type { APIResponse, Locator, Page, TestInfo } from "@playwright/test";
import {
  attentionTab,
  callContextTool,
  callDeploymentTool,
  contextWith,
  drawn,
  expect,
  holdAnswers,
  holdCall,
  makeContext,
  openJournal,
  opensPage,
  routeOnce,
  sentTo,
  settled,
  showTab,
  test,
} from "./fixtures.ts";

// A Task's or a Project's page over Attention that closes with nobody going back, its record gone
// elsewhere or a change made from it in, hands on only a focus it held: a person writing in the
// Journal beside it keeps the caret, and what they type next (section 8.3). On a phone the Journal
// is shown and Attention hidden, so what is said there is looked for hidden.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const LAMP = "Mend the lamp";
const BULB = "Change the bulb";
const LIGHTS = "Lights";
const LOCK = "Oil the lock";
/** An Entry of its own, so its Task stays as the Project moves with the Entry its Task came from. */
const STAYS = { words: "More errands", tasks: [{ title: LOCK }] };

/**
 * A Context of the journey's own, the screen opened on it: a Loose Task, whose Entry the Journal
 * shows, and a Project with one Task in it.
 */
async function besideTheJournal(page: Page, testInfo: TestInfo) {
  const { id, tasks, project } = await contextWith(page, testInfo, [LAMP, BULB], {
    name: LIGHTS,
    holds: [BULB],
  });
  const idOf = (title: string) => tasks.find((task) => task.title === title)?.id;
  await page.goto("/");
  const attention = page.getByRole("region", {
    name: "Attention",
    exact: true,
    includeHidden: true,
  });
  const row = (title: string) =>
    attention.getByRole("button", { name: opensPage(title), includeHidden: true });
  const pageOf = (name: string) =>
    attention.getByRole("dialog", { name, exact: true, includeHidden: true });
  const { journal, composer } = await openJournal(page, testInfo);
  await showTab(page, testInfo, "Attention");
  /** Put the caret in the Journal's composer and start an Entry. */
  async function startWriting() {
    await showTab(page, testInfo, "Journal");
    await composer.click();
    await page.keyboard.type("Buy ");
    await expect(composer).toHaveValue("Buy ");
  }
  const open = async (name: string) => {
    await row(name).click();
    await expect(pageOf(name).getByRole("textbox").first()).toHaveValue(name);
  };
  const pages = attention.getByRole("dialog", { includeHidden: true });
  return {
    attention,
    journal,
    composer,
    lamp: idOf(LAMP),
    bulb: idOf(BULB),
    lights: project?.id,
    context: id,
    row,
    pageOf,
    /** Every page over Attention, shown or hidden with its column. */
    pages,
    /**
     * Leave the page shown, held or not, for the list: another Task's, opened from the Journal
     * (`STAYS`), takes its place, and is closed.
     */
    async leaveByAnother() {
      await showTab(page, testInfo, "Journal");
      await journal.getByRole("button", { name: opensPage(LOCK) }).click();
      await expect(pageOf(LOCK).getByRole("textbox", { name: "Title" })).toHaveValue(LOCK);
      await pageOf(LOCK).getByRole("button", { name: "Back to Attention", exact: true }).click();
      await expect(pages).toHaveCount(0);
    },
    /** Call one of the Context's tools from elsewhere, as another tab does. */
    elsewhere: (tool: string, input: unknown) => callContextTool(page, id, tool, input),
    /** Open the page of a Task or a Project from its row, and wait until it is read. */
    open,
    /**
     * Open the Project's page and its move to another Context, made before the screen opened, ready
     * to be confirmed: what confirms it, and the line saying it moved.
     */
    async offerMove(away: { name: string }) {
      await open(LIGHTS);
      const lights = pageOf(LIGHTS);
      await lights.getByRole("button", { name: /^Move to another Context/ }).click();
      await lights.getByRole("combobox", { name: "Move to" }).selectOption({ label: away.name });
      await expect(lights.getByRole("list", { name: "What moves" })).toBeVisible();
      return {
        moveIt: lights.getByRole("button", { name: "Move it", exact: true }),
        movedSaid: attention
          .getByRole("status", { includeHidden: true })
          .filter({ hasText: `“${LIGHTS}” ` })
          .filter({ hasText: away.name }),
      };
    },
    /** Open the Task's page from its Project's. */
    async openFromProject() {
      await row(LIGHTS).click();
      await pageOf(LIGHTS)
        .getByRole("button", { name: opensPage(BULB) })
        .click();
      await expect(pageOf(BULB).getByRole("textbox", { name: "Title" })).toHaveValue(BULB);
    },
    /** Press the Journal's caption of the day, which takes no focus: it is on nothing. */
    async pressTheJournal() {
      await showTab(page, testInfo, "Journal");
      await journal.getByRole("heading", { name: "Today", exact: true }).click();
      await onNothing(page);
    },
    startWriting,
    /** Press what sends `tool`, and let its answer in once the person is writing in the Journal. */
    async answeredWhileWriting(tool: string, press: () => Promise<void>) {
      const answers = await holdAnswers(page, tool);
      await press();
      await answers.sent({});
      await startWriting();
      await answers.stop();
    },
    /** What is typed next lands in the composer, its spaces and the screen's keys too. */
    async goesOnWriting() {
      await expect(composer).toBeFocused();
      await page.keyboard.type("some milk");
      await expect(composer).toHaveValue("Buy some milk");
      await expect(composer).toBeFocused();
    },
    /** The line at Attention's top says this. */
    async says(words: string) {
      await expect(
        attention.getByRole("status", { includeHidden: true }).filter({ hasText: words }),
      ).toHaveText(words);
    },
  };
}

/** The focus is on nothing, as after a press on what takes none. */
async function onNothing(page: Page) {
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
}

test("a Task's page whose Task is deleted elsewhere closes and leaves the caret in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { lamp, open, pages, elsewhere, startWriting, goesOnWriting, says } =
    await besideTheJournal(page, testInfo);
  await open(LAMP);
  await startWriting();
  await elsewhere("delete_task", { id: lamp });
  await expect(pages).toHaveCount(0);
  await says(`“${LAMP}” is in the Trash. Restore`);
  await goesOnWriting();
});

test("a Project's page whose Project is deleted elsewhere closes and leaves the caret in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { lights, open, pages, elsewhere, startWriting, goesOnWriting, says } =
    await besideTheJournal(page, testInfo);
  await open(LIGHTS);
  await startWriting();
  await elsewhere("delete_project", { id: lights });
  await expect(pages).toHaveCount(0);
  await says(`${LIGHTS} is in the Trash. Its Tasks stay, in no Project. Restore`);
  await goesOnWriting();
});

test("a Task deleted elsewhere is said, with Restore, though the person goes back while its page reads the Trash", async ({
  page,
}, testInfo) => {
  const { lamp, open, pages, pageOf, elsewhere, says } = await besideTheJournal(page, testInfo);
  await open(LAMP);
  const trash = await holdAnswers(page, "list_trash");
  await elsewhere("delete_task", { id: lamp });
  await trash.sent({});
  await pageOf(LAMP).getByRole("button", { name: "Back to Attention", exact: true }).click();
  await expect(pages).toHaveCount(0);
  await trash.stop();
  await says(`“${LAMP}” is in the Trash. Restore`);
});

test("a Task's page whose Task moved with its Entry to another Context closes and leaves the caret in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { context, lamp, open, pages, elsewhere, startWriting, goesOnWriting, says } =
    await besideTheJournal(page, testInfo);
  const away = await otherContext(page, testInfo);
  await open(LAMP);
  await startWriting();
  const { origin_entry } = await elsewhere("get_task", { id: lamp });
  const record = { kind: "entry", id: origin_entry };
  const { unit } = await elsewhere("get_move_unit", record);
  await callDeploymentTool(page, "move_record", {
    from: context,
    to: away.id,
    record,
    unit: (unit as { id: string }[]).map((moving) => moving.id),
  });
  await expect(pages).toHaveCount(0);
  await says(`“${LAMP}” is no longer in this Context.`);
  await goesOnWriting();
});

test("a Task's page opened from a Project's page closes to that page as its Task is deleted elsewhere, and leaves the caret in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { bulb, openFromProject, pageOf, elsewhere, startWriting, goesOnWriting, says } =
    await besideTheJournal(page, testInfo);
  await openFromProject();
  await startWriting();
  await elsewhere("delete_task", { id: bulb });
  await says(`“${BULB}” is in the Trash. Restore`);
  await expect(pageOf(LIGHTS).getByText("No Tasks yet.")).toBeAttached();
  await goesOnWriting();
});

for (const from of ["in the Journal's composer", "on nothing after a press in the Journal"]) {
  /** Put the focus there, and check it is there still. */
  const focusFrom = (page: Page, beside: Awaited<ReturnType<typeof besideTheJournal>>) =>
    from === "in the Journal's composer"
      ? { put: beside.startWriting, stays: () => expect(beside.composer).toBeFocused() }
      : { put: beside.pressTheJournal, stays: () => onNothing(page) };

  test(`the focus ${from} stays there as a Task's page closes, its Task deleted elsewhere, and once the reads after it are drawn`, async ({
    page,
  }, testInfo) => {
    const beside = await besideTheJournal(page, testInfo);
    const { lamp, open, pages, row, elsewhere, says } = beside;
    const focus = focusFrom(page, beside);
    await open(LAMP);
    await focus.put();

    // The page closes once Attention's read of the delete is in; the reads after it are held.
    const reads = await holdAnswers(page, "view_attention");
    await elsewhere("delete_task", { id: lamp });
    await reads.sent({});
    await reads.release();
    await expect(pages).toHaveCount(0);
    await says(`“${LAMP}” is in the Trash. Restore`);
    await focus.stays();

    await reads.sent({});
    await elsewhere("record_entry", STAYS);
    await reads.stop();
    await expect(row(LOCK)).toBeAttached();
    await focus.stays();
  });

  test(`the focus ${from} stays there once a read after a Task's page closed fails`, async ({
    page,
  }, testInfo) => {
    const beside = await besideTheJournal(page, testInfo);
    const { attention, lamp, open, pages, elsewhere, says } = beside;
    const focus = focusFrom(page, beside);
    await open(LAMP);
    await focus.put();

    // Every read of Attention fails from when the page asks the Trash where its Task went, the last
    // thing it reads before it closes.
    let failing = false;
    page.on("request", (request) => {
      if (request.url().endsWith("/tools/list_trash")) failing = true;
    });
    await page.route(/\/tools\/view_attention$/, (route) =>
      failing
        ? route.fulfill({
            json: { ok: false, error: { code: "refused", message: "Not read, for this journey." } },
          })
        : route.fallback(),
    );
    await elsewhere("delete_task", { id: lamp });
    await expect(pages).toHaveCount(0);
    await says(`“${LAMP}” is in the Trash. Restore`);
    await expect(attention.getByRole("alert", { includeHidden: true })).toHaveText(
      "Attention could not be read. Try again",
    );
    await focus.stays();
  });
}

test("a Task's page closing with the focus on nothing after a press in the page gives it to Restore, and back on a Project's page to its Back", async ({
  page,
}, testInfo) => {
  const { attention, lamp, bulb, open, openFromProject, pageOf, pages, elsewhere } =
    await besideTheJournal(page, testInfo);
  await openFromProject();
  await pageOf(BULB).getByTestId("origin-words").click();
  await onNothing(page);
  await elsewhere("delete_task", { id: bulb });
  await expect(pageOf(LIGHTS).getByText("No Tasks yet.")).toBeVisible();
  const back = pageOf(LIGHTS).getByRole("button", { name: "Back to Attention", exact: true });
  await expect(back).toBeFocused();
  await back.click();

  await open(LAMP);
  await pageOf(LAMP).getByTestId("origin-words").click();
  await onNothing(page);
  await elsewhere("delete_task", { id: lamp });
  await expect(pages).toHaveCount(0);
  await expect(attention.getByRole("button", { name: "Restore", exact: true })).toBeFocused();
});

/**
 * Confirm a Project's move, which the server makes, its answer held. Attention's reads and the
 * Project's own are held too, so its row and its pages stay until the person leaves them. The first
 * of Attention's is sent on hearing the move is made, so a read sent after finds the Project gone.
 */
async function moveUnanswered(page: Page, moveIt: Locator) {
  const reads = await holdAnswers(page, "view_attention");
  const pageReads = await holdAnswers(page, "get_project");
  const answers = await holdAnswers(page, "move_record");
  await moveIt.click();
  await answers.sent({});
  await reads.sent({});
  return { reads, pageReads, answers };
}

/** A Context of the journey's own to move to. */
function otherContext(page: Page, testInfo: TestInfo) {
  return makeContext(page, {
    name: `Away ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
}

// A change made from a page, the person writing in the Journal before its answer is in.

test("a Task deleted from its page leaves the caret in the Journal's composer once the answer is in", async ({
  page,
}, testInfo) => {
  const { open, pageOf, pages, answeredWhileWriting, goesOnWriting, says } = await besideTheJournal(
    page,
    testInfo,
  );
  await open(LAMP);
  await answeredWhileWriting("delete_task", () =>
    pageOf(LAMP)
      .getByRole("button", { name: /^Delete/ })
      .click(),
  );
  await expect(pages).toHaveCount(0);
  await says(`“${LAMP}” is in the Trash. Restore`);
  await goesOnWriting();
});

test("a choice that closes its page once it is in leaves the caret in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { openFromProject, pageOf, answeredWhileWriting, goesOnWriting } = await besideTheJournal(
    page,
    testInfo,
  );
  await openFromProject();
  const changing = pageOf(BULB);
  await changing.getByRole("button", { name: /^Project Lights/ }).click();
  await answeredWhileWriting("move_task", () =>
    changing.getByRole("button", { name: "Take it out of its Project" }).click(),
  );
  await expect(
    changing.getByRole("button", { name: /^Project None/, includeHidden: true }),
  ).toBeAttached();
  await goesOnWriting();
});

test("a Task's page replaced by the Project's made from it leaves the caret in the Journal's composer", async ({
  page,
}, testInfo) => {
  const { open, pageOf, answeredWhileWriting, goesOnWriting } = await besideTheJournal(
    page,
    testInfo,
  );
  await open(LAMP);
  const mending = pageOf(LAMP);
  await answeredWhileWriting("make_project_from_task", () =>
    mending.getByRole("button", { name: /^Turn into a Project/ }).click(),
  );
  await expect(
    mending.getByRole("list", { name: `Tasks in ${LAMP}`, includeHidden: true }),
  ).toBeAttached();
  await goesOnWriting();
  await settled(mending);
});

test("a Project moved to another Context from its page leaves the caret in the Journal's composer once the answer is in", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { pages, offerMove, answeredWhileWriting, goesOnWriting } = await besideTheJournal(
    page,
    testInfo,
  );
  const { moveIt, movedSaid } = await offerMove(away);
  await answeredWhileWriting("move_record", () => moveIt.click());
  await expect(pages).toHaveCount(0);
  await expect(movedSaid).toBeAttached();
  await goesOnWriting();
});

/** The page finds its Project gone, as the live channel tells it of the move. */
const projectFoundGone = (page: Page) =>
  page.waitForResponse(
    async (response) =>
      response.url().endsWith("/tools/get_project") && !(await response.json()).ok,
  );

test("while a Project's move is on its way its page stays though the Project has gone, asking no Trash and saying nothing, and the answer says where it went, which stays said", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { attention, pages, offerMove } = await besideTheJournal(page, testInfo);
  const { moveIt, movedSaid } = await offerMove(away);
  const trashAsked = sentTo(page, "list_trash");
  const answers = await holdAnswers(page, "move_record");
  const foundGone = projectFoundGone(page);
  await moveIt.click();
  await answers.sent({});
  await (await foundGone).finished();
  await drawn(page);
  await expect(moveIt).toBeVisible();
  await expect(attention.locator(".attention-said")).toHaveText("");
  await answers.stop();
  await expect(pages).toHaveCount(0);
  await expect(movedSaid).toBeAttached();
  await drawn(page);
  await expect(movedSaid).toBeAttached();
  expect(trashAsked).toEqual([]);
});

test("a Task deleted elsewhere, dropped from its page while that reads the Trash, is said to be there once the Drop is refused", async ({
  page,
}, testInfo) => {
  const { open, pageOf, pages, elsewhere, lamp, says } = await besideTheJournal(page, testInfo);
  await open(LAMP);
  const trash = await holdAnswers(page, "list_trash");
  await elsewhere("delete_task", { id: lamp });
  await trash.sent({});
  const drop = await holdAnswers(page, "drop_task");
  await pageOf(LAMP).getByRole("button", { name: /^Drop/ }).click();
  await drop.sent({});
  // The Trash is read with the page held by its Drop, whose answer says nothing of where it went.
  await trash.stop();
  await expect(pageOf(LAMP)).toBeVisible();
  await drop.stop();
  await expect(pages).toHaveCount(0);
  await says(`“${LAMP}” is in the Trash. Restore`);
});

test("while a Project's move is on its way, its page's Back, Escape, the browser's Back and the Attention tab leave it open, and the browser's history as it was", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { pageOf, pages, offerMove } = await besideTheJournal(page, testInfo);
  const { moveIt, movedSaid } = await offerMove(away);
  const entries = () => page.evaluate(() => [history.length, history.state?.pages]);
  const before = await entries();
  const call = await holdCall(page, /\/tools\/move_record$/);
  await moveIt.click();
  await call.asked();

  const lights = pageOf(LIGHTS);
  await expect(
    lights.getByRole("button", { name: `Back to ${LIGHTS}`, exact: true }),
  ).toBeDisabled();
  await moveIt.press("Escape");
  await expect(moveIt).toBeVisible();
  // From nowhere, the page the last pressed.
  await lights.getByRole("heading", { name: "Move to another Context", exact: true }).click();
  await onNothing(page);
  await page.keyboard.press("Escape");
  await expect(moveIt).toBeVisible();
  await attentionTab(page).click();
  await expect(moveIt).toBeVisible();
  await page.goBack();
  // The browser goes forward to the page's entry again.
  await expect.poll(entries).toEqual(before);
  await expect(moveIt).toBeVisible();

  call.letGo();
  await expect(pages).toHaveCount(0);
  await expect(movedSaid).toBeAttached();
});

test("a Project's move made, its answer lost, closes its page, and the line says the Project is no longer in this Context", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { pages, offerMove, says } = await besideTheJournal(page, testInfo);
  const { moveIt } = await offerMove(away);
  // Lost once the page, held, has found its Project gone: no later change has it read again.
  const foundGone = projectFoundGone(page);
  await routeOnce(page, /\/tools\/move_record$/, async (route) => {
    await route.fetch();
    await (await foundGone).finished();
    await drawn(page);
    await route.abort();
  });
  await moveIt.click();
  await expect(pages).toHaveCount(0);
  await says(`${LIGHTS} is no longer in this Context.`);
});

test("a Project's move whose answer was lost, made again while its page reads the Trash, stays said once that read is in", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { pages, offerMove } = await besideTheJournal(page, testInfo);
  const { moveIt, movedSaid } = await offerMove(away);
  const trash = await holdAnswers(page, "list_trash");
  // Asked again while the Project is on its way still, a move is answered as it was: its first
  // answer, lost, stands in for that, since here the Project has arrived by then.
  let made: APIResponse | undefined;
  await page.route(/\/tools\/move_record$/, async (route) => {
    if (made) return route.fulfill({ response: made });
    made = await route.fetch();
    await route.abort();
  });
  await moveIt.click();
  // Held no more, the page finds its Project gone and asks the Trash.
  await trash.sent({});
  await expect(moveIt).not.toHaveAttribute("aria-disabled");
  await moveIt.click();
  await expect(pages).toHaveCount(0);
  await expect(movedSaid).toBeAttached();
  const trashRead = page.waitForResponse(/\/tools\/list_trash$/);
  await trash.stop();
  await (await trashRead).finished();
  await drawn(page);
  await expect(movedSaid).toBeAttached();
});

test("a Project's move answered once a Task's page is opened from the Journal in the place of its own leaves that page open and its focus in it", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { journal, row, pageOf, elsewhere, offerMove } = await besideTheJournal(page, testInfo);
  await elsewhere("record_entry", STAYS);
  const { moveIt, movedSaid } = await offerMove(away);
  const { reads, pageReads, answers } = await moveUnanswered(page, moveIt);
  await showTab(page, testInfo, "Journal");
  await journal.getByRole("button", { name: opensPage(LOCK) }).click();
  const title = pageOf(LOCK).getByRole("textbox", { name: "Title" });
  await expect(title).toHaveValue(LOCK);
  await title.focus();
  await answers.stop();
  await expect(movedSaid).toBeAttached();
  await expect(title).toBeFocused();
  await pageReads.stop();
  await reads.stop();
  await expect(row(LIGHTS)).toHaveCount(0);
  await expect(title).toBeFocused();
  await settled(pageOf(LOCK));
});

test("a Project's move answered once another Task's page was opened from the Journal and closed, and the Project's opened again, closes that page, held till then, and hands on its focus", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { open, pages, pageOf, row, elsewhere, offerMove, leaveByAnother } = await besideTheJournal(
    page,
    testInfo,
  );
  await elsewhere("record_entry", STAYS);
  const { moveIt, movedSaid } = await offerMove(away);
  const { reads, pageReads, answers } = await moveUnanswered(page, moveIt);
  await leaveByAnother();
  await open(LIGHTS);
  const lights = pageOf(LIGHTS);
  await expect(
    lights.getByRole("button", { name: "Back to Attention", exact: true }),
  ).toBeDisabled();
  await lights.getByRole("textbox").first().press("Escape");
  await expect(lights).toBeVisible();

  await answers.stop();
  await expect(pages).toHaveCount(0);
  await expect(movedSaid).toBeAttached();
  await expect(row(LIGHTS)).toBeFocused();
  await pageReads.stop();
  await reads.stop();
  await expect(row(LIGHTS)).toHaveCount(0);
  await expect(movedSaid).toBeAttached();
});

test("a Project's move answered once another Task's page was opened from the Journal and closed, and the Journal pressed, gives nothing the focus", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { row, elsewhere, offerMove, leaveByAnother, pressTheJournal } = await besideTheJournal(
    page,
    testInfo,
  );
  await elsewhere("record_entry", STAYS);
  const { moveIt, movedSaid } = await offerMove(away);
  const { reads, pageReads, answers } = await moveUnanswered(page, moveIt);
  await leaveByAnother();
  // Back gives the row the focus, and waits for the read since, which takes the row away.
  await expect(row(LIGHTS)).toBeFocused();
  await reads.stop();
  await expect(row(LIGHTS)).toHaveCount(0);
  await expect(row(LOCK)).toBeFocused();
  await pressTheJournal();
  await answers.stop();
  await pageReads.stop();
  await expect(movedSaid).toBeAttached();
  await onNothing(page);
});

test("a Project's move answered once another Task's page was opened from the Journal and closed, and a Task finished from its row, leaves the focus on the line, which its Reopen had", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { attention, row, elsewhere, offerMove, leaveByAnother } = await besideTheJournal(
    page,
    testInfo,
  );
  await elsewhere("record_entry", STAYS);
  const { moveIt, movedSaid } = await offerMove(away);
  const { reads, pageReads, answers } = await moveUnanswered(page, moveIt);
  await leaveByAnother();
  await reads.stop();
  await expect(row(LIGHTS)).toHaveCount(0);
  await attention.getByRole("checkbox", { name: LOCK, exact: true }).press("Space");
  await expect(attention.getByRole("button", { name: "Reopen", exact: true })).toBeFocused();
  await answers.stop();
  await pageReads.stop();
  await expect(movedSaid).toBeFocused();
});

test("a change made from a page that keeps the focus hands it on as its page closes: a choice to its line, a Task turned into a Project to that Project's page, a Project's move to its row, then to the row in its place", async ({
  page,
}, testInfo) => {
  const away = await otherContext(page, testInfo);
  const { row, openFromProject, pageOf, pages, offerMove } = await besideTheJournal(page, testInfo);
  await openFromProject();
  const changing = pageOf(BULB);
  await changing.getByRole("button", { name: /^Project Lights/ }).press("Enter");
  await changing.getByRole("button", { name: "Take it out of its Project" }).press("Enter");
  await expect(changing.getByRole("button", { name: /^Project None/ })).toBeFocused();

  await changing.getByRole("button", { name: /^Turn into a Project/ }).press("Enter");
  await expect(changing.getByRole("list", { name: `Tasks in ${BULB}` })).toBeVisible();
  const back = changing.getByRole("button", { name: /^Back to / });
  await expect(back).toBeFocused();
  await back.click();
  await pageOf(LIGHTS).getByRole("button", { name: "Back to Attention", exact: true }).click();

  const { moveIt, movedSaid } = await offerMove(away);
  // Attention's read of the move is held, so its answer finds the Project's row still there.
  const reads = await holdAnswers(page, "view_attention");
  await moveIt.press("Enter");
  await expect(pages).toHaveCount(0);
  await expect(movedSaid).toBeVisible();
  await expect(row(LIGHTS)).toBeFocused();
  await reads.stop();
  await expect(row(LIGHTS)).toHaveCount(0);
  await expect(row(LAMP)).toBeFocused();
});

test("the browser's Back and the Attention tab, from a caret in the Journal's composer, close a page and give its row the focus", async ({
  page,
}, testInfo) => {
  const { open, pages, row, startWriting, composer } = await besideTheJournal(page, testInfo);
  await open(LAMP);
  await startWriting();
  await showTab(page, testInfo, "Attention");
  // On a phone the tab pressed to show Attention has the focus, and elsewhere the composer.
  await page.goBack();
  await expect(pages).toHaveCount(0);
  await expect(row(LAMP)).toBeFocused();

  await open(LAMP);
  await showTab(page, testInfo, "Journal");
  await composer.click();
  await showTab(page, testInfo, "Attention");
  await attentionTab(page).click();
  await expect(pages).toHaveCount(0);
  await expect(row(LAMP)).toBeFocused();
});
