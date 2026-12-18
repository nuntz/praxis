import type { Locator, Page, TestInfo, WebSocketRoute } from "@playwright/test";
import {
  accepted,
  boxOf,
  callContextTool,
  closeSettings,
  contextOfOwn,
  entryAction,
  expect,
  holdLiveChanges,
  holdNext,
  keepCopyHere,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// Each link under an Entry takes a remove, which takes off that one link and leaves the words as
// they are, and the Journal's line says what was removed, with Put back (section 8.4). Each journey
// has a Context of its own, so the Entries and Persons it reads are its own.

type Linked = { name: string; kind: "person" | "project"; at: number | null };

/**
 * A Context of the journey's own holding one Entry with these words, each name in them linked
 * where it is first found after `at` in them, or with no anchor where `at` is null, made with it:
 * a Person's a Mention, a Project's a Reference. The Journal is open on it.
 */
async function entryLinking(
  page: Page,
  testInfo: TestInfo,
  named: string,
  words: string,
  linked: Linked[],
) {
  const context = await contextOfOwn(page, testInfo, named);
  const persons = new Map<string, string>();
  const links = [];
  for (const { name, kind, at } of linked) {
    const start = at === null ? null : words.indexOf(name, at);
    if (start === -1) throw new Error(`“${name}” is in the words`);
    const anchor = start === null ? undefined : { start: start - 1, end: start + name.length };
    if (kind === "project") {
      links.push({ to: { kind: "new_project", name }, anchor });
      continue;
    }
    // A Person named twice is one Person, Mentioned at both places.
    const known = persons.get(name);
    if (known) {
      links.push({ to: { kind: "person", id: known }, anchor });
      continue;
    }
    const { record } = await callContextTool(page, context.id, "create_person", { name });
    persons.set(name, record.id);
    links.push({ to: { kind: "person", id: record.id }, anchor });
  }
  const { record: entry } = await callContextTool(page, context.id, "record_entry", {
    words,
    links,
  });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const shown = journal.locator(`[id="entry-${entry.id}"]`);
  const list = shown.getByRole("list", { name: "Mentions and References", exact: true });
  await expect(list.getByRole("listitem")).toHaveCount(linked.length);
  return {
    context,
    entry,
    persons,
    journal,
    shown,
    pills: list.getByRole("listitem"),
    remove: (name: string) => list.getByRole("button", { name: `Remove ${name}`, exact: true }),
    line: journal.getByRole("status"),
  };
}

test("a Mention and a Reference under an Entry each take a remove named for the link, which takes off that link alone, and Put back brings it back at its place", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [priya, fence] = [`Priya Raman ${tag}`, `Fence ${tag}`];
  const words = `Called @${priya} about #${fence} today`;
  const { shown, pills, remove, line } = await entryLinking(page, testInfo, "Link removes", words, [
    { name: priya, kind: "person", at: 0 },
    { name: fence, kind: "project", at: 0 },
  ]);
  await expect(pills).toHaveText([`@${priya}`, `#${fence}`]);

  await accepted(page, "remove_link", () => remove(`@${priya}`).click());
  await expect(pills).toHaveText([`#${fence}`]);
  await expect(shown.getByTestId("words")).toHaveText(words);
  await expect(line).toHaveText(`Removed @${priya} from the Entry. Put back`);

  await accepted(page, "add_link", () =>
    line.getByRole("button", { name: "Put back", exact: true }).click(),
  );
  // Back where it was, before the Reference, and the line that said it went empties, the focus
  // Put back held on the remove of the link it brought back.
  await expect(pills).toHaveText([`@${priya}`, `#${fence}`]);
  await expect(line).toHaveText("");
  await expect(remove(`@${priya}`)).toBeFocused();
  await expect(shown.getByTestId("words")).toHaveText(words);

  // As the server keeps it, read back afresh.
  await page.reload();
  await openJournal(page, testInfo);
  await expect(pills).toHaveText([`@${priya}`, `#${fence}`]);

  // A Reference is put back as a Mention is, at its place after the Mention.
  await accepted(page, "remove_link", () => remove(`#${fence}`).click());
  await expect(pills).toHaveText([`@${priya}`]);
  await expect(shown.getByTestId("words")).toHaveText(words);
  await expect(line).toHaveText(`Removed #${fence} from the Entry. Put back`);
  await accepted(page, "add_link", () =>
    line.getByRole("button", { name: "Put back", exact: true }).click(),
  );
  await expect(pills).toHaveText([`@${priya}`, `#${fence}`]);
  await expect(line).toHaveText("");
  await expect(remove(`#${fence}`)).toBeFocused();

  // The journey ends on a Reference removed, the line offering Put back, for the accessibility
  // check to read in both themes.
  await accepted(page, "remove_link", () => remove(`#${fence}`).click());
  await expect(pills).toHaveText([`@${priya}`]);
  await expect(line).toHaveText(`Removed #${fence} from the Entry. Put back`);
});

