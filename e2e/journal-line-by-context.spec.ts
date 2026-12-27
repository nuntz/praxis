import type { Page, TestInfo } from "@playwright/test";
import { answered, deletedAndListedAgain } from "./coming-back.ts";
import {
  closeSettings,
  drawn,
  expect,
  holdNext,
  keepCopyHere,
  openJournal,
  showTab,
  test,
  timesSaid,
} from "./fixtures.ts";
import {
  backToFullPage,
  button,
  type Change,
  changeOut,
  DELETE,
  fillFirstPage,
  HALL,
  MARK,
  overJournal,
  press,
  REASON,
  refuse,
  refusedAway,
  refusedHere,
  SAID,
  type Screen,
  saidNowhere,
  UNLINK,
  unreached,
  WORDS,
} from "./journal-kept.ts";

// What the line under the Journal says is its Context's: there on coming back after a switch of
// Context, its Restore or Put back with it, and the answer to a change made before the switch is
// said on it, whichever Context is shown as it comes (section 8.4).

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const holdsFocus = (screen: Screen) =>
  screen.line.evaluate((element) => element.contains(document.activeElement));

/** The line's way back, pressed, reaches its own Context, and its words go once it is made. */
async function wayBackWorks(screen: Screen, { back }: Change) {
  if (!back) return expect(screen.line.getByRole("button")).toHaveCount(0);
  const sent = screen.page.waitForRequest(new RegExp(`/tools/${back.tool}$`));
  await press(button(screen.line, back.label));
  expect((await sent).url()).toContain(`/contexts/${screen.id}/`);
  await expect(screen.line).toHaveText("");
  await expect(screen.row).toBeVisible();
  await expect(screen.pills).toHaveText(["@Ana"]);
}

/** Make a change and wait for what the line says of it. */
async function changeMade(screen: Screen, change: Change) {
  await change.make(screen);
  await expect(screen.line).toHaveText(change.says?.(screen) as string);
}

for (const change of SAID) {
  test(`${change.named}, answered after a switch of Context, is said nowhere there, and quietly on coming back, its way back working`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    const call = await changeOut(screen, change);
    await screen.leave();
    const marked = await page.evaluateHandle(() => document.activeElement);
    await answered(page, change.tool, call);
    await saidNowhere(screen);
    expect(
      await marked.evaluate((element) => element === document.activeElement),
      "the focus where it was",
    ).toBe(true);

    const times = await timesSaid(page, /Paint the hall|@Ana/);
    await screen.back();
    await expect(screen.line).toHaveText(change.says?.(screen) as string);
    expect(await holdsFocus(screen), "the focus on the line").toBe(false);
    expect(await times(), "read out").toBe(0);
    await expect(screen.late).toHaveCount(0);
    await wayBackWorks(screen, change);
  });

  test(`${change.named}, said before a switch of Context, is there on coming back, its way back working`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await changeMade(screen, change);
    await screen.leave();
    await saidNowhere(screen);
    await screen.back();
    await expect(screen.line).toHaveText(change.says?.(screen) as string);
    expect(await holdsFocus(screen), "the focus on the line").toBe(false);
    await wayBackWorks(screen, change);
  });

  test(`${change.named}, answered once the person has switched away and come back, is said, and moves no focus`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    const call = await changeOut(screen, change);
    await screen.leave();
    await screen.back();
    await answered(page, change.tool, call);
    await expect(screen.line).toHaveText(change.says?.(screen) as string);
    expect(await holdsFocus(screen), "the focus on the line").toBe(false);
  });
}

