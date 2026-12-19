import type { Locator, Page, Route } from "@playwright/test";
import {
  callDeploymentTool,
  drawn,
  expect,
  holdCall,
  lastShown,
  makeContext,
  openSettings,
  sentTo,
  sharedContext,
  test,
} from "./fixtures.ts";

// The focus in the Deployment's sections and on the first-Context screen while a change is out
// (sections 8.4 and 8.11), as `settings-focus.spec.ts` holds it in a Context's: a button is said to
// be unavailable, at half strength, keeps the focus, and a press on it sends nothing more.

// Every change here is refused by a route standing in for the server, so nothing of the shared
// Deployment moves, and a request from a page the service worker controls goes past a route.
test.use({ serviceWorkers: "block" });

const refused = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } });

/** Refuse a tool's calls from now on, the next one held until it is let go. */
async function refusing(page: Page, tool: string) {
  const address = new RegExp(`/tools/${tool}$`);
  await page.route(address, refused);
  return holdCall(page, address, refused);
}

/**
 * Press Enter on a button, then again while its change is out, and on each of `others`: it keeps
 * the focus throughout and once it is refused, and one change is sent, whatever was pressed.
 */
async function refusedWithTheFocus(
  page: Page,
  within: Locator,
  button: Locator,
  tool: string,
  others: Locator[] = [],
) {
  const sent = sentTo(page, tool, "make_export");
  const out = await refusing(page, tool);
  await button.focus();
  await page.keyboard.press("Enter");
  await out.asked();
  await expect(button).toBeDisabled();
  // A browser drops the focus of a control as it draws it disabled, not before.
  await drawn(page);
  await expect(button).toBeFocused();
  await expect(button).toHaveCSS("filter", "opacity(0.5)");
  await page.keyboard.press("Enter");
  for (const other of others) {
    await other.focus();
    await expect(other).toBeFocused();
    await page.keyboard.press("Enter");
  }
  await button.focus();
  out.letGo();

  await expect(within.getByRole("alert")).toHaveText("Not now.");
  await expect(button).toBeEnabled();
  await drawn(page);
  await expect(button).toBeFocused();
  expect(sent).toHaveLength(1);
}

/** Press Enter in a form's field, then again while its change is out: one is sent, the focus kept. */
async function enteredOnce(page: Page, within: Locator, field: Locator, tool: string) {
  const sent = sentTo(page, tool);
  const out = await refusing(page, tool);
  await field.press("Enter");
  await out.asked();
  await page.keyboard.press("Enter");
  out.letGo();
  await expect(within.getByRole("alert")).toHaveText("Not now.");
  await drawn(page);
  await expect(field).toBeFocused();
  expect(sent).toHaveLength(1);
}

/** The row of the Context or the Connection of this name. */
const rowOf = (section: Locator, kind: "context" | "connection", name: string) =>
  section.getByTestId(`${kind}-row`).filter({
    has: section.page().getByRole("button", { name: `More for ${name}`, exact: true }),
  });

/** Choose an act behind a row's More from the keyboard. */
async function behindMore(row: Locator, name: string, act: string) {
  await row.getByRole("button", { name: `More for ${name}`, exact: true }).press("Enter");
  await row.page().getByRole("menuitem", { name: act, exact: true }).press("Enter");
}

test("Make the Context, Rename, a swatch and Delete for good keep the focus while their change is out and once it is refused, and no press meanwhile sends more", async ({
  page,
}) => {
  const name = `Held ${crypto.randomUUID().slice(0, 8)}`;
  const made = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await callDeploymentTool(page, "retire_context", { id: made.id });
  await lastShown(page, (await sharedContext(page)).id);
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = rowOf(contexts, "context", name);

  await contexts.getByRole("button", { name: "New Context…" }).press("Enter");
  const form = contexts.getByRole("form", { name: "New Context" });
  const typed = form.getByRole("textbox", { name: "Name", exact: true });
  await typed.fill("Never made");
  const make = form.getByRole("button", { name: "Make the Context" });
  await refusedWithTheFocus(page, form, make, "create_context");
  await enteredOnce(page, form, typed, "create_context");
  await form.getByRole("button", { name: "Cancel" }).press("Enter");

  // What went wrong with a row is said under the list.
  await behindMore(row, name, "Accent");
  const teal = row.getByRole("button", { name: "Teal", exact: true });
  const rust = row.getByRole("button", { name: "Rust", exact: true });
  await refusedWithTheFocus(page, contexts, teal, "set_context_accent", [rust]);
  await teal.press("Escape");

  await behindMore(row, name, "Rename");
  const field = row.getByRole("textbox", { name: `Name of ${name}`, exact: true });
  await field.fill("Never kept");
  const rename = row.getByRole("button", { name: "Rename", exact: true });
  await refusedWithTheFocus(page, contexts, rename, "rename_context");
  await field.fill("Never kept");
  await enteredOnce(page, contexts, field, "rename_context");
  await field.press("Escape");

  await behindMore(row, name, "Delete…");
  const deleting = row.getByRole("form", { name: `Delete ${name}` });
  const remove = deleting.getByRole("button", { name: `Delete ${name} for good` });
  const nameTyped = deleting.getByRole("textbox", { name: `Type ${name} to delete it` });
  await expect(remove).toHaveJSProperty("disabled", true);
  await nameTyped.fill(name);
  // Keep it, pressed while the delete is out, leaves the form where it is.
  await refusedWithTheFocus(page, deleting, remove, "delete_context", [
    deleting.getByRole("button", { name: "Make an Export" }),
    deleting.getByRole("button", { name: "Keep it" }),
  ]);
  await enteredOnce(page, deleting, nameTyped, "delete_context");
});