test("of two Mentions of one Person at different places, the one removed goes and the other stays", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const ana = `Ana ${tag}`;
  const words = `@${ana} said, and @${ana} meant it`;
  const { context, entry, pills, remove } = await entryLinking(
    page,
    testInfo,
    "Two Mentions",
    words,
    [
      { name: ana, kind: "person", at: 0 },
      { name: ana, kind: "person", at: words.indexOf(" and ") },
    ],
  );
  await expect(pills).toHaveText([`@${ana}`, `@${ana}`]);

  await accepted(page, "remove_link", () => remove(`@${ana}`).last().click());
  await expect(pills).toHaveText([`@${ana}`]);
  // The one left is the first, at its own place in the words.
  const { links } = await callContextTool(page, context.id, "get_entry", { id: entry.id });
  expect(links.map((link: { anchor: unknown }) => link.anchor)).toEqual([
    { start: 0, end: ana.length + 1 },
  ]);
});

test("of a Person Mentioned at a place and with none, the remove of the one with none takes it alone, and Put back brings that one back", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const ana = `Ana ${tag}`;
  const { context, entry, pills, remove, line } = await entryLinking(
    page,
    testInfo,
    "Mention with none",
    `Lunch with @${ana}`,
    [
      { name: ana, kind: "person", at: 0 },
      { name: ana, kind: "person", at: null },
    ],
  );
  const anchors = async () =>
    (await callContextTool(page, context.id, "get_entry", { id: entry.id })).links.map(
      (link: { anchor: unknown }) => link.anchor,
    );
  const inTheWords = { start: 11, end: ana.length + 12 };
  await expect(pills).toHaveText([`@${ana}`, `@${ana}`]);

  // The one with none comes after the one in the words.
  await accepted(page, "remove_link", () => remove(`@${ana}`).last().click());
  await expect(pills).toHaveText([`@${ana}`]);
  expect(await anchors()).toEqual([inTheWords]);

  await accepted(page, "add_link", () =>
    line.getByRole("button", { name: "Put back", exact: true }).click(),
  );
  await expect(pills).toHaveText([`@${ana}`, `@${ana}`]);
  expect(await anchors()).toEqual([inTheWords, null]);
});

test("a link to a record in the Trash is removed the same way, and Put back brings it back dormant", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const bo = `Bo ${tag}`;
  const words = `Lunch with @${bo}`;
  const { context, persons, pills, remove, line } = await entryLinking(
    page,
    testInfo,
    "Trash link",
    words,
    [{ name: bo, kind: "person", at: 0 }],
  );
  await callContextTool(page, context.id, "delete_person", { id: persons.get(bo) });
  await expect(pills).toHaveText([`@${bo}, deleted`]);

  await accepted(page, "remove_link", () => remove(`@${bo}`).click());
  await expect(pills).toHaveCount(0);
  await expect(line).toHaveText(`Removed @${bo} from the Entry. Put back`);

  await accepted(page, "add_link", () =>
    line.getByRole("button", { name: "Put back", exact: true }).click(),
  );
  await expect(pills).toHaveText([`@${bo}, deleted`]);
  await expect(line).toHaveText("");
});

test("once the Entry's words change, Put back goes, and the line still says what was removed", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const cy = `Cy ${tag}`;
  const words = `Met @${cy} today`;
  const { context, entry, shown, pills, remove, line } = await entryLinking(
    page,
    testInfo,
    "Words changed",
    words,
    [{ name: cy, kind: "person", at: 0 }],
  );
  await accepted(page, "remove_link", () => remove(`@${cy}`).click());
  await expect(line).toHaveText(`Removed @${cy} from the Entry. Put back`);

  // Edited elsewhere, as the Agent would, so the link's span would hold other words.
  await callContextTool(page, context.id, "edit_entry", {
    id: entry.id,
    words: `Then ${words}`,
    version: entry.version,
  });
  await expect(shown.getByTestId("words")).toHaveText(`Then ${words}`);
  await expect(line).toHaveText(`Removed @${cy} from the Entry.`);
  await expect(line.getByRole("button")).toHaveCount(0);
  await expect(pills).toHaveCount(0);
});

test("once the Entry is deleted elsewhere, Put back goes, and the line still says what was removed", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const ivo = `Ivo ${tag}`;
  const { context, entry, shown, remove, line } = await entryLinking(
    page,
    testInfo,
    "Entry deleted",
    `Met @${ivo}`,
    [{ name: ivo, kind: "person", at: 0 }],
  );
  await accepted(page, "remove_link", () => remove(`@${ivo}`).click());
  await expect(line).toHaveText(`Removed @${ivo} from the Entry. Put back`);

  // Deleted as the Agent would, and heard over the live channel.
  await callContextTool(page, context.id, "delete_entry", { id: entry.id });
  await expect(shown).toHaveCount(0);
  await expect(line).toHaveText(`Removed @${ivo} from the Entry.`);
  await expect(line.getByRole("button")).toHaveCount(0);
});

