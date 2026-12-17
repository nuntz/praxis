import {
  boxOf,
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  opensPage,
  settled,
  test,
} from "./fixtures.ts";

// Search's targets by the 44px Rule (section 8.11): with a mouse or a trackpad alone the field's
// clear button is 36px, as a field's own icon button, with its tooltip, and the range's two days
// and a chip's picker's find field are 40px, full-size controls; on a touch screen each is 44px.

test("the clear button, the range's two days and a chip's picker's find field are a mouse's size on a desktop and a finger's on a phone", async ({
  page,
}, testInfo) => {
  const phone = onPhone(testInfo);
  await contextOfOwn(page, testInfo, "Targets");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });

  // Each held on its own, so one that falls short shows the others too.
  // The clear button: an icon standing alone, named, with its tooltip saying the same.
  await field.fill("lantern");
  const clear = journal.getByRole("button", { name: "Clear the words", exact: true });
  await expect.soft(clear).toHaveAttribute("title", "Clear the words");
  const round = phone ? 44 : 36;
  expect
    .soft(await boxOf(clear), "The clear button")
    .toMatchObject({ width: round, height: round });

  const full = phone ? 44 : 40;
  // The range's two days.
  await chips.getByRole("button", { name: "Any time", exact: true }).click();
  const time = journal.getByRole("dialog", { name: "Time" });
  for (const end of ["From", "To"]) {
    expect.soft((await boxOf(time.getByLabel(end, { exact: true }))).height, end).toBe(full);
  }
  await page.keyboard.press("Escape");
  await expect(time).toBeHidden();

  // A chip's picker's find field.
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  const finder = journal
    .getByRole("dialog", { name: "Project" })
    .getByRole("combobox", { name: "Find a Project" });
  await expect(finder).toBeFocused();
  expect.soft((await boxOf(finder)).height, "The find field").toBe(full);
});

test("with a mouse, a Task's page's find field stays as it was, Search's own grown alone", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only the desktop's Device has a mouse alone.");
  const { id } = await contextOfOwn(page, testInfo, "Task picker");
  await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: "Sweep the yard" }],
  });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("button", { name: opensPage("Sweep the yard") })
    .first()
    .click();
  const opened = attention.getByRole("dialog", { name: "Sweep the yard" });
  await settled(opened);
  await opened.getByRole("button", { name: /^Project/ }).click();
  const finder = opened.getByRole("combobox", { name: "Find a Project" });
  await expect(finder).toBeVisible();
  // Its page slid in, so the accessibility check sees it as it stays.
  await settled(opened);
  expect((await boxOf(finder)).height, "A Task's page's find field").toBe(36);
});