test("Make the Connection and Rename keep the focus while their change is out and once it is refused, and no press meanwhile sends more", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const own = await makeContext(page, { name: `Held ${tag}`, time_zone: "UTC", accent: "moss" });
  const name = `Agent ${tag}`;
  await callDeploymentTool(page, "create_connection", {
    name,
    context_id: own.id,
    reading_only: false,
  });
  await lastShown(page, own.id);
  await page.goto("/");
  const connections = await openSettings(page, "Connections");
  const row = rowOf(connections, "connection", name);

  await behindMore(row, name, "Rename");
  const field = row.getByRole("textbox", { name: `Name of ${name}`, exact: true });
  await field.fill("Never kept");
  const rename = row.getByRole("button", { name: "Rename", exact: true });
  await refusedWithTheFocus(page, connections, rename, "rename_connection");
  await field.press("Escape");

  await connections.getByRole("button", { name: "New Connection…" }).press("Enter");
  const form = connections.getByRole("form", { name: "New Connection" });
  const typed = form.getByRole("textbox", { name: "Name", exact: true });
  await typed.fill("Never made");
  const make = form.getByRole("button", { name: "Make the Connection" });
  await refusedWithTheFocus(page, form, make, "create_connection");
  await enteredOnce(page, form, typed, "create_connection");
});

test("a Device's Remove keeps the focus while it is out and once it is refused, and neither it nor another's sends more meanwhile", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const named = [`Phone ${tag}`, `Laptop ${tag}`] as const;
  // Made up for this screen alone, so no other journey's list holds them.
  await page.route(/\/tools\/list_devices$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const name of named) {
      json.value.items.push({
        id: crypto.randomUUID(),
        name,
        notifications: false,
        offline_copy: true,
        seen: new Date().toISOString(),
      });
    }
    await route.fulfill({ response, json });
  });
  await page.goto("/");
  const devices = await openSettings(page, "Devices");
  const remove = (name: string) =>
    devices.getByRole("button", { name: `Remove ${name}`, exact: true });

  await refusedWithTheFocus(page, devices, remove(named[0]), "remove_device", [remove(named[1])]);
});

test("Set cap keeps the focus while it is out and once it is refused, and neither a press nor Enter in its field sends more meanwhile", async ({
  page,
}) => {
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  await expect(spend.getByTestId("spend-against-cap")).toHaveText(/ of /);
  const field = spend.getByRole("textbox", { name: "Monthly cap, US dollars" });

  await field.fill("123.45");
  const set = spend.getByRole("button", { name: "Set cap" });
  await refusedWithTheFocus(page, spend, set, "set_spend_cap");
  await field.fill("123.45");
  await enteredOnce(page, spend, field, "set_spend_cap");
});

test("Make the Context and Restore it, on the first-Context screen, keep the focus at half strength while out and once refused, and no press meanwhile sends more", async ({
  page,
}) => {
  await page.route(/\/tools\/list_contexts$/, (route) =>
    route.fulfill({ json: { ok: true, value: { items: [] } } }),
  );
  await page.goto("/");

  const form = page.getByRole("form", { name: "Make your first Context" });
  const typed = form.getByRole("textbox", { name: "Name", exact: true });
  await typed.fill("Never made");
  const make = form.getByRole("button", { name: "Make the Context" });
  await refusedWithTheFocus(page, form, make, "create_context");
  await enteredOnce(page, form, typed, "create_context");

  const restoring = page.getByRole("form", { name: "Restore an Export" });
  await restoring.getByLabel("Export or Backup", { exact: true }).setInputFiles({
    name: "praxis-export.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("never read"),
  });
  // "Restore it", or "Restoring…" while it is out.
  const restore = restoring.getByRole("button", { name: /^Restor(e it|ing…)$/ });
  await refusedWithTheFocus(page, restoring, restore, "restore_export");
});
