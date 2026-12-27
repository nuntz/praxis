import type { Page, TestInfo } from "@playwright/test";
import { answered, dotOn } from "./coming-back.ts";
import { ADD, SAVE, TITLE, TYPED } from "./entry-page-kept.ts";
import {
  callDeploymentTool,
  drawn,
  entryAction,
  expect,
  heard,
  holdCall,
  onPhone,
  openEntryPage,
  routeOnce,
  settled,
  showTab,
  targetsApart,
  test,
  timesSaid,
} from "./fixtures.ts";
import {
  BRUSH,
  backToFullPage,
  button,
  CHANGES,
  type Change,
  changeOut,
  DELETE,
  DUE,
  FINISH,
  fillFirstPage,
  HALL,
  journalDot,
  MARK,
  MOVE,
  openTaskPage,
  overJournal,
  press,
  REASON,
  REOPEN,
  refuse,
  refusedAway,
  refusedHere,
  refuseSaying,
  type Screen,
  saidNowhere,
  TAPE,
  UNLINK,
  UNREACHED,
  unreached,
  WORDS,
} from "./journal-kept.ts";

// A change sent from the Journal and refused, or left with no answer, once the person has switched
// Context, or its time zone is new, is named under the Journal on coming back, with its reason
// (section 8.4), read out once and marked on a phone's Journal tab.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

/**
 * Back in the Context, on a phone with Attention shown first: what was refused is read out once, as
 * the whole of `says`, and marked there until the Journal is shown.
 */
async function readOutOnBack(screen: Screen, says: string) {
  const { page, testInfo } = screen;
  const times = await timesSaid(page, new RegExp(says.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await screen.comeBack();
  await expect(heard(page, says)).toHaveCount(1);
  await journalDot(page, testInfo, true);
  // Attention's tab has none: it is not among Attention's.
  await dotOn(page, false);
  await expect(screen.attention.locator(".late-refusal")).toHaveCount(0);
  await showTab(page, testInfo, "Journal");
  await expect(screen.late).toHaveText([says]);
  await expect(screen.late.getByRole("button")).toHaveCount(0);
  await journalDot(page, testInfo, false);
  await showTab(page, testInfo, "Attention");
  await journalDot(page, testInfo, false);
  await showTab(page, testInfo, "Journal");
  await expect(screen.journal.getByRole("alert")).toHaveCount(0);
  expect(await times(), "read out").toBe(1);
}

for (const change of CHANGES) {
  for (const [how, ends, words, why] of [
    ["refused", refuse, change.refused, REASON],
    ["left with no answer", unreached, change.maybe, UNREACHED],
  ] as const) {
    // A finish with no answer is kept Unsent.
    if (how !== "refused" && change === FINISH) continue;
    test(`${change.named}, ${how} after a switch of Context, is said nowhere there, and on coming back is named under the Journal, once read out`, async ({
      page,
    }, testInfo) => {
      const screen = await overJournal(page, testInfo);
      const call = await changeOut(screen, change, ends);
      await screen.leave();
      await answered(page, change.tool, call);
      await saidNowhere(screen);
      await readOutOnBack(screen, `${words(screen)} ${why}`);
    });
  }
}

for (const change of [DELETE, UNLINK, REOPEN]) {
  test(`${change.named}, refused before a switch of Context and said by its reason alone, is said by name on coming back, once, and not read out`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedHere(screen, change);
    await expect(screen.problem).toHaveText(REASON);
    await expect(screen.late).toHaveCount(0);
    await seenBeforeTheSwitch(screen, change);
  });
}

test("an Entry's move, refused before a switch of Context and said by its form, is said by name on coming back, once, and not read out", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await refusedHere(screen, MOVE);
  const form = screen.row.getByRole("form", { name: "Move this Entry to another Context" });
  await expect(form.getByRole("alert")).toHaveText(REASON);
  await expect(screen.late).toHaveCount(0);
  await seenBeforeTheSwitch(screen, MOVE);
});

