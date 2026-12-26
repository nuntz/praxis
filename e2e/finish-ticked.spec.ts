import {
  accepted,
  callContextTool,
  contextWith,
  dayAfter,
  expect,
  holdAnswers,
  holdNext,
  openJournal,
  opensPage,
  test,
  todayOf,
} from "./fixtures.ts";

// A round control's finish is in before the list it was pressed in is read again, so the row is
// still there: it stays ticked until that read lands. The read is held here, since on its own
// it lands too soon after the answer for a journey to see the box between them every time.

test("a Task finished from its row in Attention stays ticked, its finish in, until Attention is read again", async ({
  page,
}, testInfo) => {
  const [fence, car] = ["Mend the fence", "Wash the car"];
  await contextWith(page, testInfo, [fence, car]);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const box = attention.getByRole("checkbox", { name: fence, exact: true });
  await expect(box).not.toBeChecked();
  const reads = await holdAnswers(page, "view_attention");
  await accepted(page, "finish_task", () => box.click());
  // Said once its answer is in, which ends the box's being busy.
  await expect(attention.getByRole("status").first()).toHaveText(`Finished “${fence}”. Reopen`);
  await expect(box).not.toHaveAttribute("aria-busy");
  await expect(box).toBeChecked();
  await expect(attention.getByRole("checkbox", { name: car, exact: true })).not.toBeChecked();

  // Reopened from the line before Attention is read, its row shows it open at once.
  await accepted(page, "reopen_task", () => page.keyboard.press("Enter"));
  await expect(attention.getByRole("status").first()).toHaveText(`Reopened “${fence}”.`);
  await expect(box).not.toBeChecked();
  await reads.stop();
  await expect(box).not.toBeChecked();
  await accepted(page, "finish_task", () => box.click());
  await expect(box).toHaveCount(0);
});

test("a Task finished from its row in the weeks ahead stays ticked there and in its row in Loose, its finish in, until each is read again", async ({
  page,
}, testInfo) => {
  const hedge = "Trim the hedge";
  const { id, tasks } = await contextWith(page, testInfo, [hedge]);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: dayAfter(await todayOf(page, id), 3),
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const box = ahead.getByRole("checkbox", { name: hedge, exact: true });
  await expect(box).not.toBeChecked();
  // Not due yet, it is Loose too, a row of its own.
  const loose = attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("checkbox", { name: hedge, exact: true });
  const reads = [
    await holdAnswers(page, "view_ahead"),
    await holdAnswers(page, "view_attention"),
  ] as const;
  await accepted(page, "finish_task", () => box.click());
  await expect(attention.getByRole("status").first()).toHaveText(`Finished “${hedge}”. Reopen`);
  await expect(box).not.toHaveAttribute("aria-busy");
  await expect(box).toBeChecked();
  await expect(loose).toBeChecked();

  for (const read of reads) await read.stop();
  await expect(box).toHaveCount(0);
  await expect(loose).toHaveCount(0);
});

test("a Task finished or reopened from its row on its Project's page shows it, the answer in, before the page is read again", async ({
  page,
}, testInfo) => {
  const paint = "Buy the paint";
  const { id, tasks } = await contextWith(page, testInfo, [paint]);
  const { record: hall } = await callContextTool(page, id, "create_project", { name: "Hall" });
  await callContextTool(page, id, "move_task", { id: tasks[0]?.id, project_id: hall.id });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Hall") }).click();
  const list = attention.getByRole("list", { name: "Tasks in Hall" });
  const box = list.getByRole("checkbox", { name: paint, exact: true });
  await expect(box).not.toBeChecked();
  const reads = await holdAnswers(page, "get_project");
  for (const [tool, ticked] of [
    ["finish_task", true],
    ["reopen_task", false],
  ] as const) {
    await accepted(page, tool, () => box.click());
    await expect(box).not.toHaveAttribute("aria-busy");
    await expect(box).toBeChecked({ checked: ticked });
  }

  // Finished on its own page, it is so on the Project's page Back returns to.
  await list.getByRole("button", { name: opensPage(paint) }).click();
  const opened = attention.getByRole("dialog", { name: paint });
  await accepted(page, "finish_task", () =>
    opened.getByRole("checkbox", { name: paint, exact: true }).click(),
  );
  await opened.getByRole("button", { name: /^Back/ }).click();
  await expect(box).toBeChecked();

  await reads.stop();
  await expect(box).toBeChecked();
});

