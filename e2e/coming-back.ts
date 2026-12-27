import type { Locator, Page } from "@playwright/test";
import {
  attentionTab,
  behindMore,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextRow,
  drawn,
  expect,
  heard,
  openSettings,
  retireFromRow,
  routeOnce,
} from "./fixtures.ts";

// What the journeys of Attention's line share, with `awayAndBack()` of `e2e/fixtures.ts`: a change
// answered once the person has switched Context, or its time zone is new, and what is said of it
// there and on coming back (section 8.3).

/** Let a held call of this tool go, until the screen has shown how it ended, answered or not. */
export async function answered(page: Page, tool: string, call: { letGo: () => void }) {
  const calls = new RegExp(`/tools/${tool}$`);
  const ended = Promise.race([
    page.waitForEvent("requestfinished", (request) => calls.test(request.url())),
    page.waitForEvent("requestfailed", (request) => calls.test(request.url())),
  ]);
  call.letGo();
  await ended;
  await drawn(page);
}

/** The Attention tab carries its dot, said in words after its name, or carries none. */
export async function dotOn(page: Page, dot: boolean) {
  await expect(attentionTab(page)).toHaveAccessibleName(
    dot ? "Attention, change refused" : "Attention",
  );
  await expect(attentionTab(page).locator(".unread-mark")).toHaveCount(dot ? 1 : 0);
}

/** Nothing of `of` is said in the Context switched to, marked or read out. */
export async function saidNowhere(page: Page, of: string) {
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.locator(".attention-said")).toHaveText("");
  await expect(attention.getByText(of)).toHaveCount(0);
  await dotOn(page, false);
  await expect(heard(page, new RegExp(of))).toHaveCount(0);
}

/**
 * Give the Context shown, this one, a new time zone, until this part of a column is drawn afresh:
 * the one before is marked, so what is looked at after is the new one.
 */
export async function drawnAfresh(page: Page, id: string, time_zone: string, part: Locator) {
  await part.evaluate((before) => before.setAttribute("data-before", ""));
  await callContextTool(page, id, "set_time_zone", { time_zone });
  await expect(page.locator("[data-before]")).toHaveCount(0);
}

/** The same for Attention, until its column shows this row. */
export async function newTimeZone(page: Page, id: string, time_zone: string, row: Locator) {
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await drawnAfresh(page, id, time_zone, attention.locator(".attention-said"));
  await expect(row).toBeVisible();
}

/**
 * Delete a Context, `own` its name, from Settings, with another shown, and have it listed again,
 * Settings left on it: what the screen kept of it can then be looked for.
 */
export async function deletedAndListedAgain(page: Page, { id, own }: { id: string; own: string }) {
  // Retired and deleted from Settings, then listed again as one just made. The delete's and the
  // making's answers are stood in for, so the Context is there to look at what is kept of it.
  await openSettings(page, "Contexts");
  await retireFromRow(page, own);
  const { record: listed } = await callDeploymentTool(page, "bring_back_context", {
    id: id,
  });
  const contexts = await openSettings(page, "Contexts");
  const stoodIn = (tool: string) =>
    routeOnce(page, new RegExp(`/tools/${tool}$`), (route) =>
      route.fulfill({ json: { ok: true, value: { record: listed, effects: [] } } }),
    );
  await stoodIn("delete_context");
  await behindMore(contextRow(page, own), own, "Delete…");
  const deleting = contexts.getByRole("form", { name: `Delete ${own}`, exact: true });
  await deleting.getByRole("textbox").fill(own);
  await deleting.getByRole("button", { name: `Delete ${own} for good`, exact: true }).click();
  await expect(contexts.getByText(`${own} is deleted for good.`)).toBeVisible();
  await stoodIn("create_context");
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  const making = contexts.getByRole("form", { name: "New Context" });
  await making.getByRole("textbox", { name: "Name", exact: true }).fill(own);
  await making.getByRole("button", { name: "Make the Context", exact: true }).click();
  await expect(making).toHaveCount(0);
  await closeSettings(page);
}