async function seenBeforeTheSwitch(screen: Screen, change: Change) {
  const { page, testInfo } = screen;
  await screen.leave();
  await saidNowhere(screen);
  const times = await timesSaid(page, new RegExp(REASON));
  await screen.comeBack();
  await journalDot(page, testInfo, false);
  await showTab(page, testInfo, "Journal");
  await expect(screen.late).toHaveText([`${change.refused(screen)} ${REASON}`]);
  await expect(screen.problem).toHaveCount(0);
  await expect(screen.journal.getByRole("alert")).toHaveCount(0);
  await drawn(page);
  expect(await times(), "read out").toBe(0);
}

test("a refusal said by its reason alone with the Journal not shown, on a phone, is read out and marked on coming back", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The Journal is always in view from 720px.");
  const screen = await overJournal(page, testInfo);
  const call = await changeOut(screen, UNLINK, refuse);
  await showTab(page, testInfo, "Attention");
  await answered(page, "remove_link", call);
  await expect(screen.problem).toHaveText(REASON);
  await journalDot(page, testInfo, false);
  await screen.leave();
  await readOutOnBack(screen, `${UNLINK.refused(screen)} ${REASON}`);
});

for (const change of [DELETE, UNLINK, MOVE, DUE]) {
  test(`${change.named}, refused after a new time zone, and one refused before it, are named under the Journal, seen as they come`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedHere(screen, MARK, "Nor that.");
    await expect(screen.problem).toHaveText("Nor that.");
    const call = await changeOut(screen, change, refuse);
    await screen.zoneTo("Asia/Tokyo");
    const marked = `${HALL} was not marked Standing. Nor that.`;
    await expect(screen.late).toHaveText([marked]);
    await expect(screen.problem).toHaveCount(0);
    await answered(page, change.tool, call);
    const says = `${change.refused(screen)} ${REASON}`;
    await expect(screen.late).toHaveText([marked, says]);
    // Come with the Journal in view, its own line announces it, and the screen's region does not.
    await expect(screen.journal.getByRole("alert")).toHaveText([says]);
    await expect(heard(page, says)).toHaveCount(0);
    // Announced as they came, neither is again as it is drawn on coming back.
    await screen.leave();
    const times = await timesSaid(page, new RegExp(`${REASON}|Nor that`));
    await screen.comeBack();
    await journalDot(page, testInfo, false);
    await showTab(page, testInfo, "Journal");
    await expect(screen.late).toHaveText([marked, says]);
    await expect(screen.journal.getByRole("alert")).toHaveCount(0);
    expect(await times(), "read out").toBe(0);
  });
}

test("an Entry's move refused once its form is closed is named under the Journal, with no switch", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  const call = await changeOut(screen, MOVE, refuse);
  await (await entryAction(screen.row, "Move", testInfo)).click();
  await expect(screen.row.getByRole("form")).toHaveCount(0);
  await answered(page, "move_record", call);
  const says = `${MOVE.refused(screen)} ${REASON}`;
  await expect(screen.journal.getByRole("alert")).toHaveText([says]);
  await expect(screen.problem).toHaveCount(0);
  // Drawn on the Entry's page, and under the line again, it is not announced again.
  const over = await pageOver(page, testInfo, screen);
  await expect(over.opened.locator(".late-refusal")).toHaveText([says]);
  await expect(screen.journal.getByRole("alert")).toHaveCount(0);
  await over.leavePage.click();
  await expect(over.opened).toHaveCount(0);
  await expect(screen.late).toHaveText([says]);
  await expect(screen.journal.getByRole("alert")).toHaveCount(0);
});

test("a refusal come while another Context was shown leaves its dot on a phone's Journal tab while the Journal is not shown", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The Journal is always in view from 720px.");
  const screen = await overJournal(page, testInfo);
  await refusedAway(screen, UNLINK);
  await screen.comeBack();
  await journalDot(page, testInfo, true);
});

