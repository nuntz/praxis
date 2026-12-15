import {
  boxOf,
  callContextTool,
  contextOfOwn,
  expect,
  holdAnswers,
  openJournal,
  test,
} from "./fixtures.ts";

test("the person Mentions a Person and References a Project by picking them as they type", async ({
  page,
}, testInfo) => {
  // Every run shares one Context, so each run's names are its own. A name holds no space, so
  // nothing typed after it is taken for part of it.
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const bea = `Bea-${tag}`;
  const fence = `Fence-${tag}`;

  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons" });
  const tasksAndProjects = journal.getByRole("listbox", { name: "Tasks and Projects" });

  // `@` opens the picker of Persons, which offers to make one from what was typed.
  await composer.pressSequentially(`Lunch with @${bea}`);
  await persons.getByRole("option", { name: `New Person “${bea}”` }).click();
  await expect(composer).toHaveValue(`Lunch with @${bea} `);
  // `#` opens the picker of Tasks and Projects only once a character follows it.
  await composer.pressSequentially("about #");
  await expect(tasksAndProjects).toBeHidden();
  await composer.pressSequentially(fence);
  await tasksAndProjects.getByRole("option", { name: `New Project “${fence}”` }).click();
  await composer.press("ControlOrMeta+Enter");

  const lunch = journal.getByTestId("entry").filter({ hasText: `Lunch with @${bea}` });
  await expect(lunch.getByTestId("words")).toHaveText(`Lunch with @${bea} about #${fence} `);
  await expect(lunch.getByRole("listitem")).toHaveText([`@${bea}`, `#${fence}`]);

  // The Person made is offered next time and picked from the keyboard. `@ali` typed and left
  // is text: only a pick makes a link.
  await composer.pressSequentially(`Called @${bea.toLowerCase()}`);
  await expect(persons.getByRole("option", { name: bea, exact: true })).toBeVisible();
  await composer.press("Enter");
  // Escape shuts the picker even before it has anything to show: each answer is held until after
  // it, so the answer lands late, as it does under load.
  const answers = await holdAnswers(page, "list_persons");
  await composer.pressSequentially(`and @ali-${tag}`);
  await answers.sent({ named: `ali-${tag}` });
  await composer.press("Escape");
  await answers.stop();
  await expect(persons).toBeHidden();
  await composer.press("ControlOrMeta+Enter");

  const called = journal.getByTestId("entry").filter({ hasText: `Called @${bea}` });
  await expect(called.getByTestId("words")).toHaveText(`Called @${bea} and @ali-${tag}`);
  await expect(called.getByRole("listitem")).toHaveText([`@${bea}`]);

  // A second Person with the same name is told apart by the latest Entry that Mentions each.
  await composer.pressSequentially(`Coffee with @${bea}`);
  await persons.getByRole("option", { name: `New Person “${bea}”` }).click();
  await composer.press("ControlOrMeta+Enter");
  await expect(journal.getByTestId("entry").filter({ hasText: `Coffee with @${bea}` })).toHaveCount(
    1,
  );
  await composer.pressSequentially(`@${bea}`);
  await expect(
    persons.getByRole("option", { name: new RegExp(`^${bea}.*Called @`) }),
  ).toBeVisible();
  await expect(
    persons.getByRole("option", { name: new RegExp(`^${bea}.*Coffee with @`) }),
  ).toBeVisible();

  // What the server kept, read back afresh.
  await page.reload();
  await openJournal(page, testInfo);
  await expect(lunch.getByRole("listitem")).toHaveText([`@${bea}`, `#${fence}`]);
  await expect(called.getByRole("listitem")).toHaveText([`@${bea}`]);
});

