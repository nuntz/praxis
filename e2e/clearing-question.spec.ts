import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  closeSettings,
  contextOfOwn,
  drawn,
  expect,
  holdCall,
  keepCopyHere,
  keptCopy,
  offlineCopySwitch,
  openJournal,
  openSettings,
  outlineCut,
  sentTo,
  test,
} from "./fixtures.ts";

// The question about Unsent writes, asked in Devices before what clears the Offline Copy here: the
// switch turned off, or this Device removed (section 8.8). It takes the focus as it is asked, and
// hands it on once it is cancelled or answered (section 8.4).

// A change refused or held by a route is one the service worker must not answer past it.
test.use({ serviceWorkers: "block" });

/** An Entry kept Unsent beside this browser's Offline Copy, and Devices open over it. */
async function unsentBesideCopy(page: Page, testInfo: TestInfo) {
  const context = await contextOfOwn(page, testInfo, "Asked");
  await page.goto("/");
  await keepCopyHere(page, [context.id]);
  await closeSettings(page);
  await page.route(/\/tools\/record_entry$/, (route) => route.abort());
  const { journal, composer } = await openJournal(page, testInfo);
  await composer.fill("Kept on this Device");
  await journal.getByRole("button", { name: "Record", exact: true }).click();
  const unsent = journal.getByTestId("unsent-entry");
  await expect(unsent).toHaveCount(1);
  const devices = await openSettings(page, "Devices");
  const sent = sentTo(page, "set_device_offline_copy", "remove_device");
  return { devices, unsent, sent };
}

const ASKED = "1 Unsent write is kept here too: keep it to be sent, or discard it with the copy?";

/** The question as the switch asks it, and as Remove does, each named by its whole words. */
const askedBySwitch = (devices: Locator) =>
  devices.getByRole("group", {
    name: `Switching off clears the Offline Copy from this browser. ${ASKED}`,
    exact: true,
  });
const askedByRemove = (within: Locator) =>
  within.getByRole("group", {
    name: `Removing this Device clears the Offline Copy from this browser. ${ASKED}`,
    exact: true,
  });

/** This Device's row in Every Device, and its Remove. */
function rowHere(devices: Locator) {
  const row = devices.getByTestId("device-row").filter({ hasText: "This Device" });
  return { row, remove: row.getByRole("button", { name: /^Remove / }) };
}

const answer = (question: Locator, name: "Keep Unsent writes" | "Discard them too" | "Cancel") =>
  question.getByRole("button", { name, exact: true });

/** The question has the focus, and a key pressed again on it answers nothing. */
async function heard(page: Page, question: Locator) {
  await expect(question).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await drawn(page);
  await expect(question).toBeFocused();
}