test.describe("an Entry kept Unsent", () => {
  /** Record the composer's words, never reaching Praxis, each try sent again too. */
  async function keptUnsent(screen: Screen) {
    await screen.page.route(/\/tools\/record_entry$/, unreached);
    await button(screen.journal, "Record").click();
  }
  /** Write an Entry with a new Person picked in it. */
  async function linking({ journal, composer }: Screen) {
    await composer.pressSequentially("Ring @Bo");
    await journal.getByRole("option", { name: "New Person “Bo”" }).click();
  }
  const LEFT_OFF =
    "Kept Unsent with its words and Inline Tasks only: its links and the Entry it followed up need the network, so add them once it is sent.";

  test("with its links left off says so on coming back", async ({ page }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await linking(screen);
    await keptUnsent(screen);
    await expect(screen.line).toHaveText(LEFT_OFF);
    await screen.leave();
    await saidNowhere(screen);
    await screen.back();
    await expect(screen.line).toHaveText(LEFT_OFF);
  });

  test("with an Offline Copy, without what the Device does not hold, says so on coming back", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await keepCopyHere(page, [screen.id]);
    await closeSettings(page);
    await showTab(page, testInfo, "Journal");
    await linking(screen);
    await keptUnsent(screen);
    const says =
      "Kept Unsent without what this Device does not hold: a new Person or Project, or a link or Follow-up to a record not in its Offline Copy, needs the network, so add it once it is sent.";
    await expect(screen.line).toHaveText(says);
    await screen.leave();
    await screen.back();
    await expect(screen.line).toHaveText(says);
  });

  test("aimed at a Project says on coming back that its Tasks are not put in it", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await screen.elsewhere("create_project", { name: "Porch" });
    await showTab(page, testInfo, "Attention");
    await screen.attention.getByRole("button", { name: /^Open “Porch”/ }).click();
    await screen.attention.getByRole("button", { name: /^Write its next Task/ }).click();
    await expect(screen.composer).toBeFocused();
    await screen.composer.fill("[] Change the porch bulb");
    await keptUnsent(screen);
    const says =
      "Kept Unsent, so the Tasks it makes once sent are not put in Porch: put them there from their pages.";
    await expect(screen.line).toHaveText(says);
    await screen.leave();
    await screen.back();
    await expect(screen.line).toHaveText(says);
  });

  test("with something left off, sent from under the draft's message, says what it left off in the place of the words kept", async ({
    page,
  }, testInfo) => {
    const screen = await draftBrought(page, testInfo, DELETE);
    await screen.composer.press("End");
    await screen.composer.pressSequentially("and @Bo");
    await screen.journal.getByRole("option", { name: "New Person “Bo”" }).click();
    await keptUnsent(screen);
    await expect(screen.line).toHaveText(LEFT_OFF);
  });
});

test("of two changes answered while another Context is shown, the line says the last to come", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await screen.record({ words: "Ring the plumber" });
  const other = screen.journal.getByTestId("entry").filter({ hasText: "Ring the plumber" });
  await expect(other).toBeVisible();
  const unlink = await changeOut(screen, UNLINK);
  const call = await changeOut({ ...screen, row: other }, DELETE);
  await screen.leave();
  await answered(page, "delete_entry", call);
  await answered(page, "remove_link", unlink);
  await screen.back();
  await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");
});

for (const drawnAgain of ["switch of Context", "new time zone"]) {
  test(`of two Entries deleted before a ${drawnAgain}, the line says the last to be answered, read afresh or not`, async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await screen.record({ words: "Ring the plumber" });
    const other = screen.journal.getByTestId("entry").filter({ hasText: "Ring the plumber" });
    await expect(other).toBeVisible();
    const first = await changeOut(screen, DELETE);
    const last = await changeOut({ ...screen, row: other }, DELETE);
    if (drawnAgain === "new time zone") await screen.zoneTo("Asia/Tokyo");
    else await screen.leave();
    // Each is read before it is said, the first's read answered only once the last is in.
    const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
    await answered(page, "delete_entry", first);
    await read.asked();
    await answered(page, "delete_entry", last);
    await read.release();
    if (drawnAgain === "switch of Context") await screen.back();
    await expect(screen.line).toHaveText("“Ring the plumber” is in the Trash. Restore");
    await drawn(page);
    await expect(screen.line).toHaveText("“Ring the plumber” is in the Trash. Restore");
  });
}

