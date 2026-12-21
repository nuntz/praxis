import type { Locator, Page, Request, Route } from "@playwright/test";
import { capInTheWay, dollars, type Spend, type StandingNotice } from "@praxis/domain";
import {
  boxOf,
  capStandIn,
  closeSettings,
  contextOfOwn,
  drawn,
  expect,
  heard,
  holdCall,
  lastShown,
  makeContext,
  onPhone,
  openSettings,
  sentTo,
  showTab,
  test,
} from "./fixtures.ts";

// Its routes stand in for the server's answers, which a service worker that claims the page would
// take past them (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

// The spend cap (section 5.7, ADR 0017): one cap for the whole Deployment, set in its settings,
// with the month's spend against it. At the cap the Conversation's composer is replaced by a
// Notice that links to the cap in settings, and Attention's standing Notice of it leads there too
// (section 8.6).

const capReached = /This month's spend has reached its cap/;

const money = (amount: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

test("the person sets the monthly cap in settings, and sees the month's spend against it", async ({
  page,
}) => {
  // The spend is read as the screen opens.
  const opened = page.waitForResponse(/\/get_spend$/);
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  const field = spend.getByLabel("Monthly cap, US dollars", { exact: true });
  // The field holds the cap as it was read, as its value and not a hint.
  const first = ((await (await opened).json()) as { value: Spend }).value;
  await expect(field).toHaveValue(String(first.cap));
  await expect(field).not.toHaveAttribute("placeholder", /./);

  // Always far past anything the other journeys spend, so none of them reaches it.
  const cap = 1000 + Math.floor(Math.random() * 1000) + 0.25;
  await field.fill(String(cap));
  // The screen reads the spend again once the cap is set. Another journey may set the shared cap
  // in between, so the screen is held to what that read answered.
  let setAnswered = false;
  const set = page.waitForResponse(/\/set_spend_cap$/).then((answer) => {
    setAnswered = true;
    return answer;
  });
  const read = page.waitForResponse((answer) => setAnswered && answer.url().endsWith("/get_spend"));
  await spend.getByRole("button", { name: "Set cap" }).click();
  expect(await (await set).json()).toMatchObject({ ok: true, value: { record: { cap } } });
  const shown = ((await (await read).json()) as { value: Spend }).value;

  // The section says what the cap now is, from what the set answered.
  await expect(spend.getByRole("status")).toHaveText(`The cap is now ${money(cap)}.`);
  // The month's row is titled by a name, its value on its right.
  await expect(spend.getByText("Spent this month", { exact: true })).toBeVisible();
  await expect(spend.getByTestId("spend-against-cap")).toHaveText(
    `${money(shown.spent)} of ${money(shown.cap)}`,
  );
  // Typing again lets what was said go.
  await field.fill(String(cap + 1));
  await expect(spend.getByText(/^The cap is now /)).toHaveCount(0);
});

test("Set cap with nothing changed sends nothing, and a cap that is not an amount is said at its field", async ({
  page,
}) => {
  let sent = 0;
  await page.route(/\/set_spend_cap$/, async (route) => {
    sent += 1;
    await route.continue();
  });
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  const field = spend.getByLabel("Monthly cap, US dollars", { exact: true });
  const setCap = spend.getByRole("button", { name: "Set cap" });
  await expect(field).not.toHaveValue("");
  const current = await field.inputValue();

  await setCap.click();
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(spend.getByRole("alert")).toHaveCount(0);

  await field.fill("forty");
  await setCap.click();
  await expect(spend.getByRole("alert")).toHaveText("Type an amount in US dollars, such as 40.");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  // Nor is a number written another way an amount in dollars.
  for (const typed of ["0x10", "1e3"]) {
    await field.fill(typed);
    await setCap.click();
    await expect(spend.getByRole("alert")).toHaveText("Type an amount in US dollars, such as 40.");
  }
  expect(sent).toBe(0);

  // The cap typed again as it stands takes back what was said, and sends nothing.
  await field.fill(current);
  await setCap.click();
  await expect(spend.getByRole("alert")).toHaveCount(0);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  expect(sent).toBe(0);
});

/** Each way the spend is not read, with what is said of it. */
const NOT_READ: { ends: (route: Route) => Promise<void>; said: string }[] = [
  {
    ends: (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
    said: "Not now.",
  },
  {
    ends: (route) => route.fulfill({ status: 500, body: "" }),
    said: "Praxis could not answer just now.",
  },
  {
    ends: (route) => route.abort("internetdisconnected"),
    said: "Praxis could not be reached: this needs the network.",
  },
];

/** Answer the screen's reads of the spend as `ends` does now, until it is given another way. */
async function spendReads(page: Page, ends: (route: Route) => Promise<void>) {
  const reads = { ends };
  await page.route(/\/tools\/get_spend$/, (route) => reads.ends(route));
  return reads;
}

/** A spend of $4.00 against this cap, made up for this screen alone. */
const spent = (cap: number) => (route: Route) =>
  route.fulfill({
    json: { ok: true, value: { month: "2026-12", spent: 4, cap, notice: null } satisfies Spend },
  });

const isSpendRead = (request: Request) => request.url().endsWith("/tools/get_spend");

/** The screen comes back into view, which reads the spend again. */
const backIntoView = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

const capIn = (spend: Locator) =>
  spend.getByRole("textbox", { name: "Monthly cap, US dollars", exact: true });

/**
 * Press Set cap while the cap has not been read, from the keyboard, with a tap or a click, and by
 * Enter in its field: it is said to be unavailable, keeps the focus, and sends nothing.
 */
async function setCapWaits(page: Page, spend: Locator) {
  const sent = sentTo(page, "set_spend_cap");
  const setCap = spend.getByRole("button", { name: "Set cap" });
  await expect(setCap).toBeDisabled();
  await capIn(spend).press("Enter");
  await expect(capIn(spend)).toBeFocused();
  await setCap.focus();
  await page.keyboard.press("Enter");
  await setCap.click({ force: true });
  await drawn(page);
  await expect(setCap).toBeFocused();
  expect(sent).toEqual([]);
}

test("a spend that cannot be read is said in place of the amounts until it is read, and Set cap waits for it", async ({
  page,
}) => {
  const reads = await spendReads(page, spent(40));
  for (const { ends, said } of NOT_READ) {
    reads.ends = ends;
    await page.goto("/");
    const spend = await openSettings(page, "Spend");
    await expect(spend.getByRole("alert")).toHaveText(said);
    await expect(spend.getByText("Reading…")).toHaveCount(0);
    await expect(spend.getByTestId("spend-against-cap")).toHaveCount(0);
    // It stands where the amounts would, above the cap.
    const failed = await boxOf(spend.getByRole("alert"));
    const cap = await boxOf(spend.getByRole("group", { name: "The cap" }));
    expect(failed.y + failed.height).toBeLessThan(cap.y);
    await expect(capIn(spend)).toHaveValue("");
    await capIn(spend).fill("55");
    await setCapWaits(page, spend);

    // Read as the screen comes back into view, what was typed is still there to be set.
    reads.ends = spent(40);
    await backIntoView(page);
    await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
    await expect(spend.getByRole("alert")).toHaveCount(0);
    await expect(capIn(spend)).toHaveValue("55");
    await expect(spend.getByRole("button", { name: "Set cap" })).toBeEnabled();
  }

  // The journey ends on a spend that could not be read, for its accessibility check.
  reads.ends = (route) => route.abort("internetdisconnected");
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  await expect(spend.getByRole("alert")).toBeVisible();
});

test("the spend read before stays shown when the next read fails, and the cap can still be set", async ({
  page,
}) => {
  const reads = await spendReads(page, spent(40));
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  await expect(capIn(spend)).toHaveValue("40");

  for (const { ends } of NOT_READ) {
    reads.ends = ends;
    const answered = page.waitForEvent("requestfinished", isSpendRead);
    const failed = page.waitForEvent("requestfailed", isSpendRead);
    answered.catch(() => {});
    failed.catch(() => {});
    await backIntoView(page);
    await Promise.race([answered, failed]);
    await drawn(page);
    await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
    await expect(spend.getByRole("alert")).toHaveCount(0);
    await expect(capIn(spend)).toHaveValue("40");
    await expect(spend.getByRole("button", { name: "Set cap" })).toBeEnabled();
  }
});

test("a spend that could not be read is read again as the network returns, and the cap can then be set", async ({
  page,
}) => {
  const reads = await spendReads(page, (route) => route.abort("internetdisconnected"));
  await page.route(/\/tools\/set_spend_cap$/, (route) => {
    reads.ends = spent(55);
    return route.fulfill({ json: { ok: true, value: { record: { cap: 55 }, effects: [] } } });
  });
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  await expect(spend.getByRole("alert")).toBeVisible();
  await page.context().setOffline(true);
  reads.ends = spent(40);
  await page.context().setOffline(false);

  await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
  await expect(spend.getByRole("alert")).toHaveCount(0);
  await expect(capIn(spend)).toHaveValue("40");
  await capIn(spend).fill("55");
  await spend.getByRole("button", { name: "Set cap" }).click();
  await expect(spend.getByRole("status")).toHaveText("The cap is now $55.00.");
});

test("a spend that could not be read before is read again as Spend opens", async ({ page }) => {
  const reads = await spendReads(page, (route) => route.abort("internetdisconnected"));
  const failed = page.waitForEvent("requestfailed", isSpendRead);
  await page.goto("/");
  await failed;
  await drawn(page);

  reads.ends = spent(40);
  const spend = await openSettings(page, "Spend");
  await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
  await expect(spend.getByRole("alert")).toHaveCount(0);
  await expect(capIn(spend)).toHaveValue("40");
});

const NOT_AN_AMOUNT = "Type an amount in US dollars, such as 40.";
const NOT_ABOVE_ZERO = "The cap must be more than 0.";
const RAISING = "Raising it takes effect at once";

/** Spend opened on a cap of $20.00 that only this screen is told of, each cap set then held. */
async function spendOfItsOwn(page: Page) {
  const reads = await spendReads(page, spent(20));
  await page.route(/\/tools\/set_spend_cap$/, async (route) => {
    const { cap } = route.request().postDataJSON() as { cap: number };
    reads.ends = spent(cap);
    await route.fulfill({ json: { ok: true, value: { record: { cap }, effects: [] } } });
  });
  await page.goto("/");
  const spend = await openSettings(page, "Spend");
  await expect(capIn(spend)).toHaveValue("20");
  return spend;
}

test("the cap is typed as it is written, with its dollar sign, its thousands' commas, and a point or a comma before its cents", async ({
  page,
}) => {
  const spend = await spendOfItsOwn(page);
  const sent = sentTo(page, "set_spend_cap");
  const forms: [typed: string, cap: number, said: string][] = [
    ["$40", 40, "$40.00"],
    ["1,000", 1000, "$1,000.00"],
    ["1,000.50", 1000.5, "$1,000.50"],
    ["40,50", 40.5, "$40.50"],
    ["40", 40, "$40.00"],
    ["40.50", 40.5, "$40.50"],
    ["$1,000,000", 1_000_000, "$1,000,000.00"],
    ["40,5", 40.5, "$40.50"],
    [" $1000,50 ", 1000.5, "$1,000.50"],
  ];
  for (const [typed, cap, said] of forms) {
    await capIn(spend).fill(typed);
    await capIn(spend).press("Enter");
    await expect(spend.getByRole("status")).toHaveText(`The cap is now ${said}.`);
    await expect(spend.getByRole("alert")).toHaveCount(0);
    await expect(capIn(spend)).toHaveValue(String(cap));
    expect(sent.at(-1)).toEqual({ cap });
  }
  expect(sent).toHaveLength(forms.length);
});

test("a cap of nothing is refused in words of its own, and what is wrong with the cap describes its field until it is mended", async ({
  page,
}) => {
  const spend = await spendOfItsOwn(page);
  const sent = sentTo(page, "set_spend_cap");
  const field = capIn(spend);
  await expect(field).toHaveAccessibleDescription(RAISING);
  const refused = async (typed: string, said: string) => {
    await field.fill(typed);
    await field.press("Enter");
    await expect(spend.getByRole("alert")).toHaveText(said);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(`${said} ${RAISING}`);
    await expect(field).toHaveValue(typed);
  };
  const mended = async () => {
    await expect(spend.getByRole("alert")).toHaveCount(0);
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(RAISING);
  };

  await refused("forty", NOT_AN_AMOUNT);
  await refused("0", NOT_ABOVE_ZERO);
  // Each after a cap of nothing, so the words waited for are its own.
  const unreadable = ["1,00,0", "1,000,50", "0x10", "1e3", "-5", "1000,000", "1.000,50", ".50"];
  // "0,500" is half a dollar to whoever types it, so it is not taken for 500.
  for (const typed of [...unreadable, "0,500", "$ 40", "$", ""]) {
    await refused("$0.00", NOT_ABOVE_ZERO);
    await refused(typed, NOT_AN_AMOUNT);
  }
  expect(sent).toEqual([]);

  await field.fill("$40");
  await field.press("Enter");
  await expect(spend.getByRole("status")).toHaveText("The cap is now $40.00.");
  await mended();
  expect(sent).toEqual([{ cap: 40 }]);

  // One that Praxis refuses, or that cannot reach it, is no invalid amount, and is heard there too.
  await page.route(/\/tools\/set_spend_cap$/, (route) => route.abort("internetdisconnected"));
  await field.fill("55");
  await field.press("Enter");
  const unreached = "Praxis could not be reached: this needs the network.";
  await expect(field).toHaveAccessibleDescription(`${unreached} ${RAISING}`);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  // The cap it has, typed again, mends it.
  await field.fill("40");
  await field.press("Enter");
  await mended();

  // The journey ends on a cap refused, for its accessibility check.
  await refused("0", NOT_ABOVE_ZERO);
});

test("Set cap pressed while the spend is being read sends nothing, and sets the cap once it is read", async ({
  page,
}) => {
  const held = await holdCall(page, /\/tools\/get_spend$/, spent(40));
  await page.route(/\/tools\/set_spend_cap$/, (route) =>
    route.fulfill({ json: { ok: true, value: { record: { cap: 55 }, effects: [] } } }),
  );
  await page.goto("/");
  await held.asked();
  const spend = await openSettings(page, "Spend");
  await expect(spend.getByText("Reading…")).toBeVisible();
  await capIn(spend).fill("55");
  await setCapWaits(page, spend);

  await spendReads(page, spent(55));
  held.letGo();
  await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
  const sent = sentTo(page, "set_spend_cap");
  await page.keyboard.press("Enter");
  await expect(spend.getByRole("status")).toHaveText("The cap is now $55.00.");
  await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $55.00");
  expect(sent).toEqual([{ cap: 55 }]);
});

test("at the cap, crossing 720px with the focus on the phone's Agent tab hands it to the cap's Notice, in the composer's place", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
  const { id } = await contextOfOwn(page, testInfo, "Capped crossing");
  await lastShown(page, id);
  // The shared Deployment is never at the cap, so this screen is told it is.
  await capStandIn(page);
  await page.setViewportSize({ width: 719, height: 900 });
  await page.goto("/");
  const tab = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: "Agent", exact: true });
  await tab.click();
  const notice = page.getByRole("region", { name: "Conversation" }).locator(".cap-reached");
  await expect(notice).toBeVisible();
  await expect(tab).toBeFocused();
  await page.setViewportSize({ width: 720, height: 900 });
  await expect(notice).toBeFocused();
});

