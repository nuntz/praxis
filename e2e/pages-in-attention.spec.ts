import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  accepted,
  asTallAsItsWords,
  atTextSize,
  boxOf,
  callContextTool,
  callDeploymentTool,
  contextOfOwn,
  contextWith,
  dayAfter,
  expect,
  holdAnswers,
  makeContext,
  markDay,
  onPhone,
  opensPage,
  settled,
  test,
  todayOf,
} from "./fixtures.ts";

// A Task's or a Project's page pushed inside Attention keeps the frame of the column it covers: its
// header as high as a peer's, Back at the column's inset, a hairline under the header once the page
// is scrolled, and on a phone the ground under its boxes (DESIGN.md, Spacing).

/** Rule, in light: the hairline under a header while what is under it is scrolled. */
const RULE = "rgb(213, 217, 224)";
/** No colour: the hairline's border at the top, there but not drawn. */
const NONE = "rgba(0, 0, 0, 0)";
/** Ground, in light: the phone's screen behind its column. */
const GROUND = "rgb(236, 238, 242)";
/** Surface, in light: a box on the ground. */
const SURFACE = "rgb(255, 255, 255)";

/**
 * The page shown over Attention holds the column's frame: a header as high as a peer's, Back at the
 * column's inset (44px high on a phone, 40px with a mouse), an edge under the header only once scrolled, and on a phone
 * its boxes on surface over the ground.
 */
async function holdsTheFrame(page: Page, testInfo: TestInfo, name: string, back: string) {
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const shown = attention.getByRole("dialog", { name });
  const backButton = shown.getByRole("button", { name: back, exact: true });
  await expect(backButton).toBeVisible();

  const column = await boxOf(attention);
  const header = await boxOf(shown.locator("header"));
  const backBox = await boxOf(backButton);
  // On a phone Attention's own header, under the page, is the peers' header; wider, the Journal's.
  const peer = onPhone(testInfo)
    ? attention
    : page.getByRole("region", { name: "Journal", exact: true });
  const peers = await boxOf(peer.locator(".peer-header"));
  const title = await boxOf(peer.getByRole("heading", { level: 2 }));
  expect(header.height, name).toBeCloseTo(peers.height, 0);
  if (onPhone(testInfo)) {
    expect(backBox.x - column.x, name).toBeCloseTo(16, 0);
    expect(backBox.height, name).toBeGreaterThanOrEqual(44);
  } else {
    expect(header.height, name).toBeCloseTo(72, 0);
    expect(backBox.x - column.x, name).toBeCloseTo(20, 0);
    // A desktop's control with a mouse, 40px high, on the header's own line.
    expect(backBox.height, `${name}'s Back`).toBe(40);
  }
  // Back stands on the peers' line, centred where their titles are.
  expect(backBox.y + backBox.height / 2, name).toBeCloseTo(title.y + title.height / 2, 0);

  const scroller = shown.locator(".inspector-page");
  await expect(scroller, name).toHaveCSS("border-top-color", NONE);
  await scroller.evaluate((element) => element.scrollTo(0, 120));
  await expect(scroller, name).toHaveCSS("border-top-color", RULE);
  await scroller.evaluate((element) => element.scrollTo(0, 0));
  await expect(scroller, name).toHaveCSS("border-top-color", NONE);

  if (onPhone(testInfo)) {
    await expect(attention.locator(".inspector"), name).toHaveCSS("background-color", GROUND);
    await expect(shown.locator(".inspector-group").first(), name).toHaveCSS(
      "background-color",
      SURFACE,
    );
  }
}

test("a Task's page, a Project's and a Task's opened from it keep the column's header, inset and scroll edge", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  // Short, so each page scrolls under its header.
  await page.setViewportSize({ width: onPhone(testInfo) ? 412 : 1280, height: 520 });
  const loose = "Oil the hinges";
  const held = "Fix the gate";
  await contextWith(page, testInfo, [loose, held], { name: "Garden", holds: [held] });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });

  await attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: opensPage(loose) })
    .click();
  await holdsTheFrame(page, testInfo, loose, "Back to Attention");
  await attention.getByRole("button", { name: "Back to Attention", exact: true }).click();

  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Garden") })
    .click();
  await holdsTheFrame(page, testInfo, "Garden", "Back to Attention");

  await attention
    .getByRole("dialog", { name: "Garden" })
    .getByRole("button", { name: opensPage(held) })
    .click();
  await holdsTheFrame(page, testInfo, held, "Back to Garden");
});