test("an Entry deleted after a switch of Context and back is still said to be in the Trash as a read of it from before the switch lands", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
  await screen.elsewhere("mark_standing", { id: screen.entry.id });
  await read.served();
  await screen.leave();
  await screen.back();
  await changeMade(screen, DELETE);
  await read.release();
  await drawn(page);
  await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
  await wayBackWorks(screen, DELETE);
});

test("the line is drawn on coming back with no words to announce, and is a status once the Journal is read", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await changeMade(screen, UNLINK);
  await screen.leave();
  const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/list_entries$`));
  await screen.comeBack();
  await read.asked();
  await expect(screen.line).toHaveText(/^Removed @Ana from the Entry\./);
  await expect(screen.line).not.toHaveAttribute("role");
  await read.release();
  await showTab(page, testInfo, "Journal");
  await expect(screen.line).toHaveAttribute("role", "status");
  await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");
});

test("a change made in another Context, and one refused there, leave this one's line and its late refusals as they were", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await changeMade(screen, UNLINK);
  const call = await changeOut(screen, MARK, refuse);
  await screen.leave();
  await answered(page, "mark_standing", call);
  await showTab(page, testInfo, "Journal");
  const rugs = screen.journal.getByTestId("entry").filter({ hasText: "Rugs" });
  const there = { ...screen, row: rugs };
  await refusedHere(there, MARK);
  await expect(screen.problem).toHaveText(REASON);
  await DELETE.make(there);
  await expect(screen.line).toHaveText("“Rugs” is in the Trash. Restore");

  await screen.comeBack();
  await showTab(page, testInfo, "Journal");
  await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");
  await expect(screen.late).toHaveText([`${HALL} was not marked Standing. ${REASON}`]);
});

test("a new time zone, which draws the column afresh, leaves the line said, its way back working, and says the answer to a change made before it", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await changeMade(screen, UNLINK);
  await screen.zoneTo("Asia/Tokyo");
  await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");
  await wayBackWorks(screen, UNLINK);
  const call = await changeOut(screen, DELETE);
  await screen.zoneTo("America/Lima");
  await answered(page, "delete_entry", call);
  await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
  await wayBackWorks(screen, DELETE);
});

test("a Context deleted takes what the Journal's line says with it, and its late refusals", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await changeMade(screen, UNLINK);
  await refusedAway(screen, MARK);
  await deletedAndListedAgain(page, screen);
  await showTab(page, testInfo, "Journal");
  await expect(screen.row).toBeVisible();
  await expect(screen.line).toHaveText("");
  await expect(screen.late).toHaveCount(0);
});

const RESTORE: Change = {
  named: "the line's Restore",
  tool: "restore",
  make: ({ line }) => press(button(line, "Restore")),
  refused: () => `${HALL} was not restored.`,
  maybe: () => `${HALL} may not have been restored.`,
};

test.describe("an Entry the line says is in the Trash", () => {
  for (const older of [false, true]) {
    test(`restored elsewhere meanwhile is said to be there no more on coming back${older ? ", older than the first page read too" : ""}`, async ({
      page,
    }, testInfo) => {
      const screen = await overJournal(page, testInfo);
      await changeMade(screen, DELETE);
      await screen.leave();
      await screen.elsewhere("restore", { id: screen.entry.id });
      if (older) {
        await fillFirstPage(screen);
        await backToFullPage(screen);
      } else await screen.back();
      await expect(screen.line).toHaveText("");
    });
  }

  test("and is still, or cannot be read, is said to be on coming back", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await changeMade(screen, DELETE);
    await screen.leave();
    const read = page.waitForResponse(/\/tools\/get_entry$/);
    await screen.back();
    await (await read).finished();
    await drawn(page);
    await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);

    await screen.leave();
    await fillFirstPage(screen);
    await screen.elsewhere("restore", { id: screen.entry.id });
    await page.route(/\/tools\/get_entry$/, unreached);
    const failed = page.waitForEvent("requestfailed", (request) =>
      request.url().endsWith("/tools/get_entry"),
    );
    await backToFullPage(screen);
    await failed;
    await drawn(page);
    await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
  });

  for (const switched of [false, true]) {
    test(`restored elsewhere already as its Restore is pressed${switched ? ", and answered after a switch of Context" : ""}, is shown, and nothing is said`, async ({
      page,
    }, testInfo) => {
      const screen = await overJournal(page, testInfo);
      await changeMade(screen, DELETE);
      const errands = screen.journal.getByTestId("entry").filter({ hasText: "Errands" });
      await refusedAway({ ...screen, row: errands }, MARK);
      await screen.back();
      await expect(screen.late).toHaveCount(1);
      const call = await changeOut(screen, RESTORE);
      if (switched) await screen.leave();
      await screen.elsewhere("restore", { id: screen.entry.id });
      const answer = page.waitForResponse(/\/tools\/restore$/);
      const read = answer.then(() => page.waitForResponse(/\/tools\/get_entry$/));
      await answered(page, "restore", call);
      expect((await (await answer).json()).ok).toBe(false);
      // Refused, it is read before anything is said of it, which would be by now.
      await read;
      await drawn(page);
      if (switched) await screen.back();
      await expect(screen.row).toBeVisible();
      await expect(screen.line).toHaveText("");
      await expect(screen.problem).toHaveCount(0);
      // Nothing was made, so what was refused before is said still, and nothing beside it.
      await expect(screen.late).toHaveText([`“Errands” was not marked Standing. ${REASON}`]);
    });
  }

  for (const switched of [false, true]) {
    test(`its Restore refused${switched ? ", said late since a switch of Context" : ""}, and pressed again once it is back, is said to be refused no more, then or on coming back`, async ({
      page,
    }, testInfo) => {
      const screen = await overJournal(page, testInfo);
      await changeMade(screen, DELETE);
      await refusedHere(screen, RESTORE);
      await expect(screen.problem).toHaveText(REASON);
      if (switched) {
        await screen.leave();
        await screen.back();
        await expect(screen.late).toHaveText([`${HALL} was not restored. ${REASON}`]);
      }
      const call = await changeOut(screen, RESTORE);
      await screen.elsewhere("restore", { id: screen.entry.id });
      await answered(page, "restore", call);
      await expect(screen.row).toBeVisible();
      await expect(screen.line).toHaveText("");
      await expect(screen.problem).toHaveCount(0);
      await expect(screen.late).toHaveCount(0);
      await screen.leave();
      await screen.back();
      await drawn(page);
      await expect(screen.late).toHaveCount(0);
    });
  }

  test("removed for good, its Restore is refused as any change is", async ({ page }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await changeMade(screen, DELETE);
    const call = await changeOut(screen, RESTORE);
    await screen.elsewhere("remove_for_good", { id: screen.entry.id });
    await screen.leave();
    await answered(page, "restore", call);
    await screen.back();
    await expect(screen.late).toContainText(`${HALL} was not restored.`);
    await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
  });
});

test.describe("the line's Put back", () => {
  test("is not offered on coming back where the words have changed, and what was removed is said still", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await changeMade(screen, UNLINK);
    await screen.leave();
    await screen.elsewhere("edit_entry", {
      id: screen.entry.id,
      words: `Now ${WORDS}`,
      version: screen.entry.version,
    });
    await screen.back();
    await expect(screen.row.getByTestId("words")).toHaveText(`Now ${WORDS}`);
    await expect(screen.line).toHaveText("Removed @Ana from the Entry.");
  });

  test("is not offered on coming back where the Entry is older than what is read, until it is brought into view", async ({
    page,
  }, testInfo) => {
    const screen = await overJournal(page, testInfo);
    await changeMade(screen, UNLINK);
    await screen.leave();
    await fillFirstPage(screen);
    await backToFullPage(screen);
    await expect(screen.line).toHaveText("Removed @Ana from the Entry.");
    await button(screen.journal, "Show earlier Entries").click();
    await expect(screen.row).toHaveCount(1);
    await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");
  });
});

/** What the line says while a draft brought from another Context is in the composer. */
const DRAFT_LEFT_OFF =
  "The draft came from another Context, and its links were left off: each was to a record there, so pick them again here.";
const DRAFT = "Ring @Bo ";

/** Write a draft with a new Person picked in it, in the Context now shown. */
async function draftLinking({ page, testInfo, journal, composer }: Screen, words = "Ring @Bo") {
  await openJournal(page, testInfo);
  await composer.press("End");
  await composer.pressSequentially(words);
  await journal.getByRole("option", { name: "New Person “Bo”" }).click();
}

/**
 * A change made in the Context, then a draft with a link written in the other one and brought here:
 * the line says its links were left off.
 */
async function draftBrought(page: Page, testInfo: TestInfo, change: Change) {
  const screen = await overJournal(page, testInfo);
  await changeMade(screen, change);
  await screen.leave();
  await draftLinking(screen);
  await screen.comeBack();
  await showTab(page, testInfo, "Journal");
  await expect(screen.composer).toHaveValue(DRAFT);
  await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
  return screen;
}

for (const gone of ["sent", "emptied"] as const) {
  test(`a draft whose links were left off says so in front of what the line says, which is said again once the draft is ${gone}, its Restore working`, async ({
    page,
  }, testInfo) => {
    const screen = await draftBrought(page, testInfo, DELETE);
    // Drawn afresh in a new time zone, it is the same draft, with its message still.
    await screen.zoneTo("Asia/Tokyo");
    await expect(screen.composer).toHaveValue(DRAFT);
    await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
    if (gone === "sent") await button(screen.journal, "Record").click();
    else await screen.composer.fill("");
    await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
    await wayBackWorks(screen, DELETE);
  });
}

test("a draft's links left off are said once, on the switch that left them off, and again for links picked since", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await draftLinking(screen);
  await screen.leave();
  await showTab(page, testInfo, "Journal");
  await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
  // The same draft, back where it was written and there again.
  await screen.back();
  await expect(screen.composer).toHaveValue(DRAFT);
  await expect(screen.line).toHaveText("");
  await screen.leave();
  await showTab(page, testInfo, "Journal");
  await expect(screen.composer).toHaveValue(DRAFT);
  await expect(screen.line).toHaveText("");
  await draftLinking(screen, "and @Bo");
  await screen.back();
  await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
});

test("a draft emptied after its links were left off says nothing of them at a later switch, with new words", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  await draftLinking(screen);
  await screen.leave();
  await showTab(page, testInfo, "Journal");
  await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
  await screen.composer.fill("");
  await expect(screen.line).toHaveText("");
  await screen.composer.fill("Beat them well");
  await screen.back();
  await expect(screen.composer).toHaveValue("Beat them well");
  await expect(screen.line).toHaveText("");
});

test("the answer to a change sent before the switch is said behind the draft's message, and a Delete made since at once, with the focus on Restore", async ({
  page,
}, testInfo) => {
  const screen = await overJournal(page, testInfo);
  const call = await changeOut(screen, UNLINK);
  await screen.leave();
  await draftLinking(screen);
  await screen.back();
  await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
  await answered(page, "remove_link", call);
  await expect(screen.pills).toHaveCount(0);
  await expect(screen.line).toHaveText(DRAFT_LEFT_OFF);
  await screen.composer.fill("");
  await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");

  await draftLinking(screen);
  await screen.leave();
  await screen.back();
  await expect(screen.line).toHaveText("Removed @Ana from the Entry. Put back");
  await DELETE.make(screen);
  await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
  await expect(button(screen.line, "Restore")).toBeFocused();
});

test("an Entry deleted while the draft's message shows is said in its place, with the focus on Restore", async ({
  page,
}, testInfo) => {
  const screen = await draftBrought(page, testInfo, UNLINK);
  await DELETE.make(screen);
  await expect(screen.line).toHaveText(`${HALL} is in the Trash. Restore`);
  await expect(button(screen.line, "Restore")).toBeFocused();
});
