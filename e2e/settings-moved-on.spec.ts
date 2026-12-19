import type { Locator, Page } from "@playwright/test";
import type { Effect, MessagesPage } from "@praxis/domain";
import {
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextOfOwn,
  drawn,
  expect,
  holdCall,
  makeContext,
  openSettings,
  sentTo,
  showTab,
  test,
} from "./fixtures.ts";

// An answer hands the focus on only if it was lost with what it takes away (section 8.4): the
// person may have marked something else meanwhile, where Escape on its Keep it keeps (ADR 0027,
// ADR 0028) and elsewhere leaves Settings, which sends what is marked.

// Its routes hold calls, and a request from a page the service worker controls goes past a route
// once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

/** Choose an act behind a row's More, as the person does. */
async function behindMore(row: Locator, name: string, act: string) {
  await row.getByRole("button", { name: `More for ${name}`, exact: true }).click();
  await row
    .page()
    .getByRole("menu", { name: `More for ${name}`, exact: true })
    .getByRole("menuitem", { name: act, exact: true })
    .click();
}

/** Rename a record in its row, up to sending the new name. */
async function sendName(row: Locator, name: string, renamed: string) {
  await behindMore(row, name, "Rename");
  await row.getByRole("textbox", { name: `Name of ${name}`, exact: true }).fill(renamed);
  await row.page().keyboard.press("Enter");
}

const trashItem = (trash: Locator, words: string) =>
  trash.getByTestId("trash-item").filter({ hasText: words });
const button = (row: Locator, name: string) => row.getByRole("button", { name, exact: true });

/** Record an Entry and delete it, so it is in the Context's Trash: its delete. */
async function trashed(page: Page, id: string, words: string) {
  const { record } = await callContextTool(page, id, "record_entry", { words });
  return callContextTool(page, id, "delete_entry", { id: record.id });
}

test("an item marked while another's restore is out keeps the focus on its Keep it, where Escape keeps it, and nothing is removed for good", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Restored late");
  const minded = await trashed(page, id, "Minded");
  await trashed(page, id, "Wanted");
  const sent = sentTo(page, "remove_for_good", "empty_trash");
  await page.goto("/");
  const trash = await openSettings(page, "Trash");

  const out = await holdCall(page, /\/tools\/restore$/);
  await button(trashItem(trash, "Wanted"), "Restore").click();
  await out.asked();
  await button(trashItem(trash, "Minded"), "Remove for good").click();
  const keep = button(trashItem(trash, "Minded"), "Keep it");
  await expect(keep).toBeFocused();
  out.letGo();
  await expect(trash.getByRole("status")).toHaveText("“Wanted” is back in the Journal.");
  await drawn(page);
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trash).toBeVisible();
  await expect(button(trashItem(trash, "Minded"), "Remove for good")).toBeFocused();

  await closeSettings(page);
  expect(sent).toEqual([]);
  const { items } = await callContextTool(page, id, "list_trash", {});
  expect(items.map((item: { record: { id: string } }) => item.record.id)).toEqual([
    minded.record.record.id,
  ]);
});

test("an item marked while the one the Trash was opened at is still read for keeps the focus on its Keep it", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Read for");
  const deleted = await trashed(page, id, "Looked for");
  for (let batch = 0; batch < 5; batch++) {
    await Promise.all(
      Array.from({ length: 10 }, (_, n) => trashed(page, id, `Later ${batch * 10 + n}.`)),
    );
  }
  // The Agent's answer says it deleted the oldest, which its fold leads to.
  await page.route(/\/tools\/list_messages$/, async (route) => {
    const response = await route.fetch();
    const { value } = (await response.json()) as { value: MessagesPage };
    const call = { tool: "delete_entry", result: "ok", effects: deleted.effects as Effect[] };
    const run = { id: "run", calls: [call], ended: "answered", cost: 0.01 };
    const items = [
      { id: "answer", from: "agent", words: "Done.", run, answers: "asked", clock: null },
      {
        id: "asked",
        from: "person",
        words: "Tidy up.",
        at: new Date().toISOString(),
        spoken: false,
        notice: null,
      },
    ];
    await route.fulfill({ response, json: { ok: true, value: { ...value, items } } });
  });
  // The earlier items, read by the link to find whether the Trash still holds it, and then by the
  // Trash, until the one looked for is shown.
  let letGo!: () => void;
  const goes = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let earlier = 0;
  await page.route(/\/tools\/list_trash$/, async (route) => {
    if (route.request().postDataJSON().cursor !== undefined) earlier += 1;
    if (earlier === 2) await goes;
    await route.continue();
  });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const answer = page.getByRole("list", { name: "Messages" }).getByTestId("message").last();
  await answer.getByText("1 tool used", { exact: true }).click();
  await answer.getByRole("link", { name: "Looked for", exact: true }).click();

  const trash = page.getByRole("region", { name: "Trash", exact: true });
  await expect(trash.getByTestId("trash-item")).toHaveCount(50);
  await button(trashItem(trash, "Later 49."), "Remove for good").click();
  const keep = button(trashItem(trash, "Later 49."), "Keep it");
  await expect(keep).toBeFocused();
  letGo();
  await expect(trashItem(trash, "Looked for")).toBeVisible();
  await drawn(page);
  await expect(keep).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(trashItem(trash, "Later 49."), "Remove for good")).toBeFocused();
});