test("a Task's page opened while a finish from its row is on its way shows it ticked, the answer in, before the page is read again", async ({
  page,
}, testInfo) => {
  const lamp = "Fix the lamp";
  await contextWith(page, testInfo, [lamp]);

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = attention.getByRole("checkbox", { name: lamp, exact: true });
  await expect(row).not.toBeChecked();
  const finish = await holdAnswers(page, "finish_task");
  const views = await holdAnswers(page, "view_attention");
  const reads = await holdAnswers(page, "get_task");
  await row.click();
  await finish.sent({});
  await attention.getByRole("button", { name: opensPage(lamp) }).click();
  const box = attention
    .getByRole("dialog", { name: lamp })
    .getByRole("checkbox", { name: lamp, exact: true });
  await expect(box).toHaveAttribute("aria-busy", "true");
  await expect(box).toBeChecked();
  await finish.stop();
  await expect(box).not.toHaveAttribute("aria-busy");
  await expect(box).toBeChecked();

  await views.stop();
  await reads.stop();
  await expect(box).toBeChecked();
});

test("a Task finished from its row shows ticked on its page and on its Project's opened after the answer, before any is read again, and a press there reopens it", async ({
  page,
}, testInfo) => {
  const door = "Paint the door";
  const { id, tasks } = await contextWith(page, testInfo, [door], { name: "Hall" });
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: await todayOf(page, id),
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = attention.getByRole("checkbox", { name: door, exact: true });
  await expect(row).not.toBeChecked();
  const reads = [
    await holdAnswers(page, "view_attention"),
    await holdAnswers(page, "get_task"),
    await holdAnswers(page, "get_project"),
  ];
  await accepted(page, "finish_task", () => row.click());
  await expect(attention.getByRole("status").first()).toHaveText(`Finished “${door}”. Reopen`);

  await attention.getByRole("button", { name: opensPage(door) }).click();
  const taskPage = attention.getByRole("dialog", { name: door });
  await expect(taskPage.getByRole("checkbox", { name: door, exact: true })).toBeChecked();
  await taskPage.getByRole("button", { name: /^Back/ }).click();

  await attention.getByRole("button", { name: opensPage("Hall") }).click();
  const box = attention
    .getByRole("list", { name: "Tasks in Hall" })
    .getByRole("checkbox", { name: door, exact: true });
  await expect(box).toBeChecked();
  await accepted(page, "reopen_task", () => box.click());
  await expect(box).not.toBeChecked();
  for (const read of reads) await read.stop();
  await expect(box).not.toBeChecked();
});

test("a Task reopened by its page's Reopen shows open on its Project's page Back returns to, before that is read again", async ({
  page,
}, testInfo) => {
  const shelf = "Hang the shelf";
  await contextWith(page, testInfo, [shelf], { name: "Study" });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Study") }).click();
  const list = attention.getByRole("list", { name: "Tasks in Study" });
  const box = list.getByRole("checkbox", { name: shelf, exact: true });
  await expect(box).not.toBeChecked();
  const reads = await holdAnswers(page, "get_project");
  await list.getByRole("button", { name: opensPage(shelf) }).click();
  const taskPage = attention.getByRole("dialog", { name: shelf });
  await accepted(page, "finish_task", () =>
    taskPage.getByRole("checkbox", { name: shelf, exact: true }).click(),
  );
  await accepted(page, "reopen_task", () =>
    taskPage.getByRole("button", { name: /^Reopen/ }).click(),
  );
  await taskPage.getByRole("button", { name: /^Back/ }).click();
  await expect(box).not.toBeChecked();
  await reads.stop();
  await expect(box).not.toBeChecked();
});