test("each page over Attention has a heading under Attention's, a row's open button its own name, and a finished Task's page says Finished", async ({
  page,
}, testInfo) => {
  const [dishes, shelf] = ["Wash the dishes", "Fix the shelf"];
  const { id, tasks } = await contextWith(page, testInfo, [dishes, shelf], { name: "Kitchen" });
  await callContextTool(page, id, "finish_task", { id: tasks[1]?.id });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(attention.getByRole("heading", { level: 2, name: "Attention" })).toBeVisible();

  // The round control keeps the name, and the button that opens the page is named for opening.
  const projects = attention.getByRole("region", { name: "Projects", exact: true });
  const kitchenRow = projects.getByRole("button", { name: opensPage("Kitchen") });
  // Its name says every word it shows, the mark it leads with too (WCAG 2.5.3).
  await expect(kitchenRow).toHaveAccessibleName("Open “Kitchen”, 1 actionable");
  // Its description says every other mark, so the one it leads with is heard once.
  await expect(kitchenRow).toHaveAccessibleDescription("Project");
  await kitchenRow.click();
  const kitchen = attention.getByRole("dialog", { name: "Kitchen" });
  await expect(
    kitchen.getByRole("heading", { level: 3, name: "Kitchen", exact: true }),
  ).toHaveCount(1);
  await expect(kitchen.getByRole("heading", { level: 4, name: "Its Tasks" })).toBeVisible();
  const itsTasks = kitchen.getByRole("list", { name: "Tasks in Kitchen" });
  await expect(itsTasks.getByRole("checkbox", { name: dishes, exact: true })).toBeVisible();
  const dishesRow = itsTasks.getByRole("button", { name: opensPage(dishes) });
  await expect(dishesRow).toBeVisible();
  await expect(itsTasks.getByRole("button", { name: dishes, exact: true })).toHaveCount(0);

  // A Task's heading is there for a screen reader, its title drawn as the field it is.
  await dishesRow.click();
  const washing = attention.getByRole("dialog", { name: dishes });
  const heading = washing.getByRole("heading", { level: 3, name: dishes, exact: true });
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveClass(/visually-hidden/);
  await expect(washing.getByRole("textbox", { name: "Title" })).toHaveValue(dishes);
  await washing.getByRole("button", { name: "Back to Kitchen", exact: true }).click();

  // A finished Task's page says so in words, as a Dropped one's does.
  await itsTasks.getByRole("button", { name: opensPage(shelf) }).click();
  const fixing = attention.getByRole("dialog", { name: shelf });
  await expect(fixing.getByRole("checkbox", { name: shelf, exact: true })).toBeChecked();
  await expect(fixing.getByText("Finished", { exact: true })).toBeVisible();
});

test("a Project's page's marks are heard apart, as a Task's are, while drawn apart by their gap alone", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Porch");
  const today = await todayOf(page, id);
  const due = dayAfter(today, 3);
  // Due, and with no open Task, so its page shows three marks.
  await callContextTool(page, id, "create_project", { name: "Porch", due_date: due });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Porch") })
    .click();
  const porch = attention.getByRole("dialog", { name: "Porch" });
  const marks = porch.locator(".inspector-marks");
  const dueMark = `Due ${markDay(due, today)}`;
  // A comma between each, heard and not drawn, and none after the last (SPEC 8.3).
  await expect(marks).toMatchAriaSnapshot(
    `- paragraph: Project, ${dueMark}, Needs a next Task or finishing`,
  );
  // What is drawn is each mark alone, with no comma of its own.
  await expect(marks.locator(".task-mark")).toHaveText([
    "Project",
    dueMark,
    "Needs a next Task or finishing",
  ]);
  // Ended on the page as it stays, slid in, for the accessibility check.
  await settled(porch);
});

