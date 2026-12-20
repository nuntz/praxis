import type { TestInfo } from "@playwright/test";
import {
  callContextTool,
  contextOfOwn,
  contextWith,
  dayAfter,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  openSettings,
  showTab,
  test,
  todayOf,
  typeOf,
} from "./fixtures.ts";

// The type roles of DESIGN.md held by measuring the screen as rendered, so text drawn in one role
// looks the same in each column: a Message's words and the Agent's answer at one size, an act
// in text in `meta` at 600, each column's head in Column title, a heading over a list in Caption
// and each column's empty line in the base, on a phone too.

/** Body from 720px up, and Body on a phone below it. */
function bodyOn(testInfo: TestInfo) {
  return onPhone(testInfo)
    ? { size: "16px", line: "23px", weight: "400" }
    : { size: "15px", line: "22px", weight: "400" };
}
const caption = { size: "12px", line: "16px", weight: "600", tracking: "0.12px" };
const meta = { size: "13px", line: "18px", weight: "400" };

test("a Message's words and the Agent's answer are one size, Body on a phone below 720px and Body wider, its Markdown at the answer's size", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "One size");
  await callContextTool(page, id, "send_message", {
    words: "Say: ## A heading\n\nA line with `code` in it.\n\n- An item\n\n> A quote",
  });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const messages = page
    .getByRole("region", { name: "Conversation" })
    .getByRole("list", { name: "Messages" })
    .getByTestId("message");
  const answer = messages.last().getByTestId("words");
  await expect(answer.getByRole("heading", { name: "A heading" })).toBeVisible();

  const body = bodyOn(testInfo);
  expect(
    await typeOf(
      messages
        .first()
        .getByRole("paragraph")
        .filter({ hasText: /^Say: / }),
    ),
    "the person's",
  ).toMatchObject(body);
  expect(await typeOf(answer.getByText("A line with")), "the answer's").toMatchObject(body);
  // A heading, a list and a quote at the answer's size; inline code at 0.88em of it.
  for (const [named, shown] of [
    ["a heading", answer.getByRole("heading", { name: "A heading" })],
    ["a list", answer.getByRole("listitem")],
    ["a quote", answer.getByRole("blockquote")],
  ] as const) {
    expect((await typeOf(shown)).size, named).toBe(body.size);
  }
  const code = Number.parseFloat((await typeOf(answer.getByRole("code"))).size);
  expect(code).toBeCloseTo(0.88 * Number.parseFloat(body.size), 1);
});

test("Save this Run's transcript is an act in text in meta at 600, under a failed Run's Notice and in a Run's fold", async ({
  page,
}, testInfo) => {
  const { id, name } = await contextOfOwn(page, testInfo, "Quiet save");
  await callContextTool(page, id, "send_message", { words: "Record: Errands" });
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  const meta600 = { size: "13px", line: "18px", weight: "600" };

  const answer = messages.last();
  await answer.locator("summary").click();
  const inFold = answer.getByRole("button", { name: "Save this Run's transcript" });
  await expect(inFold).toBeVisible();
  expect(await typeOf(inFold), "in a Run's fold").toMatchObject(meta600);

  const words = `Unreachable once: are you there ${name}`;
  await conversation
    .getByRole("textbox", { name: `Message the Agent in ${name}`, exact: true })
    .fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const failed = messages.filter({ hasText: words });
  const underNotice = failed.getByRole("button", { name: "Save this Run's transcript" });
  await expect(underNotice).toBeVisible();
  expect(await typeOf(underNotice), "under a failed Run's Notice").toMatchObject(meta600);
});

test("each column's head is Column title at every width, and a section of Settings keeps Screen title on a phone", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Column heads");
  await page.goto("/");
  const columnTitle = { size: "20px", line: "26px", weight: "700", tracking: "-0.2px" };
  for (const [tab, title] of [
    ["Attention", "Attention"],
    ["Journal", "Journal"],
    ["Agent", "Conversation"],
  ] as const) {
    await showTab(page, testInfo, tab);
    const heading = page
      .getByRole("region", { name: title, exact: true })
      .getByRole("heading", { name: title, exact: true, level: 2 });
    await expect(heading).toBeVisible();
    expect(await typeOf(heading), title).toMatchObject(columnTitle);
  }

  const section = await openSettings(page, "Trash");
  const heading = section.getByRole("heading", { name: "Trash", exact: true });
  expect(await typeOf(heading)).toMatchObject(
    onPhone(testInfo)
      ? { size: "26px", line: "32px", weight: "700", tracking: "-0.52px" }
      : columnTitle,
  );
});

