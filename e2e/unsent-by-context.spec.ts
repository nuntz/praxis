import type { Page, TestInfo } from "@playwright/test";
import { drawnAfresh } from "./coming-back.ts";
import { refuse, unreached } from "./entry-page-kept.ts";
import {
  awayAndBack,
  callContextTool,
  contextWith,
  entryAction,
  expect,
  holdCall,
  openJournal,
  openSettings,
  retireFromRow,
  showTab,
  test,
} from "./fixtures.ts";

// What is typed in an Unsent Entry's editor and not saved is kept with it (sections 8.4 and 8.8):
// there wherever it is shown next, in the Journal and at Attention's top, and put to the person as
// it is accepted meanwhile.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

const GATE = "Oil the gate";
const WORDS = "Met the plumber";
const TYPED = "Met the plumber at nine";
const RECORD = /\/tools\/record_entry$/;

/** A Context of the journey's own with an Unsent Entry in it, never reaching Praxis meanwhile. */
async function unsentEntry(page: Page, testInfo: TestInfo) {
  const { id } = await contextWith(page, testInfo, [GATE]);
  const away = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  await page.route(RECORD, unreached);
  await composer.fill(WORDS);
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  const unsent = journal.getByTestId("unsent-entry");
  await expect(unsent).toHaveCount(1);
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const refused = attention.getByRole("region", { name: "Not accepted", exact: true });
  return {
    ...away,
    id,
    unsent,
    refused,
    editor: unsent.getByRole("textbox", { name: "The Entry's words" }),
    refusedEditor: refused.getByRole("textbox", { name: "The Entry's words" }),
    recorded: journal.getByTestId("entry").getByTestId("words").filter({ hasText: WORDS }),
    async edit() {
      await (await entryAction(unsent, "Edit", testInfo)).click();
    },
    async back() {
      await away.comeBack();
      await showTab(page, testInfo, "Journal");
    },
    /** Praxis reached again, each try ended as `ends` has it, or made. */
    async sent(ends?: typeof refuse) {
      await page.unroute(RECORD);
      if (ends) await page.route(RECORD, ends);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
    },
    zoneTo: (time_zone: string, at: typeof unsent) => drawnAfresh(page, id, time_zone, at),
  };
}

test("words typed in an Unsent Entry's editor are there, the editor open, after a switch of Context and a new time zone, and with nothing typed it is shut", async ({
  page,
}, testInfo) => {
  const { unsent, editor, edit, leave, back, zoneTo } = await unsentEntry(page, testInfo);
  // With nothing changed, it is shut on coming back.
  await edit();
  await expect(editor).toHaveValue(WORDS);
  await leave();
  await back();
  await expect(unsent).toHaveCount(1);
  await expect(editor).toHaveCount(0);

  await edit();
  await editor.fill(TYPED);
  await leave();
  await back();
  await expect(editor).toHaveValue(TYPED);
  await zoneTo("Asia/Tokyo", unsent);
  await expect(editor).toHaveValue(TYPED);

  // Cancelled, they go; saved, they are its words.
  await unsent.getByRole("button", { name: "Cancel" }).click();
  await edit();
  await expect(editor).toHaveValue(WORDS);
  await editor.fill(TYPED);
  await unsent.getByRole("button", { name: "Save" }).click();
  await expect(unsent.getByTestId("words")).toHaveText(TYPED);
  await expect(editor).toHaveCount(0);
  await leave();
  await back();
  await expect(editor).toHaveCount(0);
  await expect(unsent.getByTestId("words")).toHaveText(TYPED);
});

test("an Unsent Entry refused while its editor holds words not saved has them in the editor at Attention's top, there through a switch and a new time zone", async ({
  page,
}, testInfo) => {
  const screen = await unsentEntry(page, testInfo);
  const { editor, edit, refusedEditor, refused, leave, comeBack, sent, zoneTo } = screen;
  await edit();
  await editor.fill(TYPED);
  await sent(refuse);
  await showTab(page, testInfo, "Attention");
  await expect(refusedEditor).toHaveValue(TYPED);
  await refusedEditor.fill(`${TYPED} sharp`);
  await leave();
  await expect(refused).toHaveCount(0);
  await comeBack();
  await expect(refusedEditor).toHaveValue(`${TYPED} sharp`);
  await zoneTo("Asia/Tokyo", refused);
  await expect(refusedEditor).toHaveValue(`${TYPED} sharp`);

  await sent();
  await refused.getByRole("button", { name: "Send again" }).click();
  await expect(refused).toHaveCount(0);
  await showTab(page, testInfo, "Journal");
  await expect(screen.recorded).toHaveText(`${TYPED} sharp`);
});

for (const away of [false, true]) {
  test(`an Unsent Entry accepted while its editor holds words not saved puts them to the person at Attention's top${away ? ", accepted while another Context is shown" : ""}`, async ({
    page,
  }, testInfo) => {
    const screen = await unsentEntry(page, testInfo);
    const { id, unsent, editor, edit, refused, refusedEditor, leave, comeBack } = screen;
    await edit();
    await editor.fill(TYPED);
    if (away) await leave();
    const answer = page.waitForResponse(RECORD);
    await screen.sent();
    expect((await (await answer).json()).ok).toBe(true);
    if (away) await comeBack();
    await showTab(page, testInfo, "Attention");
    await expect(refused.getByText(/already reached Praxis before your edit/)).toBeVisible();
    await expect(refusedEditor).toHaveValue(TYPED);
    // The Journal has the Entry with the words sent.
    await showTab(page, testInfo, "Journal");
    await expect(unsent).toHaveCount(0);
    await expect(screen.recorded).toHaveText(WORDS);
    const { items } = await callContextTool(page, id, "list_entries", {});
    expect(items.map(({ words }: { words: string }) => words).toSorted()).toEqual([
      "Errands",
      WORDS,
    ]);
  });
}

test("words typed while an Unsent Entry is on its way are put to the person once it is accepted", async ({
  page,
}, testInfo) => {
  const { editor, edit, refusedEditor } = await unsentEntry(page, testInfo);
  await edit();
  await page.unroute(RECORD);
  const call = await holdCall(page, RECORD);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await call.asked();
  await editor.fill(TYPED);
  call.letGo();
  await showTab(page, testInfo, "Attention");
  await expect(refusedEditor).toHaveValue(TYPED);
});

test("an Unsent Entry whose Context is retired while its editor holds words not saved has them in the editor Attention shows in the next Context", async ({
  page,
}, testInfo) => {
  const screen = await unsentEntry(page, testInfo);
  await screen.edit();
  await screen.editor.fill(TYPED);
  await openSettings(page, "Contexts");
  await retireFromRow(page, screen.own);
  await screen.sent();
  await showTab(page, testInfo, "Attention");
  // The next Context is whichever is first, which other journeys' own may be refused in too.
  await expect(
    page
      .getByRole("region", { name: "Not accepted", exact: true })
      .getByRole("textbox", { name: "The Entry's words" }),
  ).toHaveValue(TYPED);
});
