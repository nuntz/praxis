import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  boxOf,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextOfOwn,
  expect,
  holdNext,
  lastShown,
  MUTED,
  makeContext,
  onPhone,
  openSettings,
  routeOnce,
  switchTo,
  test,
  tripleClickSelects,
} from "./fixtures.ts";

// The Changes (section 8.6): what changed in a Context and who changed it, narrowed by caller,
// with what an outside agent read listed alongside (section 7.3). A Context of the journey's own,
// so its change log is its own.

/** An outside agent with a Connection's address pasted into it, signed in as the person. */
async function connectTo(address: string): Promise<Client> {
  const client = new Client(
    { name: "a browser journey", version: "1" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(address)));
  return client;
}

test("the person sees what changed and who changed it, with a Connection's reads alongside, and narrows it to one caller", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, {
    name: `Changes ${testInfo.project.name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, id);
  const mine = `Called the plumber ${tag}`;
  await callContextTool(page, id, "record_entry", { words: mine });
  const agentName = `Claude ${tag}`;
  const { record: connection } = await callDeploymentTool(page, "create_connection", {
    name: agentName,
    context_id: id,
    reading_only: false,
  });
  await page.goto("/");
  const agent = await connectTo(new URL(connection.address, page.url()).href);
  const theirs = `Noted from elsewhere ${tag}`;
  await agent.callTool({ name: "list_entries", arguments: {} });
  await agent.callTool({ name: "record_entry", arguments: { words: theirs } });

  const changes = await openSettings(page, "Changes");
  const list = changes.getByRole("list", { name: "Changes and reads" });

  // Newest first: the Connection's Entry, its read before it, then the person's own.
  const lines = list.getByTestId(/^(change|connection-read)$/);
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText(agentName);
  await expect(lines.nth(0)).toContainText(`Entry made ${theirs}`);
  await expect(lines.nth(1)).toContainText(agentName);
  await expect(lines.nth(1)).toContainText("Listed Entries: 1 record");
  await expect(lines.nth(2)).toContainText("You");
  await expect(lines.nth(2)).toContainText(`Entry made ${mine}`);
  // What the agent read holds none of what it was given.
  await expect(changes.getByTestId("connection-read")).not.toContainText(mine);

  const madeBy = changes.getByRole("combobox", { name: "Made by" });
  await madeBy.selectOption({ label: "You" });
  await expect(list.getByTestId("change")).toHaveCount(1);
  await expect(list.getByTestId("change")).toContainText(mine);
  await expect(list.getByTestId("connection-read")).toHaveCount(0);

  await madeBy.selectOption({ label: agentName });
  await expect(list.getByTestId("change")).toHaveCount(1);
  await expect(list.getByTestId("change")).toContainText(theirs);
  await expect(list.getByTestId("connection-read")).toHaveCount(1);

  // A change made meanwhile comes over the live channel, if it is the caller's narrowed to: the
  // person's own, which comes first, is left out once the agent's after it shows.
  await callContextTool(page, id, "record_entry", { words: `Mine again ${tag}` });
  const later = `Later from elsewhere ${tag}`;
  await agent.callTool({ name: "record_entry", arguments: { words: later } });
  await expect(list.getByTestId("change").first()).toContainText(later);
  await expect(list.getByTestId("change")).toHaveCount(2);

  // A change that lands while the list is being read is shown once: the list is read again after
  // that read, whose answer is from before the change or holds it already.
  const reading = new RegExp(`/api/contexts/${id}/tools/list_changes$`);
  const held = await holdNext(page, reading);
  await madeBy.selectOption({ label: "Anyone" });
  await held.asked();
  const during = `Meanwhile from elsewhere ${tag}`;
  await agent.callTool({ name: "record_entry", arguments: { words: during } });
  const readAgain = page.waitForRequest(reading);
  await held.release();
  await readAgain;
  await expect(list.getByTestId("change").filter({ hasText: during })).toHaveCount(1);
  await expect(list.getByTestId("change")).toHaveCount(5);
});

test("the person sees what a delete and a restore did in words, with what a rule did folded", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, {
    name: `Changes folded ${testInfo.project.name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, id);
  const words = `Plan the move ${tag}`;
  const titles = [`Book the van ${tag}`, `Pack the books ${tag}`];
  const { record } = await callContextTool(page, id, "record_entry", {
    words,
    tasks: titles.map((title) => ({ title })),
  });
  await callContextTool(page, id, "delete_entry", { id: record.id });
  await callContextTool(page, id, "restore", { id: record.id });
  await page.goto("/");

  const changes = await openSettings(page, "Changes");
  const list = changes.getByRole("list", { name: "Changes and reads" });
  const lines = list.getByTestId("change");
  await expect(lines).toHaveCount(3);
  const [restored, deleted] = [lines.nth(0), lines.nth(1)];
  await expect(restored).toContainText(`Entry restored from the Trash ${words}`);
  await expect(restored).toContainText("and 2 Tasks restored from the Trash by a rule");
  await expect(deleted).toContainText(`Entry sent to the Trash ${words}`);

  // What the rule did is one line, which opens in place to list each Task it sent.
  const fold = deleted.getByText("and 2 Tasks sent to the Trash by a rule");
  for (const title of titles) await expect(deleted.getByText(title)).toBeHidden();
  if (!onPhone(testInfo)) {
    // Hovered its words turn ink, muted as they are beside the change (DESIGN.md, Buttons).
    await expect(fold).toHaveCSS("color", MUTED);
    await fold.hover();
    await expect(fold).toHaveCSS("color", "rgb(26, 29, 35)");
  }
  await fold.click();
  for (const title of titles) await expect(deleted.getByText(title)).toBeVisible();

  // Its words are not text to select, as a button's are not: a selection made across them, as a
  // triple-click or a long press makes, holds none of them. Its three clicks leave it closed.
  const selected = await tripleClickSelects(fold);
  for (const word of ["Tasks", "rule"]) expect(selected).not.toContain(word);
  for (const title of titles) await expect(deleted.getByText(title)).toBeHidden();
});