test("a page opened from a Newly actionable row says why it came up, as its row does, and one opened from its Project's page does not", async ({
  page,
}, testInfo) => {
  const [paint, primer] = ["Paint the fence", "Buy the primer"];
  const { id, tasks } = await contextWith(page, testInfo, [paint, primer], { name: "Fence" });
  const [painting, buying] = tasks;
  const on = { kind: "task", id: buying?.id };
  await callContextTool(page, id, "wait_on", { id: painting?.id, on });
  await callContextTool(page, id, "stop_waiting", { id: painting?.id, on });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });

  const newly = attention.getByRole("region", { name: "Newly actionable", exact: true });
  const row = newly.getByRole("button", { name: opensPage(paint) });
  const cameUp = await row.getByText(/^Wait ended /).textContent();
  expect(cameUp).toMatch(/^Wait ended \S/);
  await row.click();
  const opened = attention.getByRole("dialog", { name: paint });
  await expect(opened.getByText(cameUp ?? "", { exact: true })).toBeVisible();
  await opened.getByRole("button", { name: "Back to Attention", exact: true }).click();

  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Fence") })
    .click();
  await attention
    .getByRole("dialog", { name: "Fence" })
    .getByRole("button", { name: opensPage(paint) })
    .click();
  await expect(opened.getByRole("textbox", { name: "Title" })).toHaveValue(paint);
  await expect(opened.getByText(/^Wait ended/)).toHaveCount(0);
});

test("a Task's or a Project's page whose record is deleted elsewhere closes, and says it is in the Trash with Restore", async ({
  page,
}, testInfo) => {
  const lamp = "Mend the lamp";
  const { id, project, tasks } = await contextWith(page, testInfo, [lamp], { name: "Lights" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const projectRow = attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Lights") });

  // A Task's page opened from its Project's page goes back to that page, which no longer lists it.
  await projectRow.click();
  const lights = attention.getByRole("dialog", { name: "Lights" });
  await lights.getByRole("button", { name: opensPage(lamp) }).click();
  const mending = attention.getByRole("dialog", { name: lamp });
  await expect(mending.getByRole("textbox", { name: "Title" })).toHaveValue(lamp);
  await callContextTool(page, id, "delete_task", { id: tasks[0]?.id });
  await expect(lights.getByText("No Tasks yet.")).toBeVisible();
  await expect(mending).toHaveCount(0);
  await expect(attention.getByText("No such Task in this Context.")).toHaveCount(0);

  await callContextTool(page, id, "delete_project", { id: project?.id });
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  const said = attention.getByRole("status").filter({ hasText: "Lights" });
  await expect(said).toHaveText("Lights is in the Trash. Its Tasks stay, in no Project. Restore");
  await expect(said.getByRole("button", { name: "Restore" })).toBeFocused();
  await accepted(page, "restore", () => said.getByRole("button", { name: "Restore" }).click());
  await expect(projectRow).toBeVisible();

  // A Task's page opened from Attention itself.
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "More errands",
    tasks: [{ title: "Oil the lock" }],
  });
  const lockRow = attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: opensPage("Oil the lock") });
  await lockRow.click();
  const oiling = attention.getByRole("dialog", { name: "Oil the lock" });
  await expect(oiling.getByRole("textbox", { name: "Title" })).toHaveValue("Oil the lock");
  await callContextTool(page, id, "delete_task", { id: record.tasks[0].id });
  await expect(oiling).toHaveCount(0);
  const lockSaid = attention.getByRole("status").filter({ hasText: "Oil the lock" });
  await expect(lockSaid).toHaveText("“Oil the lock” is in the Trash. Restore");
  await accepted(page, "restore", () => lockSaid.getByRole("button", { name: "Restore" }).click());
  await expect(lockRow).toBeVisible();
});

