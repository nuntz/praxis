import type { Locator, Page } from "@playwright/test";
import type { Accent, ContextListing } from "@praxis/domain";
import {
  callDeploymentTool,
  expect,
  lastShown,
  madeOnScreen,
  makeContext,
  openSettings,
  sharedContext,
  test,
} from "./fixtures.ts";

// The accent a new Context starts on, the first that no Context in use has (section 8.6), so that
// colour tells the person's Contexts apart.

// What is listed is the journey's own, by routes the service worker must not answer past: other
// journeys make and retire theirs meanwhile, and which accents are in use is told here.
test.use({ serviceWorkers: "block" });

/** Open Contexts with only these listed after the shared one, which is current and in Blue. */
async function listing(page: Page, others: ContextListing[]) {
  const shared = await sharedContext(page);
  await lastShown(page, shared.id);
  const items: ContextListing[] = [{ ...shared, accent: "blue" }, ...others];
  await page.route(/\/tools\/list_contexts$/, (route) =>
    route.fulfill({ json: { ok: true, value: { items } } }),
  );
  await page.goto("/");
  return openSettings(page, "Contexts");
}

/** A Context made up for the list alone. */
const madeUp = (accent: Accent, retired = false): ContextListing => ({
  id: `made-up-${accent}`,
  name: `Made up in ${accent}`,
  accent,
  retired,
});

/** Open New Context, and find its form and its fields. */
async function newContext(contexts: Locator) {
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  const form = contexts.getByRole("form", { name: "New Context" });
  return {
    form,
    name: form.getByRole("textbox", { name: "Name", exact: true }),
    accent: accentOf(form),
  };
}

const accentOf = (form: Locator) => form.getByRole("combobox", { name: "Accent", exact: true });

/** Make the Context, and say the accent the Deployment holds it in. */
async function madeIn(page: Page, form: Locator, name: string): Promise<Accent | undefined> {
  await form.getByRole("button", { name: "Make the Context" }).click();
  await expect(form).toHaveCount(0);
  await madeOnScreen(page, name);
  const answer = await page.request.post("/api/deployment/tools/list_contexts", { data: {} });
  const items: ContextListing[] = (await answer.json()).value.items;
  return items.find((context) => context.name === name)?.accent;
}

const tagged = (name: string) => `${name} ${crypto.randomUUID().slice(0, 8)}`;

test("New Context starts on the first accent no Context in use has, a retired one's not counted, and is made in it untouched", async ({
  page,
}) => {
  const contexts = await listing(page, [madeUp("teal"), madeUp("rust", true)]);
  const { form, name, accent } = await newContext(contexts);
  await expect(accent).toHaveValue("rust");

  const made = tagged("Untouched");
  await name.fill(made);
  expect(await madeIn(page, form, made)).toBe("rust");
});

test("with all six accents in use New Context starts on Blue, and one in use can be picked", async ({
  page,
}) => {
  const contexts = await listing(
    page,
    (["slate", "moss", "plum", "teal", "rust"] as const).map((accent) => madeUp(accent)),
  );
  const { form, name, accent } = await newContext(contexts);
  await expect(accent).toHaveValue("blue");

  const made = tagged("Shared accent");
  await name.fill(made);
  await accent.selectOption("plum");
  expect(await madeIn(page, form, made)).toBe("plum");
});

test("New Context's accent follows what the Contexts above it take while it is untouched, and stays once picked", async ({
  page,
}) => {
  const own = await makeContext(page, {
    name: tagged("Recoloured"),
    time_zone: "UTC",
    accent: "slate",
  });
  const old = await makeContext(page, { name: tagged("Old"), time_zone: "UTC", accent: "teal" });
  await callDeploymentTool(page, "retire_context", { id: old.id });
  const contexts = await listing(page, [own, { ...old, retired: true }]);
  const { form, name, accent } = await newContext(contexts);
  await expect(accent).toHaveValue("rust");

  /** Choose an act behind a Context's More. */
  const behindMore = async (of: string, act: string) => {
    await contexts.getByRole("button", { name: `More for ${of}`, exact: true }).click();
    await page.getByRole("menuitem", { name: act, exact: true }).click();
  };
  const recolour = async (to: string) => {
    await behindMore(own.name, "Accent");
    const swatches = contexts.getByRole("group", { name: `Accent of ${own.name}`, exact: true });
    await swatches.getByRole("button", { name: to, exact: true }).click();
    await expect(swatches).toHaveCount(0);
  };

  // The accent it stands on, given to another Context, is no longer one not in use.
  await recolour("Rust");
  await expect(accent).toHaveValue("teal");
  // So is a retired Context's, once it is brought back.
  await behindMore(old.name, "Bring back");
  await expect(accent).toHaveValue("plum");

  // Picked, it is the person's, though another Context takes it and Plum is still free.
  await accent.selectOption("moss");
  await recolour("Moss");
  await expect(accent).toHaveValue("moss");
  const made = tagged("Picked");
  await name.fill(made);
  expect(await madeIn(page, form, made)).toBe("moss");
});

test("the first Context starts on Blue", async ({ page }) => {
  await page.route(/\/tools\/list_contexts$/, (route) =>
    route.fulfill({ json: { ok: true, value: { items: [] } } }),
  );
  await page.goto("/");
  const form = page.getByRole("form", { name: "Make your first Context" });
  await expect(accentOf(form)).toHaveValue("blue");
});
