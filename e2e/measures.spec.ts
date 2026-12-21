import type { Locator, Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  contextWith,
  enterSearch,
  entryAction,
  expect,
  lastShown,
  MUTED,
  makeContext,
  onPhone,
  openJournal,
  opensPage,
  outlineCut,
  settled,
  showTab,
  test,
  todayOf,
} from "./fixtures.ts";

// Rules of DESIGN.md held by measuring the screen as rendered: the 44px Rule and the Round Controls
// Rule in the phone's top bar and Attention, the focus outline on the search field, the type
// scale on a tab's badge, the Tracking Rule, the hairlines asked for with more contrast, the
// 16px a field under a finger takes so the page never zooms, Attention's rows, their marks, their
// grounds and what a page draws in which colour, what the person's Message and code in an answer
// and in an Entry are drawn on, and an Entry's hairline, corners, head and toolbar. And the focus
// outline drawn whole at a column's edges and the screen's.

/** Ink, the focus outline's colour, in light. */
const INK = "rgb(26, 29, 35)";
/** Rule, in light: a hairline's colour otherwise. */
const RULE = "rgb(213, 217, 224)";
/** Ground, in light: the page behind the panels, and a hovered row's step off `inset`. */
const GROUND = "rgb(236, 238, 242)";
/** Surface, in light: a panel, and an Attention row on a phone. */
const SURFACE = "rgb(255, 255, 255)";
/** Inset, in light: what sits inside a panel. */
const INSET = "rgb(244, 245, 248)";
/** Surface, inset and edge in each theme, as the browser gives a colour (design/tokens.ts). */
const SURFACE_IN = { light: SURFACE, dark: "rgb(27, 30, 36)" };
const INSET_IN = { light: INSET, dark: "rgb(37, 41, 49)" };
const EDGE_IN = { light: "rgb(127, 134, 149)", dark: "rgb(108, 115, 130)" };

test("on a phone, the top bar shows the mark alone, still named Praxis, and Settings stays a 44px circle beside a long Context name", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's top bar shows the mark alone.");
  const name = `Everything about the house on the hill ${crypto.randomUUID().slice(0, 8)}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  await lastShown(page, context.id);
  await page.goto("/");

  const bar = page.getByRole("banner");
  const heading = bar.getByRole("heading", { name: "Praxis", exact: true });
  const settings = bar.getByRole("button", { name: "Settings", exact: true });
  const contextName = bar.getByText(name, { exact: true });
  await expect(heading).toBeVisible();
  await expect(contextName).toBeVisible();

  // The mark, its 32px tile, with no word beside it.
  expect((await boxOf(heading)).width).toBeLessThanOrEqual(33);
  const gear = await boxOf(settings);
  expect(gear.width).toBeCloseTo(44, 0);
  expect(gear.height).toBeCloseTo(44, 0);
  expect(await settings.evaluate((button) => getComputedStyle(button).borderRadius)).toBe("999px");

  // The switcher takes the width up to Settings, its name cut with an ellipsis: between them only
  // the top bar's two 10px gaps either side of its empty fill, and a pixel for rounding.
  const switcher = await boxOf(bar.getByRole("button", { name: `Context: ${name}`, exact: true }));
  expect(gear.x - (switcher.x + switcher.width)).toBeLessThanOrEqual(21);
  expect(
    await contextName.evaluate(
      (span) =>
        getComputedStyle(span).textOverflow === "ellipsis" && span.scrollWidth > span.clientWidth,
    ),
  ).toBe(true);

  // At the narrowest phone, the name is cut further and the chevron beside it keeps its 16px.
  await page.setViewportSize({ width: 320, height: 640 });
  const chevron = bar.getByRole("button", { name: `Context: ${name}`, exact: true }).locator("svg");
  await expect.poll(async () => (await boxOf(chevron)).width).toBeCloseTo(16, 0);
});

test("at the narrowest phone, a long current Context's name wraps in the switcher's list with room above and below it inside its highlight", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The narrowest phone is a phone's.");
  // 61 characters, as the worst case that took four lines against the highlight's edges.
  const name = `Everything about the house on the hill and the barns ${crypto.randomUUID().slice(0, 8)}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
  await lastShown(page, context.id);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");

  const bar = page.getByRole("banner");
  await bar.getByRole("button", { name: `Context: ${name}`, exact: true }).click();
  const current = bar
    .getByRole("menu", { name: "Contexts" })
    .getByRole("menuitemradio", { name, exact: true });
  await expect(current).toHaveAttribute("aria-checked", "true");
  const room = await current.evaluate((button) => {
    const words = document.createRange();
    words.selectNodeContents(button);
    const lines = [...words.getClientRects()].filter((rect) => rect.height > 0);
    const box = button.getBoundingClientRect();
    return {
      wrapped: new Set(lines.map((rect) => Math.round(rect.top))).size > 1,
      above: Math.min(...lines.map((rect) => rect.top)) - box.top,
      below: box.bottom - Math.max(...lines.map((rect) => rect.bottom)),
    };
  });
  expect(room.wrapped).toBe(true);
  // A space-2 at least, either side, a pixel given for rounding.
  expect(room.above).toBeGreaterThanOrEqual(7);
  expect(room.below).toBeGreaterThanOrEqual(7);
  // As wide as the name asks, and still a gutter short of the screen's right edge.
  const list = await bar.getByRole("menu", { name: "Contexts" }).boundingBox();
  if (!list) throw new Error("The open list has a box");
  expect(list.x + list.width).toBeLessThanOrEqual(320 - 16 + 1);
});

test("from 720px up, the top bar shows the mark and the word Praxis, as far in at its start as Settings is at its end", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The widths from 720px up are set on the desktop's Device.");
  for (const width of [720, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const heading = page.getByRole("banner").getByRole("heading", { name: "Praxis", exact: true });
    await expect(heading).toBeVisible();
    // The 32px mark, its gap and the word.
    expect((await boxOf(heading)).width, `at ${width}px`).toBeGreaterThan(80);
    // The bar's two ends stand as far in from the panels' edges, 12px: the mark and Settings.
    const bar = await boxOf(page.getByRole("banner"));
    const gear = await boxOf(
      page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }),
    );
    expect((await boxOf(heading)).x - bar.x, `the mark at ${width}px`).toBe(12);
    expect(bar.x + bar.width - (gear.x + gear.width), `Settings at ${width}px`).toBe(12);
  }
});

