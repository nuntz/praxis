import type { Locator, Page, Route } from "@playwright/test";
import type { Spend } from "@praxis/domain";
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

// A name or a cap that is refused, or cannot reach Praxis, stays in its field as typed (section
// 8.6), so the person mends it instead of typing it again.

// Every change here is answered by a route standing in for the server, so nothing of the shared
// Deployment moves, and a request from a page the service worker controls goes past a route.
test.use({ serviceWorkers: "block" });

const refuse = (route: Route) =>
  route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } });

const unreached = (route: Route) => route.abort("internetdisconnected");

/** Each way a change is not kept, with what is said of it. */
const NOT_KEPT = [
  { ends: refuse, said: "Not now." },
  { ends: unreached, said: "Praxis could not be reached: this needs the network." },
];

const CAP = "Monthly cap, US dollars";

/** A record of this journey's own in one list of Settings, its section opened: its name and tool. */
async function listedIn(page: Page, section: "Contexts" | "Connections" | "Devices") {
  const tag = crypto.randomUUID().slice(0, 8);
  const name = `As it was ${tag}`;
  if (section === "Devices") {
    // Made up for this screen alone, so no other journey's list holds it.
    await page.route(/\/tools\/list_devices$/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.value.items.push({
        id: crypto.randomUUID(),
        name,
        notifications: false,
        offline_copy: true,
        seen: new Date().toISOString(),
      });
      await route.fulfill({ response, json });
    });
  } else {
    const own = section === "Contexts" ? name : `Holds ${tag}`;
    const made = await makeContext(page, { name: own, time_zone: "UTC", accent: "moss" });
    if (section === "Connections") {
      await callDeploymentTool(page, "create_connection", {
        name,
        context_id: made.id,
        reading_only: false,
      });
    }
    await lastShown(page, (await sharedContext(page)).id);
  }
  await page.goto("/");
  const tool = { Contexts: "context", Connections: "connection", Devices: "device" }[section];
  return { name, shown: await openSettings(page, section), tool: `rename_${tool}` };
}

for (const section of ["Contexts", "Connections", "Devices"] as const) {
  test(`a name typed in ${section} stays in its field when its rename is refused or cannot reach Praxis, and Cancel and Escape bring the old one back`, async ({
    page,
  }) => {
    const { name, shown, tool } = await listedIn(page, section);
    const more = shown.getByRole("button", { name: `More for ${name}`, exact: true });
    const field = shown.getByRole("textbox", { name: `Name of ${name}`, exact: true });
    const rename = async () => {
      await more.click();
      await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
      await expect(field).toBeFocused();
    };
    const sent = sentTo(page, tool);
    const notKept = async (typed: string, { ends, said }: (typeof NOT_KEPT)[number]) => {
      const out = await holdCall(page, new RegExp(`/tools/${tool}$`), ends);
      await field.fill(typed);
      await field.press("Enter");
      await out.asked();
      out.letGo();
      await expect(shown.getByRole("alert")).toHaveText(said);
      await drawn(page);
      await expect(field).toHaveValue(typed);
      await expect(field).toBeFocused();
      expect(sent.at(-1)).toMatchObject({ name: typed });
    };
    const asItWas = async () => {
      await expect(field).toHaveCount(0);
      await expect(shown.getByText(name, { exact: true })).toBeVisible();
      await expect(more).toBeFocused();
    };

    await rename();
    for (const way of NOT_KEPT) await notKept(`Typed, ${way.said}`, way);
    await shown.getByRole("button", { name: "Cancel", exact: true }).click();
    await asItWas();

    await rename();
    await expect(field).toHaveValue(name);
    await notKept("Typed again", NOT_KEPT[0] as (typeof NOT_KEPT)[number]);
    await field.press("Escape");
    await asItWas();

    // The journey ends on a name refused, for its accessibility check.
    await rename();
    await expect(field).toHaveValue(name);
    await notKept("Typed at the end", NOT_KEPT[0] as (typeof NOT_KEPT)[number]);
  });
}

/** Spend opened, its cap one only this screen is told of: its field, and how to change that cap. */
async function spendAt(page: Page, cap: number) {
  let held = cap;
  await page.route(/\/tools\/get_spend$/, async (route) => {
    const response = await route.fetch();
    const { value } = (await response.json()) as { value: Spend };
    await route.fulfill({ response, json: { ok: true, value: { ...value, cap: held } } });
  });
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  const field = spend.getByRole("textbox", { name: CAP });
  await expect(field).toHaveValue(String(cap));
  return {
    spend,
    field,
    holds(now: number) {
      held = now;
    },
  };
}

const setCap = (spend: Locator) => spend.getByRole("button", { name: "Set cap" });

test("a cap refused, or that cannot reach Praxis, stays in its field, Set cap sends it again, and once kept it is shown as Praxis holds it", async ({
  page,
}) => {
  const { spend, field, holds } = await spendAt(page, 40);
  const sent = sentTo(page, "set_spend_cap");
  await field.fill("55.50");
  for (const [index, { ends, said }] of NOT_KEPT.entries()) {
    const out = await holdCall(page, /\/tools\/set_spend_cap$/, ends);
    await setCap(spend).click();
    await out.asked();
    out.letGo();
    await expect(spend.getByRole("alert")).toHaveText(said);
    await drawn(page);
    await expect(field).toHaveValue("55.50");
    expect(sent).toHaveLength(index + 1);
  }

  await page.route(/\/tools\/set_spend_cap$/, async (route) => {
    holds(55.5);
    await route.fulfill({ json: { ok: true, value: { record: { cap: 55.5 }, effects: [] } } });
  });
  await setCap(spend).click();
  await expect(spend.getByRole("status")).toHaveText("The cap is now $55.50.");
  await expect(spend.getByRole("alert")).toHaveCount(0);
  await expect(field).toHaveValue("55.5");
  expect(sent).toEqual([{ cap: 55.5 }, { cap: 55.5 }, { cap: 55.5 }]);
});

test("a cap kept is shown as Praxis holds it, in its field and against the spend, though the spend could not be read after it", async ({
  page,
}) => {
  const { spend, field } = await spendAt(page, 40);
  await page.route(/\/tools\/set_spend_cap$/, (route) =>
    route.fulfill({ json: { ok: true, value: { record: { cap: 55.5 }, effects: [] } } }),
  );
  await page.route(/\/tools\/get_spend$/, unreached);
  await field.fill("55.50");
  await setCap(spend).click();

  await expect(spend.getByRole("status")).toHaveText("The cap is now $55.50.");
  await expect(field).toHaveValue("55.5");
  await expect(spend.getByTestId("spend-against-cap")).toHaveText(/ of \$55\.50$/);
});

test("a cap refused stays in its field though the cap was read again, changed elsewhere, while it was out", async ({
  page,
}) => {
  const { spend, field, holds } = await spendAt(page, 40);
  const out = await holdCall(page, /\/tools\/set_spend_cap$/, refuse);
  await field.fill("55.50");
  await setCap(spend).click();
  await out.asked();

  // Read again as the screen comes back into view.
  holds(70);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(spend.getByTestId("spend-against-cap")).toHaveText(/ of \$70\.00$/);
  await expect(field).toHaveValue("55.50");
  out.letGo();

  await expect(spend.getByRole("alert")).toHaveText("Not now.");
  await drawn(page);
  await expect(field).toHaveValue("55.50");
});