test("a Task finished from its row in the weeks ahead stays ticked in its row in Loose as a read of Attention sent before the finish lands", async ({
  page,
}, testInfo) => {
  const [gutter, ladder] = ["Clear the gutter", "Fetch the ladder"];
  const { id, tasks } = await contextWith(page, testInfo, [gutter, ladder]);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: dayAfter(await todayOf(page, id), 3),
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const box = attention
    .getByRole("region", { name: "The weeks ahead", exact: true })
    .getByRole("checkbox", { name: gutter, exact: true });
  const loose = attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("checkbox", { name: gutter, exact: true });
  await expect(box).not.toBeChecked();
  await expect(loose).not.toBeChecked();

  // A change made elsewhere has Attention read, its answer from before the finish held.
  const older = await holdNext(page, /\/tools\/view_attention$/);
  await callContextTool(page, id, "rename_task", { id: tasks[1]?.id, title: "Borrow the ladder" });
  await older.served();
  const later = await holdNext(page, /\/tools\/view_attention$/);
  const ahead = await holdAnswers(page, "view_ahead");
  await accepted(page, "finish_task", () => box.click());
  await expect(attention.getByRole("status").first()).toHaveText(`Finished “${gutter}”. Reopen`);
  await older.release();
  await expect(loose).toBeChecked();

  await later.release();
  await ahead.stop();
  await expect(loose).toHaveCount(0);
  await expect(box).toHaveCount(0);
});

test("a Task finished in the Journal, reopened elsewhere before the answer is in, shows open in Attention once it is", async ({
  page,
}, testInfo) => {
  const bulb = "Change the bulb";
  const { id, tasks } = await contextWith(page, testInfo, [bulb]);

  await page.goto("/");
  // Found hidden too, as Attention is behind the Journal on a phone.
  const row = page
    .getByRole("region", { name: "Attention", exact: true, includeHidden: true })
    .getByRole("checkbox", { name: bulb, exact: true, includeHidden: true });
  await expect(row).toHaveCount(1);
  const { journal } = await openJournal(page, testInfo);
  const finish = await holdNext(page, /\/tools\/finish_task$/);
  await journal.getByRole("checkbox", { name: bulb, exact: true }).click();
  await finish.served();
  await expect(row).toHaveCount(0);
  await callContextTool(page, id, "reopen_task", { id: tasks[0]?.id });
  await expect(row).toHaveCount(1);
  await finish.release();
  await expect(row).not.toHaveAttribute("aria-busy");
  await expect(row).not.toBeChecked();
});

test("a second press on the row of a recurring Task just finished sends nothing, so one is left open", async ({
  page,
}, testInfo) => {
  const plants = "Water the plants";
  const { id, tasks } = await contextWith(page, testInfo, [plants]);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: await todayOf(page, id),
  });
  await callContextTool(page, id, "set_recurrence", {
    id: tasks[0]?.id,
    recurrence: { kind: "days", every: 7 },
  });

  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const box = attention.getByRole("checkbox", { name: plants, exact: true });
  await expect(box).not.toBeChecked();
  const reads = await holdAnswers(page, "view_attention");
  await accepted(page, "finish_task", () => box.click());
  await expect(attention.getByRole("status").first()).toHaveText(/^Finished “Water the plants”\./);
  await expect(box).toBeChecked();
  const reopened: string[] = [];
  page.on("request", (request) => {
    if (/\/tools\/(reopen|finish)_task$/.test(request.url())) reopened.push(request.url());
  });
  await box.click();
  await expect(box).toBeChecked();
  await reads.stop();
  // The next Occurrence alone, the one finished gone.
  await expect(box).toHaveCount(1);
  await expect(box).not.toBeChecked();
  expect(reopened).toEqual([]);
});