test("a Put back refused as stale after a switch of Context is named under the line, and goes from it", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await UNLINK.make(screen);
  const putBack = button(screen.line, "Put back");
  await expect(putBack).toBeVisible();
  const call = await holdCall(page, /\/tools\/add_link$/);
  await press(putBack);
  await call.asked();
  await screen.elsewhere("edit_entry", {
    id: screen.entry.id,
    words: `Now ${WORDS}`,
    version: screen.entry.version,
  });
  await screen.leave();
  await answered(page, "add_link", call);
  await screen.back();
  await expect(screen.late).toContainText(`@Ana was not put back in ${HALL}.`);
  await expect(screen.row.getByTestId("words")).toHaveText(`Now ${WORDS}`);
  await expect(screen.line).toHaveText("Removed @Ana from the Entry.");
});

test("a refusal said by the Move form, closed by the person before a switch of Context, is not said on coming back", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await refusedHere(screen, MOVE);
  const form = screen.row.getByRole("form", { name: "Move this Entry to another Context" });
  await expect(form.getByRole("alert")).toHaveText(REASON);
  await button(form, "Keep it here").click();
  await screen.leave();
  await screen.back();
  await drawn(page);
  await expect(screen.late).toHaveCount(0);
});

/** Move the Entry, with its Tasks, to the other Context from elsewhere. */
async function movedElsewhere(screen: Screen) {
  const record = { kind: "entry", id: screen.entry.id };
  const { unit } = await screen.elsewhere("get_move_unit", record);
  const { items } = await callDeploymentTool(screen.page, "list_contexts", {});
  await callDeploymentTool(screen.page, "move_record", {
    from: screen.id,
    to: items.find((context: { name: string }) => context.name === screen.home).id,
    record,
    unit: (unit as { id: string }[]).map((moving) => moving.id),
  });
}

test("a move left with no answer, said by its form, is not said on coming back once its Entry has gone from the Journal", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await routeOnce(page, /\/tools\/move_record$/, unreached);
  await MOVE.make(screen);
  const form = screen.row.getByRole("form", { name: "Move this Entry to another Context" });
  await expect(form.getByRole("alert")).toHaveText(UNREACHED);
  // Made all the same, its answer lost.
  await movedElsewhere(screen);
  await expect(screen.row).toHaveCount(0);
  await screen.leave();
  await screen.comeBack();
  await journalDot(page, testInfo, false);
  await showTab(page, testInfo, "Journal");
  await expect(screen.journal.getByText("Errands", { exact: true })).toBeVisible();
  await expect(screen.late).toHaveCount(0);
});

test("a Task's finish sent from the Journal and refused late, its Task's page open where Attention is not shown, is named under the Journal", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  const call = await changeOut(screen, FINISH, refuse);
  await screen.leave();
  await screen.back();
  const opened = await openTaskPage(screen, BRUSH);
  // Behind the Journal on a phone, and behind the Agent in the side panel.
  await showTab(page, testInfo, onPhone(testInfo) ? "Journal" : "Agent");
  await expect(opened).toBeHidden();
  await answered(page, "finish_task", call);
  await expect(screen.late).toHaveText([`${FINISH.refused(screen)} ${REASON}`]);
  await showTab(page, testInfo, "Attention");
  await expect(opened).toBeVisible();
  await expect(opened.getByRole("alert")).toHaveCount(0);
});

for (const change of [FINISH, DUE]) {
  test(`${change.named} sent from the Journal and refused late, its Task's page shown by then, is said on that page and nowhere else`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    const call = await changeOut(screen, change, refuse);
    await screen.leave();
    await screen.back();
    const opened = await openTaskPage(screen, BRUSH);
    await answered(page, change.tool, call);
    await expect(opened.getByRole("alert")).toHaveText(REASON);
    await expect(screen.attention.locator(".late-refusal")).toHaveCount(0);
    await journalDot(page, testInfo, false);
    await showTab(page, testInfo, "Journal");
    await expect(screen.late).toHaveCount(0);
    await expect(screen.problem).toHaveCount(0);
  });
}