test("a setting's line, a Held Change's, a Connection's read and a summary that is gone have no link, and a record beside them has one", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes with no link");
  const agentName = `Claude ${crypto.randomUUID().slice(0, 8)}`;
  const { record: connection } = await callDeploymentTool(page, "create_connection", {
    name: agentName,
    context_id: id,
    reading_only: true,
  });
  await page.goto("/");
  const agent = await connectTo(new URL(connection.address, page.url()).href);
  await agent.callTool({ name: "list_entries", arguments: {} });
  await callContextTool(page, id, "set_brief_time", { time: "07:30" });
  const words = "Called the landlord";
  const { record: entry } = await callContextTool(page, id, "record_entry", { words });
  // The Agent's edit of the person's words waits as a Held Change.
  await callContextTool(page, id, "send_message", {
    words: `Edit ${entry.id} at ${entry.version}: Rang the landlord`,
  });
  await expect
    .poll(async () => (await callContextTool(page, id, "list_held_changes", {})).items.length)
    .toBe(1);
  const { record: gone } = await callContextTool(page, id, "record_entry", {
    words: "A secret",
    tasks: [{ title: "One" }, { title: "Two" }],
  });
  await callContextTool(page, id, "delete_entry", { id: gone.id });
  await callContextTool(page, id, "remove_for_good", { id: gone.id });

  const changes = await openSettings(page, "Changes");
  const lines = changes.getByTestId("change");
  await expect(lines.filter({ hasText: "Entry removed for good: its words are gone" })).toHaveCount(
    1,
  );
  await expect(lines.filter({ hasText: "Context Brief's time set" })).toHaveCount(1);
  await expect(lines.filter({ hasText: "Held Change left" })).toHaveCount(1);
  await expect(changes.getByTestId("connection-read")).toHaveCount(1);
  // The one record whose words are kept is the one link.
  await expect(
    changes.getByRole("list", { name: "Changes and reads" }).getByRole("link"),
  ).toHaveText([words]);
});

test("a Task finished and one renamed are each said so, not only changed", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { id } = await makeContext(page, {
    name: `Changes said ${testInfo.project.name} ${tag}`,
    time_zone: "UTC",
    accent: "teal",
  });
  await lastShown(page, id);
  const { record } = await callContextTool(page, id, "record_entry", {
    words: `Plan the move ${tag}`,
    tasks: [{ title: `Book a van ${tag}` }],
  });
  const [task] = record.tasks;
  const renamed = `Book the big van ${tag}`;
  await callContextTool(page, id, "rename_task", { id: task.id, title: renamed });
  await callContextTool(page, id, "finish_task", { id: task.id });
  await page.goto("/");

  const changes = await openSettings(page, "Changes");
  const lines = changes.getByRole("list", { name: "Changes and reads" }).getByTestId("change");
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0).getByRole("listitem")).toHaveText([`Task finished ${renamed}`]);
  await expect(lines.nth(1).getByRole("listitem")).toHaveText([`Task renamed ${renamed}`]);
});