test("while a remove is on its way the Entry's other removes are disabled, and turned on again once it is in", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [jo, kim] = [`Jo ${tag}`, `Kim ${tag}`];
  const { pills, remove } = await entryLinking(
    page,
    testInfo,
    "Remove held",
    `@${jo} and @${kim}`,
    [
      { name: jo, kind: "person", at: 0 },
      { name: kim, kind: "person", at: 0 },
    ],
  );
  const answer = await holdNext(page, /\/tools\/remove_link$/);
  await remove(`@${jo}`).click();
  await answer.asked();
  await expect(remove(`@${kim}`)).toBeDisabled();

  await answer.release();
  await expect(pills).toHaveText([`@${kim}`]);
  await expect(remove(`@${kim}`)).toBeEnabled();
});

test("a remove answered after a change the live channel already showed never puts back the Entry as it was", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const lou = `Lou ${tag}`;
  const words = `Met @${lou}`;
  const { context, entry, shown, pills, remove } = await entryLinking(
    page,
    testInfo,
    "Remove answered late",
    words,
    [{ name: lou, kind: "person", at: 0 }],
  );
  const answer = await holdNext(page, /\/tools\/remove_link$/);
  await remove(`@${lou}`).click();
  await answer.asked();
  // The remove is in on the server, its answer held with the words as they were then.
  await expect
    .poll(async () => {
      const read = await callContextTool(page, context.id, "get_entry", { id: entry.id });
      return read.links.length;
    })
    .toBe(0);

  // Edited as the Agent would, and shown from the live channel before the remove's answer is in.
  await callContextTool(page, context.id, "edit_entry", {
    id: entry.id,
    words: `${words} today`,
    version: entry.version,
  });
  await expect(shown.getByTestId("words")).toHaveText(`${words} today`);

  await answer.release();
  await expect(pills).toHaveCount(0);
  await expect(shown.getByTestId("words")).toHaveText(`${words} today`);
});

test("a remove hands the focus it held to the next link, else the one before, else the Entry, and a press that gave none moves none", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [ali, bea, cy, dee] = [`Ali ${tag}`, `Bea ${tag}`, `Cy ${tag}`, `Dee ${tag}`] as const;
  const words = `@${ali}, @${bea}, @${cy} and @${dee}`;
  const changes = await holdLiveChanges(page);
  const { shown, pills, remove } = await entryLinking(
    page,
    testInfo,
    "Remove focus",
    words,
    [ali, bea, cy, dee].map((name) => ({ name, kind: "person" as const, at: 0 })),
  );

  // Each remove's change, as the live channel brings it, held, so a remove below can be raced.
  changes.hold();

  // A press that never gave the focus, as a tap in Safari gives none, leaves it where it was.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await accepted(page, "remove_link", () => remove(`@${ali}`).dispatchEvent("click"));
  await expect(pills).toHaveText([`@${bea}`, `@${cy}`, `@${dee}`]);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

  // From the keyboard: the next link, then, from the last, the one before it.
  await remove(`@${bea}`).focus();
  await accepted(page, "remove_link", () => page.keyboard.press("Enter"));
  await expect(pills).toHaveText([`@${cy}`, `@${dee}`]);
  await expect(remove(`@${cy}`)).toBeFocused();

  // Raced, as pressed while the read an earlier change sent is out. The held changes go through
  // oldest first: the first sends a read from before the remove, which lands while the remove is
  // out; then, the remove's own change held too, the next sends a read that overtakes the one the
  // answer sends, and lands last. At Dee's remove those are Ali's change and Bea's; at Cy's, Dee's
  // and Cy's own. The focus goes where it was handed all the same, not to the remove going, nor
  // dropped as that remove goes.
  const raced = async () => {
    const before = await holdNext(page, /\/tools\/get_entry$/);
    changes.release(1);
    await before.asked();
    const heldBefore = changes.held();
    const answer = await holdNext(page, /\/tools\/remove_link$/);
    await page.keyboard.press("Enter");
    await answer.asked();
    await before.release();
    const again = await holdNext(page, /\/tools\/get_entry$/);
    await answer.release();
    await again.asked();
    await expect.poll(() => changes.held(), "the remove's own change, held").toBe(heldBefore + 1);
    const overtaking = await holdNext(page, /\/tools\/get_entry$/);
    changes.release(1);
    await overtaking.asked();
    await again.release();
    await overtaking.release();
  };
  await remove(`@${dee}`).focus();
  await raced();
  await expect(pills).toHaveText([`@${cy}`]);
  await expect(remove(`@${cy}`)).toBeFocused();

  // The last link gone, the Entry has it.
  await raced();
  await expect(pills).toHaveCount(0);
  await expect(shown).toBeFocused();
});

