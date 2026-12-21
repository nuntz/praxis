import type { Locator, TestInfo } from "@playwright/test";
import {
  atTextSize,
  callContextTool,
  contextOfOwn,
  contextWith,
  drawn,
  expect,
  markDay,
  onPhone,
  test,
  todayOf,
} from "./fixtures.ts";

// How a row of Attention makes room for its title (section 8.3): the title keeps about 7em,
// or 6em from 1024px to 1199px, the small signs give way first, and no mark is cut until it says
// nothing. Measured as rendered, at the desk's 1280px, or each side panel's width where that is what
// changes, and at a phone's widths, its own and the narrowest, 320px.

/** The widths a journey measures at: the desk's, or a phone's own and 320px. */
function widths(testInfo: TestInfo): number[] {
  return onPhone(testInfo) ? [412, 320] : [1280];
}

/** A row of Attention or of a page over it, found by the title or name it shows. */
function rowOf(within: Locator, title: string): Locator {
  return within
    .locator("li.attention-row")
    .filter({ has: within.page().locator(".task-title", { hasText: title }) });
}

/**
 * What a row shows: its title's width in its own em and whether it is cut, its mark, its share of
 * the part of the row that opens it, whether it took a second line, and whether anything is cut.
 */
function measured(row: Locator) {
  return row.evaluate((li) => {
    const button = li.querySelector<HTMLElement>("button.attention-row-open");
    const title = li.querySelector<HTMLElement>(".task-title");
    const chevron = li.querySelector<SVGElement>(".attention-row-chevron");
    if (!button || !title || !chevron) throw new Error("The row has its title and its chevron");
    const lead = li.querySelector<HTMLElement>(".attention-row-lead");
    const signs = li.querySelector<HTMLElement>(".attention-row-signs");
    const style = getComputedStyle(button);
    const box = button.getBoundingClientRect();
    const content =
      box.width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    const shown = (element: Element | null) =>
      element !== null && element.getClientRects().length > 0;
    const cut = (element: HTMLElement) =>
      [element, ...element.querySelectorAll<HTMLElement>("*")].some(
        (part) =>
          part.scrollWidth > part.clientWidth + 1 || part.scrollHeight > part.clientHeight + 1,
      );
    return {
      titleEm:
        title.getBoundingClientRect().width / Number.parseFloat(getComputedStyle(title).fontSize),
      titleCut: title.scrollHeight > title.clientHeight + 1,
      lead: shown(lead) && lead ? lead.textContent : null,
      leadCut: shown(lead) && lead ? cut(lead) : false,
      leadShare: shown(lead) && lead ? lead.getBoundingClientRect().width / content : null,
      leadWraps: lead?.classList.contains("wraps") ?? false,
      signs: shown(signs) && signs ? signs.children.length : 0,
      // Nothing runs past the end of the part of the row that opens it.
      spills:
        chevron.getBoundingClientRect().right >
        box.right - Number.parseFloat(style.paddingRight) + 0.5,
    };
  });
}

/**
 * A Delegated mark's Person's name, as a share of the part of the row that opens it: a row that
 * shows no name fails the journey, never reads as none.
 */
function nameShare(row: Locator) {
  return row.evaluate((li) => {
    const button = li.querySelector<HTMLElement>("button.attention-row-open");
    const name = li.querySelector<HTMLElement>(".attention-row-name");
    if (!button || !name) throw new Error("The row shows its Person's name");
    const style = getComputedStyle(button);
    const content =
      button.getBoundingClientRect().width -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    return name.getBoundingClientRect().width / content;
  });
}

test("a Task Overdue since last year, Recurring, Waiting and Delegated keeps about 7em for its title: its signs give way, and Overdue is never cut", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Every mark");
  const title = "Chase the building permit";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Permits",
    tasks: [{ title }, { title: "Get the drawings stamped" }],
  });
  const [permit, drawings] = record.tasks as { id: string }[];
  await callContextTool(page, id, "set_task_dates", { id: permit?.id, due_date: "2025-12-30" });
  await callContextTool(page, id, "set_recurrence", {
    id: permit?.id,
    recurrence: { kind: "days", every: 7 },
  });
  await callContextTool(page, id, "wait_on", {
    id: permit?.id,
    on: { kind: "task", id: drawings?.id },
  });
  const { record: priya } = await callContextTool(page, id, "create_person", {
    name: "Priya Raman",
  });
  await callContextTool(page, id, "delegate_task", { id: permit?.id, person_id: priya.id });
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = rowOf(attention, title);
  await expect(row).toBeVisible();
  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 800 });
    // Once the row has made room at its new width.
    await expect(async () => {
      const shown = await measured(row);
      expect(shown.titleEm).toBeGreaterThanOrEqual(6.95);
      expect(shown.lead).toMatch(/2025, Overdue$/);
      expect(shown.leadCut).toBe(false);
      expect(shown.spills).toBe(false);
    }).toPass();
  }
  // What the signs said is still in the row's description.
  await expect(row.locator("button.attention-row-open")).toHaveAccessibleDescription(
    /Recurring.*Waiting on Get the drawings stamped.*Delegated to Priya Raman/,
  );
});