test("an answer for a Mention left before it landed is not offered for the next", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const persons = journal.getByRole("listbox", { name: "Persons" });

  // Each answer is held, so the person leaves the words before the first lands.
  const answers = await holdAnswers(page, "list_persons");
  await composer.pressSequentially(`@ali-${tag}`);
  await answers.sent({ named: `ali-${tag}` });
  await composer.blur();
  await answers.release();

  // Back in, a second Mention: while its own answer is out, the first's is not shown for it.
  await composer.focus();
  await composer.press("End");
  await composer.pressSequentially(` @bo-${tag}`);
  await answers.sent({ named: `bo-${tag}` });
  await expect(persons.getByRole("option", { name: `New Person “ali-${tag}”` })).toHaveCount(0);
  await answers.stop();
  await expect(persons.getByRole("option", { name: `New Person “bo-${tag}”` })).toBeVisible();
});

test("the composer names what its draft will link on a line under the words, in pick order, and a name typed by hand or typed into is not on it", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Links line");
  await callContextTool(page, id, "create_person", { name: "Priya Raman" });
  await callContextTool(page, id, "create_project", { name: "Supplier onboarding" });
  await page.goto("/");
  const { journal, composer } = await openJournal(page, testInfo);
  const form = journal.getByTestId("composer");
  const links = form.getByText(/^Links /);
  const record = form.getByRole("button", { name: "Record", exact: true });
  const persons = journal.getByRole("listbox", { name: "Persons", exact: true });
  const tasksAndProjects = journal.getByRole("listbox", { name: "Tasks and Projects" });

  // With no pick the line is not drawn and takes no room.
  await composer.pressSequentially("Called ");
  await expect(links).toHaveCount(0);
  const bare = (await boxOf(form)).height;

  await composer.pressSequentially("@Pri");
  await expect(persons.getByRole("option", { name: "Priya Raman", exact: true })).toBeVisible();
  await composer.press("Enter");
  await expect(links).toHaveText("Links @Priya Raman");
  await composer.pressSequentially("about #Suppl");
  await expect(
    tasksAndProjects.getByRole("option", { name: "Supplier onboarding · Project", exact: true }),
  ).toBeVisible();
  await composer.press("Enter");
  await expect(links).toHaveText("Links @Priya Raman, #Supplier onboarding");
  // Heard with the field, as a Follow-up's line is.
  await expect(composer).toHaveAccessibleDescription("Links @Priya Raman, #Supplier onboarding");

  // One line, under the field and above the send's row.
  const [field, line, send] = [await boxOf(composer), await boxOf(links), await boxOf(record)];
  expect(line.y, "the line, under the field").toBeGreaterThanOrEqual(field.y + field.height);
  expect(line.y + line.height, "the line, above Record").toBeLessThanOrEqual(send.y);
  const height = await links.evaluate((shown) =>
    Number.parseFloat(getComputedStyle(shown).lineHeight),
  );
  expect(line.height, "the line, one line").toBeLessThanOrEqual(height + 1);

  // A name typed by hand, its picker shut, is text: never on the line.
  await composer.pressSequentially("and @Priya Raman");
  await expect(persons).toBeVisible();
  await composer.press("Escape");
  await expect(composer).toHaveValue(
    "Called @Priya Raman about #Supplier onboarding and @Priya Raman",
  );
  await expect(links).toHaveText("Links @Priya Raman, #Supplier onboarding");

  // Typed into, the picked name loses its link, and the line its name.
  await composer.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(11, 11));
  await composer.pressSequentially("x");
  await composer.press("Escape");
  await expect(composer).toHaveValue(
    "Called @Prixya Raman about #Supplier onboarding and @Priya Raman",
  );
  await expect(links).toHaveText("Links #Supplier onboarding");

  // The line goes as Record sends the draft, and the composer is as tall as with no pick.
  await composer.press("ControlOrMeta+Enter");
  await expect(links).toHaveCount(0);
  const sent = journal.getByTestId("entry").filter({ hasText: "Called @Prixya Raman" });
  await expect(sent.getByRole("listitem")).toHaveText(["#Supplier onboarding"]);
  await expect(composer).toBeFocused();
  expect((await boxOf(form)).height, "the composer, as with no pick").toBe(bare);
});
