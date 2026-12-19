import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callDeploymentTool,
  contextOfOwn,
  expect,
  onPhone,
  openSettings,
  test,
} from "./fixtures.ts";

// A switch's target is grown round its pill, 44px on a touch screen at any width and 40px with a
// mouse (DESIGN.md, the 44px Rule), the pill drawn as it was and nothing round it moved.

/** A phone held sideways: wider than 720px, so in between, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

/** The narrowest width the screen reflows to (SPEC 8.11, WCAG 2.2 AA). */
const NARROWEST = { width: 320, height: 640 };

/** Press the screen `away` from the switch's middle, up or down, with a finger or with the mouse. */
async function pressFromMiddle(page: Page, toggle: Locator, away: number, testInfo: TestInfo) {
  await toggle.scrollIntoViewIfNeeded();
  const box = await boxOf(toggle);
  const at = [box.x + box.width / 2, box.y + box.height / 2 + away] as const;
  if (onPhone(testInfo)) await page.touchscreen.tap(...at);
  else await page.mouse.click(...at);
}

/** What a press lands on at each corner of `size` round the control's middle, less a pixel. */
function landsAtEachCorner(control: Locator, size: { width: number; height: number }) {
  return control.evaluate((shown, { width, height }) => {
    shown.scrollIntoView({ block: "center" });
    const box = shown.getBoundingClientRect();
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    return [-1, 1].flatMap((across) =>
      [-1, 1].map((down) => {
        const drawn = document.elementFromPoint(
          middle.x + across * (width / 2 - 1),
          middle.y + down * (height / 2 - 1),
        );
        return drawn !== null && shown.contains(drawn);
      }),
    );
  }, size);
}

test("a press at either end of a switch's 44px, or 40px with a mouse, turns it, its pill and its row as they were", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Switch target");
  await page.goto("/");
  const settings = await openSettings(page, "Brief and Review");
  const dailyBrief = page.getByRole("switch", { name: "Daily Brief", exact: true });
  const toggle = settings.locator(dailyBrief);
  const row = settings.locator(".settings-row").filter({ has: dailyBrief });
  const target = onPhone(testInfo) ? 44 : 40;
  const reach = target / 2 - 1;

  // A phone upright, then held sideways, where its finger keeps the 44px and the pill is a desktop's.
  const drawn = onPhone(testInfo)
    ? [
        { viewport: null, pill: { width: 50, height: 30 }, row: 71 },
        { viewport: SIDEWAYS, pill: { width: 46, height: 28 }, row: 70 },
      ]
    : [{ viewport: null, pill: { width: 46, height: 28 }, row: 70 }];
  for (const { viewport, pill, row: high } of drawn) {
    if (viewport) await page.setViewportSize(viewport);
    await expect(toggle).toBeChecked();
    expect(await boxOf(toggle)).toMatchObject(pill);
    expect((await boxOf(row)).height, "the switch's row").toBe(high);
    // Asked of the page too: Chromium gives a tap beside a small target to that target, so the taps
    // alone would turn a switch of 30px.
    expect(await landsAtEachCorner(toggle, { width: pill.width, height: target })).toEqual(
      Array(4).fill(true),
    );
    for (const [away, on] of [
      [-reach, false],
      [reach, true],
    ] as const) {
      const sent = page.waitForResponse(/\/tools\/set_brief_time$/);
      await pressFromMiddle(page, toggle, away, testInfo);
      await expect(toggle, `pressed ${away}px from its middle`).toBeChecked({ checked: on });
      await sent;
      await expect(toggle).toBeEnabled();
    }
  }
});

test("a Connection's switch and its More are targets apart, each whole", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Switch beside More");
  const name = `Agent ${crypto.randomUUID().slice(0, 8)}`;
  await callDeploymentTool(page, "create_connection", {
    name,
    context_id: context.id,
    reading_only: false,
  });
  await page.goto("/");
  const connections = await openSettings(page, "Connections");
  const row = connections
    .getByTestId("connection-row")
    .filter({ has: page.getByText(name, { exact: true }) });
  const toggle = row.getByRole("switch", { name: "Reading only", exact: true });
  const beside = [
    row.getByRole("button", { name: `More for ${name}`, exact: true }),
    row.getByRole("button", { name: `Copy the address of ${name}`, exact: true }),
  ];
  const high = onPhone(testInfo) ? 44 : 40;

  for (const viewport of onPhone(testInfo) ? [null, SIDEWAYS, NARROWEST] : [null]) {
    if (viewport) await page.setViewportSize(viewport);
    await expect(toggle).toBeVisible();
    const pill = await boxOf(toggle);
    // Each corner of the target is the switch's own, with nothing beside it drawn over it.
    expect(await landsAtEachCorner(toggle, { width: pill.width, height: high })).toEqual(
      Array(4).fill(true),
    );
    const target = { ...(await boxOf(toggle)), height: high };
    target.y -= (high - pill.height) / 2;
    for (const control of beside) {
      const other = await boxOf(control);
      const apart =
        target.x + target.width <= other.x ||
        other.x + other.width <= target.x ||
        target.y + target.height <= other.y ||
        other.y + other.height <= target.y;
      expect(
        apart,
        `the switch's target apart from ${await control.getAttribute("aria-label")}`,
      ).toBe(true);
    }
  }
});