test("on a phone, a Task's control in Attention is a 44px target with its 20px circle, and its row opens where it ends", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone holds a Task's control to 44px.");
  const { id } = await contextOfOwn(page, testInfo, "Circles");
  const title = "Post the parcel";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.goto("/");

  const row = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("listitem")
    .filter({ hasText: title });
  const control = row.getByRole("checkbox", { name: title, exact: true });
  const open = row.getByRole("button", { name: opensPage(title) });
  await expect(open).toBeVisible();

  const target = await boxOf(control);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
  const circle = await control.evaluate((box) => {
    const drawn = getComputedStyle(box, "::after");
    return `${drawn.width} ${drawn.height} ${drawn.borderRadius}`;
  });
  expect(circle).toBe("20px 20px 50%");
  expect((await boxOf(open)).x).toBeCloseTo(target.x + target.width, 0);

  // A tap at the target's edge, beside the circle, finishes the Task and opens no page: a phone's
  // browser gives a tap on a bare label to the nearest control, which was the open button.
  const finished = page.waitForResponse(/\/tools\/finish_task$/);
  await page.touchscreen.tap(target.x + target.width - 3, target.y + target.height / 2);
  expect((await (await finished).json()).ok).toBe(true);
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the search field, focused, has the 2px ink outline 2px off round the whole field", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  // The phone as it is; on the desktop's Device, in between and wide.
  for (const width of onPhone(testInfo) ? [null] : [720, 1280]) {
    if (width) await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await openJournal(page, testInfo);
    const field = await enterSearch(page);
    const ring = await field.evaluate((input) => {
      const whole = input.closest(".search-field");
      if (!whole) throw new Error("The input sits in its field");
      const style = getComputedStyle(whole);
      return {
        field: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor} ${style.outlineOffset}`,
        input: getComputedStyle(input).outlineStyle,
      };
    });
    expect(ring, `at ${width ?? "a phone's"} width`).toEqual({
      field: `solid 2px ${INK} 2px`,
      input: "none",
    });
  }
});

test("on a phone, a tab's count is set in Caption, inside its 18px badge", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone has the tabs.");
  const { id } = await contextOfOwn(page, testInfo, "Badge");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: "Pay the plumber" }],
  });
  await callContextTool(page, id, "set_task_dates", {
    id: record.tasks[0].id,
    due_date: "2020-01-06",
  });
  await page.goto("/");

  const badge = page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Attention/ })
    .locator(".badge");
  await expect(badge).toBeVisible();
  const type = await badge.evaluate((span) => {
    const style = getComputedStyle(span);
    return `${style.fontWeight} ${style.fontSize}/${style.lineHeight} ${style.letterSpacing}`;
  });
  // Caption is opened up 0.01em, as small type is by the Tracking Rule.
  expect(type).toBe("600 12px/16px 0.12px");
  expect((await boxOf(badge)).height).toBeCloseTo(18, 0);
});

test("the side panel's tabs stand in a pill with a rule edge, muted when the Device asks for more contrast", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only from 720px to 1799px does the side panel have tabs.");
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/");
  const pill = page.getByRole("navigation", { name: "Side panel" });
  await expect(pill).toBeVisible();
  const edge = () => pill.evaluate((tabs) => getComputedStyle(tabs).borderLeftColor);

  expect(await edge()).toBe(RULE);
  await page.emulateMedia({ colorScheme: "light", contrast: "more" });
  expect(await edge()).toBe(MUTED);
});

test("on a phone, the search's Project picker and the Move to choice are 16px, so neither zooms the page", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's touch screen is a coarse pointer.");
  const { id, name } = await contextOfOwn(page, testInfo, "Fields");
  await makeContext(page, { name: `${name} elsewhere`, time_zone: "UTC", accent: "plum" });
  const words = `Fix the gate ${crypto.randomUUID().slice(0, 8)}`;
  await callContextTool(page, id, "record_entry", { words });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const fontSize = (field: Locator) => field.evaluate((shown) => getComputedStyle(shown).fontSize);

  const entry = journal.getByTestId("entry").filter({ hasText: words }).first();
  await (await entryAction(entry, "Move", testInfo)).click();
  const moveTo = entry.getByRole("combobox", { name: "Move to" });
  await expect(moveTo).toBeVisible();
  expect(await fontSize(moveTo)).toBe("16px");
  await entry.getByRole("button", { name: "Keep it here" }).click();

  await enterSearch(page);
  await journal
    .getByRole("group", { name: "Narrow the search" })
    .getByRole("button", { name: "Project", exact: true })
    .click();
  const finder = journal.getByRole("combobox", { name: "Find a Project" });
  await expect(finder).toBeFocused();
  expect(await fontSize(finder)).toBe("16px");
});

test("a Person's name in a row's mark in Attention takes at most 40% of the part of the row that opens it, cut after a whole word before the title is, and Overdue is never cut", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Marks");
  const [figures, ladder, notes] = [
    "Send the quarterly figures",
    "Return the borrowed ladder",
    "Write up the notes from Tuesday's long planning meeting with the whole team",
  ];
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [figures, ladder, notes].map((title) => ({ title })),
  });
  const [toMaya, toLong, late] = record.tasks as { id: string }[];
  const { record: maya } = await callContextTool(page, id, "create_person", {
    name: "Maya Okafor",
  });
  const { record: long } = await callContextTool(page, id, "create_person", {
    name: "Maya Okafor-Lindqvist de la Fontaine",
  });
  await callContextTool(page, id, "delegate_task", { id: toMaya?.id, person_id: maya.id });
  await callContextTool(page, id, "delegate_task", { id: toLong?.id, person_id: long.id });
  await callContextTool(page, id, "set_task_dates", { id: late?.id, due_date: "2020-01-06" });
  await page.goto("/");

  const attention = page.getByRole("region", { name: "Attention", exact: true });
  /**
   * The width of the part of a row that opens it, less its padding, its Person's name's (null where
   * it shows none, which fails the journey where it is asked for), its mark's words, and whether
   * each shows all it holds.
   */
  const measured = async (title: string) => {
    const open = attention.getByRole("button", { name: opensPage(title) });
    await expect(open).toBeVisible();
    return open.evaluate((button) => {
      const shown = button.querySelector<HTMLElement>(".task-title");
      const lead = button.querySelector<HTMLElement>(".attention-row-lead");
      if (!shown || !lead) throw new Error("The row has its title and its mark");
      const style = getComputedStyle(button);
      const name = lead.querySelector(".attention-row-name");
      return {
        opens:
          button.getBoundingClientRect().width -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight),
        name: name ? name.getBoundingClientRect().width : null,
        leadText: lead.textContent,
        leadCut: lead.scrollWidth > lead.clientWidth,
        titleCut: shown.scrollHeight > shown.clientHeight + 1,
      };
    });
  };

  // The title is whole in its two lines, and the Person at most 40% beside it, then the day.
  const toMayaRow = await measured(figures);
  expect(toMayaRow.titleCut).toBe(false);
  expect(toMayaRow.leadText).toMatch(/^Maya Okafor, \S/);
  expect(toMayaRow.name, "its Person's name is shown").not.toBeNull();
  expect(toMayaRow.name).toBeLessThanOrEqual(toMayaRow.opens * 0.4 + 1);

  // A name too long for its 40% is cut after a whole word, with an ellipsis, and keeps its day.
  const toLongRow = await measured(ladder);
  expect(toLongRow.titleCut).toBe(false);
  expect(toLongRow.name, "its Person's name is shown").not.toBeNull();
  expect(toLongRow.name).toBeLessThanOrEqual(toLongRow.opens * 0.4 + 1);
  expect(toLongRow.leadText).toMatch(/^Maya( \S+)*…, \d{1,2} [A-Z][a-z]{2}$/);
  expect(toLongRow.leadText).not.toMatch(/Fontaine/);
  expect(toLongRow.leadCut).toBe(false);

  // Overdue is never cut, however long the title beside it.
  const lateRow = await measured(notes);
  expect(lateRow.leadText).toMatch(/2020, Overdue$/);
  expect(lateRow.leadCut).toBe(false);
});

test("Delete on a Task's and a Project's page is in ink, as Drop is, and an empty date field's placeholder is muted", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const { id } = await contextOfOwn(page, testInfo, "Inks");
  const title = "Oil the hinges";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await callContextTool(page, id, "create_project", { name: "Workshop" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const color = (locator: Locator) => locator.evaluate((shown) => getComputedStyle(shown).color);

  await attention.getByRole("button", { name: opensPage(title) }).click();
  const task = attention.getByRole("dialog", { name: title });
  const deleteTask = task.getByRole("button", { name: /^Delete/ });
  await expect(deleteTask).toBeVisible();
  expect(await color(deleteTask)).toBe(INK);
  expect(await color(task.getByRole("button", { name: /^Drop/ }))).toBe(INK);
  // With no day in it, the field shows only its placeholder, in muted; taken to type in, ink.
  const due = task.getByLabel("Due Date", { exact: true });
  await expect(due).toHaveValue("");
  expect(await color(due)).toBe(MUTED);
  await due.focus();
  expect(await color(due)).toBe(INK);
  await task.getByRole("button", { name: /^Back/ }).click();

  await attention.getByRole("button", { name: opensPage("Workshop") }).click();
  const project = attention.getByRole("dialog", { name: "Workshop" });
  const deleteProject = project.getByRole("button", { name: /^Delete/ });
  await expect(deleteProject).toBeVisible();
  expect(await color(deleteProject)).toBe(INK);
});

test("on a phone, Attention's rows sit on surface, a step off the ground", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone shows Attention on the ground itself.");
  await page.emulateMedia({ colorScheme: "light" });
  const { id } = await contextOfOwn(page, testInfo, "Grounds");
  const title = "Sweep the porch";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.goto("/");
  const row = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row).toHaveCSS("background-color", SURFACE);
});

test("on a phone, the person's Message and code in an answer sit on surface, from 720px up on inset, and the Journal's code on inset at every width", async ({
  page,
}, testInfo) => {
  const { id, name } = await contextOfOwn(page, testInfo, "Code grounds");
  const wide = "make all && make install && make check && make clean && make dist && make tags";
  const code = `Ran \`make clean\` for the shed\n\n\`\`\`\n${wide}\n\`\`\``;
  await callContextTool(page, id, "record_entry", { words: code });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const asked = `Say: ${code}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(asked);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  await expect(messages).toHaveCount(2);
  // The box the person's words are drawn on, and the code in the Agent's answer.
  const mine = messages.first().getByText("Say: Ran").locator("..");
  const answer = messages.last();
  const inline = answer.getByRole("code").filter({ hasText: /^make clean$/ });
  const block = answer.getByRole("region", { name: "Code", exact: true });
  await expect(block).toBeVisible();
  await page.mouse.move(0, 0);

  const widths = onPhone(testInfo) ? [null] : [1024, 1280];
  for (const width of widths) {
    if (width) await page.setViewportSize({ width, height: 800 });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const ground = onPhone(testInfo) ? SURFACE_IN[theme] : INSET_IN[theme];
      for (const [named, box] of [
        ["the person's Message", mine],
        ["inline code", inline],
        ["a code block", block],
      ] as const) {
        await expect
          .soft(box, `${named}, ${width ?? "phone"} in ${theme}`)
          .toHaveCSS("background-color", ground);
      }
      // A cut code block still shows its edge where more lies beyond.
      await expect(block).toHaveCSS("border-right-color", EDGE_IN[theme]);
    }
  }

  // The Journal's code, inline and in a block, is on inset at every width, on its Entry's card.
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "make clean" });
  const entryInline = entry.getByRole("code").filter({ hasText: /^make clean$/ });
  const entryBlock = entry.getByRole("region", { name: "Code", exact: true });
  await expect(entryBlock).toBeVisible();
  for (const width of widths) {
    if (width) await page.setViewportSize({ width, height: 800 });
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      for (const box of [entryInline, entryBlock]) {
        await expect(box, `${width ?? "phone"} in ${theme}`).toHaveCSS(
          "background-color",
          INSET_IN[theme],
        );
      }
    }
  }
});

test("Attention's rows in a section are space-1 apart, as the weeks ahead's are", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Rows apart");
  const titles = ["Sweep the porch", "Oil the hinge", "Mend the gate"];
  await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: titles.map((title) => ({ title })),
  });
  await page.goto("/");
  const rows = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("listitem");
  await expect(rows).toHaveCount(3);
  expect(await gapsBetween(rows)).toEqual([4, 4]);
});

test("a Project's page keeps its Tasks 2px apart in their group, a hairline at each, as Attention's rows were", async ({
  page,
}, testInfo) => {
  const titles = ["Sweep the porch", "Oil the hinge", "Mend the gate"];
  await contextWith(page, testInfo, titles, { name: "Porch" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage("Porch") }).click();
  const porch = attention.getByRole("dialog", { name: "Porch" });
  await settled(porch);
  const rows = porch.getByRole("list", { name: "Tasks in Porch" }).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  expect(await gapsBetween(rows)).toEqual([2, 2]);
  await expect(rows.nth(1)).toHaveCSS("border-top", `1px solid ${RULE}`);
});

/** How far each of these rows starts below the end of the one before it, each box read whole. */
async function gapsBetween(rows: Locator): Promise<number[]> {
  const boxes = await rows.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect()),
  );
  return boxes.slice(1).map((box, at) => {
    const above = boxes[at];
    if (!above) throw new Error(`The row before row ${at + 2} has no box`);
    return box.top - above.bottom;
  });
}

test("a Project's name in Attention starts where a Task's title does, its folder centred where a Task's circle is", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Pay the water bill"]);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: await todayOf(page, id),
  });
  await callContextTool(page, id, "create_project", { name: "Autumn planting" });
  await page.goto("/");
  const attention = columnNamed(page, "Attention");
  const row = (words: string) => attention.locator(".attention-row").filter({ hasText: words });
  const [task, project] = [row("Pay the water bill"), row("Autumn planting")];
  await expect(task).toBeVisible();
  await expect(project).toBeVisible();
  const titled = (of: Locator) => boxOf(of.locator(".task-title"));
  expect((await titled(project)).x, "the name").toBe((await titled(task)).x);
  const middle = async (of: Locator) => {
    const box = await boxOf(of);
    return box.x + box.width / 2;
  };
  expect(await middle(project.locator(".attention-row-control svg")), "its folder").toBe(
    await middle(task.getByRole("checkbox")),
  );
});

test("a row that opens a page takes a tone step while hovered, and its chevron turns ink", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "A phone's touch screen hovers nothing.");
  await page.emulateMedia({ colorScheme: "light" });
  const { id } = await contextOfOwn(page, testInfo, "Hovers");
  const title = "Wind the clock";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.goto("/");
  const row = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("listitem")
    .filter({ hasText: title });
  const open = row.getByRole("button", { name: opensPage(title) });
  const chevron = open.locator(".attention-row-chevron");
  await expect(row).toHaveCSS("background-color", INSET);
  await expect(chevron).toHaveCSS("color", MUTED);

  await open.hover();
  await expect(row).toHaveCSS("background-color", GROUND);
  await expect(chevron).toHaveCSS("color", INK);
  // Over its round control, which finishes it, the row opens nothing, so it takes no step.
  await row.getByRole("checkbox", { name: title, exact: true }).hover();
  await expect(row).toHaveCSS("background-color", INSET);
});

test("on a phone, a standing Notice's link is a 44px target, its text where it was", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone holds a touch target to 44px.");
  // The shared Deployment has no such Notice for real, so the screen is told of one.
  await page.route(/\/list_notices$/, async (route) => {
    const answer = await route.fetch();
    await route.fulfill({
      response: answer,
      json: { ok: true, value: { items: [{ kind: "no_backup", last_made: null }] } },
    });
  });
  await page.goto("/");
  const card = page.getByTestId("standing-notice");
  const link = card.getByRole("link", { name: "See Backups and Export" });
  await expect(link).toBeVisible();

  const target = await boxOf(link);
  console.log(
    "PLACED",
    await link.evaluate((shown) => {
      const r = document.createRange();
      r.selectNodeContents(shown.firstChild as Node);
      const l = r.getBoundingClientRect();
      const w = shown.parentElement
        ?.querySelector(".standing-notice-words")
        ?.getBoundingClientRect();
      const c = shown.closest(".standing-notice")?.getBoundingClientRect();
      return [l.top - (w?.bottom ?? 0), (c?.bottom ?? 0) - l.bottom];
    }),
  );
  expect(target.height).toBeGreaterThanOrEqual(44);
  // Its text stays where it was: 8px under the Notice's words, as the card's gap and the link's
  // margin set its line, and 12px of the card under that line. The text's own box sits 2px inside
  // its 23px line, so the target grows round it and moves nothing.
  const placed = await link.evaluate((shown) => {
    const words = shown.parentElement?.querySelector(".standing-notice-words");
    const text = shown.firstChild;
    const whole = shown.closest(".standing-notice");
    if (!words || !text || !whole) throw new Error("The Notice has its words and its link");
    const range = document.createRange();
    range.selectNodeContents(text);
    const line = range.getBoundingClientRect();
    return {
      under: line.top - words.getBoundingClientRect().bottom,
      above: whole.getBoundingClientRect().bottom - line.bottom,
    };
  });
  expect(placed.under).toBeCloseTo(10, 0);
  expect(placed.above).toBeCloseTo(14, 0);
});

test("on a desktop, an Entry at rest is parted by a square-ended hairline, rounds only while hovered, and its toolbar's buttons are 36px", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only a pointer that hovers has the hairlines and the toolbar.");
  const { id } = await contextOfOwn(page, testInfo, "Hairlines");
  await callContextTool(page, id, "record_entry", { words: "Swept the porch" });
  await callContextTool(page, id, "record_entry", { words: "Wound the clock" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "Wound the clock" });
  await expect(entry).toBeVisible();
  await page.mouse.move(0, 0);

  // The hairline, drawn over the Entry's top, goes while the Entry sits on inset.
  const hairline = () =>
    entry.evaluate((shown) => {
      const line = getComputedStyle(shown, "::before");
      return line.display === "none" ? null : `${line.borderTopWidth} ${line.borderTopColor}`;
    });
  expect(await hairline()).toBe(`1px ${RULE}`);
  await expect(entry).toHaveCSS("border-top-left-radius", "0px");
  await expect(entry).toHaveCSS("border-top-right-radius", "0px");
  await entry.hover();
  await expect(entry).toHaveCSS("border-top-left-radius", "14px");
  expect(await hairline()).toBeNull();
  // Given the focus, as Restore gives it, with the pointer away, it rounds too.
  await page.mouse.move(0, 0);
  await expect(entry).toHaveCSS("border-top-left-radius", "0px");
  await entry.focus();
  await expect(entry).toHaveCSS("border-top-left-radius", "14px");

  // A row's own icon button on a desktop is 36px (the 44px Rule), More among them.
  const buttons = entry
    .getByRole("toolbar", { name: "Entry actions", exact: true })
    .getByRole("button");
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) {
    const box = await boxOf(button);
    expect(box.width).toBeCloseTo(36, 0);
    expect(box.height).toBeCloseTo(36, 0);
  }
});

test("in a window under 720px with a mouse, an Entry's toolbar's buttons take the 44px floor", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "Only a pointer that hovers has the toolbar.");
  await page.setViewportSize({ width: 600, height: 800 });
  const { id } = await contextOfOwn(page, testInfo, "Narrow toolbar");
  const { record } = await callContextTool(page, id, "record_entry", { words: "Mended the fence" });
  // Edited, so the head holds a mark as well as the time.
  await callContextTool(page, id, "edit_entry", {
    id: record.id,
    version: record.version,
    words: "Mended the fence by the lane",
  });
  await page.goto("/");
  // Under 720px one column shows at a time, the Journal by its tab, as on a phone.
  await page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Journal/ })
    .click();
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.locator(`[id="entry-${record.id}"]`);
  const edited = entry.getByRole("button", { name: "Edited", exact: true });
  await expect(edited).toBeVisible();
  await page.mouse.move(0, 0);
  const atRest = await boxOf(edited);

  // Every other control in a window this narrow is 44px, and so is each of the toolbar's.
  await entry.hover();
  const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
  await expect(toolbar).toHaveCSS("opacity", "1");
  const buttons = toolbar.getByRole("button");
  await expect(buttons).toHaveCount(4);
  for (const button of await buttons.all()) {
    const box = await boxOf(button);
    expect(box.width).toBeCloseTo(44, 0);
    expect(box.height).toBeCloseTo(44, 0);
  }
  // Its mark stays where it was as the toolbar shows.
  expect(await boxOf(edited), "the mark, as the toolbar shows").toEqual(atRest);
});

test("on a phone, an Entry's time and its one button sit on one line, centre to centre", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a touch screen has the one button beside the time.");
  const { id } = await contextOfOwn(page, testInfo, "Heads");
  await callContextTool(page, id, "record_entry", { words: "Oiled the gate" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const entry = journal.getByTestId("entry").filter({ hasText: "Oiled the gate" });
  const time = entry.locator("time");
  const button = entry.getByRole("button", { name: "Actions for this Entry", exact: true });
  await expect(button).toBeVisible();

  const [said, pressed] = [await boxOf(time), await boxOf(button)];
  expect(said.y + said.height / 2).toBeCloseTo(pressed.y + pressed.height / 2, 0);
  await expect(entry).toHaveCSS("border-top-left-radius", "14px");
});

test("inline code in an Entry's words takes the small radius of the scale", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Code");
  await callContextTool(page, id, "record_entry", { words: "Ran `make clean` twice" });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const code = journal.getByTestId("entry").getByRole("code");
  await expect(code).toBeVisible();
  await expect(code).toHaveCSS("border-top-left-radius", "10px");
});

test("on a phone, a control focused at a column's top, a page's Back in Attention and a focused skip link show their whole outline", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's columns and top bar run to the screen's edges.");
  const { id } = await contextOfOwn(page, testInfo, "Outlines at the top");
  const title = "Oil the hinges";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.goto("/");

  // The skip link, drawn over the whole top bar, at the screen's top edge.
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the Journal's composer" });
  expect(await outlineCut(skip)).toBe(0);

  const ahead = page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("button", { name: "The weeks ahead" });
  await ahead.focus();
  expect(await outlineCut(ahead)).toBe(0);

  // A Task's page over Attention: its 44px Back stands 2px over each side of the peers' line.
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: opensPage(title) }).click();
  const back = attention
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Back to Attention", exact: true });
  await page.keyboard.press("Shift");
  await back.focus();
  expect(await outlineCut(back)).toBe(0);
  await back.click();

  const { journal } = await openJournal(page, testInfo);
  const search = journal.getByRole("button", { name: "Open the search" });
  // A key pressed after the tap on the tab, so the focus is drawn as it is from the keyboard.
  await page.keyboard.press("Shift");
  await search.focus();
  expect(await outlineCut(search)).toBe(0);
});

test("a Journal control focused flush with the column's top or bottom edge shows its whole outline", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Outlines at the edges");
  const title = "Sweep the yard";
  // Enough either side of it that the column scrolls it to either edge.
  for (let at = 0; at < 12; at++) {
    await callContextTool(page, id, "record_entry", { words: `Before the chores, ${at}` });
  }
  await callContextTool(page, id, "record_entry", { words: "Chores", tasks: [{ title }] });
  for (let at = 0; at < 12; at++) {
    await callContextTool(page, id, "record_entry", { words: `After the chores, ${at}` });
  }
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const task = journal.getByRole("checkbox", { name: title, exact: true });
  await expect(task).toBeAttached();

  // Scrolled so it sits flush with the column's bottom edge, and then with its top.
  for (const edge of ["bottom", "top"] as const) {
    await task.blur();
    const flush = await task.evaluate((control, edge) => {
      const column = control.closest(".peer-body");
      if (!column) throw new Error("The control is in a column");
      const away = () => {
        const at = control.getBoundingClientRect();
        const shown = column.getBoundingClientRect();
        return edge === "bottom"
          ? at.bottom - (shown.top + column.clientTop + column.clientHeight)
          : at.top - (shown.top + column.clientTop);
      };
      column.scrollTop += away();
      return Math.round(away());
    }, edge);
    expect(flush, `scrolled flush with its ${edge}`).toBe(0);
    // A key pressed first, so the focus is drawn as it is from the keyboard.
    await page.keyboard.press("Shift");
    await task.focus();
    expect(await outlineCut(task), `flush with its ${edge}`).toBe(0);
  }
});

test("on a Project's page and a Task's, a control focused in one of the page's groups shows its whole outline, a Task row's too", async ({
  page,
}, testInfo) => {
  const dishes = "Wash the dishes";
  await contextWith(page, testInfo, [dishes], { name: "Kitchen" });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  /** Each control focused as from the keyboard, its outline measured, each cut one named. */
  const whole = async (controls: [string, Locator][]) => {
    for (const [named, control] of controls) {
      // A key pressed first, so the focus is drawn as it is from the keyboard.
      await page.keyboard.press("Shift");
      await control.focus();
      expect.soft(await outlineCut(control), named).toBe(0);
    }
  };

  await attention.getByRole("button", { name: opensPage("Kitchen") }).click();
  const kitchen = attention.getByRole("dialog", { name: "Kitchen" });
  // Measured once it has slid in, as it stays.
  await settled(kitchen);
  const itsTasks = kitchen.getByRole("list", { name: "Tasks in Kitchen" });
  await whole([
    ["the Due Date, its first line", kitchen.getByLabel("Due Date", { exact: true })],
    ["Move to another Context", kitchen.getByRole("button", { name: /^Move to another Context/ })],
    ["a Task row's round control", itsTasks.getByRole("checkbox", { name: dishes, exact: true })],
    ["a Task row's open button", itsTasks.getByRole("button", { name: opensPage(dishes) })],
    ["Finish, the first line of its ends", kitchen.getByRole("button", { name: /^Finish/ })],
    ["Drop", kitchen.getByRole("button", { name: /^Drop/ })],
    ["Delete, its last line", kitchen.getByRole("button", { name: /^Delete/ })],
  ]);
  // The groups keep their radius-md corners, and the lines at their ends take them, so a line's
  // hover tone stays inside them.
  const corners = (shown: Locator) =>
    shown.evaluate((element) => {
      const style = getComputedStyle(element);
      return `${style.borderTopLeftRadius} ${style.borderTopRightRadius} ${style.borderBottomRightRadius} ${style.borderBottomLeftRadius}`;
    });
  expect(await corners(itsTasks)).toBe("14px 14px 14px 14px");
  expect(await corners(itsTasks.getByRole("listitem"))).toBe("14px 14px 14px 14px");
  expect(await corners(kitchen.getByRole("button", { name: /^Finish/ }))).toBe("14px 14px 0px 0px");
  expect(await corners(kitchen.getByRole("button", { name: /^Delete/ }))).toBe("0px 0px 14px 14px");

  await itsTasks.getByRole("button", { name: opensPage(dishes) }).click();
  const washing = attention.getByRole("dialog", { name: dishes });
  await settled(washing);
  await whole([
    ["the Due Date, its first line", washing.getByLabel("Due Date", { exact: true })],
    ["Recurrence", washing.getByRole("button", { name: /^Recurrence/ })],
    ["Delegated to", washing.getByRole("button", { name: /^Delegated to/ })],
    ["Waits on", washing.getByRole("button", { name: /^Waits on/ })],
    ["Project", washing.getByRole("button", { name: /^Project/ })],
    ["Turn into a Project", washing.getByRole("button", { name: /^Turn into a Project/ })],
    ["Drop", washing.getByRole("button", { name: /^Drop/ })],
    ["Delete, its last line", washing.getByRole("button", { name: /^Delete/ })],
  ]);
});

test.describe(() => {
  // Its routes stand in for the server's answers, and a request from a page the service worker
  // controls goes past them once it has claimed the page, as it may by then under load.
  test.use({ serviceWorkers: "block" });

  test("the lines under the top bar start where the mark starts: the network gone, and a problem", async ({
    page,
  }, testInfo) => {
    await contextOfOwn(page, testInfo, "Edges");
    // The Context's settings refused, which the screen says on its problem line.
    await page.route(/\/tools\/get_settings$/, (route) =>
      route.fulfill({
        json: { ok: false, error: { code: "refused", message: "Made up for the journey." } },
      }),
    );
    await page.goto("/");
    const banner = page.getByRole("banner");
    const mark = await banner.getByRole("heading", { name: "Praxis", exact: true }).boundingBox();
    if (!mark) throw new Error("The mark has a box");
    const problem = page.getByRole("alert").filter({ hasText: "Made up for the journey." });
    await expect(problem).toBeVisible();
    await page.context().setOffline(true);
    const status = page.getByRole("status").filter({ hasText: /^No network/ });
    await expect(status).toBeVisible();
    for (const [named, line] of [
      ["the problem line", problem],
      ["the status line", status],
    ] as const) {
      const words = await line.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const first = range.getClientRects()[0];
        if (!first) throw new Error("A line under the bar has words");
        return first.left;
      });
      expect(words, named).toBeCloseTo(mark.x, 0);
    }
    await page.context().setOffline(false);
  });

  test("a read of Attention that failed, said in its list, starts where its standing Notice and its rows start", async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, "Gutters");
    const [renamed, other] = ["Sweep the porch", "Oil the hinge"];
    const { record } = await callContextTool(page, id, "record_entry", {
      words: "Errands",
      tasks: [{ title: renamed }, { title: other }],
    });
    // The shared Deployment has no such Notice for real, so the screen is told of one.
    await page.route(/\/list_notices$/, async (route) => {
      const answer = await route.fetch();
      await route.fulfill({
        response: answer,
        json: { ok: true, value: { items: [{ kind: "no_backup", last_made: null }] } },
      });
    });
    await page.goto("/");
    const attention = page.getByRole("region", { name: "Attention", exact: true });
    const row = attention.getByRole("listitem").filter({ hasText: other });
    await expect(row).toBeVisible();
    // Read again on a change made elsewhere, Attention's read fails, its rows staying.
    const reads = /\/tools\/view_attention$/;
    await page.route(reads, (route) => route.fulfill({ status: 500, body: "" }));
    const failed = page.waitForResponse(reads);
    await callContextTool(page, id, "rename_task", { id: record.tasks[0].id, title: "Sweep it" });
    await failed;
    const problem = attention
      .getByRole("alert")
      .filter({ hasText: "Attention could not be read." });
    await expect(problem).toBeVisible();

    const notice = await boxOf(page.getByTestId("standing-notice"));
    const words = await problem.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const first = range.getClientRects()[0];
      if (!first) throw new Error("The failure has words");
      return first.left;
    });
    expect((await boxOf(row)).x).toBeCloseTo(notice.x, 0);
    expect(words).toBeCloseTo(notice.x, 0);
    // On a phone it keeps the 12px under it every problem line has there.
    if (onPhone(testInfo)) await expect(problem).toHaveCSS("margin-bottom", "12px");
  });

  test("on a phone, a problem said in the Journal starts on the column's gutter, where its Entries start, 12px kept under it", async ({
    page,
  }, testInfo) => {
    test.skip(!onPhone(testInfo), "Only a phone gives a problem line the room under it.");
    const { id } = await contextOfOwn(page, testInfo, "Journal problem");
    const { record } = await callContextTool(page, id, "record_entry", { words: "Errands" });
    const refused = "Not deleted, for this journey.";
    await page.route(/\/tools\/delete_entry$/, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
    );
    await page.goto("/");
    const { journal } = await openJournal(page, testInfo);
    const entry = journal.locator(`[id="entry-${record.id}"]`);
    await (await entryAction(entry, "Delete", testInfo)).click();
    const problem = journal.getByRole("alert").filter({ hasText: refused });
    await expect(problem).toBeVisible();
    // On the 16px gutter, as an Entry's card and the status line beside it are.
    expect((await boxOf(problem)).x).toBeCloseTo((await boxOf(entry)).x, 0);
    await expect(problem).toHaveCSS("margin-bottom", "12px");
  });
});

/** A column of the main screen, by its name. */
const columnNamed = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/**
 * The panels' spacing at a window's width (DESIGN.md Layout): from 720px to 1023px `panel-gap`,
 * 14px, between the panels and round them, and `panel-inset`, 20px, inside each; from 1024px up
 * `panel-gap-wide` and `panel-inset-wide`, 20px and 28px.
 */
const spacingAt = (width: number) =>
  width >= 1024 ? { gap: 20, inset: 28 } : { gap: 14, inset: 20 };

/** A column title's 26px line, centred on the 40px head line under the panel's inset. */
const TITLE_DROP = (40 - 26) / 2;

/** Where the screen starts: `panel-gap` in, and past 2160px as far in as centres its 2120px. */
const startAt = (width: number) => Math.max(spacingAt(width).gap, (width - 2120) / 2);

for (const width of [768, 1024, 1280, 1510, 1800, 2560]) {
  test(`at ${width}px the panels are ${spacingAt(width).gap}px apart and ${startAt(width)}px from the window's sides, each panel's header, content and composer ${spacingAt(width).inset}px in`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
    const { gap, inset } = spacingAt(width);
    const title = `Oil the hinge ${crypto.randomUUID().slice(0, 8)}`;
    await contextWith(page, testInfo, [title]);
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const attention = columnNamed(page, "Attention");
    const journal = columnNamed(page, "Journal");
    const conversation = columnNamed(page, "Conversation");
    const row = attention.getByRole("listitem").filter({ hasText: title });
    await expect(row).toBeVisible();

    const edge = startAt(width);
    // The top bar `gap` from the window's top, and the panels `gap` under it.
    const bar = await boxOf(page.getByRole("banner"));
    expect(bar.x, "the top bar from the window's left").toBe(edge);
    expect(bar.y, "the top bar from the window's top").toBe(gap);
    expect(bar.x + bar.width, "the top bar's end").toBe(width - edge);

    // Each panel shown, left to right, `gap` from the next, the first and last under the bar's ends.
    const threeColumns = width >= 1800;
    const panels = threeColumns ? [attention, journal, conversation] : [journal, attention];
    const boxes = [];
    for (const panel of panels) boxes.push(await boxOf(panel));
    for (const [at, box] of boxes.entries()) {
      if (at === 0) expect(box.x, "the first panel from the window's left").toBe(edge);
      expect(box.y, `panel ${at} under the top bar`).toBe(bar.y + bar.height + gap);
      expect(box.y + box.height, `panel ${at} from the window's foot`).toBe(800 - gap);
      const before = boxes[at - 1];
      if (before)
        expect(box.x, `panel ${at} from the one before`).toBeCloseTo(
          before.x + before.width + gap,
          1,
        );
      if (at === boxes.length - 1)
        expect(box.x + box.width, "the last panel's end").toBeCloseTo(width - edge, 1);
    }

    // Attention's header: its title from 1800px, below it the side panel's tabs in its place.
    const side = await boxOf(attention);
    if (threeColumns)
      expect(side.width, "Attention from 1800px").toBeCloseTo(Math.min(0.26 * width, 560), 1);
    const head = threeColumns
      ? await boxOf(attention.getByRole("heading", { name: "Attention", exact: true }))
      : await boxOf(page.getByRole("navigation", { name: "Side panel" }));
    expect(head.x, "Attention's header").toBe(side.x + inset);
    if (threeColumns) expect(head.y, "Attention's title line").toBe(side.y + inset + TITLE_DROP);
    // Its content: a row runs from the inset to the inset.
    const shown = await boxOf(row);
    expect(shown.x, "a row of Attention's start").toBe(side.x + inset);
    expect(shown.x + shown.width, "a row of Attention's end").toBe(side.x + side.width - inset);

    // The Conversation's composer, inset at either side and under it.
    if (!threeColumns)
      await page
        .getByRole("navigation", { name: "Side panel" })
        .getByRole("button", { name: /^Agent/ })
        .click();
    const talked = await boxOf(conversation);
    const composer = await boxOf(
      conversation.locator("form", {
        has: page.getByRole("textbox", { name: /^Message the Agent in / }),
      }),
    );
    expect(composer.x, "the Conversation's composer's start").toBe(talked.x + inset);
    expect(composer.x + composer.width, "its end").toBe(talked.x + talked.width - inset);
    expect(composer.y + composer.height, "its foot").toBe(talked.y + talked.height - inset);
    if (threeColumns) {
      const heading = await boxOf(conversation.getByRole("heading", { name: "Conversation" }));
      expect(heading.x, "the Conversation's title").toBe(talked.x + inset);
      expect(heading.y, "the Conversation's title line").toBe(talked.y + inset + TITLE_DROP);
    }

    // The Journal's header and composer, where its words keep the panel's width: below a panel
    // 736px wide the Journal's column is the panel's, as the journeys below measure at each width.
    const written = await boxOf(journal);
    if (written.width < 736) {
      const heading = await boxOf(journal.getByRole("heading", { name: "Journal", exact: true }));
      expect(heading.x, "the Journal's title").toBe(written.x + inset);
      expect(heading.y, "the Journal's title line").toBe(written.y + inset + TITLE_DROP);
      const box = await boxOf(journal.getByTestId("composer"));
      expect(box.x, "the Journal's composer's start").toBe(written.x + inset);
      expect(box.x + box.width, "its end").toBe(written.x + written.width - inset);
      expect(box.y + box.height, "its foot").toBe(written.y + written.height - inset);
      // At 768px the Journal keeps today's width of text.
      if (width === 768) expect(box.width, "the Journal's text at 768px").toBe(326);
    }

    // Settings: its list a panel at the same gap, its title on the inset and the column title's
    // line, and its section `gap` from it, on that line too.
    await page.goto("/settings/devices");
    const sections = page.getByRole("navigation", { name: "Settings sections" });
    const list = await boxOf(sections);
    expect(list.x, "Settings' list where the main screen starts").toBe(edge);
    expect(list.y, "Settings' list under the top bar").toBe(bar.y + bar.height + gap);
    const named = await boxOf(sections.getByRole("heading", { name: "Settings", exact: true }));
    expect(named.x, "Settings' title").toBe(list.x + inset);
    expect(named.y, "Settings' title line").toBe(list.y + inset + TITLE_DROP);
    const section = page.getByRole("region", { name: "Devices", exact: true });
    const heading = await boxOf(section.getByRole("heading", { name: "Devices", exact: true }));
    expect(heading.x, "the section's heading, gap from the list").toBe(list.x + list.width + gap);
    expect(heading.y, "the section's heading on the title line").toBe(named.y);
  });
}