test("with no network a remove and a Put back are refused as the Entry's other writes are, the link as it was and the focus kept", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [eve, fay] = [`Eve ${tag}`, `Fay ${tag}`];
  const { journal, pills, remove, line } = await entryLinking(
    page,
    testInfo,
    "Offline remove",
    `Saw @${eve} and @${fay}`,
    [
      { name: eve, kind: "person", at: 0 },
      { name: fay, kind: "person", at: 0 },
    ],
  );
  const problem = journal.getByRole("alert");
  const putBack = line.getByRole("button", { name: "Put back", exact: true });
  await page.context().setOffline(true);
  // Pressed from the keyboard, the remove keeps the focus it held, though it was disabled while
  // its call was out.
  await remove(`@${eve}`).focus();
  await page.keyboard.press("Enter");
  await expect(problem).toHaveText("Praxis could not be reached: this needs the network.");
  await expect(pills).toHaveText([`@${eve}`, `@${fay}`]);
  await expect(line).toHaveText("");
  await expect(remove(`@${eve}`)).toBeFocused();
  await page.context().setOffline(false);

  await accepted(page, "remove_link", () => remove(`@${fay}`).click());
  await expect(pills).toHaveText([`@${eve}`]);
  await page.context().setOffline(true);
  await putBack.focus();
  await page.keyboard.press("Enter");
  await expect(problem).toHaveText("Praxis could not be reached: this needs the network.");
  await expect(pills).toHaveText([`@${eve}`]);
  await expect(putBack).toBeFocused();
  await page.context().setOffline(false);
});

