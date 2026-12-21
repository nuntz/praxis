import type { Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  expect,
  onPhone,
  opensPage,
  spills,
  test,
} from "./fixtures.ts";

// The side panel's head and Attention's rows with the browser's own minimum font size at 24px, the
// largest Chrome's settings offer, so every word on the screen is drawn at 24px at least (section
// 8.1). It is the one text setting of Chrome's that reaches Praxis, whose type is in px: its "Font
// size" changes rem alone. The desktop's Device sets each width.

test.use({
  launchOptions: async ({ launchOptions }, use) => {
    const args = [...(launchOptions.args ?? []), "--blink-settings=minimumFontSize=24"];
    await use({ ...launchOptions, args });
  },
});

test.beforeEach(({ page: _ }, testInfo) => {
  test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
});

/** Each width with a side panel of its own, and the panel's inset there. */
const WIDTHS = [
  [720, 20],
  [768, 20],
  [1024, 28],
  [1280, 28],
] as const;

const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const sideTabs = (page: Page) => page.getByRole("navigation", { name: "Side panel" });
const sideTab = (page: Page, tab: "Attention" | "Agent") =>
  sideTabs(page).getByRole("button", { name: new RegExp(`^${tab}`) });

/** A Context of the journey's own with this many Tasks, each due long ago. */
async function withOverdue(page: Page, id: string, titles: string[]) {
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: titles.map((title) => ({ title })),
  });
  for (const task of record.tasks as { id: string }[]) {
    await callContextTool(page, id, "set_task_dates", { id: task.id, due_date: "2020-01-06" });
  }
}

test("with the browser's text at 24px at least, each of the side panel's tabs takes a line of its own, whole, and a count that comes moves neither", async ({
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
    without.set(width, await placed());
  }

  await withOverdue(page, id, ["Pay the rent", "Renew the passport"]);
  await expect(sideTab(page, "Attention").locator(".badge")).toContainText("2");
  for (const [width, inset] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    for (const shown of ["Attention", "Conversation"] as const) {
      await sideTab(page, shown === "Attention" ? "Attention" : "Agent").click();
      const panel = await boxOf(column(page, shown));
      const attention = await boxOf(sideTab(page, "Attention"));
      const agent = await boxOf(sideTab(page, "Agent"));
      const at = `at ${width}px, ${shown} shown`;
      expect(agent.y, `the Agent tab under Attention's ${at}`).toBeGreaterThanOrEqual(
        attention.y + attention.height,
      );
      const tabs = await boxOf(sideTabs(page));
      expect(tabs.x, `the tabs' start ${at}`).toBeCloseTo(panel.x + inset, 0);
      expect(tabs.x + tabs.width, `the tabs' end ${at}`).toBeLessThanOrEqual(
        panel.x + panel.width - inset + 0.5,
      );
      expect(await placed(), `the tabs as with no count ${at}`).toEqual(without.get(width));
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

test("with the browser's text at 24px at least, a Task's page open over Attention begins under both tabs, and Attention's rows run past nothing", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Large rows");
  const title = "Pay the rent";
  await withOverdue(page, id, [title, "Renew-the-passport-before-the-summer-with-no-space-in-it"]);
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
