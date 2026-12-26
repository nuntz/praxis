import {
  accepted,
  callContextTool,
  contextWith,
  dayAfter,
  expect,
  holdAnswers,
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
