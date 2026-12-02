import type { Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  pickTime,
  test,
} from "./fixtures.ts";

// The Project chip narrows search to a Project, with words or without, and a Project found leads
// into it (section 8.4). Its picker is the composer's `#` picker, offering Projects alone, the
// Finished and Dropped ones marked. With no words, a Project lists everything in it, newest first.

const DAY = 24 * 60 * 60 * 1000;

/** A Context of this journey's own, its Projects and the Entries and Tasks in them. */
async function contextWithProjects(page: Page, testInfo: TestInfo) {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const context = await contextOfOwn(page, testInfo, "Projects");
  const call = async (tool: string, input: unknown) =>
    callContextTool(page, context.id, tool, input);
  const project = async (name: string) => (await call("create_project", { name })).record;
  const kitchen = await project(`Kitchen ${tag}`);
  const garden = await project(`Garden ${tag}`);
  const attic = await project(`Attic ${tag}`);
  await call("finish_project", { id: garden.id });
  await call("drop_project", { id: attic.id });
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
  const entry = async (words: string, input: Record<string, unknown> = {}) =>
    (await call("record_entry", { words, ...input })).record;
  await entry(`Tiles chosen a month ago ${tag}`, {
    links: [{ to: { kind: "project", id: kitchen.id } }],
    made_at: ago(40),
  });
  await entry(`Seeds sown ${tag}`, { links: [{ to: { kind: "project", id: garden.id } }] });
  // Its Task is made after it, so the Task is the newer of the two.
  const holding = await entry(`Things to order ${tag}`);
  const task = (await call("add_task", { entry_id: holding.id, title: "Order the tap" })).record;
  await call("move_task", { id: task.id, project_id: kitchen.id });
  await entry(`Paint the hall ${tag}`);
  return { tag, kitchen: kitchen.name, garden: garden.name, attic: attic.name };
}

async function openSearch(page: Page, testInfo: TestInfo) {
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  const found = journal.getByRole("region", { name: "Found" });
  return { journal, field, chips, found, excerpts: found.getByTestId("search-excerpt") };
}