test("a Task's page whose Task moved with its Entry to another Context closes, and says it is no longer in this one, with no Restore", async ({
  page,
}, testInfo) => {
  const hinge = "Oil the hinge";
  const { id, tasks } = await contextWith(page, testInfo, [hinge]);
  const elsewhere = await makeContext(page, {
    name: `Elsewhere ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "plum",
  });
  const { origin_entry } = await callContextTool(page, id, "get_task", { id: tasks[0]?.id });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage(hinge) }).click();
  const oiling = attention.getByRole("dialog", { name: hinge });
  await expect(oiling.getByRole("textbox", { name: "Title" })).toHaveValue(hinge);

  // Moved with its Entry from elsewhere, as from another tab.
  const record = { kind: "entry", id: origin_entry };
  const { unit } = await callContextTool(page, id, "get_move_unit", record);
  await callDeploymentTool(page, "move_record", {
    from: id,
    to: elsewhere.id,
    record,
    unit: (unit as { id: string }[]).map((moving) => moving.id),
  });
  await expect(oiling).toHaveCount(0);
  const said = attention.getByRole("status").filter({ hasText: hinge });
  await expect(said).toHaveText(`“${hinge}” is no longer in this Context.`);
  await expect(said.getByRole("button")).toHaveCount(0);
  await expect(attention.getByText("No such Task in this Context.")).toHaveCount(0);
});

test.describe(() => {
  // Its routes stand in for the server's answers, and a request from a page the service worker
  // controls goes past them once it has claimed the page, as it may by then under load.
  test.use({ serviceWorkers: "block" });

  test("a change refused on a page stays said as reads land and fail, until the person's next change from the pages or the page is no longer shown", async ({
    page,
  }, testInfo) => {
    const lamp = "Mend the lamp";
    const bulb = "Change the bulb";
    const { id, tasks } = await contextWith(page, testInfo, [lamp, bulb], { name: "Lights" });
    const call = (tool: string, input: unknown) => callContextTool(page, id, tool, input);
    const [mending, changing] = tasks.map((task) => task.id);
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    // One page is shown at a time here, whatever its title says by then.
    const shown = attention.getByRole("dialog");
    const lights = attention.getByRole("dialog", { name: "Lights" });
    const lampRow = lights.getByRole("button", { name: opensPage(lamp) });
    const alert = shown.getByRole("alert");
    const title = shown.getByRole("textbox", { name: "Title" });
    const drop = shown.getByRole("button", { name: /^Drop/ });
    const refused = "Not dropped, for this journey.";
    const refuse = (tool: string) =>
      page.route(
        new RegExp(`/tools/${tool}$`),
        (route) =>
          route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
        { times: 1 },
      );
    // Every read of a Task fails while it is routed, since the Journal may read it too.
    const failedRead = "Not read, for this journey.";
    const readsOfTask = /\/tools\/get_task$/;
    const failReadsOfTask = () =>
      page.route(readsOfTask, (route) =>
        route.fulfill({ json: { ok: false, error: { code: "refused", message: failedRead } } }),
      );

    await attention
      .getByRole("region", { name: "Projects", exact: true })
      .getByRole("button", { name: opensPage("Lights") })
      .click();
    await lampRow.click();
    await refuse("drop_task");
    await drop.click();
    await expect(alert).toHaveText(refused);

    // A change made elsewhere is read, and leaves what the Drop was told.
    await call("rename_task", { id: mending, title: `${lamp} again` });
    await expect(title).toHaveValue(`${lamp} again`);
    await expect(alert).toHaveText(refused);

    // A read that fails says so; the next read shown ends what it said, and the refusal is said
    // again.
    await failReadsOfTask();
    await call("rename_task", { id: mending, title: `${lamp} once more` });
    await expect(alert).toHaveText(failedRead);
    await page.unroute(readsOfTask);
    await call("rename_task", { id: mending, title: lamp });
    await expect(title).toHaveValue(lamp);
    await expect(alert).toHaveText(refused);

    // Back to the Project's page ends both what the Drop was told and what a read of the Task
    // found, said on the Task's page alone: the Project's page says neither while its read is out.
    await failReadsOfTask();
    await call("rename_task", { id: changing, title: `${bulb} soon` });
    await expect(alert).toHaveText(failedRead);
    const readsOfProject = await holdAnswers(page, "get_project");
    await shown.getByRole("button", { name: "Back to Lights", exact: true }).click();
    await expect(lampRow).toBeVisible();
    await readsOfProject.sent({});
    await expect(alert).toHaveCount(0);
    await readsOfProject.stop();
    await page.unroute(readsOfTask);

    // A finish from a row on the Project's page is the person's next change, and ends a refusal.
    await refuse("drop_project");
    await drop.click();
    await expect(alert).toHaveText(refused);
    await accepted(page, "finish_task", () =>
      lights.getByRole("checkbox", { name: `${bulb} soon`, exact: true }).click(),
    );
    await expect(alert).toHaveCount(0);

    // So is a finish from a Task's own round control, kept Unsent with no network.
    await lampRow.click();
    await expect(title).toHaveValue(lamp);
    await page.context().setOffline(true);
    await drop.click();
    await expect(alert).toHaveText("Praxis could not be reached: this needs the network.");
    await shown.getByRole("checkbox", { name: lamp, exact: true }).click();
    await expect(shown.getByRole("checkbox", { name: lamp, exact: true })).toBeChecked();
    await expect(alert).toHaveCount(0);
    const finished = page.waitForResponse(/\/tools\/finish_task$/);
    await page.context().setOffline(false);
    expect((await (await finished).json()).ok).toBe(true);
  });

  test("a Task row's round control on a Project's page keeps the focus while its finish or Reopen is on its way, busy and sending nothing more, so x finishes it and x again reopens it", async ({
    page,
  }, testInfo) => {
    const hinge = "Oil the hinge";
    await contextWith(page, testInfo, [hinge], { name: "Shed" });
    const sent = callsTo(page, ["finish_task", "reopen_task"]);
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    await attention
      .getByRole("region", { name: "Projects", exact: true })
      .getByRole("button", { name: opensPage("Shed") })
      .click();
    const shed = attention.getByRole("dialog", { name: "Shed" });
    const round = shed.getByRole("checkbox", { name: hinge, exact: true });
    await round.focus();

    const finishes = await holdAnswers(page, "finish_task");
    await page.keyboard.press("x");
    await finishes.sent({});
    await expect(round).toBeFocused();
    await expect(round).toHaveAttribute("aria-busy", "true");
    // A second press while the finish is on its way sends nothing more.
    await page.keyboard.press("x");
    await page.keyboard.press("Space");
    await finishes.stop();
    // Checked once the Project's read brings the Task finished.
    await expect(round).toBeChecked();
    await expect(round).not.toHaveAttribute("aria-busy");
    await expect(round).toBeFocused();
    expect(sent).toEqual({ finish_task: 1, reopen_task: 0 });

    await accepted(page, "reopen_task", () => page.keyboard.press("x"));
    await expect(round).not.toBeChecked();
    await expect(round).toBeFocused();
    expect(sent).toEqual({ finish_task: 1, reopen_task: 1 });
    await settled(shed);
  });

  test("a Task page's round control keeps the focus while its finish is on its way, busy and sending nothing more, and once it is in", async ({
    page,
  }, testInfo) => {
    const gate = "Paint the gate";
    await contextWith(page, testInfo, [gate]);
    const sent = callsTo(page, ["finish_task", "reopen_task"]);
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    await attention
      .getByRole("region", { name: "Loose", exact: true })
      .getByRole("button", { name: opensPage(gate) })
      .click();
    const gated = attention.getByRole("dialog", { name: gate });
    const round = gated.getByRole("checkbox", { name: gate, exact: true });
    await round.focus();

    const finishes = await holdAnswers(page, "finish_task");
    await page.keyboard.press("Space");
    await finishes.sent({});
    await expect(round).toBeFocused();
    await expect(round).toHaveAttribute("aria-busy", "true");
    await page.keyboard.press("Space");
    await finishes.stop();
    await expect(round).toBeChecked();
    await expect(round).not.toHaveAttribute("aria-busy");
    await expect(round).toBeFocused();
    expect(sent).toEqual({ finish_task: 1, reopen_task: 0 });
    await settled(gated);
  });

  test("a finish refused from an Attention row leaves the focus on its round control, never on nothing", async ({
    page,
  }, testInfo) => {
    const shelf = "Fix the shelf";
    await contextWith(page, testInfo, [shelf]);
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    const round = attention
      .getByRole("region", { name: "Loose", exact: true })
      .getByRole("checkbox", { name: shelf, exact: true });
    const refused = "Not finished, for this journey.";
    await page.route(
      /\/tools\/finish_task$/,
      (route) =>
        route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
      { times: 1 },
    );
    await round.focus();
    await page.keyboard.press("x");
    await expect(attention.getByRole("alert")).toHaveText(refused);
    await expect(round).not.toBeChecked();
    await expect(round).toBeFocused();
  });
});

/** How many calls each of these tools has been sent from the page since. */
function callsTo<Tool extends string>(page: Page, tools: Tool[]): Record<Tool, number> {
  const counts = Object.fromEntries(tools.map((tool) => [tool, 0])) as Record<Tool, number>;
  page.on("request", (request) => {
    const tool = request.url().match(/\/tools\/([a-z_]+)$/)?.[1] as Tool | undefined;
    if (tool !== undefined && tool in counts) counts[tool]++;
  });
  return counts;
}

test("Back or Escape from a Task's page opened from a Project's page puts the focus on its row there, and Escape in the title first puts the title back", async ({
  page,
}, testInfo) => {
  const bulb = "Change the bulb";
  const { id, tasks } = await contextWith(page, testInfo, [bulb], { name: "Porch" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Porch") })
    .click();
  const porch = attention.getByRole("dialog", { name: "Porch" });
  const row = porch.getByRole("button", { name: opensPage(bulb) });
  const changing = attention.getByRole("dialog", { name: bulb });

  await row.click();
  await changing.getByRole("button", { name: "Back to Porch", exact: true }).click();
  await expect(row).toBeFocused();

  // Escape in the title with a change typed puts the title back, and the page stays.
  await row.click();
  const title = changing.getByRole("textbox", { name: "Title" });
  await title.focus();
  await page.keyboard.press("End");
  await page.keyboard.type(" twice");
  await expect(title).toHaveValue(`${bulb} twice`);
  await page.keyboard.press("Escape");
  await expect(title).toHaveValue(bulb);
  await expect(changing).toBeVisible();
  // The title put back is in a field made anew, which keeps the focus the field had.
  await expect(title).toBeFocused();
  // A second Escape goes back, to the row on the Project's page.
  await page.keyboard.press("Escape");
  await expect(changing).toHaveCount(0);
  await expect(row).toBeFocused();

  // The row keeps the focus as a change made elsewhere is read into the Project's page.
  await callContextTool(page, id, "rename_task", { id: tasks[0]?.id, title: "Change the bulbs" });
  const renamed = porch.getByRole("button", { name: opensPage("Change the bulbs") });
  await expect(renamed).toBeVisible();
  await expect(renamed).toBeFocused();
});

test("on a 320px phone a Task's page keeps its date fields inside their group", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone is this narrow.");
  await page.setViewportSize({ width: 320, height: 640 });
  const { id } = await contextOfOwn(page, testInfo, "Narrow");
  await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: "Sweep" }],
  });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Sweep") }).click();
  const opened = attention.getByRole("dialog", { name: "Sweep" });
  const due = opened.getByLabel("Due Date", { exact: true });
  const defer = opened.getByLabel("Defer Date", { exact: true });
  await expect(defer).toBeVisible();
  // The page's first group holds its dates.
  const group = await boxOf(opened.locator(".inspector-group").first());
  for (const field of [due, defer]) {
    const box = await boxOf(field);
    expect(box.x).toBeGreaterThanOrEqual(group.x);
    expect(box.x + box.width).toBeLessThanOrEqual(group.x + group.width);
  }
});

/** The narrowest phone a journey draws at, and the phone's own width a page is opened at. */
const NARROWEST = { width: 320, height: 800 };
const OWN = { width: 390, height: 800 };

for (const [kind, named, label] of [
  ["Task", "its title", "Title"],
  ["Project", "its name", "Name"],
] as const) {
  test(`a ${kind}'s page keeps ${named} whole in its field as the width or the text size changes while open`, async ({
    page,
  }, testInfo) => {
    test.skip(!onPhone(testInfo), "The narrowest phone is the phone's Device at 320px.");
    const title = "Send the countersigned agreement to procurement before the quarter closes";
    const name = "Regional data residency for the EU, UK and Switzerland contract templates";
    const opens = kind === "Task" ? title : name;
    await page.setViewportSize(OWN);
    await contextWith(page, testInfo, [title], { name, holds: [] });
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    await attention.getByRole("button", { name: opensPage(opens) }).click();
    const shown = attention.getByRole("dialog", { name: opens });
    await settled(shown);
    const field = shown.getByRole("textbox", { name: label, exact: true });

    // At the phone's own size and width, as it always was.
    await asTallAsItsWords(field, "The field, as opened");
    const opened = await boxOf(field);

    // Drawn at 320px with twice its text size, it takes more lines and is as tall as them.
    const size = await field.evaluate((area) => Number.parseFloat(getComputedStyle(area).fontSize));
    await atTextSize(shown, size * 2);
    await page.setViewportSize(NARROWEST);
    await asTallAsItsWords(field, "The field, at 320px and twice its size");
    const large = await boxOf(field);
    expect(large.height, "the field, on more lines").toBeGreaterThan(opened.height);

    // Widened again, its words take fewer lines, and it gives the room back.
    await page.setViewportSize({ width: 600, height: 800 });
    await asTallAsItsWords(field, "The field, widened");
    expect((await boxOf(field)).height, "the field, on fewer lines").toBeLessThan(large.height);
  });
}

