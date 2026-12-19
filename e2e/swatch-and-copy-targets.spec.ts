import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  callDeploymentTool,
  contextOfOwn,
  expect,
  onPhone,
  openSettings,
  outlineCut,
  test,
} from "./fixtures.ts";

// An accent's swatch and a Connection's Copy are whole targets: 44px on a touch screen at any width
// and 40px with a mouse (DESIGN.md, the 44px Rule), Copy drawn as it was and nothing round it moved.

/** The widths each is measured at, and the target it has there. */
function widths(testInfo: TestInfo) {
  return onPhone(testInfo)
    ? [
        { viewport: { width: 390, height: 844 }, target: 44 },
        // A phone held sideways, wider than 720px on the same touch screen.
        { viewport: { width: 844, height: 390 }, target: 44 },
        // The narrowest width the screen reflows to (SPEC 8.11, WCAG 2.2 AA).
        { viewport: { width: 320, height: 640 }, target: 44 },
      ]
    : [
        { viewport: { width: 1280, height: 800 }, target: 40 },
        { viewport: { width: 1024, height: 800 }, target: 40 },
        // A window as narrow as a phone has a phone's targets.
        { viewport: { width: 390, height: 844 }, target: 44 },
      ];
}

/** Which of these targets reach into one another. */
async function overlapping(targets: Locator[]): Promise<string[]> {
  const boxes = await Promise.all(
    targets.map(async (each) => ({ named: `${each}`, ...(await boxOf(each)) })),
  );
  return boxes.flatMap((one, at) =>
    boxes
      .slice(at + 1)
      .filter(
        (other) =>
          one.x < other.x + other.width &&
          other.x < one.x + one.width &&
          one.y < other.y + other.height &&
          other.y < one.y + one.height,
      )
      .map((other) => `${one.named} and ${other.named}`),
  );
}

/** How far the section's column scrolls sideways. */
function sideways(page: Page): Promise<number> {
  return page
    .locator(".settings-shown")
    .evaluate((column) => column.scrollWidth - column.clientWidth);
}

test("each accent's swatch is a 40px target with a mouse and 44px on a touch screen, the chosen one's ring whole", async ({
  page,
}, testInfo) => {
  const { name } = await contextOfOwn(page, testInfo, "Swatches");
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  const row = contexts
    .getByTestId("context-row")
    .filter({ has: page.getByText(name, { exact: true }) });
  const more = row.getByRole("button", { name: `More for ${name}`, exact: true });
  // By the keyboard, so the swatch the focus lands on draws its outline.
  await more.press("Enter");
  await page.getByRole("menuitem", { name: "Accent", exact: true }).press("Enter");
  const swatches = row.getByRole("group", { name: `Accent of ${name}` }).getByRole("button");
  await expect(swatches).toHaveCount(6);
  const chosen = swatches.and(page.locator("[aria-pressed=true]"));
  await expect(chosen).toBeFocused();

  for (const { viewport, target } of widths(testInfo)) {
    await page.setViewportSize(viewport);
    const at = `at ${viewport.width}px`;
    for (const swatch of await swatches.all()) {
      expect(await boxOf(swatch), `${swatch} ${at}`).toMatchObject({
        width: target,
        height: target,
      });
    }
    expect(await overlapping([...(await swatches.all()), more]), at).toEqual([]);
    // Its ring reaches 4px out, as far as its outline: nothing cuts it, and no other swatch is there.
    await chosen.scrollIntoViewIfNeeded();
    expect(await outlineCut(chosen), `the chosen one's ring ${at}`).toBe(0);
    const ringed = await boxOf(chosen);
    for (const other of await swatches.and(page.locator("[aria-pressed=false]")).all()) {
      const box = await boxOf(other);
      const apart = Math.max(
        box.x - (ringed.x + ringed.width),
        ringed.x - (box.x + box.width),
        box.y - (ringed.y + ringed.height),
        ringed.y - (box.y + box.height),
      );
      expect(apart, `${other} clear of the ring ${at}`).toBeGreaterThanOrEqual(4);
    }
    expect(await sideways(page), `Contexts ${at}`).toBe(0);
  }
});

test("a Connection's Copy is a target as wide as it is high, 40px with a mouse and 44px on a touch screen, it and the address where they were", async ({
  page,
}, testInfo) => {
  const context = await contextOfOwn(page, testInfo, "Copy target");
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
  const copy = row.getByRole("button", { name: `Copy the address of ${name}`, exact: true });
  const address = row.getByText(/\/mcp\//);

  for (const { viewport, target } of widths(testInfo)) {
    await page.setViewportSize(viewport);
    const at = `at ${viewport.width}px`;
    await copy.scrollIntoViewIfNeeded();
    const box = await boxOf(copy);
    expect(box.width, `Copy's width ${at}`).toBeGreaterThanOrEqual(target);
    expect(box.height, `Copy's height ${at}`).toBeGreaterThanOrEqual(target);
    const beside = [
      row.getByRole("switch", { name: "Reading only", exact: true }),
      row.getByRole("button", { name: `More for ${name}`, exact: true }),
    ];
    expect(await overlapping([copy, ...beside]), at).toEqual([]);

    // The address starts 18px into the row, and Copy's word space-3 after it or, with no room
    // there, under it where it starts, on the middle of a line as high as a button.
    const list = await boxOf(connections.getByRole("list", { name: "Connections", exact: true }));
    const shown = await boxOf(address);
    expect(shown.x - list.x, `the address ${at}`).toBeCloseTo(18, 0);
    const word = await copy.evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      return range.getBoundingClientRect().toJSON() as DOMRect;
    });
    const under = word.y >= shown.y + shown.height;
    expect(word.x, `Copy's word ${at}`).toBeCloseTo(
      under ? shown.x : shown.x + shown.width + 12,
      0,
    );
    expect(word.y + word.height / 2, `Copy's word, up and down ${at}`).toBeCloseTo(
      under ? shown.y + shown.height + target / 2 : shown.y + shown.height / 2,
      0,
    );
    expect(await sideways(page), `Connections ${at}`).toBe(0);
  }
});
