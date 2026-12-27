import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { drawnAfresh } from "./coming-back.ts";
import {
  awayAndBack,
  callContextTool,
  contextWith,
  drawn,
  expect,
  holdCall,
  openEntryPage,
  openJournal,
  settled,
  showTab,
} from "./fixtures.ts";

// What the journeys of an Entry's page kept by its Context share (section 8.4): the page open over
// the Journal, another Context to switch to, and its Save and its new Task sent, each ended as the
// journey has it.

export const GATE = "Oil the gate";
export const WORDS = "Paint the hall";
export const TYPED = "Paint the hall and the stairs";
export const TITLE = "Buy the brush";
export const STALE =
  "This Entry was changed elsewhere, so Save would be refused. Your words are kept here: go back and discard them to see the Entry as it is now.";
export const UNREACHED = "Praxis could not be reached: this needs the network.";

export const REASON = "Not now, for this journey.";
export const refuse = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: REASON } } });
/** Never reaching Praxis. */
export const unreached = (route: Route) => route.abort("internetdisconnected");
/** Made by Praxis, its answer lost on the way back. */
export async function madeUnheard(route: Route) {
  await route.fetch();
  await route.abort("internetdisconnected");
}

/**
 * A Context of the journey's own, the screen opened on it with an Entry's page open over the
 * Journal, and another Context to switch to.
 */
export async function pageOpen(page: Page, testInfo: TestInfo) {
  const { id } = await contextWith(page, testInfo, [GATE]);
  const { record } = await callContextTool(page, id, "record_entry", { words: WORDS });
  const away = await awayAndBack(page, testInfo, id, GATE);
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const row = journal.locator(`[id="entry-${record.id}"]`);
  const over = await openEntryPage(page, row, testInfo);
  /** Back in the Context, the Journal shown. */
  async function back() {
    await away.comeBack();
    await showTab(page, testInfo, "Journal");
    // A page kept fades in as it is drawn.
    await settled(journal);
  }
  return {
    ...away,
    ...over,
    id,
    entry: record as { id: string; version: number },
    journal,
    row,
    title: over.opened.getByRole("textbox", { name: "New Task for this Entry" }),
    add: over.opened.getByRole("button", { name: "Add", exact: true }),
    back,
    /** Back, and its Entry read since, which what the page says waits for: so nothing said is said. */
    async backAndRead() {
      const read = page.waitForResponse(new RegExp(`/contexts/${id}/tools/get_entry$`));
      await back();
      await (await read).finished();
      await drawn(page);
    },
    leavePage: over.back,
    /**
     * What the page says was not made: an alert as it comes, and none where the screen's region reads
     * it out, or it was seen before a switch (section 8.11).
     */
    alerts: over.opened.locator(".problem:not(.late-refusal)"),
    elsewhere: (tool: string, input: object) =>
      callContextTool(page, id, tool, { id: record.id, ...input }),
    kept: async () => (await callContextTool(page, id, "get_entry", { id: record.id })).words,
  };
}

export type Screen = Awaited<ReturnType<typeof pageOpen>>;

/** What is sent from the page: its Save, or its new Task. */
export type Sent = {
  named: string;
  tool: "edit_entry" | "add_task";
  type: (screen: Screen) => Promise<void>;
  send: (screen: Screen) => Locator;
  /** What it says of itself not made, and what it says with no answer. */
  refused: string;
  maybe: string;
  /** Its words, or its title, still on the page. */
  still: (screen: Screen) => Promise<void>;
  made: (screen: Screen, page: Page) => Promise<void>;
};

export const SAVE: Sent = {
  named: "a Save",
  tool: "edit_entry",
  type: ({ field }) => field.fill(TYPED),
  send: ({ save }) => save,
  refused: `The changes to “${WORDS}” were not saved.`,
  maybe: `The changes to “${WORDS}” may not have been saved.`,
  still: ({ field }) => expect(field).toHaveValue(TYPED),
  made: ({ row }) => expect(row.getByTestId("words")).toHaveText(TYPED),
};
export const ADD: Sent = {
  named: "a new Task",
  tool: "add_task",
  type: ({ title }) => title.fill(TITLE),
  send: ({ add }) => add,
  refused: `“${TITLE}” was not added to “${WORDS}”.`,
  maybe: `“${TITLE}” may not have been added to “${WORDS}”.`,
  still: ({ title }) => expect(title).toHaveValue(TITLE),
  made: ({ row }) => expect(row.getByRole("checkbox", { name: TITLE })).toHaveCount(1),
};

/** Send it, its call held until it is let go, to end as `ends` has it. */
export async function sentOut(
  page: Page,
  screen: Screen,
  sent: Sent,
  ends?: (route: Route) => Promise<void>,
) {
  await sent.type(screen);
  const call = await holdCall(page, new RegExp(`/tools/${sent.tool}$`), ends);
  await sent.send(screen).click();
  await call.asked();
  return call;
}

/** Give the Context another time zone, from elsewhere, until the Journal is drawn afresh in it. */
export async function newZone(page: Page, screen: Screen, time_zone = "Asia/Tokyo") {
  await drawnAfresh(page, screen.id, time_zone, screen.opened);
  await settled(screen.opened);
}