test("a Connection marked while another is renamed, or a new one made, keeps the focus on its Keep it, where Escape keeps it, and nothing is ended", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, { name: `Late ${tag}`, time_zone: "UTC", accent: "teal" });
  const [minded, named, renamed, made] = ["Minded", "Named", "Renamed", "Made"].map(
    (name) => `${name} ${tag}`,
  ) as [string, string, string, string];
  for (const name of [minded, named]) {
    await callDeploymentTool(page, "create_connection", {
      name,
      context_id: id,
      reading_only: false,
    });
  }
  const sent = sentTo(page, "end_connection");
  await page.goto("/");
  const connections = await openSettings(page, "Connections");
  const row = (name: string) =>
    connections
      .getByTestId("connection-row")
      .filter({ has: page.getByText(name, { exact: true }) });
  const keep = button(row(minded), "Keep it");

  const renaming = await holdCall(page, /\/tools\/rename_connection$/);
  // By its form while its title is a field, and its name no text of the row.
  const naming = connections.getByTestId("connection-row").filter({
    has: page.getByRole("button", { name: `More for ${named}`, exact: true }),
  });
  await sendName(naming, named, renamed);
  await renaming.asked();
  await behindMore(row(minded), minded, "End");
  await expect(keep).toBeFocused();
  renaming.letGo();
  await expect(row(renamed)).toBeVisible();
  await drawn(page);
  await expect(keep, "once the other is renamed").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(row(minded), `More for ${minded}`)).toBeFocused();

  await button(connections, "New Connection…").click();
  const form = connections.getByRole("form", { name: "New Connection" });
  await form.getByLabel("Name", { exact: true }).fill(made);
  const making = await holdCall(page, /\/tools\/create_connection$/);
  await page.keyboard.press("Enter");
  await making.asked();
  await behindMore(row(minded), minded, "End");
  await expect(keep).toBeFocused();
  making.letGo();
  await expect(row(made)).toBeVisible();
  await drawn(page);
  await expect(keep, "once a new one is made").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(connections).toBeVisible();

  await closeSettings(page);
  expect(sent).toEqual([]);
});

test("a Context marked to retire while another is renamed, or given another accent, keeps the focus on its Keep it, and is not retired", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [minded, named, renamed] = [`Minded ${tag}`, `Named ${tag}`, `Renamed ${tag}`];
  for (const name of [minded, named]) {
    await makeContext(page, { name, time_zone: "UTC", accent: "teal" });
  }
  const sent = sentTo(page, "retire_context");
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = (name: string) =>
    contexts.getByTestId("context-row").filter({
      has: page.getByRole("button", { name: `More for ${name}`, exact: true }),
    });
  const mindedRow = contexts
    .getByTestId("context-row")
    .filter({ has: page.getByText(minded, { exact: true }) });
  const keep = button(mindedRow, "Keep it");

  const renaming = await holdCall(page, /\/tools\/rename_context$/);
  await sendName(row(named), named, renamed);
  await renaming.asked();
  await behindMore(mindedRow, minded, "Retire");
  await expect(keep).toBeFocused();
  renaming.letGo();
  await expect(row(renamed)).toBeVisible();
  await drawn(page);
  await expect(keep, "once the other is renamed").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(mindedRow, `More for ${minded}`)).toBeFocused();

  const colouring = await holdCall(page, /\/tools\/set_context_accent$/);
  await behindMore(row(renamed), renamed, "Accent");
  const accents = contexts.getByRole("group", { name: `Accent of ${renamed}`, exact: true });
  await button(accents, "Moss").click();
  await colouring.asked();
  await behindMore(mindedRow, minded, "Retire");
  await expect(keep).toBeFocused();
  colouring.letGo();
  await expect(accents).toHaveCount(0);
  await drawn(page);
  await expect(keep, "once the other has its accent").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(contexts).toBeVisible();

  await closeSettings(page);
  expect(sent).toEqual([]);
});

test("a Device removed says so where its row stood and leaves the focus where the person has moved on to", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Removed late");
  await page.goto("/");
  const devices = await openSettings(page, "Devices");
  const copy = devices.getByRole("switch", { name: "Offline Copy on this Device", exact: true });
  await copy.press("Space");
  const row = devices.getByTestId("device-row").filter({ hasText: "This Device" });
  await expect(row).toBeVisible();
  const out = await holdCall(page, /\/tools\/remove_device$/);
  await row.getByRole("button", { name: /^Remove / }).click();
  await out.asked();
  await copy.focus();
  out.letGo();
  await expect(devices.getByRole("status").filter({ hasText: "is removed." })).toBeVisible();
  await drawn(page);
  await expect(copy).toBeFocused();
});