/**
 * The circle of a Task's round control, as drawn: by the control itself, or where the control is a
 * target wider than its circle, after it (`::after`), as a phone's Attention rows draw theirs.
 */
function circleOf(control: Locator) {
  return control.evaluate((input) => {
    const own = input.getBoundingClientRect();
    const after = getComputedStyle(input, "::after");
    if (after.content === "none" || after.content === "normal") return own;
    return {
      x: own.x + Number.parseFloat(after.left),
      y: own.y + Number.parseFloat(after.top),
      width: Number.parseFloat(after.width),
      height: Number.parseFloat(after.height),
    };
  });
}

test("on a touch screen a Task's page's round control is a 44px target, its circle where it was and a tap in its corner finishing the Task", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const title = "Water the ferns";
  await contextWith(page, testInfo, [title]);
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const opened = attention.getByRole("dialog", { name: title });
  await settled(opened);
  const control = opened.getByRole("checkbox", { name: title, exact: true });
  const field = opened.getByRole("textbox", { name: "Title", exact: true });

  // The circle, 22px, at the page's 16px gutter and 6px down the title's line, as it always sat,
  // and the title 12px after it.
  const [column, circle, titled] = [
    await boxOf(attention),
    await circleOf(control),
    await boxOf(field),
  ];
  expect(circle.width, "the circle").toBe(22);
  expect(circle.height, "the circle").toBe(22);
  expect(circle.x - column.x, "the circle, at the gutter").toBeCloseTo(16, 0);
  expect(circle.y - titled.y, "the circle, down the title's line").toBeCloseTo(6, 0);
  // The title's field reaches 4px before its words, which start 12px after the circle.
  expect(titled.x - (circle.x + circle.width), "the title, after the circle").toBeCloseTo(8, 0);

  // The target round it is 44px each way, ending where the title's field begins.
  const target = await boxOf(control);
  expect(target.width, "the round control's target").toBeGreaterThanOrEqual(44);
  expect(target.height, "the round control's target").toBeGreaterThanOrEqual(44);
  expect(target.x + target.width, "the target, before the title").toBeLessThanOrEqual(
    titled.x + 0.5,
  );

  // A tap in its corner, under the circle in the gutter, finishes the Task.
  await control.tap({ position: { x: 2, y: 42 } });
  await expect(control).toBeChecked();
});