test.describe("with its answers stood in for", () => {
  // The routes stand in for the server's answers, which a service worker claiming the page
  // mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
  test.use({ serviceWorkers: "block" });

  test("while the Journal is read afresh, Put back stays as long as the Entry's page holds its words, and goes once they are edited there", async ({
    page,
  }, testInfo) => {
    let channel: WebSocketRoute | undefined;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      socket.connectToServer();
      channel = socket;
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const jan = `Jan ${tag}`;
    const words = `Met @${jan}`;
    const { journal, shown, remove } = await entryLinking(page, testInfo, "Read afresh", words, [
      { name: jan, kind: "person", at: 0 },
    ]);
    await accepted(page, "remove_link", () => remove(`@${jan}`).click());
    const putBack = putBackFoundHidden(journal);
    await expect(putBack).toHaveCount(1);

    await (await entryAction(shown, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    const editor = opened.getByRole("textbox", { name: "The Entry's words", exact: true });
    await expect(editor).toHaveValue(words);

    // Changes gone from the log as the live channel rejoins: the Journal is read afresh, and its
    // newest page held, so it shows no Entry while the page is open on its own copy.
    await page.route(/\/tools\/list_changes$/, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "invalid_input", message: "Gone." } } }),
    );
    const newest = await holdNext(page, /\/tools\/list_entries$/);
    expect(channel, "the live channel, routed").toBeDefined();
    await channel?.close();
    await newest.asked();
    await expect(journal.getByTestId("entry")).toHaveCount(0);
    await expect(putBack, "Put back, the words on the Entry's page").toHaveCount(1);

    await editor.fill(`Then ${words}`);
    await accepted(page, "edit_entry", () =>
      opened.getByRole("button", { name: "Save", exact: true }).click(),
    );
    await expect(putBack, "Put back, the words edited").toHaveCount(0);
    await newest.release();
    await expect(shown.getByTestId("words")).toHaveText(`Then ${words}`);
    await expect(putBack).toHaveCount(0);
  });

  test("Put back stays on the Entry's page while two reads afresh overlap, the first overtaken as the network comes back", async ({
    page,
  }, testInfo) => {
    test.slow();
    const sockets: WebSocketRoute[] = [];
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      socket.connectToServer();
      sockets.push(socket);
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const lev = `Lev ${tag}`;
    const words = `Met @${lev}`;
    const { context, journal, shown, remove } = await entryLinking(
      page,
      testInfo,
      "Two afresh",
      words,
      [{ name: lev, kind: "person", at: 0 }],
    );
    await keepCopyHere(page, [context.id]);
    await closeSettings(page);
    await accepted(page, "remove_link", () => remove(`@${lev}`).click());
    const putBack = putBackFoundHidden(journal);
    await expect(putBack).toHaveCount(1);
    await (await entryAction(shown, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    await expect(
      opened.getByRole("textbox", { name: "The Entry's words", exact: true }),
    ).toHaveValue(words);

    // Changes gone from the log as the live channel rejoins, and the read afresh it asks finds no
    // network: the Journal is the Offline Copy's, which holds the Entry.
    await page.route(/\/tools\/list_changes$/, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "invalid_input", message: "Gone." } } }),
    );
    // Only this Context's newest page, never the copy's fetch of every journey's Contexts.
    const newestHere = new RegExp(`/contexts/${context.id}/tools/list_entries$`);
    await page.route(newestHere, (route) => route.abort("internetdisconnected"), { times: 1 });
    expect(sockets, "the live channel, routed").toHaveLength(1);
    await sockets[0]?.close();
    await expect(page.getByText(/^Shown from the Offline Copy, as fetched /)).toBeVisible();
    await expect(putBack).toHaveCount(1);

    // The network back, the Journal is read afresh; the channel drops and rejoins meanwhile, and
    // reads it afresh again. The route registered last takes the first read, the other the second.
    // The copy, fetched again as the network comes back, is kept from reading this Context's page
    // in between: it asks first whether it is on here, and is refused.
    await page.route(/\/tools\/list_devices$/, (route) =>
      route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not now." } } }),
    );
    const second = await holdNext(page, newestHere);
    const first = await holdNext(page, newestHere);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await first.asked();
    await expect.poll(() => sockets.length, "the live channel, rejoined").toBe(2);
    await sockets[1]?.close();
    await second.asked();

    // The first, overtaken, lands while the second is out: Put back stays on the page's words.
    await first.release();
    await expect(journal.getByTestId("entry")).toHaveCount(0);
    await expect(putBack, "Put back, the first read in").toHaveCount(1);
    await second.release();
    await expect(shown.getByTestId("words")).toHaveText(words);
    await expect(putBack).toHaveCount(1);
  });

  test("a read afresh refused leaves Put back on the Entry's page, as nothing about the Entry is known to have changed", async ({
    page,
  }, testInfo) => {
    let channel: WebSocketRoute | undefined;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      socket.connectToServer();
      channel = socket;
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const mo = `Mo ${tag}`;
    const words = `Met @${mo}`;
    const { journal, shown, remove } = await entryLinking(page, testInfo, "Afresh refused", words, [
      { name: mo, kind: "person", at: 0 },
    ]);
    // The remove's read of the Entry, held until the refusals below are routed: the remove's answer
    // overtakes it, and it is sent again then.
    const removeRead = await holdNext(page, /\/tools\/get_entry$/);
    await accepted(page, "remove_link", () => remove(`@${mo}`).click());
    const putBack = putBackFoundHidden(journal);
    await (await entryAction(shown, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    await expect(
      opened.getByRole("textbox", { name: "The Entry's words", exact: true }),
    ).toHaveValue(words);

    // Changes gone from the log as the live channel rejoins, and the Journal's read afresh refused,
    // as is its read of the page's Entry after it. Each refusal is of the first call after the one
    // before it, never by `times: 1`: a read of the Entry still out from the remove, sent again,
    // spent the refusal meant for the page's, which then read the Entry and drew it.
    let gone = false;
    let pageRefused = false;
    const refused = (message: string) => ({
      json: { ok: false, error: { code: "refused", message } },
    });
    // Each is set before its answer goes, as the call after it may be routed before the answer has.
    await page.route(/\/tools\/list_changes$/, (route) => {
      gone = true;
      return route.fulfill({
        json: { ok: false, error: { code: "invalid_input", message: "Gone." } },
      });
    });
    await page.route(/\/tools\/list_entries$/, async (route) => {
      if (!gone || pageRefused) return route.fallback();
      pageRefused = true;
      return route.fulfill(refused("Not read, for this journey."));
    });
    let entryRefused!: () => void;
    const entryRead = new Promise<void>((resolve) => {
      entryRefused = resolve;
    });
    let entryAfresh = false;
    await page.route(/\/tools\/get_entry$/, async (route) => {
      if (!pageRefused || entryAfresh) return route.fallback();
      entryAfresh = true;
      await route.fulfill(refused("Not read either."));
      entryRefused();
    });
    await removeRead.asked();
    await removeRead.release();
    expect(channel, "the live channel, routed").toBeDefined();
    await channel?.close();
    await entryRead;
    await expect(journal.getByTestId("entry")).toHaveCount(0);
    await expect(putBack, "Put back, the read refused").toHaveCount(1);
  });

  test("words changed where the screen does not hear it, Put back is refused as stale and goes, and links nothing to other words", async ({
    page,
  }, testInfo) => {
    // What the live channel brings is let through until the journey stops it.
    let muted = false;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (!muted) socket.send(message);
      });
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const [nia, ola, kim] = [`Nia ${tag}`, `Ola ${tag}`, `Kim ${tag}`];
    const { context, entry, journal, shown, pills, remove, line } = await entryLinking(
      page,
      testInfo,
      "Unheard edit",
      `Met @${nia} and @${kim} today`,
      [
        { name: nia, kind: "person", at: 0 },
        { name: kim, kind: "person", at: 0 },
      ],
    );
    // Muted before the remove: its own echo's read of the Entry, out as it is answered, would be
    // sent again, and could read the edit below.
    muted = true;
    await accepted(page, "remove_link", () => remove(`@${nia}`).click());
    await expect(line).toHaveText(`Removed @${nia} from the Entry. Put back`);

    // Edited elsewhere, as the Agent would, the name the link spanned now another; unheard here.
    await callContextTool(page, context.id, "edit_entry", {
      id: entry.id,
      words: `Met @${ola} and @${kim} today`,
      version: entry.version,
    });
    await expect(shown.getByTestId("words")).toHaveText(`Met @${nia} and @${kim} today`);

    // The Entry's read again held, its other remove waits for it, as an answer to the remove
    // read before the older read's would be taken back by it.
    const reread = await holdNext(page, /\/tools\/get_entry$/);
    const answer = page.waitForResponse(/\/tools\/add_link$/);
    await line.getByRole("button", { name: "Put back", exact: true }).focus();
    await page.keyboard.press("Enter");
    expect(await (await answer).json()).toMatchObject({ ok: false, error: { code: "stale" } });
    await expect(journal.getByRole("alert")).toHaveText(
      "The Entry's words at that span have changed: read the Entry again.",
    );
    await expect(line).toHaveText(`Removed @${nia} from the Entry.`);
    await reread.asked();
    await expect(remove(`@${kim}`)).toBeDisabled();
    await reread.release();
    // Put back gone from the line, the focus it held goes to the Entry, which is read again and
    // shows the words as they are now.
    await expect(shown).toBeFocused();
    await expect(shown.getByTestId("words")).toHaveText(`Met @${ola} and @${kim} today`);
    await expect(remove(`@${kim}`)).toBeEnabled();
    await expect(pills).toHaveCount(1);
    const { links } = await callContextTool(page, context.id, "get_entry", { id: entry.id });
    expect(links).toHaveLength(1);
  });

  test("refused as stale, Put back's read of the Entry again unreached keeps the refusal said, and the focus goes to the Entry", async ({
    page,
  }, testInfo) => {
    let muted = false;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (!muted) socket.send(message);
      });
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const [nia, ola] = [`Nia ${tag}`, `Ola ${tag}`];
    const { context, entry, journal, shown, remove, line } = await entryLinking(
      page,
      testInfo,
      "Unheard edit, unreached read",
      `Met @${nia} today`,
      [{ name: nia, kind: "person", at: 0 }],
    );
    muted = true;
    await accepted(page, "remove_link", () => remove(`@${nia}`).click());
    await expect(line).toHaveText(`Removed @${nia} from the Entry. Put back`);
    await callContextTool(page, context.id, "edit_entry", {
      id: entry.id,
      words: `Met @${ola} today`,
      version: entry.version,
    });
    const reread = page.waitForRequest(/\/tools\/get_entry$/);
    await page.route(/\/tools\/get_entry$/, (route) => route.abort("internetdisconnected"), {
      times: 1,
    });

    await line.getByRole("button", { name: "Put back", exact: true }).focus();
    await page.keyboard.press("Enter");
    await reread;
    await expect(shown).toBeFocused();
    await expect(journal.getByRole("alert")).toHaveText(
      "The Entry's words at that span have changed: read the Entry again.",
    );
    await expect(line).toHaveText(`Removed @${nia} from the Entry.`);
  });

  test("a read of the Entry out while a remove is answered is sent again, and never brings the link back", async ({
    page,
  }, testInfo) => {
    let muted = false;
    await page.routeWebSocket(/\/live(\?.*)?$/, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (!muted) socket.send(message);
      });
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const [nia, kim] = [`Nia ${tag}`, `Kim ${tag}`];
    const words = `Met @${nia} and @${kim}`;
    const { context, entry, shown, pills, remove } = await entryLinking(
      page,
      testInfo,
      "Read out, remove answered",
      words,
      [
        { name: nia, kind: "person", at: 0 },
        { name: kim, kind: "person", at: 0 },
      ],
    );

    // Changed elsewhere, the live channel has the Entry read; that read is held with its answer,
    // both links, and the channel muted, so no later read mends what the held one shows.
    const read = await holdNext(page, /\/tools\/get_entry$/);
    await callContextTool(page, context.id, "edit_entry", {
      id: entry.id,
      words: `${words} today`,
      version: entry.version,
    });
    await read.asked();
    muted = true;
    await accepted(page, "remove_link", () => remove(`@${nia}`).click());
    await expect(pills).toHaveCount(1);

    await read.release();
    await expect(shown.getByTestId("words")).toHaveText(`${words} today`);
    await expect(pills).toHaveCount(1);
    await expect(remove(`@${kim}`)).toBeVisible();
  });

  test("with the Entry's page open, Put back goes as soon as the Entry is deleted, before the page learns where it went", async ({
    page,
  }, testInfo) => {
    const tag = crypto.randomUUID().slice(0, 8);
    const kai = `Kai ${tag}`;
    const words = `Met @${kai}`;
    const { context, entry, journal, shown, remove } = await entryLinking(
      page,
      testInfo,
      "Deleted, page open",
      words,
      [{ name: kai, kind: "person", at: 0 }],
    );
    await accepted(page, "remove_link", () => remove(`@${kai}`).click());
    const putBack = putBackFoundHidden(journal);
    await expect(putBack).toHaveCount(1);
    await (await entryAction(shown, "Edit", testInfo)).click();
    const opened = page.getByRole("dialog", { name: /^The Entry of / });
    await expect(
      opened.getByRole("textbox", { name: "The Entry's words", exact: true }),
    ).toHaveValue(words);

    // Deleted as the Agent would, the page asks the Trash where it went, its answer held.
    const trash = await holdNext(page, /\/tools\/list_trash$/);
    await callContextTool(page, context.id, "delete_entry", { id: entry.id });
    await trash.asked();
    await expect(shown).toHaveCount(0);
    await expect(putBack, "Put back, the Entry deleted").toHaveCount(0);
    await trash.release();
    await expect(putBack).toHaveCount(0);
  });

  test("refused, a remove and Put back pressed from the keyboard keep the focus, though disabled while out it may be dropped", async ({
    page,
  }, testInfo) => {
    const tag = crypto.randomUUID().slice(0, 8);
    const [gil, hana] = [`Gil ${tag}`, `Hana ${tag}`];
    const { journal, pills, remove, line } = await entryLinking(
      page,
      testInfo,
      "Refused link writes",
      `@${gil} and @${hana}`,
      [
        { name: gil, kind: "person", at: 0 },
        { name: hana, kind: "person", at: 0 },
      ],
    );
    const problem = journal.getByRole("alert");
    const putBack = line.getByRole("button", { name: "Put back", exact: true });
    /**
     * Refuse the next call to a tool, dropping the focus while it is out, as a browser may drop it
     * from a control disabled while it has it: Chromium keeps it there, WebKit does not.
     */
    const refuseNext = (tool: string, message: string) =>
      page.route(
        new RegExp(`/tools/${tool}$`),
        async (route) => {
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await route.fulfill({ json: { ok: false, error: { code: "refused", message } } });
        },
        { times: 1 },
      );

    await refuseNext("remove_link", "Not removed, for this journey.");
    await remove(`@${gil}`).focus();
    await page.keyboard.press("Enter");
    await expect(problem).toHaveText("Not removed, for this journey.");
    await expect(pills).toHaveText([`@${gil}`, `@${hana}`]);
    await expect(remove(`@${gil}`)).toBeFocused();

    await accepted(page, "remove_link", () => remove(`@${hana}`).click());
    await expect(line).toHaveText(`Removed @${hana} from the Entry. Put back`);
    await refuseNext("add_link", "Not put back, for this journey.");
    await putBack.focus();
    await page.keyboard.press("Enter");
    await expect(problem).toHaveText("Not put back, for this journey.");
    await expect(pills).toHaveText([`@${gil}`]);
    await expect(putBack).toBeFocused();
  });

  test("one write to an Entry's links is out at a time, a remove and Put back each disabling the other, and a problem said meanwhile stays once it is in", async ({
    page,
  }, testInfo) => {
    const tag = crypto.randomUUID().slice(0, 8);
    const [ali, bea, dee, cy] = [`Ali ${tag}`, `Bea ${tag}`, `Dee ${tag}`, `Cy ${tag}`];
    const { context, journal, pills, remove, line } = await entryLinking(
      page,
      testInfo,
      "Link writes",
      `@${ali}, @${bea} and @${dee}`,
      [ali, bea, dee].map((name) => ({ name, kind: "person" as const, at: 0 })),
    );
    // Another Entry, whose remove is refused in words of its own each time, so a problem is said
    // while a write is out, and each problem told from the one before.
    const { record: other } = await callContextTool(page, context.id, "record_entry", {
      words: `Met @${cy}`,
      links: [{ to: { kind: "new_person", name: cy }, anchor: { start: 4, end: cy.length + 5 } }],
    });
    const otherRemove = journal
      .locator(`[id="entry-${other.id}"]`)
      .getByRole("button", { name: `Remove @${cy}`, exact: true });
    const problem = journal.getByRole("alert");
    const putBack = line.getByRole("button", { name: "Put back", exact: true });
    let refusals = 0;
    await page.route(/\/tools\/remove_link$/, (route) => {
      if (route.request().postDataJSON().entry_id !== other.id) return route.fallback();
      refusals++;
      const message = `Refused meanwhile, ${refusals}.`;
      return route.fulfill({ json: { ok: false, error: { code: "refused", message } } });
    });
    const refusedMeanwhile = async () => {
      await otherRemove.click();
      await expect(problem).toHaveText(`Refused meanwhile, ${refusals}.`);
    };

    await accepted(page, "remove_link", () => remove(`@${ali}`).click());
    await expect(line).toHaveText(`Removed @${ali} from the Entry. Put back`);

    // A remove out: Put back for the same Entry waits for it.
    const removing = await holdNext(page, /\/tools\/remove_link$/);
    await remove(`@${bea}`).click();
    await removing.asked();
    await expect(putBack).toBeDisabled();
    await refusedMeanwhile();
    await removing.release();
    await expect(pills).toHaveText([`@${dee}`]);
    await expect(line).toHaveText(`Removed @${bea} from the Entry. Put back`);
    await expect(problem, "the problem said while the remove was out").toHaveText(
      "Refused meanwhile, 1.",
    );

    // Put back out: it and the Entry's removes wait for it.
    const puttingBack = await holdNext(page, /\/tools\/add_link$/);
    await putBack.click();
    await puttingBack.asked();
    await expect(putBack).toBeDisabled();
    await expect(remove(`@${dee}`)).toBeDisabled();
    await refusedMeanwhile();
    await puttingBack.release();
    await expect(pills).toHaveText([`@${bea}`, `@${dee}`]);
    await expect(line).toHaveText("");
    await expect(problem, "the problem said while Put back was out").toHaveText(
      "Refused meanwhile, 2.",
    );
    await expect(remove(`@${dee}`)).toBeEnabled();
  });
});