test("two refused late stand together, a newer one of the same change to the same record takes the older's place, and the next change ends them once it is made", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  // Sent before either is said.
  const before = await changeOut(screen, DUE);
  await refusedAway(screen, UNLINK, MARK);
  await screen.back();
  const unlinked = UNLINK.refused(screen);
  const marked = MARK.refused(screen);
  await expect(screen.late).toHaveText([`${unlinked} ${REASON}`, `${marked} ${REASON}`]);
  await answered(page, "set_task_dates", before);
  await expect(screen.row.getByText(/^Due 5 Mar 2098/)).toBeVisible();
  await expect(screen.late).toHaveText([`${unlinked} ${REASON}`, `${marked} ${REASON}`]);

  const newer = await changeOut(screen, UNLINK, refuseSaying("Nor now."));
  await screen.leave();
  await answered(page, "remove_link", newer);
  await screen.back();
  await expect(screen.late).toHaveText([`${unlinked} Nor now.`, `${marked} ${REASON}`]);

  const next = await changeOut(screen, REOPEN);
  await expect(screen.late).toHaveCount(2);
  await answered(page, "reopen_task", next);
  await expect(screen.late).toHaveCount(0);
});

for (const kept of [false, true]) {
  test(`an Entry ${kept ? "kept Unsent" : "recorded"} ends what was refused late, and one refused ends none`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedAway(screen, UNLINK);
    await screen.back();
    await expect(screen.late).toHaveCount(1);
    await routeOnce(page, /\/tools\/record_entry$/, refuse);
    await screen.composer.fill("Ring the plumber");
    await button(screen.journal, "Record").click();
    await expect(screen.problem).toHaveText(REASON);
    await expect(screen.late).toHaveCount(1);
    if (kept) await page.route(/\/tools\/record_entry$/, unreached);
    await button(screen.journal, "Record").click();
    await expect(screen.late).toHaveCount(0);
  });
}

for (const [change, refused, maybe] of [
  [DELETE, `${HALL} was not restored.`, `${HALL} may not have been restored.`],
  [UNLINK, `@Ana was not put back in ${HALL}.`, `@Ana may not have been put back in ${HALL}.`],
] as const) {
  for (const [how, ends, says] of [
    ["refused", refuse, `${refused} ${REASON}`],
    ["left with no answer", unreached, `${maybe} ${UNREACHED}`],
  ] as const) {
    const { label, tool } = change.back as NonNullable<Change["back"]>;
    test(`the line's ${label}, ${how} after a switch of Context, is named under the line, whose words keep their button`, async ({
      page,
    }, testInfo) => {
      const screen = await overJournal(page, testInfo);
      await change.make(screen);
      const made = change.says?.(screen) as string;
      await expect(screen.line).toHaveText(made);
      const call = await holdCall(page, new RegExp(`/tools/${tool}$`), ends);
      await press(button(screen.line, label));
      await call.asked();
      await screen.leave();
      await answered(page, tool, call);
      await saidNowhere(screen);
      await readOutOnBack(screen, says);
      await expect(screen.line).toHaveText(made);
      // The button's target, grown round its line, ends above the name's link (the 44px Rule).
      const name = screen.late.getByRole("link", { name: HALL });
      await targetsApart(button(screen.line, label), name, `${label} over the name's link`);
      await button(screen.line, label).click();
      await expect(screen.line).toHaveText("");
      await expect(screen.late).toHaveCount(0);
      await expect(screen.pills).toHaveText(["@Ana"]);
    });
  }
}