test("an Entry moved with its Tasks reads as moved in both Contexts' Changes, neither deleted nor made", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const made = (name: string) =>
    makeContext(page, {
      name: `${name} ${testInfo.project.name} ${tag}`,
      time_zone: "UTC",
      accent: "teal",
    });
  const work = await made("Moved from");
  const home = await made("Moved to");
  await lastShown(page, work.id);
  const words = `Fix the gate ${tag}`;
  const titles = [`Buy hinges ${tag}`, `Oil the latch ${tag}`];
  const { record: entry } = await callContextTool(page, work.id, "record_entry", {
    words,
    tasks: titles.map((title) => ({ title })),
  });
  const record = { kind: "entry", id: entry.id };
  const { unit } = await callContextTool(page, work.id, "get_move_unit", record);
  await callDeploymentTool(page, "move_record", {
    from: work.id,
    to: home.id,
    record,
    unit: (unit as { id: string }[]).map((moving) => moving.id),
  });
  await page.goto("/");

  // The Context left keeps none of the unit's words, so what went with the Entry opens on nothing.
  const left = await openSettings(page, "Changes");
  const leaving = left.getByTestId("change").first();
  await expect(leaving.getByRole("listitem")).toHaveText([
    "Entry moved to another Context",
    "and 2 Tasks moved to another Context by a rule",
  ]);
  await closeSettings(page);

  await switchTo(page, home.name);
  const reached = await openSettings(page, "Changes");
  const arriving = reached.getByTestId("change");
  await expect(arriving).toHaveCount(1);
  await expect(arriving).toContainText(`Entry moved here from another Context ${words}`);
  const fold = arriving.getByText("and 2 Tasks moved here from another Context by a rule");
  await fold.click();
  for (const title of titles) await expect(arriving.getByText(title)).toBeVisible();
});

test("narrowed to a caller who changed nothing, Changes says who, though others changed something", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Changes by no one");
  const agentName = `Claude ${crypto.randomUUID().slice(0, 8)}`;
  await callDeploymentTool(page, "create_connection", {
    name: agentName,
    context_id: id,
    reading_only: false,
  });
  await page.goto("/");
  const changes = await openSettings(page, "Changes");
  const nothing = changes.getByText(/here in the last 90 days\.$/);
  const madeBy = changes.getByRole("combobox", { name: "Made by" });
  await expect(nothing).toHaveText("Nothing changed here in the last 90 days.");
  await madeBy.selectOption({ label: "You" });
  await expect(nothing).toHaveText("You changed nothing here in the last 90 days.");

  // The person changes something, so that nothing changed at all is true of no one's list now.
  await callContextTool(page, id, "record_entry", { words: "Called the plumber" });
  await expect(changes.getByTestId("change")).toHaveCount(1);
  for (const [label, said] of [
    ["The Agent", "The Agent changed nothing here in the last 90 days."],
    ["The clock, in a Brief or a Review", "The clock changed nothing here in the last 90 days."],
    [agentName, `${agentName} changed and read nothing here in the last 90 days.`],
  ] as const) {
    await madeBy.selectOption({ label });
    await expect(nothing).toHaveText(said);
    await expect(changes.getByTestId("change")).toHaveCount(0);
  }
});

