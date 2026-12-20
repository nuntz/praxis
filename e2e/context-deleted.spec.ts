import type { Locator, Page } from "@playwright/test";
import type { ContextListing } from "@praxis/domain";
import {
  behindMore,
  callDeploymentTool,
  expect,
  lastShown,
  makeContext,
  openSettings,
  outlineCut,
  sharedContext,
  test,
} from "./fixtures.ts";

// Deleting a Context for good (sections 8.6 and 10.4): its form opens with the focus on its first
// words, in view, and the deletion is said where the Context's row stood.

// The list is the journey's own, by a route the service worker must not answer past.
test.use({ serviceWorkers: "block" });

/** A Context's row, found by its name as its title shows it. */
const rowOf = (contexts: Locator, name: string) =>
  contexts
    .getByTestId("context-row")
    .filter({ has: contexts.page().getByText(name, { exact: true }) });

const rowsOf = (contexts: Locator) =>
  contexts.getByRole("list", { name: "Contexts", exact: true }).getByRole("listitem");

/** Contexts of this journey's own, named for each of these words, and retired if asked. */
async function ownContexts(page: Page, words: string[], retired = true) {
  const tag = crypto.randomUUID().slice(0, 8);
  const made = [];
  for (const word of words) {
    const own = await makeContext(page, {
      name: `${word} ${tag}`,
      time_zone: "UTC",
      accent: "teal",
    });
    if (retired) await callDeploymentTool(page, "retire_context", { id: own.id });
    made.push(own);
  }
  return made;
}

/**
 * Open Contexts with only these listed after the shared one, which is current, and before and after
 * them as many made up for the list alone: other journeys make theirs meanwhile, and the place of a
 * row is told here.
 */