test("the Project chip picks a Project as `#` does, closed ones marked, and lists everything in it newest first", async ({
  page,
}, testInfo) => {
  const { tag, kitchen, garden, attic } = await contextWithProjects(page, testInfo);
  const { journal, field, chips, found, excerpts } = await openSearch(page, testInfo);

  // The picker offers Projects alone, the closed ones marked, and never a new one.
  const projectChip = chips.getByRole("button", { name: "Project", exact: true });
  await projectChip.click();
  const picker = journal.getByRole("dialog", { name: "Project" });
  const finder = picker.getByRole("combobox", { name: "Find a Project" });
  await expect(finder).toBeFocused();
  const projects = picker.getByRole("listbox", { name: "Projects" });
  await expect(projects.getByRole("option")).toHaveText([
    `${attic} · Dropped`,
    `${garden} · Finished`,
    kitchen,
  ]);
  await finder.fill("kitch");
  await expect(projects.getByRole("option")).toHaveText([kitchen]);
  await expect(projects.getByText(/New Project/)).toHaveCount(0);
  // Holding nothing for what is typed, it says so in a status, heard once as it shows.
  await finder.fill(`nowhere ${tag}`);
  await expect(picker.getByRole("status")).toHaveText("No Project is named so.");
  await finder.fill("kitch");
  await expect(projects.getByRole("option")).toHaveText([kitchen]);
  await expect(picker.getByText("No Project is named so.")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(picker).toHaveCount(0);

  // Set, the chip says the Project, and with no words everything in it is listed, newest first.
  const kitchenChip = chips.getByRole("button", { name: `Project: ${kitchen}, remove` });
  await expect(kitchenChip).toHaveText(kitchen);
  await expect(kitchenChip).toBeFocused();
  await expect(found.getByRole("status")).toHaveText(`Everything in ${kitchen}, newest first`);
  await expect(excerpts).toHaveText([
    "Order the tap",
    `Things to order ${tag}`,
    `Tiles chosen a month ago ${tag}`,
  ]);
  await expect(found.getByRole("heading", { name: "Projects" })).toHaveCount(0);
  await expect(found.locator("mark")).toHaveCount(0);
  await expect(journal.getByRole("list", { name: "Today", exact: true })).toBeHidden();
  await expect(field).toHaveAttribute("placeholder", "Search within this Project");

  // With words, it narrows the words' list.
  await field.fill("tiles");
  await expect(excerpts).toHaveText([`Tiles chosen a month ago ${tag}`]);
  await field.fill("");
  await expect(excerpts).toHaveCount(3);

  // The Project chip and the time chip combine, the count naming the time first.
  await pickTime(page, "Today");
  await expect(found.getByRole("status")).toHaveText(
    `Everything from today in ${kitchen}, newest first`,
  );
  await expect(excerpts).toHaveText(["Order the tap", `Things to order ${tag}`]);
  await chips.getByRole("button", { name: "Time: Today, remove" }).click();

  // Lifted, with no words, nothing is asked, and on a desktop the Entries are shown again; a
  // phone keeps the search's screen until its back arrow.
  await kitchenChip.click();
  await expect(found).toHaveCount(0);
  await expect(journal.getByRole("list", { name: "Today", exact: true })).toBeVisible({
    visible: !onPhone(testInfo),
  });

  // Left open, so the accessibility check sees the picker and its choices.
  await projectChip.click();
  await expect(projects.getByRole("option")).toHaveCount(3);
});

test("tapping a Project found narrows the search to it and clears the words, a Finished one too", async ({
  page,
}, testInfo) => {
  const { tag, kitchen, garden } = await contextWithProjects(page, testInfo);
  const { journal, field, chips, found, excerpts } = await openSearch(page, testInfo);
  const projectsFound = found.getByRole("region", { name: /^Projects/ });

  await field.fill(tag);
  await projectsFound.getByRole("button", { name: new RegExp(kitchen) }).click();
  await expect(field).toHaveValue("");
  // The hit leaves the list, and the focus it held is on the chip it set.
  await expect(chips.getByRole("button", { name: `Project: ${kitchen}, remove` })).toBeFocused();
  await expect(found.getByRole("status")).toHaveText(`Everything in ${kitchen}, newest first`);
  await expect(excerpts).toHaveCount(3);

  // A Finished Project, which Attention never opens, leads somewhere too.
  await chips.getByRole("button", { name: `Project: ${kitchen}, remove` }).click();
  await field.fill(tag);
  await projectsFound.getByRole("button", { name: new RegExp(garden) }).click();
  await expect(field).toHaveValue("");
  await expect(chips.getByRole("button", { name: `Project: ${garden}, remove` })).toBeVisible();
  await expect(excerpts).toHaveText([`Seeds sown ${tag}`]);

  // Opening a hit suspends the search and shows it in the Journal, its chip kept, folded away with
  // the others, which Back brings back.
  await found.getByRole("link", { name: new RegExp(`Seeds sown ${tag}`) }).click();
  await expect(found).toHaveCount(0);
  await expect(chips).toBeHidden();
  await expect(journal.getByRole("list", { name: "Today", exact: true })).toBeVisible();
  await page.goBack();
  await expect(chips.getByRole("button", { name: `Project: ${garden}, remove` })).toBeVisible();
  await expect(found.getByRole("link", { name: new RegExp(`Seeds sown ${tag}`) })).toBeFocused();
});

test("on a desktop the field says “Search within this Project” whole beside its Esc key, focused or not", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone draws no `/` key, and the widths are the desktop's.");
  const { kitchen } = await contextWithProjects(page, testInfo);
  const { journal, field, chips } = await openSearch(page, testInfo);
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  await journal
    .getByRole("dialog", { name: "Project" })
    .getByRole("option", { name: kitchen })
    .click();
  const kitchenChip = chips.getByRole("button", { name: `Project: ${kitchen}, remove` });
  await expect(field).toHaveAttribute("placeholder", "Search within this Project");
  // The Project chip set, the search asks, so the key shown is the Esc that ends it, where the `/`
  // sits, the wider of the two.
  const keycap = field.locator("..").locator(".search-escape-key");
  // A placeholder is drawn where a script cannot measure it, so its words are measured as the
  // field's value, in the same font, and taken out again before anything is drawn or asked.
  const fits = async (when: string) => {
    const { scrollWidth, clientWidth } = await field.evaluate((input: HTMLInputElement) => {
      input.value = input.placeholder;
      const widths = { scrollWidth: input.scrollWidth, clientWidth: input.clientWidth };
      input.value = "";
      return widths;
    });
    expect(scrollWidth, when).toBeLessThanOrEqual(clientWidth);
  };

  for (const width of [1280, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    // In DESIGN.md's search field type, Body on a phone, with a mouse alone too.
    expect(
      await field.evaluate((input) => {
        const { fontSize, lineHeight } = getComputedStyle(input);
        return { fontSize, lineHeight };
      }),
      `at ${width}px`,
    ).toEqual({ fontSize: "16px", lineHeight: "23px" });
    await field.focus();
    await expect(keycap).toBeVisible();
    await fits(`focused at ${width}px`);
    // At rest, as the person reads it, the key cap shows beside it all the same.
    await kitchenChip.focus();
    await expect(field).not.toBeFocused();
    await expect(keycap).toBeVisible();
    await fits(`at rest at ${width}px`);
  }
});

test("the Project picker holding no Project for what is typed says so in a status", async ({
  page,
}, testInfo) => {
  const { tag } = await contextWithProjects(page, testInfo);
  const { journal, chips } = await openSearch(page, testInfo);
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  const picker = journal.getByRole("dialog", { name: "Project" });
  await expect(picker.getByRole("option")).toHaveCount(3);
  await picker.getByRole("combobox", { name: "Find a Project" }).fill(`nowhere ${tag}`);

  // Left so, so the accessibility check sees the line, and no choice.
  await expect(picker.getByRole("status")).toHaveText("No Project is named so.");
  await expect(picker.getByRole("option")).toHaveCount(0);
});
