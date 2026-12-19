import {
  atTextSize,
  boxOf,
  callDeploymentTool,
  contextOfOwn,
  expect,
  onPhone,
  openSettings,
  test,
} from "./fixtures.ts";

// Changes' "Made by" (section 8.6; DESIGN.md, the One Line Rule) is never wider than the column: a
// longer choice is cut in the closed field, and whole in its list.

/** Wider than Settings' 720px column at twice the text size, and than a phone at its own. */
const LONG_NAME = "An agent with a long name that reads the whole Journal every morning";

test("“Made by” ends inside the column with a Connection of a long name, at twice the text size too, and offers it by its whole name", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Made by");
  const named = `${LONG_NAME} ${crypto.randomUUID().slice(0, 8)}`;
  await callDeploymentTool(page, "create_connection", {
    name: named,
    context_id: id,
    reading_only: false,
  });
  await page.goto("/");
  const changes = await openSettings(page, "Changes");
  const madeBy = changes.getByRole("combobox", { name: "Made by", exact: true });
  await expect(madeBy.getByRole("option", { name: named, exact: true })).toBeAttached();

  const fits = async (at: string) => {
    const column = await boxOf(changes);
    const field = await boxOf(madeBy);
    expect(field.x, `${at}: the field's start`).toBeGreaterThanOrEqual(column.x);
    expect(field.x + field.width, `${at}: the field's end`).toBeLessThanOrEqual(
      column.x + column.width,
    );
    expect(
      // What scrolls is the box the section is in.
      await changes.evaluate(({ parentElement: scrolls }) =>
        scrolls ? scrolls.scrollWidth - scrolls.clientWidth : null,
      ),
      `${at}: the section, sideways`,
    ).toBe(0);
  };
  const sizes = onPhone(testInfo)
    ? [
        { width: 390, height: 844 },
        { width: 320, height: 640 },
      ]
    : [{ width: 1280, height: 800 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await fits(`${size.width}px, as it opens`);
  }
  // Chosen, its name is what the closed field shows.
  await madeBy.selectOption({ label: named });
  await expect(changes.getByText(/here in the last 90 days\.$/)).toBeVisible();
  await expect(madeBy.getByRole("option", { selected: true })).toHaveText(named);
  for (const size of sizes) {
    await page.setViewportSize(size);
    await fits(`${size.width}px, narrowed to it`);
  }
  await atTextSize(changes, 32);
  await fits(`${page.viewportSize()?.width}px, at twice the text size`);
});