test("the Journal's composer sets its words in Words at every width, and the Conversation's in Body on a phone, both on the Words' line", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Composer type");
  await page.goto("/");
  const words = { size: "17px", line: "26px", weight: "400" };
  const bodyOnPhone = { size: "16px", line: "26px", weight: "400" };
  const widths = onPhone(testInfo) ? [412] : [1280, 1000];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    for (const [tab, title, named, type] of [
      ["Journal", "Journal", /^Record an Entry in /, words],
      ["Agent", "Conversation", /^Message the Agent in /, bodyOnPhone],
    ] as const) {
      await showTab(page, testInfo, tab);
      const field = page
        .getByRole("region", { name: title, exact: true })
        .getByRole("textbox", { name: named });
      await expect(field).toBeVisible();
      expect(await typeOf(field), `${title}'s at ${width}px, at rest`).toMatchObject(type);
      await field.focus();
      expect(await typeOf(field), `${title}'s at ${width}px, open`).toMatchObject(type);
      await field.blur();
    }
  }
});

test("a heading over a list is Caption at every width: Attention's sections, the weeks ahead's days and the groups of what a search finds, a count beside it at 400", async ({
  page,
}, testInfo) => {
  const title = "Repot the fern";
  const { id, tasks } = await contextWith(page, testInfo, [title]);
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: dayAfter(await todayOf(page, id), 2),
  });
  await page.goto("/");
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });

  for (const [named, heading] of [
    ["Due", attention.getByRole("heading", { name: "Due", exact: true })],
    ["Loose", attention.getByRole("heading", { name: "Loose", exact: true })],
  ] as const) {
    await expect(heading).toBeVisible();
    expect(await typeOf(heading), named).toMatchObject(caption);
  }
  // Nothing is due today, which Due says a step smaller, under its heading.
  expect(await typeOf(attention.getByText("Nothing due today.")), "Due's note").toMatchObject(meta);

  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const ahead = attention.getByRole("region", { name: "The weeks ahead", exact: true });
  const day = ahead.getByRole("heading", { level: 4 });
  await expect(day).toHaveCount(1);
  expect(await typeOf(day), "a day of the weeks ahead").toMatchObject(caption);

  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  await field.fill(title);
  const found = journal.getByRole("region", { name: "Found" });
  // Every group is headed by one SectionTitle, measured here in the group the Task is found in.
  const group = found.getByRole("heading", { name: /^Tasks \d+$/ });
  await expect(group).toBeVisible();
  expect(await typeOf(group), "the Tasks found").toMatchObject(caption);
  expect((await typeOf(group.getByText(/^\d+$/))).weight, "their count").toBe("400");
});

test("Attention with nothing open says so in the base, as the Journal and the Conversation do, while a note inside a section stays in Meta", async ({
  page,
}, testInfo) => {
  const { name } = await contextOfOwn(page, testInfo, "Nothing open");
  await page.goto("/");
  const body = bodyOn(testInfo);

  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const empty = attention.getByText("Nothing is open to act on.", { exact: true });
  await expect(empty).toBeVisible();
  expect(await typeOf(empty), "Attention's").toMatchObject(body);

  await attention.getByRole("button", { name: "The weeks ahead" }).click();
  const nothingAhead = attention
    .getByRole("region", { name: "The weeks ahead", exact: true })
    .getByText(/^Nothing is due or Deferred until /);
  await expect(nothingAhead).toBeVisible();
  expect(await typeOf(nothingAhead), "the weeks ahead's note").toMatchObject(meta);

  for (const [tab, title, words] of [
    ["Journal", "Journal", `Nothing recorded in ${name} yet.`],
    ["Agent", "Conversation", `Nothing said to the Agent in ${name} yet.`],
  ] as const) {
    await showTab(page, testInfo, tab);
    const line = page.getByRole("region", { name: title, exact: true }).getByText(words, {
      exact: true,
    });
    await expect(line).toBeVisible();
    expect(await typeOf(line), `the ${title}'s`).toMatchObject(body);
  }
});

test("the switcher's name is Body on a phone and Body wider, at 600, and a badge counts in tabular figures", async ({
  page,
}, testInfo) => {
  const { id, tasks } = await contextWith(page, testInfo, ["Post the parcel"]);
  // Due today, so it is counted as to act on.
  await callContextTool(page, id, "set_task_dates", {
    id: tasks[0]?.id,
    due_date: await todayOf(page, id),
  });
  // In between the Attention button carries the count; on a phone, the Attention tab.
  if (!onPhone(testInfo)) await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/");
  const banner = page.getByRole("banner");
  const name = banner.getByRole("button", { name: /^Context: / }).locator(".context-name");
  const body = bodyOn(testInfo);
  expect(await typeOf(name)).toMatchObject({ size: body.size, line: body.line, weight: "600" });

  const badge = onPhone(testInfo)
    ? page.getByRole("navigation", { name: "Tabs" }).locator(".badge")
    : banner.getByRole("button", { name: /^Attention/ }).locator(".badge");
  await expect(badge).toBeVisible();
  await expect(badge).toHaveCSS("font-variant-numeric", "tabular-nums");
});