test("at the cap, the Conversation's composer gives way to a Notice that opens the cap in settings, as Attention's Notice of it does", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Capped ${tag}`,
    time_zone: "UTC",
    accent: "rust",
  });
  await lastShown(page, context.id);
  // The shared Deployment is never at the cap, so this screen is told it is.
  await capStandIn(page);
  // The standing Notices say the same, among any others the shared Deployment has, at the cap
  // the Deployment has: read afresh, since another journey may set it.
  await page.route(/\/list_notices$/, async (route) => {
    const answer = await route.fetch();
    const { value } = (await answer.json()) as { value: { items: StandingNotice[] } };
    const spend = await page.request.post("/api/deployment/tools/get_spend", { data: {} });
    const { cap } = ((await spend.json()) as { value: Spend }).value;
    const items = [
      ...value.items.filter((notice) => notice.kind === "key_refused"),
      { kind: "cap_reached", spent: cap, cap },
    ];
    await route.fulfill({ response: answer, json: { ok: true, value: { items } } });
  });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });

  await expect(conversation.getByText(capReached)).toBeVisible();
  await expect(conversation.getByRole("textbox", { name: /^Message the Agent/ })).toHaveCount(0);

  const capField = page.getByLabel("Monthly cap, US dollars", { exact: true });
  await conversation.getByRole("link", { name: "Raise the cap in settings", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/spend$/);
  await expect(capField).toBeFocused();
  // A standing Notice shows in Attention only: Settings shows none of them.
  await expect(page.getByRole("region", { name: "Notices" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: capReached })).toHaveCount(0);

  // Attention's standing Notice of the cap leads to the same field.
  await closeSettings(page);
  await showTab(page, testInfo, "Attention");
  const notice = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByTestId("standing-notice")
    .filter({ has: page.getByTestId("standing-notice-words").filter({ hasText: capReached }) });
  await notice.getByRole("link", { name: "Raise the cap in settings", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/spend$/);
  await expect(capField).toBeFocused();
});

test("a Message refused at the cap is said once, by the cap's Notice in the composer's place, and Attention's Notice of it shows at once", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID()}`;
  const context = await makeContext(page, {
    name: `Refused ${tag}`,
    time_zone: "UTC",
    accent: "rust",
  });
  await lastShown(page, context.id);
  // The shared Deployment is never at the cap, so the screen is told it reached it as the Message
  // is sent: refused as the object refuses at the cap, the spend and the Notices saying so after.
  const atCap = await capStandIn(page, false);
  await page.route(/\/send_message$/, async (route) => {
    const spend = await page.request.post("/api/deployment/tools/get_spend", { data: {} });
    const { cap } = ((await spend.json()) as { value: Spend }).value;
    atCap.reached = true;
    await route.fulfill({
      json: {
        ok: false,
        error: {
          code: "refused",
          message: `This month's spend has reached the cap of ${dollars(cap)}, so no new Run starts. Raising the cap in the Deployment's settings lets one start at once; otherwise Runs start again when the month turns.`,
          in_the_way: [capInTheWay(cap)],
        },
      },
    });
  });
  let noticesRead = 0;
  await page.route(/\/list_notices$/, async (route) => {
    const answer = await route.fetch();
    if (!atCap.reached) return route.fulfill({ response: answer });
    noticesRead += 1;
    const { value } = (await answer.json()) as { value: { items: StandingNotice[] } };
    const spend = await page.request.post("/api/deployment/tools/get_spend", { data: {} });
    const { cap } = ((await spend.json()) as { value: Spend }).value;
    const items = [
      ...value.items.filter((notice) => notice.kind !== "cap_reached"),
      { kind: "cap_reached", spent: cap, cap },
    ];
    await route.fulfill({ response: answer, json: { ok: true, value: { items } } });
  });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });

  await conversation
    .getByRole("textbox", { name: `Message the Agent in Refused ${tag}`, exact: true })
    .fill(`Say: Over the cap ${tag}`);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();

  // The cap's Notice takes the composer's place, and nothing else says it: no red problem line,
  // nor the refusal's own words, in their other way of writing an amount, shown or said through
  // the screen's region.
  await expect(conversation.getByTestId("spend-notice")).toHaveText(capReached);
  await expect(conversation.getByRole("textbox", { name: /^Message the Agent/ })).toHaveCount(0);
  await expect(conversation.getByText(/so no new Run starts/)).toHaveCount(0);
  await expect(heard(page, /so no new Run starts/)).toHaveCount(0);
  await expect(conversation.getByText(/US dollars/)).toHaveCount(0);
  await expect(conversation.getByText(capReached)).toHaveCount(1);

  // Attention's Notice of the cap is read as the Message is refused, with no Run to end first.
  await expect.poll(() => noticesRead).toBeGreaterThan(0);
  await showTab(page, testInfo, "Attention");
  await expect(
    page
      .getByRole("region", { name: "Attention", exact: true })
      .getByTestId("standing-notice")
      .filter({ has: page.getByTestId("standing-notice-words").filter({ hasText: capReached }) }),
  ).toBeVisible();

  // The cap raised elsewhere is read as the screen comes back into view, and the composer comes
  // back with the words refused, to be sent again by the person, never by itself.
  atCap.reached = false;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await showTab(page, testInfo, "Agent");
  await expect(
    conversation.getByRole("textbox", { name: `Message the Agent in Refused ${tag}`, exact: true }),
  ).toHaveValue(`Say: Over the cap ${tag}`);
  await expect(
    conversation.getByRole("list", { name: "Messages" }).getByTestId("message"),
  ).toHaveCount(0);
});