/** The status line's Put back, found hidden too, since the Entry's page may cover the line. */
function putBackFoundHidden(journal: Locator): Locator {
  return journal
    .getByRole("status", { includeHidden: true })
    .filter({ hasText: /^Removed / })
    .getByRole("button", { name: "Put back", exact: true, includeHidden: true });
}

/** What a pill draws round its words, to see that nothing round them moves. */
function placed(pill: Locator) {
  return pill.evaluate((shown) => {
    const words = shown.firstChild;
    if (!words) throw new Error("A pill has its words");
    const range = document.createRange();
    range.selectNodeContents(words);
    const text = range.getBoundingClientRect();
    const box = shown.getBoundingClientRect();
    return { words: [text.x, text.y], pill: [box.x, box.y, box.height] };
  });
}

test("a remove is a 44px target on a touch screen and 40px with a mouse, grown round its pill, apart from the next, and nothing moves as it is hovered or pressed", async ({
  page,
}, testInfo) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [gus, hal] = [`Gus ${tag}`, `Hal ${tag}`];
  const words = `@${gus} met #${hal}`;
  const { pills, remove } = await entryLinking(page, testInfo, "Remove targets", words, [
    { name: gus, kind: "person", at: 0 },
    { name: hal, kind: "project", at: 0 },
  ]);
  const size = onPhone(testInfo) ? 44 : 40;
  const first = remove(`@${gus}`);
  const second = remove(`#${hal}`);
  for (const target of [first, second]) {
    const box = await boxOf(target);
    expect(box.width, "the remove's target, across").toBeGreaterThanOrEqual(size);
    expect(box.height, "the remove's target, high").toBeGreaterThanOrEqual(size);
  }
  // The first's target ends before the next pill begins.
  const one = await boxOf(first);
  const next = await boxOf(pills.nth(1));
  expect(one.x + one.width, "the first remove, short of the next pill").toBeLessThanOrEqual(
    next.x + 0.5,
  );

  // The pill is as high as its words' line and its padding, the target grown round it, and its
  // words stay where they are as the remove is hovered and pressed.
  const pill = pills.first();
  const atRest = await placed(pill);
  const line = await pill.evaluate((shown) => {
    const style = getComputedStyle(shown);
    return (
      Number.parseFloat(style.lineHeight) +
      Number.parseFloat(style.paddingTop) +
      Number.parseFloat(style.paddingBottom)
    );
  });
  expect(atRest.pill[2], "the pill, as high as its line").toBeCloseTo(line, 0);
  const dimmed = () => first.evaluate((button) => getComputedStyle(button).opacity);
  if (!onPhone(testInfo)) {
    await first.hover();
    expect(await placed(pill), "hovered").toEqual(atRest);
    await page.mouse.down();
    await expect.poll(dimmed, "the remove, pressed").toBe("0.7");
    expect(await placed(pill), "pressed").toEqual(atRest);
    // Let go away from it, so the press removes nothing.
    await page.mouse.move(0, 0);
    await page.mouse.up();
  } else {
    // A finger held on it, as the phone draws it pressed. Chromium's touch emulation here draws no
    // press at all, so the press is forced as DevTools forces one, its dimming showing it is drawn.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("DOM.enable");
    await devtools.send("CSS.enable");
    const { root } = await devtools.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await devtools.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: `button[aria-label=${JSON.stringify(`Remove @${gus}`)}]`,
    });
    await devtools.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["active"] });
    await expect.poll(dimmed, "the remove, pressed").toBe("0.7");
    expect(await placed(pill), "pressed").toEqual(atRest);
    await devtools.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
    await devtools.detach();
  }

  // Its x is drawn in the pill's own ink, which passes contrast on the pill in both themes
  // (design/tokens.test.ts), as the accessibility check reads the pill's words.
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const at of [0, 1]) {
      const [ink, x] = await pills.nth(at).evaluate((shown) => {
        const icon = shown.querySelector("button svg");
        if (!icon) throw new Error("A pill ends in its remove's x");
        return [getComputedStyle(shown).color, getComputedStyle(icon).color];
      });
      expect(x, `the x on pill ${at + 1}, in ${colorScheme}`).toBe(ink);
    }
  }
  await page.emulateMedia({ colorScheme: null });
});
