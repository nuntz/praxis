import type { Locator, Page, Route } from "@playwright/test";
import {
  behindMore,
  callDeploymentTool,
  closeSettings,
  drawn,
  expect,
  holdCall,
  makeContext,
  openSettings,
  sentTo,
  test,
} from "./fixtures.ts";

// Escape with the focus in a form opened in a section of Settings closes the form, as its Cancel or
// Keep it does, and Settings stays (section 8.6). Elsewhere in Settings Escape leaves, which sends
// what is marked (ADR 0028).

// A change held by a route is one the service worker must not answer past it.
test.use({ serviceWorkers: "block" });

/** A record's row in Contexts or Connections, by its name as its title shows it. */
const rowOf = (section: Locator, of: "context" | "connection", name: string) =>
  section.getByTestId(`${of}-row`).filter({ has: section.page().getByText(name, { exact: true }) });

const moreOf = (row: Locator, name: string) =>
  row.getByRole("button", { name: `More for ${name}`, exact: true });

/** A Context of this journey's own, not the one shown. */
function contextNamed(page: Page, name: string) {
  return makeContext(page, { name, time_zone: "UTC", accent: "teal" });
}

test("Escape in New Context closes it and stays in Contexts, what was typed gone and a mark kept, and puts the time zone's list away first", async ({
  page,
}) => {
  const marked = `Marked ${crypto.randomUUID().slice(0, 8)}`;
  await contextNamed(page, marked);
  const sent = sentTo(page, "retire_context", "create_context");
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = rowOf(contexts, "context", marked);
  const keep = row.getByRole("button", { name: "Keep it", exact: true });
  const opens = contexts.getByRole("button", { name: "New Context…", exact: true });
  const form = contexts.getByRole("form", { name: "New Context" });
  const name = form.getByRole("textbox", { name: "Name", exact: true });

  await behindMore(row, marked, "Retire");
  await opens.click();
  await name.fill("Never made");
  await page.keyboard.press("Escape");
  await expect(opens).toBeFocused();
  await expect(form).toHaveCount(0);
  await expect(contexts).toBeVisible();
  await expect(keep).toBeVisible();
  expect(sent).toEqual([]);
  await keep.click();

  // Opened again, it holds nothing of what was typed.
  await opens.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("");
  await name.fill("Never made either");

  // The list of time zones takes Escape first, and the key held down does no more than that.
  const zone = form.getByRole("combobox", { name: "Time zone", exact: true });
  const zones = form.getByRole("listbox", { name: "Time zones", exact: true });
  await zone.fill("tokyo");
  await expect(zones).toBeVisible();
  for (let press = 0; press < 3; press++) await page.keyboard.down("Escape");
  await drawn(page);
  await page.keyboard.up("Escape");
  await expect(zones).toHaveCount(0);
  await expect(zone).toBeFocused();
  await expect(name).toHaveValue("Never made either");
  await page.keyboard.press("Escape");
  await expect(opens).toBeFocused();
  await expect(form).toHaveCount(0);

  // With the form closed, Escape leaves as it did.
  await closeSettings(page);
  expect(sent).toEqual([]);
});

test("Escape in New Connection closes it and stays in Connections, what was typed gone and a mark kept", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const own = await contextNamed(page, `Holds ${tag}`);
  const marked = `Agent ${tag}`;
  await callDeploymentTool(page, "create_connection", {
    name: marked,
    context_id: own.id,
    reading_only: false,
  });
  const sent = sentTo(page, "end_connection", "create_connection");
  await page.goto("/");
  const connections = await openSettings(page, "Connections");
  const row = rowOf(connections, "connection", marked);
  const keep = row.getByRole("button", { name: "Keep it", exact: true });
  const opens = connections.getByRole("button", { name: "New Connection…", exact: true });
  const form = connections.getByRole("form", { name: "New Connection" });
  const name = form.getByRole("textbox", { name: "Name", exact: true });

  await behindMore(row, marked, "End");
  await opens.click();
  await name.fill("Never made");
  await page.keyboard.press("Escape");
  await expect(opens).toBeFocused();
  await expect(form).toHaveCount(0);
  await expect(connections).toBeVisible();
  await expect(keep).toBeVisible();
  expect(sent).toEqual([]);
  await keep.click();

  // From any of its controls, not its name alone.
  await opens.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("");
  await form.getByRole("switch", { name: "Reading only", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(opens).toBeFocused();
  await expect(form).toHaveCount(0);

  await closeSettings(page);
  expect(sent).toEqual([]);
});

test("Escape in a Context's Delete form closes it with nothing deleted and a mark kept, and does nothing while the delete is out", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [retired, marked] = [`Retired ${tag}`, `Marked ${tag}`];
  const { id } = await contextNamed(page, retired);
  await contextNamed(page, marked);
  await callDeploymentTool(page, "retire_context", { id });
  const sent = sentTo(page, "retire_context", "delete_context");
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = rowOf(contexts, "context", retired);
  const keep = rowOf(contexts, "context", marked).getByRole("button", {
    name: "Keep it",
    exact: true,
  });
  const form = contexts.getByRole("form", { name: `Delete ${retired}`, exact: true });
  const typed = form.getByRole("textbox", { name: `Type ${retired} to delete it`, exact: true });

  await behindMore(rowOf(contexts, "context", marked), marked, "Retire");
  await behindMore(row, retired, "Delete…");
  await typed.fill(retired);
  await page.keyboard.press("Escape");
  await expect(moreOf(row, retired)).toBeFocused();
  await expect(form).toHaveCount(0);
  await expect(contexts).toBeVisible();
  await expect(keep).toBeVisible();
  expect(sent).toEqual([]);
  await keep.click();

  // While the delete is out Keep it does nothing, and neither does Escape.
  await behindMore(row, retired, "Delete…");
  await expect(typed).toHaveValue("");
  await typed.fill(retired);
  const held = await holdCall(page, /\/tools\/delete_context$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
  );
  await typed.press("Enter");
  await held.asked();
  await page.keyboard.press("Escape");
  await drawn(page);
  await expect(typed).toBeFocused();
  await expect(typed).toHaveValue(retired);
  held.letGo();
  await expect(form.getByRole("alert")).toHaveText("Not now.");
  await page.keyboard.press("Escape");
  await expect(moreOf(row, retired)).toBeFocused();
  await expect(form).toHaveCount(0);

  await closeSettings(page);
  expect(sent).toEqual([{ id, name: retired }]);
  const { items } = await callDeploymentTool(page, "list_contexts", {});
  expect(items.map((context: { id: string }) => context.id)).toContain(id);
});

