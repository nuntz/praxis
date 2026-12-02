import {
  callContextTool,
  contextOfOwn,
  expect,
  onPhone,
  openSettings,
  showTab,
  test,
  typeOf,
} from "./fixtures.ts";

// The type roles of DESIGN.md held by measuring the screen as rendered, so text drawn in one role
// looks the same in each column: a Message's words and the Agent's answer at one size, a quiet
// button in `meta` at 600, and each column's head in Column title, on a phone too.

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

  const body = onPhone(testInfo)
    ? { size: "16px", line: "23px", weight: "400" }
    : { size: "15px", line: "22px", weight: "400" };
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

test("Save this Run's transcript is a quiet button in meta at 600, under a failed Run's Notice and in a Run's fold", async ({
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
