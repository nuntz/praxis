import {
  callDeploymentTool,
  contextOfOwn,
  enterSearch,
  expect,
  openJournal,
  test,
} from "./fixtures.ts";

// The Author chip's picker's choices are moved along by Up and Down, Home and End, as a menu's are
// (sections 8.4 and 8.11), so a long list of Connections is not a long run of Tabs. Tab still
// reaches each choice.

test("in the Author picker, Up and Down move the focus along its choices, and Home and End to its first and last", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const context = await contextOfOwn(page, testInfo, "Author keys");
  const names = [`Scribe ${tag}`, `Helper ${tag}`];
  for (const name of names) {
    await callDeploymentTool(page, "create_connection", {
      name,
      context_id: context.id,
      reading_only: false,
    });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await chips.getByRole("button", { name: "Author", exact: true }).click();
  const picker = journal.getByRole("dialog", { name: "Author" });
  const choice = (name: string) => picker.getByRole("button", { name, exact: true });
  await expect(choice(names[1] as string)).toBeVisible();
  await expect(choice("You")).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(choice("The Agent")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(choice("Any Connection")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(choice(names[0] as string)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(choice("Any Connection")).toBeFocused();
  await page.keyboard.press("End");
  await expect(choice(names[1] as string)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(choice("You")).toBeFocused();
  // Tab reaches the next choice as before.
  await page.keyboard.press("Tab");
  await expect(choice("The Agent")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(chips.getByRole("button", { name: "By the Agent, remove" })).toBeFocused();
});
