import type { Page } from "@playwright/test";
import {
  boxOf,
  contextOfOwn,
  drawn,
  expect,
  onPhone,
  opensPage,
  overdueTasks,
  spills,
  test,
} from "./fixtures.ts";

// The side panel's head and Attention's rows with the browser's own minimum font size at 24px, the
// largest Chrome's settings offer, so every word on the screen is drawn at 24px at least (section
// 8.1). Unlike Chrome's "Font size", which every style follows in step
// (browser-font-size-32.spec.ts), it changes the smaller styles alone. The desktop's Device sets each width.

test.use({
  launchOptions: async ({ launchOptions }, use) => {
    const args = [...(launchOptions.args ?? []), "--blink-settings=minimumFontSize=24"];
    await use({ ...launchOptions, args });
  },
});

test.beforeEach(({ page: _ }, testInfo) => {
  test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
});

/** Each width with a side panel of its own, the panel's inset there, and the lines its tabs take. */
const WIDTHS = [
  [720, 20, 2],
  [768, 20, 2],
  [1024, 28, 1],
  [1280, 28, 1],
] as const;

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const sideTabs = (page: Page) => page.getByRole("navigation", { name: "Side panel" });
const sideTab = (page: Page, tab: "Attention" | "Agent") =>
  sideTabs(page).getByRole("button", { name: new RegExp(`^${tab}`) });

test("with the browser's text at 24px at least, the side panel's tabs are whole, one on each line below 1024px, the Call button under them at every width, and a count that comes moves neither", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Large tabs");
  await page.goto("/");
  await expect(sideTab(page, "Attention")).toBeVisible();
  const placed = async () => {
    const attention = await boxOf(sideTab(page, "Attention"));
    const agent = await boxOf(sideTab(page, "Agent"));
    return { attention: { x: attention.x, y: attention.y }, agent: { x: agent.x, y: agent.y } };
  };
  const without = new Map<number, Awaited<ReturnType<typeof placed>>>();
  for (const [width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await drawn(page);
    without.set(width, await placed());
  }

  await overdueTasks(page, id, ["Pay the rent", "Renew the passport"]);
  await expect(sideTab(page, "Attention").locator(".badge")).toContainText("2");
  for (const [width, inset, lines] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await drawn(page);
    for (const shown of ["Attention", "Conversation"] as const) {
      await sideTab(page, shown === "Attention" ? "Attention" : "Agent").click();
      // Its tabs are placed in the frame that first shows them.
      await drawn(page);
      const panel = await boxOf(column(page, shown));
      const attention = await boxOf(sideTab(page, "Attention"));
      const agent = await boxOf(sideTab(page, "Agent"));
      const at = `at ${width}px, ${shown} shown`;
      if (lines === 2)
        expect(agent.y, `the Agent tab under Attention's ${at}`).toBeGreaterThanOrEqual(
          attention.y + attention.height,
        );
      else expect(agent.y, `both tabs on one line ${at}`).toBe(attention.y);
      const tabs = await boxOf(sideTabs(page));
      expect(tabs.x, `the tabs' start ${at}`).toBeCloseTo(panel.x + inset, 0);
      expect(tabs.x + tabs.width, `the tabs' end ${at}`).toBeLessThanOrEqual(
        panel.x + panel.width - inset + 0.5,
      );
      // On one line the Attention tab grows by its count, and the Agent's stands after it.
      const { attention: first, agent: second } = await placed();
      const then = without.get(width);
      expect(first, `the Attention tab as with no count ${at}`).toEqual(then?.attention);
      expect(second.y, `the Agent tab's line as with no count ${at}`).toBe(then?.agent.y);
    }
    // The Call button keeps its line under both.
    const call = await boxOf(
      column(page, "Conversation").getByRole("button", { name: /^Start a Call/ }),
    );
    const tabs = await boxOf(sideTabs(page));
    expect(call.y, `the Call button under the tabs at ${width}px`).toBeGreaterThanOrEqual(
      tabs.y + tabs.height,
    );
  }
});

test("with the browser's text at 24px at least, a Task's page open over Attention begins under the tabs, and Attention's rows run past nothing", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Large rows");
  const title = "Pay the rent";
  await overdueTasks(page, id, [title, "Renew-the-passport-before-the-summer-with-no-space-in-it"]);
  await page.goto("/");
  const attention = column(page, "Attention");
  const row = attention.getByRole("button", { name: opensPage(title) });
  await expect(row).toBeVisible();
  for (const [width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await expect(async () => {
      expect(await spills(page, attention.locator(".peer-body")), `at ${width}px`).toEqual([]);
    }).toPass();
    await row.click();
    const back = attention.locator(".inspector-back");
    await expect(back).toBeVisible();
    const agent = await boxOf(sideTab(page, "Agent"));
    await expect(async () => {
      const pageBox = await boxOf(attention.locator(".inspector"));
      expect(pageBox.y, `the page under the tabs at ${width}px`).toBeGreaterThanOrEqual(
        agent.y + agent.height,
      );
    }).toPass();
    await back.click();
    await expect(back).toBeHidden();
  }
});