test("in a side panel of 360px an Overdue day in a year gone by stays on its short title's line, whose floor there is about 6em from 1024px, and about 7em elsewhere", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The side panel's widths are set on the desktop's Device.");
  const { id } = await contextOfOwn(page, testInfo, "One line");
  const short = "Pay 993";
  const long = "Chase the building permit with the council before the summer";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: short }, { title: long }],
  });
  for (const task of record.tasks as { id: string }[]) {
    await callContextTool(page, id, "set_task_dates", { id: task.id, due_date: "2020-01-06" });
  }
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await expect(rowOf(attention, short)).toBeVisible();
  for (const [width, floor] of [
    [768, 7],
    [1023, 7],
    [1024, 6],
    [1199, 6],
    [1200, 7],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    // The mark still as it was at the width before could pass until room is made at this one.
    await drawn(page);
    await expect(async () => {
      for (const title of [short, long]) {
        const shown = await measured(rowOf(attention, title));
        expect(shown.lead, `"${title}" at ${width}px`).toBe("6 Jan 2020, Overdue");
        expect(shown.leadWraps, `the mark of "${title}" on two lines at ${width}px`).toBe(false);
        expect(shown.titleEm, `"${title}" at ${width}px`).toBeGreaterThanOrEqual(floor - 0.05);
        expect(shown.spills, `"${title}" past its row at ${width}px`).toBe(false);
      }
    }).toPass({ timeout: 5_000 });
  }
});

test("a row makes room again once its text grows, though its width does not change", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Text grown");
  const title = "Chase the building permit";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Permits",
    tasks: [{ title }],
  });
  const [permit] = record.tasks as { id: string }[];
  await callContextTool(page, id, "set_task_dates", { id: permit?.id, due_date: "2020-01-06" });
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  for (const width of onPhone(testInfo) ? [320] : [768, 1024, 1280, 1800]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const row = rowOf(attention, title);
    await expect(row).toBeVisible();
    await expect(async () => {
      expect((await measured(row)).spills, `past its row at ${width}px at rest`).toBe(false);
    }).toPass({ timeout: 5_000 });
    await atTextSize(attention, 30);
    await expect(async () => {
      const shown = await measured(row);
      expect(shown.spills, `past its row at ${width}px`).toBe(false);
      expect(shown.lead).toBe("6 Jan 2020, Overdue");
      expect(shown.leadCut).toBe(false);
      const body = attention.locator(".peer-body");
      expect(await body.evaluate((all) => all.scrollWidth - all.clientWidth)).toBe(0);
    }).toPass({ timeout: 5_000 });
  }
});

test("a Delegated mark keeps its day and cuts a long name after a whole word, with an ellipsis", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Long name");
  const title = "Collect the signed consent forms";
  const name = "Prof. Dr. Maximiliane Theodora von Hohenzollern-Sigmaringen";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Forms",
    tasks: [{ title }],
  });
  const { record: person } = await callContextTool(page, id, "create_person", { name });
  await callContextTool(page, id, "delegate_task", {
    id: record.tasks[0].id,
    person_id: person.id,
  });
  const today = await todayOf(page, id);
  const day = markDay(today, today);
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = rowOf(attention.getByRole("region", { name: "Delegated", exact: true }), title);
  await expect(row).toBeVisible();
  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 800 });
    await expect(async () => {
      const shown = await measured(row);
      expect(shown.lead?.endsWith(`…, ${day}`)).toBe(true);
      // The name up to a whole word, never part of one, and within 40% unless that is its first.
      const kept = shown.lead?.slice(0, -`…, ${day}`.length) ?? "";
      expect(kept).not.toBe("");
      expect(name.startsWith(`${kept} `)).toBe(true);
      expect(shown.leadCut).toBe(false);
      if (kept.includes(" ")) expect(await nameShare(row)).toBeLessThanOrEqual(0.4 + 0.005);
      expect(shown.titleEm).toBeGreaterThanOrEqual(6.95);
      expect(shown.spills).toBe(false);
      // Its name says what it shows, the name cut as it is.
      await expect(row.locator("button.attention-row-open")).toHaveAccessibleName(
        `Open “${title}”, ${shown.lead}`,
        { timeout: 0 },
      );
    }).toPass();
  }
  await expect(row.locator("button.attention-row-open")).toHaveAccessibleDescription(
    new RegExp(`Delegated to ${name.replace(/\./g, "\\.")} since`),
  );
});

