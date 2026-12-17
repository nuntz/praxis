import type { Locator } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// A name with no space in it, as a Project's or a Connection's can be, breaks where it would run
// past the column in the count and in Nothing found's lines, at every width (DESIGN.md, the One
// Line Rule: "Anything else wraps where it would run past").

test("a Project named with one long word breaks inside the column, in the count and in Nothing found's lines", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().replaceAll("-", "");
  const context = await contextOfOwn(page, testInfo, "Long names");
  const call = (tool: string, input: unknown) => callContextTool(page, context.id, tool, input);
  // Longer than the column at a desktop's width, with no space to wrap at.
  const name = `Kitchenandbathroomrenovation${tag}${tag}${tag}`;
  const { record: project } = await call("create_project", { name });
  await call("record_entry", {
    words: `Tiles chosen ${tag}`,
    links: [{ to: { kind: "project", id: project.id } }],
  });

  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  await journal.getByRole("dialog", { name: "Project" }).getByRole("option", { name }).click();
  const found = journal.getByRole("region", { name: "Found" });
  const status = found.getByRole("status");
  const offer = found.getByRole("button", { name: "Search every Project" });

  // How far the furthest of the words drawn reaches past the column, or past the screen should a
  // line too wide widen the column, in px: none does at most 0.
  const past = async (lines: Locator) => {
    // The column's own edge, as Found's region is drawn across it.
    const column = await found.evaluate((region) => region.getBoundingClientRect().right);
    return lines.evaluateAll((shown, edge) => {
      const end = Math.min(edge, window.innerWidth);
      return Math.max(
        ...shown.map((line) => {
          const words = document.createRange();
          words.selectNodeContents(line);
          return words.getBoundingClientRect().right - end;
        }),
      );
    }, column);
  };

  const widths = onPhone(testInfo) ? [320, 390] : [1280];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    const at = `at ${width}px`;

    // The count, with no words and with words.
    await field.fill("");
    await expect(status).toHaveText(`Everything in ${name}, newest first`);
    expect.soft(await past(status.getByRole("paragraph")), at).toBeLessThanOrEqual(0);
    await field.fill("tiles");
    await expect(status).toHaveText(`Found 1 in ${name}`);
    expect.soft(await past(status.getByRole("paragraph")), at).toBeLessThanOrEqual(0);

    // Nothing found, its line saying what the chip keeps out, and its offer.
    await field.fill("nowhere");
    await expect(status).toContainText(`Only what is in ${name} is searched.`);
    await expect(offer).toBeVisible();
    expect.soft(await past(status.getByRole("paragraph").or(offer)), at).toBeLessThanOrEqual(0);
  }
});