/** Refuse the next call of a tool, once it is let go. */
const refusing = (page: Page, tool: string) =>
  holdCall(page, new RegExp(`/tools/${tool}$`), (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
  );

test("the Offline Copy's switch turned off asks about the Unsent writes with the focus on the question, and Cancel, Escape and Keep Unsent writes put it back on the switch", async ({
  page,
}, testInfo) => {
  const { devices, unsent, sent } = await unsentBesideCopy(page, testInfo);
  const copy = offlineCopySwitch(devices);
  const question = askedBySwitch(devices);

  await copy.press("Space");
  await heard(page, question);
  expect(await outlineCut(question)).toBe(0);
  // Said to be unavailable meanwhile, it can be reached, and does not turn.
  await expect(copy).toBeDisabled();
  await copy.press("Space");
  await expect(copy).toBeFocused();
  await expect(copy).toBeChecked();
  await answer(question, "Cancel").press("Enter");
  await expect(question).toHaveCount(0);
  await expect(copy).toBeFocused();
  await expect(copy).toBeEnabled();
  await expect(copy).toBeChecked();

  // Escape in it, on any of its buttons too, cancels it, and Settings stays.
  await copy.press("Space");
  await expect(question).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(copy).toBeFocused();
  await copy.press("Space");
  await expect(question).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(answer(question, "Keep Unsent writes")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(copy).toBeFocused();
  await expect(copy).toBeChecked();
  expect(await keptCopy(page)).not.toBeNull();
  expect(sent).toEqual([]);

  await copy.press("Space");
  await answer(question, "Keep Unsent writes").press("Enter");
  await expect(question).toHaveCount(0);
  await expect(copy).toBeFocused();
  await expect(copy).not.toBeChecked();
  await expect(copy).toBeFocused();
  await expect.poll(() => keptCopy(page)).toBeNull();
  expect(sent).toEqual([expect.objectContaining({ on: false })]);
  await closeSettings(page);
  await expect(unsent).toHaveCount(1);
});

test("Discard them too, asked by the switch, leaves the focus on the switch, off, and the Unsent writes gone", async ({
  page,
}, testInfo) => {
  const { devices, unsent } = await unsentBesideCopy(page, testInfo);
  const copy = offlineCopySwitch(devices);

  await copy.press("Space");
  await answer(askedBySwitch(devices), "Discard them too").press("Enter");
  await expect(copy).not.toBeChecked();
  await expect(copy).toBeFocused();
  await expect.poll(() => keptCopy(page)).toBeNull();
  await closeSettings(page);
  await expect(unsent).toHaveCount(0);
});

test("this Device's Remove asks about the Unsent writes under its row, and Cancel and Escape put the focus back on Remove, an answer on the line saying it is removed", async ({
  page,
}, testInfo) => {
  const { devices, unsent, sent } = await unsentBesideCopy(page, testInfo);
  const { row, remove } = rowHere(devices);
  const question = askedByRemove(row);

  await remove.press("Enter");
  await heard(page, question);
  await expect(askedBySwitch(devices)).toHaveCount(0);
  await expect(offlineCopySwitch(devices)).toBeDisabled();
  await answer(question, "Cancel").press("Enter");
  await expect(question).toHaveCount(0);
  await expect(remove).toBeFocused();

  await remove.press("Enter");
  await expect(question).toBeFocused();
  // Pressed again, it asks the same, and the question has the focus again.
  await remove.press("Enter");
  await heard(page, question);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(remove).toBeFocused();
  await expect(offlineCopySwitch(devices)).toBeChecked();
  expect(await keptCopy(page)).not.toBeNull();
  expect(sent).toEqual([]);

  await remove.press("Enter");
  await answer(question, "Keep Unsent writes").press("Enter");
  const said = devices.getByRole("status").filter({ hasText: "is removed." });
  await expect(said).toBeFocused();
  await expect(row).toHaveCount(0);
  await expect(offlineCopySwitch(devices)).not.toBeChecked();
  await expect.poll(() => keptCopy(page)).toBeNull();
  await closeSettings(page);
  await expect(unsent).toHaveCount(1);
});

test("an answer about the Unsent writes whose change is refused says so under its group, the focus on what asked, the copy and the Unsent writes kept", async ({
  page,
}, testInfo) => {
  const { devices, unsent } = await unsentBesideCopy(page, testInfo);
  const copy = offlineCopySwitch(devices);
  const { row, remove } = rowHere(devices);
  const said = devices.getByRole("group", { name: "This Device", exact: true }).getByRole("alert");

  const off = await refusing(page, "set_device_offline_copy");
  await copy.press("Space");
  await answer(askedBySwitch(devices), "Discard them too").press("Enter");
  await off.asked();
  await drawn(page);
  await expect(copy).toBeFocused();
  off.letGo();
  await expect(said).toHaveText("Not now.");
  await expect(copy).toBeFocused();
  await expect(copy).toBeChecked();
  await expect(copy).toBeEnabled();

  const removal = await refusing(page, "remove_device");
  await remove.press("Enter");
  await answer(askedByRemove(row), "Discard them too").press("Enter");
  await removal.asked();
  await drawn(page);
  await expect(remove).toBeFocused();
  removal.letGo();
  await expect(remove).toBeEnabled();
  await expect(said).toHaveText("Not now.");
  await expect(remove).toBeFocused();

  expect(await keptCopy(page)).not.toBeNull();
  await closeSettings(page);
  await expect(unsent).toHaveCount(1);
});

test("the question this Device's Remove asks stands under its row's words, across them, its outline whole", async ({
  page,
}, testInfo) => {
  const { devices } = await unsentBesideCopy(page, testInfo);
  const { row, remove } = rowHere(devices);
  const question = askedByRemove(row);

  await remove.press("Enter");
  expect(await outlineCut(question)).toBe(0);
  const [asked, act, words] = await Promise.all([
    boxOf(question),
    boxOf(remove),
    boxOf(row.getByText("Last seen")),
  ]);
  expect(asked.y).toBeGreaterThanOrEqual(Math.max(act.y + act.height, words.y + words.height));
  expect(Math.abs(asked.x - words.x)).toBeLessThanOrEqual(1);
  // Its words start where the row's do.
  const said = await boxOf(question.getByText(/^Removing this Device/));
  expect(Math.abs(said.x - words.x)).toBeLessThanOrEqual(1);
});

test("the question asked by the switch, then by this Device's Remove, moves under its row with the focus, and Cancel puts it on Remove", async ({
  page,
}, testInfo) => {
  const { devices, sent } = await unsentBesideCopy(page, testInfo);
  const copy = offlineCopySwitch(devices);
  const { row, remove } = rowHere(devices);

  await copy.press("Space");
  await expect(askedBySwitch(devices)).toBeFocused();
  await remove.press("Enter");
  await heard(page, askedByRemove(row));
  await expect(askedBySwitch(devices)).toHaveCount(0);
  await answer(askedByRemove(row), "Cancel").press("Enter");
  await expect(askedByRemove(devices)).toHaveCount(0);
  await expect(remove).toBeFocused();
  await expect(copy).toBeChecked();
  await expect(copy).toBeEnabled();
  expect(sent).toEqual([]);
});