test("Escape in the cap's field leaves Settings at once, with nothing sent", async ({ page }) => {
  const sent = sentTo(page, "set_spend_cap");
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  const field = spend.getByRole("textbox", { name: "Monthly cap, US dollars" });
  await field.fill("123.45");
  await expect(field).toBeFocused();
  await closeSettings(page);
  expect(sent).toEqual([]);
});

/**
 * Send a form opened in a section, which is refused, and close it by Escape, then by its own button
 * (`close`): each time it is opened again it says nothing.
 */
async function opensWithNothingSaid(
  page: Page,
  form: Locator,
  { open, fill, close }: { open: () => Promise<void>; fill: () => Promise<void>; close: string },
) {
  for (const closes of ["Escape", close]) {
    await open();
    await fill();
    await page.keyboard.press("Enter");
    await expect(form.getByRole("alert")).toHaveText("Not now.");
    if (closes === "Escape") await page.keyboard.press("Escape");
    else await form.getByRole("button", { name: closes, exact: true }).click();
    await expect(form).toHaveCount(0);
    await open();
    await expect(form).toBeVisible();
    await expect(form.getByRole("alert"), `closed by ${closes}`).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
  }
}

const refused = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } });

for (const { section, names, tool } of [
  { section: "Contexts", names: "New Context", tool: "create_context" },
  { section: "Connections", names: "New Connection", tool: "create_connection" },
]) {
  test(`${names}, refused and closed by Escape or Cancel, opens again with nothing said, as it does when the refusal lands once it is closed`, async ({
    page,
  }) => {
    const address = new RegExp(`/tools/${tool}$`);
    await page.route(address, refused);
    await page.goto("/");
    const shown = await openSettings(page, section);
    const form = shown.getByRole("form", { name: names });
    const opens = shown.getByRole("button", { name: `${names}…`, exact: true });
    const open = () => opens.press("Enter");
    const fill = () => form.getByRole("textbox", { name: "Name", exact: true }).fill("Never made");
    await opensWithNothingSaid(page, form, { open, fill, close: "Cancel" });

    for (const lands of ["before it is opened again", "once it is opened again"]) {
      await open();
      await fill();
      const held = await holdCall(page, address, refused);
      await page.keyboard.press("Enter");
      await held.asked();
      await page.keyboard.press("Escape");
      await expect(form).toHaveCount(0);
      if (lands === "once it is opened again") await open();
      const landed = page.waitForResponse(address);
      held.letGo();
      await landed;
      await drawn(page);
      if (lands === "before it is opened again") await open();
      await expect(form).toBeVisible();
      await expect(form.getByRole("alert"), lands).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(form).toHaveCount(0);
    }
  });
}

test("a Context's Delete form, refused and closed by Escape or Keep it, opens again with nothing said", async ({
  page,
}) => {
  const retired = `Retired ${crypto.randomUUID().slice(0, 8)}`;
  const { id } = await contextNamed(page, retired);
  await callDeploymentTool(page, "retire_context", { id });
  await page.route(/\/tools\/delete_context$/, refused);
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = rowOf(contexts, "context", retired);
  const form = contexts.getByRole("form", { name: `Delete ${retired}`, exact: true });
  await opensWithNothingSaid(page, form, {
    open: () => behindMore(row, retired, "Delete…"),
    fill: () => form.getByRole("textbox", { name: `Type ${retired} to delete it` }).fill(retired),
    close: "Keep it",
  });
});