async function listing(page: Page, own: { id: string }[], madeUp = 0) {
  const shared = await sharedContext(page);
  await lastShown(page, shared.id);
  await page.route(/\/tools\/list_contexts$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const items = json.value.items as ContextListing[];
    const among = (from: number) =>
      Array.from({ length: madeUp }, (_, at) => ({
        ...shared,
        id: `made-up-${from + at}`,
        name: `Made up ${from + at}`,
      }));
    json.value.items = [
      ...items.filter(({ id }) => id === shared.id),
      ...among(1),
      ...items.filter(({ id }) => own.some((each) => each.id === id)),
      ...among(madeUp + 1),
    ];
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  return openSettings(page, "Contexts");
}

/** A Context's Delete form, its field and the button that deletes. */
function deleting(contexts: Locator, name: string) {
  const form = contexts.getByRole("form", { name: `Delete ${name}`, exact: true });
  return {
    form,
    words: form.getByText(`Deleting ${name} removes everything in it for good`),
    typed: form.getByRole("textbox", { name: `Type ${name} to delete it`, exact: true }),
    remove: form.getByRole("button", { name: `Delete ${name} for good`, exact: true }),
  };
}

/** Delete a retired Context from its row, and find the line said of it where it was. */
async function deleted(contexts: Locator, name: string) {
  await behindMore(rowOf(contexts, name), name, "Delete…", "keyboard");
  const { form, typed, remove } = deleting(contexts, name);
  await typed.fill(name);
  await remove.press("Enter");
  await expect(form).toHaveCount(0);
  const line = contexts.getByText(`${name} is deleted for good.`, { exact: true });
  await expect(line).toBeFocused();
  return line;
}

test("Delete… puts the focus on its form's first words, its top in view from a row at the foot of the screen, and Tab goes on to the Export and the name", async ({
  page,
}) => {
  const [old] = await ownContexts(page, ["Old house"]);
  if (!old) throw new Error("The journey makes its Context");
  const contexts = await listing(page, [old], 14);
  const row = rowOf(contexts, old.name);
  const { form, words, typed } = deleting(contexts, old.name);

  const opened = async () => {
    await row.evaluate((shown) => shown.scrollIntoView({ block: "end" }));
    const foot = await row.evaluate(
      (shown) => window.innerHeight - shown.getBoundingClientRect().bottom,
    );
    expect(foot).toBeLessThan(40);
    await behindMore(row, old.name, "Delete…", "keyboard");
    await expect(words).toBeFocused();
    await expect(words).toBeInViewport({ ratio: 1 });
    expect(await outlineCut(words)).toBe(0);
  };
  await opened();
  await expect(form).toBeInViewport({ ratio: 1 });

  // On a screen too short for the whole form, its top is what is shown.
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  const size = page.viewportSize();
  if (!size) throw new Error("The screen has a size");
  await page.setViewportSize({ width: size.width, height: 330 });
  await opened();
  await expect(form).not.toBeInViewport({ ratio: 1 });

  await page.keyboard.press("Tab");
  await expect(form.getByRole("button", { name: "Make an Export", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(typed).toBeFocused();
});

test("a Context deleted is said where its row stood, the last row's too, with the focus on it, and one refused keeps its form and the name typed", async ({
  page,
}) => {
  const [middle, last] = await ownContexts(page, ["Old house", "Old boat"]);
  if (!middle || !last) throw new Error("The journey makes its Contexts");
  const contexts = await listing(page, [middle, last]);
  const rows = rowsOf(contexts);
  await expect(rows).toHaveCount(3);

  await page.route(
    /\/tools\/delete_context$/,
    (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
    { times: 1 },
  );
  await behindMore(rowOf(contexts, middle.name), middle.name, "Delete…", "keyboard");
  const { form, typed, remove } = deleting(contexts, middle.name);
  await typed.fill(middle.name);
  await remove.press("Enter");
  await expect(form.getByRole("alert")).toHaveText("Not now.");
  await expect(typed).toHaveValue(middle.name);
  await expect(remove).toBeFocused();
  await expect(contexts.getByText("is deleted for good.")).toHaveCount(0);

  await remove.press("Enter");
  const line = contexts.getByRole("status").filter({ hasText: "is deleted for good." });
  await expect(line).toHaveText(`${middle.name} is deleted for good.`);
  await expect(line).toBeFocused();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toHaveText(`${middle.name} is deleted for good.`);

  // Sent from the field this time.
  await behindMore(rowOf(contexts, last.name), last.name, "Delete…", "keyboard");
  const boat = deleting(contexts, last.name);
  await boat.typed.fill(last.name);
  await boat.typed.press("Enter");
  await expect(line).toHaveText(`${last.name} is deleted for good.`);
  await expect(line).toBeFocused();
  expect(await outlineCut(line)).toBe(0);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toHaveText(`${last.name} is deleted for good.`);

  const { items } = await callDeploymentTool(page, "list_contexts", {});
  const ids = items.map((context: { id: string }) => context.id);
  expect(ids).not.toContain(middle.id);
  expect(ids).not.toContain(last.id);
});

test("the line saying a Context is deleted goes at the person's next act in Contexts", async ({
  page,
}) => {
  const gone = await ownContexts(page, ["House", "Boat", "Barn", "Shed"]);
  const [house, boat, barn, shed] = gone;
  const [kept] = await ownContexts(page, ["Kept"], false);
  if (!house || !boat || !barn || !shed || !kept) throw new Error("The journey makes its Contexts");
  const contexts = await listing(page, [...gone, kept]);
  const row = rowOf(contexts, kept.name);
  const rows = rowsOf(contexts);

  let line = await deleted(contexts, house.name);
  await behindMore(row, kept.name, "Retire", "keyboard");
  await expect(line).toHaveCount(0);
  await expect(rows).toHaveCount(5);

  // Taking the mark off is an act too.
  line = await deleted(contexts, boat.name);
  await row.getByRole("button", { name: "Keep it", exact: true }).press("Enter");
  await expect(line).toHaveCount(0);

  line = await deleted(contexts, barn.name);
  await behindMore(row, kept.name, "Rename", "keyboard");
  await expect(contexts.getByRole("textbox", { name: `Name of ${kept.name}` })).toBeFocused();
  await expect(line).toHaveCount(0);
  await page.keyboard.press("Escape");

  line = await deleted(contexts, shed.name);
  await contexts.getByRole("button", { name: "New Context…", exact: true }).press("Enter");
  await expect(
    contexts
      .getByRole("form", { name: "New Context" })
      .getByRole("textbox", { name: "Name", exact: true }),
  ).toBeFocused();
  await expect(line).toHaveCount(0);
  await expect(rows).toHaveCount(2);
});

test("the line saying a Context is deleted goes at Accent and at Delete… on another row, and at Bring back", async ({
  page,
}) => {
  const gone = await ownContexts(page, ["House", "Boat", "Barn"]);
  const [house, boat, barn] = gone;
  const [other] = await ownContexts(page, ["Other"]);
  if (!house || !boat || !barn || !other) throw new Error("The journey makes its Contexts");
  const contexts = await listing(page, [...gone, other]);
  const row = rowOf(contexts, other.name);

  let line = await deleted(contexts, house.name);
  await behindMore(row, other.name, "Accent", "keyboard");
  await expect(row.getByRole("button", { name: "Teal", exact: true })).toBeFocused();
  await expect(line).toHaveCount(0);
  await page.keyboard.press("Escape");

  line = await deleted(contexts, boat.name);
  await behindMore(row, other.name, "Delete…", "keyboard");
  await expect(deleting(contexts, other.name).words).toBeFocused();
  await expect(line).toHaveCount(0);
  await page.keyboard.press("Escape");

  line = await deleted(contexts, barn.name);
  await behindMore(row, other.name, "Bring back", "keyboard");
  await expect(row.getByText("Teal", { exact: true })).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect(rowsOf(contexts)).toHaveCount(2);
});