test.describe("the record's name in a late refusal", () => {
  test("brings an Entry older than the first page read into view, with its actions, the refusal said still", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedAway(screen, DELETE);
    await fillFirstPage(screen);
    await backToFullPage(screen);
    await screen.late.getByRole("link", { name: HALL }).click();
    await expect(screen.row).toBeFocused();
    await expect(screen.row).toBeInViewport();
    await expect(await entryAction(screen.row, "Delete", testInfo)).toBeVisible();
    await expect(screen.late).toHaveText([`${DELETE.refused(screen)} ${REASON}`]);
  });

  test("opens a Task's page in Attention", async ({ page }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedAway(screen, FINISH);
    await screen.back();
    await screen.late.getByRole("link", { name: `“${BRUSH}”` }).click();
    await expect(screen.attention.getByRole("dialog", { name: BRUSH, exact: true })).toBeVisible();
    await expect(screen.late).toHaveCount(1);
  });

  test("leads to an Entry in the Trash there", async ({ page }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedAway(screen, UNLINK);
    await screen.elsewhere("delete_entry", { id: screen.entry.id });
    await screen.back();
    await screen.late.getByRole("link", { name: HALL }).click();
    const trash = page.getByRole("region", { name: "Trash", exact: true });
    await expect(trash.getByText(WORDS)).toBeVisible();
  });

  test("says of one moved to another Context that it is no longer in this one", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await refusedAway(screen, UNLINK);
    await movedElsewhere(screen);
    await screen.back();
    await screen.late.getByRole("link", { name: HALL }).click();
    await expect(screen.late).toHaveText([
      `@Ana was not removed from ${HALL}, no longer in this Context. ${REASON}`,
    ]);
    await expect(heard(page, `${HALL} is no longer in this Context.`)).toHaveCount(1);
  });
});

/** The Entry's page opened over the Journal. */
async function pageOver(page: Page, testInfo: TestInfo, screen: Screen) {
  const { back, ...over } = await openEntryPage(page, screen.row, testInfo);
  return { ...screen, ...over, leavePage: back, row: over.opened };
}

for (const change of [FINISH, REOPEN, DUE]) {
  test(`${change.named} sent from an Entry's page and refused after a switch of Context is named on the page where one is kept, and under the Journal once that closes`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    const over = await pageOver(page, testInfo, screen);
    await over.field.fill(TYPED);
    const call = await changeOut(over, change, refuse);
    await screen.leave();
    await answered(page, change.tool, call);
    await saidNowhere(screen);
    await screen.back();
    await settled(over.opened);
    const says = `${change.refused(screen)} ${REASON}`;
    await expect(over.opened.locator(".late-refusal")).toHaveText([says]);
    await expect(screen.late).toHaveCount(1);
    await over.leavePage.click();
    await over.discard.click();
    await expect(over.opened).toHaveCount(0);
    await expect(screen.late).toHaveText([says]);
  });

  test(`${change.named} sent from an Entry's page with nothing else at stake, refused after a switch of Context, is named under the Journal`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    const over = await pageOver(page, testInfo, screen);
    const call = await changeOut(over, change, refuse);
    await screen.leave();
    await answered(page, change.tool, call);
    await saidNowhere(screen);
    await screen.back();
    await expect(over.opened).toHaveCount(0);
    await expect(screen.late).toHaveText([`${change.refused(screen)} ${REASON}`]);
  });
}

for (const sent of [SAVE, ADD]) {
  test(`a Task's change refused on an Entry's page by its reason alone is named on coming back, and ${sent.named} made from the page ends it`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    const over = await pageOver(page, testInfo, screen);
    await over.field.fill(TYPED);
    await refusedHere(over, REOPEN);
    await expect(over.opened.getByRole("alert")).toHaveText(REASON);
    await screen.leave();
    await screen.back();
    await expect(over.opened.locator(".late-refusal")).toHaveText([
      `“${TAPE}” was not reopened. ${REASON}`,
    ]);
    if (sent === SAVE) {
      await over.save.click();
      await expect(over.opened).toHaveCount(0);
      await expect(screen.row.getByTestId("words")).toHaveText(TYPED);
    } else {
      await over.opened.getByRole("textbox", { name: "New Task for this Entry" }).fill(TITLE);
      await button(over.opened, "Add").click();
      await expect(over.opened.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
    }
    await expect(screen.late).toHaveCount(0);
  });
}