test("a row makes room again when its Person is renamed elsewhere to a long name, though its Task is the same", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Renamed");
  const title = "Return the hired ladder";
  const name = "Prof. Dr. Maximiliane Theodora von Hohenzollern-Sigmaringen";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Ladder",
    tasks: [{ title }],
  });
  const { record: person } = await callContextTool(page, id, "create_person", { name: "Sam" });
  await callContextTool(page, id, "delegate_task", {
    id: record.tasks[0].id,
    person_id: person.id,
  });
  const today = await todayOf(page, id);
  const day = markDay(today, today);
  const [width] = widths(testInfo).slice(-1);
  await page.setViewportSize({ width: width ?? 320, height: 800 });
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = rowOf(attention.getByRole("region", { name: "Delegated", exact: true }), title);
  await expect.poll(async () => (await measured(row)).lead).toBe(`Sam, ${day}`);

  // Renamed through the API, as on another Device: the row's next read cuts the long name.
  await callContextTool(page, id, "rename_person", { id: person.id, name });
  await expect(async () => {
    const shown = await measured(row);
    expect(shown.lead?.endsWith(`…, ${day}`)).toBe(true);
    expect(shown.leadCut).toBe(false);
    expect(shown.spills).toBe(false);
  }).toPass();
});

test("a Delegated mark whose Person's name has no room for its first word keeps its day beside the sign for Delegated, and says the name whole", async ({
  page,
}, testInfo) => {
  const title = "Collect the signed consent forms";
  const name = "Wolfeschlegelsteinhausenbergerdorff-Featherstonehaugh";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  const { record: person } = await callContextTool(page, id, "create_person", { name });
  await callContextTool(page, id, "delegate_task", { id: tasks[0]?.id, person_id: person.id });
  const today = await todayOf(page, id);
  const day = markDay(today, today);
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const row = rowOf(attention.getByRole("region", { name: "Delegated", exact: true }), title);
  const open = row.locator("button.attention-row-open");
  await expect(row).toBeVisible();
  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 800 });
    await expect(async () => {
      const shown = await measured(row);
      expect(shown.lead?.trim()).toBe(day);
      expect(shown.titleEm).toBeGreaterThanOrEqual(6.95);
      expect(shown.spills).toBe(false);
    }).toPass();
    await expect(row.locator(".attention-row-lead .attention-row-sign")).toBeVisible();
    await expect(open).toHaveAccessibleName(`Open “${title}”, ${day}`);
  }
  await expect(open).toHaveAccessibleDescription(`Delegated to ${name} since ${day}`);
});

test("a mark with a day takes at most 40% of the row, a second line before the title is cut: Deferred until next year on a Project's page, and Taken back on another day", async ({
  page,
}, testInfo) => {
  const [deferred, takenBack] = [
    "Clear out the garden shed for winter",
    "Book the plumber's second fix",
  ];
  const { id, tasks } = await contextWith(page, testInfo, [deferred, takenBack], {
    name: "Garden",
    holds: [deferred],
  });
  const [clearing, booking] = tasks;
  const today = await todayOf(page, id);
  const nextYear = `${Number(today.slice(0, 4)) + 1}-11-28`;
  await callContextTool(page, id, "set_task_dates", { id: clearing?.id, defer_date: nextYear });
  const { record: sam } = await callContextTool(page, id, "create_person", { name: "Sam Okoro" });
  await callContextTool(page, id, "delegate_task", { id: booking?.id, person_id: sam.id });
  await callContextTool(page, id, "take_back_task", { id: booking?.id });
  // The Device a day on, so the day it was taken back is said as a day, not as today.
  await page.clock.setFixedTime(Date.now() + 24 * 60 * 60 * 1000);
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  /**
   * At each width, the row's mark, shown, is whole, within its 40%, and on a second line wherever
   * the title is cut; left out, it was a mark with a day. On a 320px phone it has taken its second
   * line, or gone; at the desk it is shown, the title whole beside it.
   */
  const keepsWithin = async (row: Locator, mark: string) => {
    await expect(row).toBeVisible();
    for (const width of widths(testInfo)) {
      await page.setViewportSize({ width, height: 800 });
      await expect(async () => {
        const shown = await measured(row);
        if (shown.lead !== null) {
          expect(shown.lead).toBe(mark);
          expect(shown.leadCut).toBe(false);
          expect(shown.leadShare).toBeLessThanOrEqual(0.4 + 0.005);
          if (shown.titleCut) expect(shown.leadWraps).toBe(true);
          if (width === 320) expect(shown.leadWraps).toBe(true);
        } else expect(width).toBeLessThan(720);
        if (width >= 720) expect(shown.titleCut).toBe(false);
        expect(shown.titleEm).toBeGreaterThanOrEqual(6.95);
        expect(shown.spills).toBe(false);
      }).toPass();
    }
  };

  await keepsWithin(
    rowOf(attention.getByRole("region", { name: "Newly actionable", exact: true }), takenBack),
    `Taken back ${markDay(today, today)}`,
  );
  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .locator("button.attention-row-open")
    .click();
  const garden = attention.getByRole("dialog", { name: "Garden" });
  await keepsWithin(
    rowOf(garden.getByRole("list", { name: "Tasks in Garden" }), deferred),
    `Deferred until ${markDay(nextYear, today)}`,
  );
});