test("the cap it has, typed another way and sent, changes nothing, and the field shows it as Praxis holds it", async ({
  page,
}) => {
  const spend = await spendOfItsOwn(page);
  const sent = sentTo(page, "set_spend_cap");
  for (const typed of ["$20", "20.00", "20,0", " 20 "]) {
    await capIn(spend).fill(typed);
    await capIn(spend).press("Enter");
    await expect(capIn(spend)).toHaveValue("20");
  }
  await expect(spend.getByRole("alert")).toHaveCount(0);
  await expect(spend.getByText(/^The cap is now /)).toHaveCount(0);
  expect(sent).toEqual([]);
});

/** Each way the second of two caps sent one after the other ends, with what is then said of it. */
const SECOND = [
  {
    ends: "refused",
    answer: { ok: false, error: { code: "refused", message: "Not now." } },
    alert: ["Not now."],
    said: "",
  },
  {
    ends: "kept",
    answer: { ok: true, value: { record: { cap: 60 }, effects: [] } },
    alert: [],
    said: "The cap is now $60.00.",
  },
];
for (const { ends, answer, alert, said } of SECOND) {
  test(`a second cap sent while the spend is still read after the first stays in its field, and, ${ends}, only what became of it is said`, async ({
    page,
  }) => {
    const spend = await spendOfItsOwn(page);
    const field = capIn(spend);
    const first = await holdCall(page, /\/tools\/get_spend$/, spent(40));
    const notices = page.waitForResponse(/\/list_notices$/);
    await field.fill("40");
    await field.press("Enter");
    await first.asked();
    await notices;

    const second = await holdCall(page, /\/tools\/set_spend_cap$/, (route) =>
      route.fulfill({ json: answer }),
    );
    await field.fill("60");
    await field.press("Enter");
    await second.asked();
    first.letGo();
    await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
    await drawn(page);
    await expect(field).toHaveValue("60");
    await expect(spend.getByText(/^The cap is now /)).toHaveCount(0);

    await spendReads(page, spent(ends === "kept" ? 60 : 40));
    second.letGo();
    if (said) await expect(spend.getByRole("status")).toHaveText(said);
    await expect(spend.getByRole("alert")).toHaveText(alert);
    await drawn(page);
    await expect(field).toHaveValue("60");
    await expect(spend.getByText(/^The cap is now /)).toHaveText(said ? [said] : []);
  });
}

test("what is no amount, sent while the spend is still read after a cap is kept, is said alone, the cap kept not said beside it", async ({
  page,
}) => {
  const spend = await spendOfItsOwn(page);
  const field = capIn(spend);
  const read = await holdCall(page, /\/tools\/get_spend$/, spent(40));
  const notices = page.waitForResponse(/\/list_notices$/);
  await field.fill("40");
  await field.press("Enter");
  await read.asked();
  await notices;
  await field.fill("forty");
  await field.press("Enter");
  await expect(spend.getByRole("alert")).toHaveText(NOT_AN_AMOUNT);

  read.letGo();
  await expect(spend.getByTestId("spend-against-cap")).toHaveText("$4.00 of $40.00");
  await drawn(page);
  await expect(spend.getByRole("alert")).toHaveText(NOT_AN_AMOUNT);
  await expect(spend.getByText(/^The cap is now /)).toHaveCount(0);
  await expect(field).toHaveValue("forty");
});