test.describe(() => {
  // Their routes hold the server's answer or stand in for it, and a request from a page the service
  // worker controls goes past them once it has claimed the page, as it may by then under load.
  test.use({ serviceWorkers: "block" });

  test("narrowed, Changes keeps the lines before, marked busy, until the new ones are read", async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, "Changes kept");
    const words = "Called the plumber";
    await callContextTool(page, id, "record_entry", { words });
    // Anyone's list says it has earlier changes, as one of more than a page does.
    const reading = new RegExp(`/api/contexts/${id}/tools/list_changes$`);
    await page.route(reading, async (route) => {
      const response = await route.fetch();
      const { value } = await response.json();
      const narrowed = route.request().postDataJSON().caller !== undefined;
      await route.fulfill({ response, json: { ok: true, value: { ...value, more: !narrowed } } });
    });
    await page.goto("/");
    const changes = await openSettings(page, "Changes");
    const list = changes.getByRole("list", { name: "Changes and reads" });
    const lines = list.getByTestId("change");
    const nothing = changes.getByText(/here in the last 90 days\.$/);
    const earlier = changes.getByRole("button", { name: "Show earlier" });
    const madeBy = changes.getByRole("combobox", { name: "Made by" });
    await expect(lines).toHaveCount(1);
    await expect(list).not.toHaveAttribute("aria-busy", "true");
    await expect(earlier).toBeVisible();

    const agents = await holdNext(page, reading);
    await madeBy.selectOption({ label: "The Agent" });
    await agents.asked();
    await expect(list).toHaveAttribute("aria-busy", "true");
    await expect(lines).toHaveText([new RegExp(words)]);
    // The earlier ones would be of the narrowing before.
    await expect(earlier).toHaveCount(0);
    await agents.release();
    await expect(nothing).toHaveText("The Agent changed nothing here in the last 90 days.");
    await expect(nothing).not.toHaveAttribute("aria-busy", "true");
    await expect(lines).toHaveCount(0);

    // A list with nothing in it is kept as one with lines is, and names the caller it was read for.
    const mine = await holdNext(page, reading);
    await madeBy.selectOption({ label: "You" });
    await mine.asked();
    await expect(nothing).toHaveAttribute("aria-busy", "true");
    await expect(nothing).toHaveText("The Agent changed nothing here in the last 90 days.");
    await mine.release();
    await expect(lines).toHaveText([new RegExp(words)]);
    await expect(list).not.toHaveAttribute("aria-busy", "true");

    // Left with the read still out, as the screen is checked.
    const anyones = await holdNext(page, reading);
    await madeBy.selectOption({ label: "Anyone" });
    await anyones.asked();
    await expect(list).toHaveAttribute("aria-busy", "true");
    await expect(lines).toHaveText([new RegExp(words)]);
  });

  test("a Connection that ended, known from the list alone, stays chosen while its narrowed list is read", async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, "Changes by one ended");
    const agentName = `Claude ${crypto.randomUUID().slice(0, 8)}`;
    const { record: connection } = await callDeploymentTool(page, "create_connection", {
      name: agentName,
      context_id: id,
      reading_only: false,
    });
    await page.goto("/");
    const agent = await connectTo(new URL(connection.address, page.url()).href);
    const theirs = "Noted from elsewhere";
    await agent.callTool({ name: "record_entry", arguments: { words: theirs } });
    await callDeploymentTool(page, "end_connection", { id: connection.id });
    await callContextTool(page, id, "record_entry", { words: "Called the plumber" });

    const changes = await openSettings(page, "Changes");
    const lines = changes.getByTestId("change");
    const madeBy = changes.getByRole("combobox", { name: "Made by" });
    const chosen = madeBy.getByRole("option", { selected: true });
    await expect(lines).toHaveCount(2);
    const held = await holdNext(page, new RegExp(`/api/contexts/${id}/tools/list_changes$`));
    await madeBy.selectOption({ label: agentName });
    await held.asked();
    await expect(chosen).toHaveText(agentName);
    await expect(lines).toHaveCount(2);
    await held.release();
    await expect(lines).toHaveCount(1);
    await expect(lines).toContainText(theirs);
    await expect(chosen).toHaveText(agentName);
  });

  test("a narrowed list that could not be read says so where the old lines were, and shows none of them", async ({
    page,
  }, testInfo) => {
    const { id } = await contextOfOwn(page, testInfo, "Changes unread");
    await callContextTool(page, id, "record_entry", { words: "Called the plumber" });
    await page.goto("/");
    const changes = await openSettings(page, "Changes");
    const list = changes.getByRole("list", { name: "Changes and reads" });
    const lines = changes.getByTestId("change");
    const alert = changes.getByRole("alert");
    const madeBy = changes.getByRole("combobox", { name: "Made by" });
    await expect(lines).toHaveCount(1);
    const listAt = await boxOf(list);

    const reading = new RegExp(`/api/contexts/${id}/tools/list_changes$`);
    const refused = "The Changes were refused.";
    await routeOnce(page, reading, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: refused } } }),
    );
    await madeBy.selectOption({ label: "The Agent" });
    await expect(alert).toHaveText(refused);
    await expect(lines).toHaveCount(0);
    await expect(changes.getByText(/here in the last 90 days\.$/)).toHaveCount(0);
    expect((await boxOf(alert)).y, "what went wrong, where the list was").toBe(listAt.y);

    // Gone, the old lines do not come back while another caller's are read.
    const mine = await holdNext(page, reading);
    await madeBy.selectOption({ label: "You" });
    await mine.asked();
    await expect(lines).toHaveCount(0);
    await mine.release();
    await expect(lines).toHaveCount(1);
    await expect(alert).toHaveCount(0);

    await page.context().setOffline(true);
    await madeBy.selectOption({ label: "Anyone" });
    await expect(alert).toHaveText("The Changes need the network.");
    await expect(lines).toHaveCount(0);
  });
});