/** The Journal's column at its widest (DESIGN.md Layout). */
const JOURNAL_COLUMN = 680;

/** Where what a box holds starts and ends across the page, its padding left out. */
const contentOf = (shown: Locator): Promise<[number, number]> =>
  shown.evaluate((element) => {
    const [box, style] = [element.getBoundingClientRect(), getComputedStyle(element)];
    return [
      box.left + Number.parseFloat(style.paddingLeft),
      box.right - Number.parseFloat(style.paddingRight),
    ];
  });

/** The Journal's column where its panel is narrower than 736px: its text at 768px and 1024px. */
const COLUMN_AT: Record<number, number> = { 768: 326, 1024: 488 };

for (const width of [768, 1024, 1280, 1510, 1800, 2560]) {
  test(`at ${width}px the Journal's header, day captions, Entries and composer keep to one column of at most 680px, centred in the panel`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
    const { inset } = spacingAt(width);
    const { id } = await contextOfOwn(page, testInfo, "Column");
    await callContextTool(page, id, "record_entry", { words: "The first of the day" });
    await callContextTool(page, id, "record_entry", {
      words: "The second of the day",
      tasks: [{ title: "Sweep the yard" }],
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const journal = columnNamed(page, "Journal");
    const entries = journal.getByTestId("entry");
    await expect(entries).toHaveCount(2);

    // The column: the panel's width less its inset either side, up to 680px, in the middle. At
    // 768px the panel is 366px and at 1024px 544px; from 1280px it is wider than 736px.
    const panel = await boxOf(journal);
    const column = COLUMN_AT[width] ?? JOURNAL_COLUMN;
    expect(Math.min(JOURNAL_COLUMN, panel.width - 2 * inset), "the panel less its inset").toBe(
      column,
    );
    const start = panel.x + (panel.width - column) / 2;
    const end = start + column;

    // The header: its title at the column's start, the search's field at its end.
    const title = await boxOf(journal.getByRole("heading", { name: "Journal", exact: true }));
    expect(title.x, "the Journal's title").toBeCloseTo(start, 0);
    const field = await boxOf(journal.getByRole("search"));
    expect(field.x + field.width, "the search's field's end").toBeCloseTo(end, 0);

    // A day's caption and its hairline, and each Entry's time, words and Tasks, start on the
    // column's own edge, the title's and the composer's.
    const caption = journal.getByRole("heading", { name: "Today", exact: true });
    expect((await boxOf(caption)).x, "the day's caption").toBeCloseTo(start, 0);
    expect(await contentOf(caption.locator("..")), "its hairline's end").toEqual([
      expect.closeTo(start, 0),
      expect.closeTo(end, 0),
    ]);
    for (const entry of await entries.all()) {
      expect((await boxOf(entry.locator(".entry-time"))).x, "an Entry's time").toBeCloseTo(
        start,
        0,
      );
      const words = await boxOf(entry.getByTestId("words"));
      expect(words.x, "an Entry's words").toBeCloseTo(start, 0);
      expect(words.x + words.width, "inside the column").toBeLessThanOrEqual(end + 0.5);
      // Its box, which is drawn only while it is hovered or focused, reaches `space-3` past them.
      const box = await boxOf(entry);
      expect([box.x, box.x + box.width], "an Entry's box").toEqual([
        expect.closeTo(start - 12, 0),
        expect.closeTo(end + 12, 0),
      ]);
    }
    const task = await boxOf(entries.last().locator(".task"));
    expect([task.x, task.x + task.width], "an Entry's Task").toEqual([
      expect.closeTo(start, 0),
      expect.closeTo(end, 0),
    ]);
    // The hairline between two Entries is the column's, whatever its box reaches.
    expect(
      await entries.last().evaluate((entry) => {
        const [box, line] = [entry.getBoundingClientRect(), getComputedStyle(entry, "::before")];
        const [left, right] = [Number.parseFloat(line.left), Number.parseFloat(line.right)];
        return [box.left + left, box.right - right, line.borderTopWidth];
      }),
      "the Entries' hairline",
    ).toEqual([expect.closeTo(start, 0), expect.closeTo(end, 0), "1px"]);
    // Nothing the column holds is wider than what scrolls, so it never scrolls sideways.
    expect(
      await journal.locator(".peer-body").evaluate((body) => body.scrollWidth - body.clientWidth),
      "no sideways scroll",
    ).toBe(0);

    // The composer, the column's width, its foot on the panel's inset.
    const composer = await boxOf(journal.getByTestId("composer"));
    expect([composer.x, composer.x + composer.width], "the Journal's composer").toEqual([
      expect.closeTo(start, 0),
      expect.closeTo(end, 0),
    ]);
    expect(composer.y + composer.height, "its foot").toBe(panel.y + panel.height - inset);

    // The edge under the header, drawn while the column is scrolled, is the panel's width.
    const cut = await boxOf(journal.locator(".peer-body"));
    expect([cut.x, cut.width], "the header's edge").toEqual([panel.x, panel.width]);
  });

  test(`at ${width}px a day's caption held at the column's top, an Entry's toolbar, Jump to latest and an Entry's page keep to the Journal's column`, async ({
    page,
  }, testInfo) => {
    test.skip(onPhone(testInfo), "The widths are set on the desktop's Device.");
    const { inset } = spacingAt(width);
    const { id } = await contextOfOwn(page, testInfo, "Column held");
    const lines = (first: string) =>
      [first, ...Array.from({ length: 4 }, (_, at) => `Line ${at + 1} of ${first}`)].join("\n\n");
    for (let at = 1; at <= 8; at++)
      await callContextTool(page, id, "record_entry", { words: lines(`Entry ${at}`) });
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const journal = columnNamed(page, "Journal");
    const entries = journal.getByTestId("entry");
    await expect(entries).toHaveCount(8);
    const panel = await boxOf(journal);
    const column = COLUMN_AT[width] ?? JOURNAL_COLUMN;
    expect(Math.min(JOURNAL_COLUMN, panel.width - 2 * inset), "the panel less its inset").toBe(
      column,
    );
    const start = panel.x + (panel.width - column) / 2;
    const end = start + column;
    const across = async (shown: Locator): Promise<[number, number]> => {
      const box = await boxOf(shown);
      return [box.x, box.x + box.width];
    };

    // Scrolled up a little, the day's caption is held at the column's top, its hairline ending
    // at the column's end, where the Entries' end.
    const body = journal.locator(".peer-body");
    await entries.nth(3).scrollIntoViewIfNeeded();
    await body.evaluate((scroller) => scroller.scrollBy(0, 40));
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const caption = journal.getByRole("heading", { name: "Today", exact: true });
    const held = await boxOf(caption.locator(".."));
    expect(held.y - (await boxOf(body)).y, "the caption held at the column's top").toBeLessThan(2);
    expect(await contentOf(caption.locator("..")), "the held caption and its hairline").toEqual([
      expect.closeTo(start, 0),
      expect.closeTo(end, 0),
    ]);
    // Its ground covers as much as an Entry scrolled under it is drawn on, hovered or focused.
    expect(await across(caption.locator("..")), "the held caption's ground").toEqual(
      await across(entries.nth(3)),
    );

    // An Entry's toolbar, shown under the pointer, at its top right, inside the column.
    const entry = entries.last();
    await entry.scrollIntoViewIfNeeded();
    await entry.hover();
    const toolbar = entry.getByRole("toolbar", { name: "Entry actions", exact: true });
    await expect(toolbar).toBeVisible();
    const [, right] = await across(toolbar);
    expect(right, "the toolbar's end, the column's").toBeCloseTo(end, 0);
    // `space-2` under the Entry's 1px hairline.
    expect((await boxOf(toolbar)).y - (await boxOf(entry)).y, "at the Entry's top").toBe(9);

    // Scrolled away from the newest, an Entry that arrives brings Jump to latest, centred in the
    // column above the composer.
    await entries.first().scrollIntoViewIfNeeded();
    await callContextTool(page, id, "record_entry", { words: "Arrived while scrolled up" });
    const pill = journal.getByRole("button", { name: /Jump to latest$/ });
    await expect(pill).toBeVisible();
    const [from, to] = await across(pill);
    expect((from + to) / 2, "Jump to latest, centred in the column").toBeCloseTo(
      (start + end) / 2,
      0,
    );
    expect(from, "inside the column").toBeGreaterThanOrEqual(start);
    expect(to, "inside the column").toBeLessThanOrEqual(end);
    expect((await boxOf(pill)).y + (await boxOf(pill)).height, "above the composer").toBeLessThan(
      (await boxOf(journal.getByTestId("composer"))).y,
    );
    await pill.click();
    await expect(pill).toHaveCount(0);

    // An Entry's page covers the whole panel, its words in the same column.
    await entry.scrollIntoViewIfNeeded();
    await (await entryAction(entry, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    await settled(opened);
    const covers = await boxOf(opened);
    expect([covers.x, covers.y, covers.width, covers.height], "the page over the panel").toEqual([
      panel.x,
      panel.y,
      panel.width,
      panel.height,
    ]);
    const words = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
    expect(await across(words), "the page's words, the column's width").toEqual([
      expect.closeTo(start, 0),
      expect.closeTo(end, 0),
    ]);
  });
}

test("below 720px the panels' spacing is as it was: the gutter 16px, the screen edge to edge", async ({
  page,
}, testInfo) => {
  const title = `Oil the hinge ${crypto.randomUUID().slice(0, 8)}`;
  await contextWith(page, testInfo, [title]);
  // The phone's own width, and a window under 720px with a mouse.
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 600, height: 800 });
  await page.goto("/");
  const width = await page.evaluate(() => window.innerWidth);
  const bar = await boxOf(page.getByRole("banner"));
  expect([bar.x, bar.y, bar.width], "the top bar, edge to edge").toEqual([0, 0, width]);
  const tabs = await boxOf(page.getByRole("navigation", { name: "Tabs" }));
  expect([tabs.x, tabs.width], "the tabs' pill on the gutter").toEqual([16, width - 32]);

  const attention = columnNamed(page, "Attention");
  const panel = await boxOf(attention);
  expect([panel.x, panel.y, panel.width], "Attention, edge to edge under the bar").toEqual([
    0,
    bar.height,
    width,
  ]);
  const heading = await boxOf(attention.getByRole("heading", { name: "Attention", exact: true }));
  expect([heading.x, heading.y], "Attention's title").toEqual([16, bar.height + 11]);
  const row = await boxOf(attention.getByRole("listitem").filter({ hasText: title }));
  expect([row.x, row.width], "a row of Attention on the gutter").toEqual([16, width - 32]);

  // The phone's tab, at either width under 720px.
  await page
    .getByRole("navigation", { name: "Tabs" })
    .getByRole("button", { name: /^Journal/ })
    .click();
  const journal = columnNamed(page, "Journal");
  const composer = await boxOf(journal.getByTestId("composer"));
  const written = await boxOf(journal);
  expect([composer.x, composer.width], "the Journal's composer on the gutter").toEqual([
    16,
    width - 32,
  ]);
  expect(written.y + written.height - (composer.y + composer.height), "under it").toBe(10);
});