test("a Project's count and a one-word state are never cut, and why a Task came up keeps its day and says today", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Whole marks");
  const projectName = "Renovate the upstairs bathroom and the landing beside the stairs";
  const dropped = "Return the sample tiles that did not match the grout to the shop on the corner";
  const takenBack = "Book the plumber for the second fix of the upstairs bathroom";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Bathroom",
    tasks: [{ title: "Order the tiles" }, { title: dropped }, { title: takenBack }],
  });
  const [tiles, samples, plumber] = record.tasks as { id: string }[];
  const { record: project } = await callContextTool(page, id, "create_project", {
    name: projectName,
  });
  for (const task of [tiles, samples]) {
    await callContextTool(page, id, "move_task", { id: task?.id, project_id: project.id });
  }
  await callContextTool(page, id, "drop_task", { id: samples?.id });
  const { record: sam } = await callContextTool(page, id, "create_person", { name: "Sam Okoro" });
  await callContextTool(page, id, "delegate_task", { id: plumber?.id, person_id: sam.id });
  await callContextTool(page, id, "take_back_task", { id: plumber?.id });
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const projectRow = rowOf(
    attention.getByRole("region", { name: "Projects", exact: true }),
    projectName,
  );
  const cameUp = rowOf(
    attention.getByRole("region", { name: "Newly actionable", exact: true }),
    takenBack,
  );
  await expect(projectRow).toBeVisible();
  for (const width of widths(testInfo)) {
    await page.setViewportSize({ width, height: 800 });
    await expect(async () => {
      const project = await measured(projectRow);
      expect(project.lead).toBe("1 actionable");
      expect(project.leadCut).toBe(false);
      const came = await measured(cameUp);
      expect(came.lead).toBe("Taken back today");
      expect(came.leadCut).toBe(false);
      expect(came.titleEm).toBeGreaterThanOrEqual(6.95);
      expect(came.spills).toBe(false);
    }).toPass();
  }

  // On the Project's page, its dropped Task says so whole, not "Drop…".
  await projectRow.locator("button.attention-row-open").click();
  const opened = page.getByRole("dialog", { name: projectName });
  const droppedRow = rowOf(opened.getByRole("list", { name: `Tasks in ${projectName}` }), dropped);
  await expect(droppedRow).toBeVisible();
  await expect.poll(async () => (await measured(droppedRow)).lead).toBe("Dropped");
  const shown = await measured(droppedRow);
  expect(shown.leadCut).toBe(false);
  expect(shown.spills).toBe(false);
});

test("on a 320px phone, a count of 1,000 on the Attention tab stays inside its tab", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone has the tabs.");
  // A thousand Tasks, each given its Due Date, take a while to make.
  test.setTimeout(120_000);
  const { id } = await contextOfOwn(page, testInfo, "A thousand");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "A thousand errands",
    tasks: Array.from({ length: 1000 }, (_, index) => ({ title: `Errand ${index + 1}` })),
  });
  // Each due long ago, so Attention counts it.
  const tasks = record.tasks as { id: string }[];
  for (let start = 0; start < tasks.length; start += 50) {
    await Promise.all(
      tasks
        .slice(start, start + 50)
        .map((task) =>
          callContextTool(page, id, "set_task_dates", { id: task.id, due_date: "2020-01-06" }),
        ),
    );
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");

  const tab = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Attention/ });
  const badge = tab.locator(".badge");
  await expect(badge).toContainText("1,000", { timeout: 30_000 });
  const [tabBox, badgeBox] = await Promise.all([tab.boundingBox(), badge.boundingBox()]);
  if (!tabBox || !badgeBox) throw new Error("The tab and its badge are shown");
  expect(badgeBox.x).toBeGreaterThanOrEqual(tabBox.x - 0.5);
  expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(tabBox.x + tabBox.width + 0.5);
});
