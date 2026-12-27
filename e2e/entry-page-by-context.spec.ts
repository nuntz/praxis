import { conversationAddress } from "@praxis/domain";
import { answered } from "./coming-back.ts";
import {
  ADD,
  GATE,
  madeUnheard,
  newZone,
  pageOpen,
  REASON,
  refuse,
  SAVE,
  STALE,
  sentOut,
  TITLE,
  TYPED,
  UNREACHED,
  unreached,
  WORDS,
} from "./entry-page-kept.ts";
import {
  behindMore,
  callContextTool,
  callDeploymentTool,
  closeSettings,
  contextRow,
  drawn,
  expect,
  heard,
  holdNext,
  madeOnScreen,
  openEntryPage,
  openJournal,
  openSettings,
  retireFromRow,
  routeOnce,
  settled,
  showTab,
  switcherOf,
  switchTo,
  test,
  timesSaid,
} from "./fixtures.ts";
import { journalDot } from "./journal-kept.ts";

// An Entry's page is its Context's (section 8.4): what is typed on it, and a Save or a new Task on
// its way, keep it through a switch of Context and a new time zone, and it is there on coming back.

// Routes stand in for some of the server's answers here, which the service worker's own fetches miss.
test.use({ serviceWorkers: "block" });

test("words changed and a Task's title typed on an Entry's page are there after a switch of Context and back, and Save and Add then work", async ({
  page,
}, testInfo) => {
  const { opened, field, title, save, add, asked, leave, back, row, kept, id, entry } =
    await pageOpen(page, testInfo);
  await field.fill(TYPED);
  await title.fill(TITLE);
  await leave();
  await expect(opened).toHaveCount(0);

  await back();
  await expect(field).toHaveValue(TYPED);
  await expect(title).toHaveValue(TITLE);
  // Neither the page nor its question takes the focus, which the switcher keeps.
  await expect(asked).toHaveCount(0);
  await expect(field).not.toBeFocused();
  await expect(switcherOf(page)).toBeVisible();

  await add.click();
  await expect(opened.getByRole("checkbox", { name: TITLE })).toBeVisible();
  await expect(title).toHaveValue("");
  await save.click();
  await expect(opened).toHaveCount(0);
  await expect(row.getByTestId("words")).toHaveText(TYPED);
  expect(await kept()).toBe(TYPED);
  const { tasks } = await callContextTool(page, id, "get_entry", { id: entry.id });
  expect(tasks.map((task: { title: string }) => task.title)).toEqual([TITLE]);
});

test("an Entry's page with nothing at stake is closed on coming back after a switch of Context", async ({
  page,
}, testInfo) => {
  const { opened, field, title, leave, back, row } = await pageOpen(page, testInfo);
  // Typed, and put back as it was.
  await field.fill(TYPED);
  await field.fill(WORDS);
  await title.fill(" ");
  await leave();
  await back();
  await expect(row).toBeVisible();
  await expect(opened).toHaveCount(0);
});

test("a question up on an Entry's page as the Context is switched is not up on coming back, and the link that waited on it is not followed", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const { opened, field, asked } = screen;
  await field.fill(TYPED);
  // From a Task's page, whose Entry the Journal would show.
  await showTab(page, testInfo, "Attention");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  await attention.getByRole("button", { name: `Open “${GATE}”` }).click();
  await attention.getByRole("link", { name: "From its Entry" }).click();
  await expect(asked).toBeVisible();

  await screen.leave();
  await screen.back();
  await expect(field).toHaveValue(TYPED);
  await expect(asked).toHaveCount(0);
  // Left by hand, it goes back to its own Entry and not to the link's.
  await screen.leavePage.click();
  await screen.discard.click();
  await expect(opened).toHaveCount(0);
  await expect(screen.row).toBeFocused();
});

test("two Contexts each keep an Entry's page of their own", async ({ page }, testInfo) => {
  const { opened, field, home, own } = await pageOpen(page, testInfo);
  await field.fill(TYPED);
  await switchTo(page, home);
  const { journal } = await openJournal(page, testInfo);
  await openEntryPage(page, journal.getByTestId("entry"), testInfo);
  await expect(field).toHaveValue("Rugs");
  await field.fill("Rugs and mats");

  await switchTo(page, own);
  await expect(field).toHaveValue(TYPED);
  await switchTo(page, home);
  await expect(field).toHaveValue("Rugs and mats");
  await settled(opened);
});

test("an Entry's page is there after a Context made in Settings, the one shown retired and brought back, and a Notification's tap", async ({
  page,
}, testInfo) => {
  const { field, title, own, home, opened } = await pageOpen(page, testInfo);
  await field.fill(TYPED);
  await title.fill(TITLE);
  const there = async () => {
    await showTab(page, testInfo, "Journal");
    await expect(field).toHaveValue(TYPED);
    await expect(title).toHaveValue(TITLE);
    await expect(field).not.toBeFocused();
    await settled(opened);
  };

  // A Context made is the one shown from then on.
  const made = `Made ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`;
  const contexts = await openSettings(page, "Contexts");
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  const making = contexts.getByRole("form", { name: "New Context" });
  await making.getByRole("textbox", { name: "Name", exact: true }).fill(made);
  await making.getByRole("button", { name: "Make the Context" }).click();
  await expect(switcherOf(page)).toHaveAccessibleName(`Context: ${made}`);
  await madeOnScreen(page, made);
  await closeSettings(page);
  await expect(opened).toHaveCount(0);
  await switchTo(page, own);
  await there();

  // Retired, another is shown; brought back, its page is there.
  await openSettings(page, "Contexts");
  await retireFromRow(page, own);
  await expect(switcherOf(page)).not.toHaveAccessibleName(`Context: ${own}`);
  await openSettings(page, "Contexts");
  await behindMore(contextRow(page, own), own, "Bring back");
  await expect(contextRow(page, own).getByText(/Retired/)).toHaveCount(0);
  await closeSettings(page);
  await switchTo(page, own);
  await there();

  // The tap shows the other Context's Conversation, the focus still in the page as it comes.
  await field.focus();
  const { items } = await callDeploymentTool(page, "list_contexts", {});
  const other = items.find((each: { name: string }) => each.name === home).id as string;
  await page.evaluate((open) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { open } }));
  }, conversationAddress(other));
  await expect(switcherOf(page)).toHaveAccessibleName(`Context: ${home}`);
  await expect(opened).toHaveCount(0);
  await switchTo(page, own);
  await there();
});

for (const sent of [SAVE, ADD]) {
  test(`${sent.named} from an Entry's page made while another Context is shown has closed the page on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    const call = await sentOut(page, screen, sent);
    await screen.leave();
    await answered(page, sent.tool, call);
    await screen.back();
    await sent.made(screen, page);
    await expect(screen.opened).toHaveCount(0);
  });

  test(`${sent.named} from an Entry's page made while another Context is shown leaves the page with what else is at stake on it`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    const other = sent === SAVE ? ADD : SAVE;
    await other.type(screen);
    const call = await sentOut(page, screen, sent);
    await screen.leave();
    await answered(page, sent.tool, call);
    await screen.backAndRead();
    await other.still(screen);
    await sent.made(screen, page);
    await expect(sent === SAVE ? screen.title : screen.field).toHaveValue(
      sent === SAVE ? TITLE : TYPED,
    );
    await expect(screen.alerts).toHaveCount(0);
    await expect(screen.asked).toHaveCount(0);
    await other.send(screen).click();
    await other.made(screen, page);
  });

  for (const [how, ends, said] of [
    ["refused", refuse, `${sent.refused} ${REASON}`],
    ["never reached", unreached, `${sent.maybe} ${UNREACHED}`],
  ] as const) {
    test(`${sent.named} from an Entry's page ${how} while another Context is shown is said by name on coming back, once its Entry is read, until it is sent again`, async ({
      page,
    }, testInfo) => {
      const screen = await pageOpen(page, testInfo);
      const call = await sentOut(page, screen, sent, ends);
      await screen.leave();
      await answered(page, sent.tool, call);
      await expect(page.getByText(WORDS)).toHaveCount(0);

      // The page is drawn at once from the Entry as last held, and says it once that is read: an
      // alert that comes to a page already there, and so is heard.
      const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
      await screen.back();
      await read.asked();
      await sent.still(screen);
      await expect(screen.alerts).toHaveCount(0);
      await read.release();
      await expect(screen.alerts).toHaveText([said]);
      await expect(screen.field).not.toBeFocused();
      await settled(screen.opened);

      // Kept through another switch, and gone once it is sent again.
      await screen.leave();
      await screen.back();
      await expect(screen.alerts).toHaveText([said]);
      await sent.send(screen).click();
      await expect(screen.alerts).toHaveCount(0);
      await sent.made(screen, page);
    });
  }

  test(`${sent.named} refused on an Entry's page before a switch of Context, by its reason alone, is said by name on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    await sent.type(screen);
    await routeOnce(page, new RegExp(`/tools/${sent.tool}$`), refuse);
    await sent.send(screen).click();
    await expect(screen.alerts).toHaveText([REASON]);
    await screen.leave();
    await screen.back();
    await sent.still(screen);
    await expect(screen.alerts).toHaveText([`${sent.refused} ${REASON}`]);
  });

  test(`${sent.named} still on its way as the person is back is answered on the page as with no switch`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    const call = await sentOut(page, screen, sent, refuse);
    await screen.leave();
    await screen.back();
    await sent.still(screen);
    // Held as if they had never left: it cannot be sent again meanwhile.
    await expect(sent.send(screen)).toBeDisabled();
    call.letGo();
    await expect(screen.alerts).toHaveText([REASON]);
    await expect(sent.send(screen)).toBeEnabled();
  });
}

test("a Save and a new Task both refused while another Context is shown are each said by name on coming back", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const save = await sentOut(page, screen, SAVE, refuse);
  const add = await sentOut(page, screen, ADD, refuse);
  await screen.leave();
  await answered(page, "edit_entry", save);
  await answered(page, "add_task", add);
  await screen.back();
  await expect(screen.alerts).toHaveText([`${SAVE.refused} ${REASON}`, `${ADD.refused} ${REASON}`]);
});

test("words typed after a Save was sent are still to save on coming back, and are saved against the new Version", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, SAVE);
  await screen.field.fill(`${TYPED} and the door`);
  await screen.leave();
  await answered(page, "edit_entry", call);
  await screen.backAndRead();
  await expect(screen.field).toHaveValue(`${TYPED} and the door`);
  await expect(
    screen.opened.getByText("Saved. What you typed since is not saved yet.", { exact: true }),
  ).toBeVisible();
  await expect(screen.alerts).toHaveCount(0);
  await screen.save.click();
  await expect(screen.opened).toHaveCount(0);
  expect(await screen.kept()).toBe(`${TYPED} and the door`);
});

test("a Save refused as its Entry was changed elsewhere, answered while another Context is shown, is said by name on coming back with that reason, once", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, SAVE);
  await screen.leave();
  await screen.elsewhere("edit_entry", {
    words: "Paint the hall blue",
    version: screen.entry.version,
    tasks: [],
  });
  await answered(page, "edit_entry", call);
  // Nothing of it is said until the Entry is read, not even that it was changed.
  const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
  await screen.back();
  await read.asked();
  await SAVE.still(screen);
  await expect(screen.alerts).toHaveCount(0);
  await read.release();
  await expect(screen.alerts).toHaveText([`${SAVE.refused} ${STALE}`]);
  await expect(screen.save).toBeDisabled();
  await expect(screen.field).toHaveValue(TYPED);
});

test("an Entry changed elsewhere while the person was away is said on its page on coming back, the words kept", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const { field, leave, back, elsewhere, alerts, save } = screen;
  await field.fill(TYPED);
  await leave();
  await elsewhere("edit_entry", {
    words: "Paint the hall blue",
    version: screen.entry.version,
    tasks: [],
  });
  await back();
  await expect(alerts).toHaveText([STALE]);
  await expect(field).toHaveValue(TYPED);
  await expect(save).toBeDisabled();
});

test("an Entry deleted elsewhere while the person was away is said on its page on coming back, and Restore brings it back to save the words", async ({
  page,
}, testInfo) => {
  const { opened, field, leave, back, elsewhere, save, kept } = await pageOpen(page, testInfo);
  await field.fill(TYPED);
  await leave();
  await elsewhere("delete_entry", {});
  await back();
  await expect(
    opened.getByText("Sent to the Trash elsewhere. Your words are kept here."),
  ).toBeVisible();
  await expect(field).toHaveValue(TYPED);
  await expect(save).toBeDisabled();
  await opened.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(opened).toHaveCount(0);
  expect(await kept()).toBe(TYPED);
});

test("an Entry moved elsewhere while the person was away is said on its page on coming back, the words kept", async ({
  page,
}, testInfo) => {
  const { opened, field, leave, back, entry, id, home } = await pageOpen(page, testInfo);
  await field.fill(TYPED);
  await leave();
  const { items } = await callDeploymentTool(page, "list_contexts", {});
  const record = { kind: "entry", id: entry.id };
  const { unit } = await callContextTool(page, id, "get_move_unit", record);
  await callDeploymentTool(page, "move_record", {
    from: id,
    to: items.find((each: { name: string }) => each.name === home).id,
    record,
    unit: (unit as { id: string }[]).map((moving) => moving.id),
  });
  await back();
  await expect(
    opened.getByText("Moved to another Context elsewhere. Your words are kept here."),
  ).toBeVisible();
  await expect(field).toHaveValue(TYPED);
});

test("a new time zone leaves what is typed on an Entry's page, the focus and the caret where they were", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const { field, title } = screen;
  await field.fill(TYPED);
  await title.fill(TITLE);
  await field.evaluate((area: HTMLTextAreaElement) => {
    area.focus();
    area.setSelectionRange(5, 5);
  });
  await newZone(page, screen);
  await expect(field).toBeFocused();
  await page.keyboard.type("ed");
  await expect(field).toHaveValue("Painted the hall and the stairs");
  await expect(title).toHaveValue(TITLE);

  // The field that adds a Task too, its next letters where the caret was.
  await title.evaluate((input: HTMLInputElement) => {
    input.focus();
    input.setSelectionRange(3, 3);
  });
  await newZone(page, screen, "America/Lima");
  await expect(title).toBeFocused();
  await page.keyboard.type("!");
  await expect(title).toHaveValue("Buy! the brush");
});

test("a Save refused after a new time zone is said on the page", async ({ page }, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, SAVE, refuse);
  await newZone(page, screen);
  call.letGo();
  await expect(screen.alerts).toHaveText([REASON]);
  await expect(screen.field).toHaveValue(TYPED);
});

for (const sent of [SAVE, ADD]) {
  test(`${sent.named} refused while another Context is shown is said on coming back though its field was put back since`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    const call = await sentOut(page, screen, sent, refuse);
    if (sent === SAVE) await screen.field.fill(WORDS);
    else await screen.title.fill("");
    await screen.leave();
    await answered(page, sent.tool, call);
    await screen.back();
    await expect(screen.alerts).toHaveText([`${sent.refused} ${REASON}`]);
    // Said, it is no more reason to keep the page.
    await screen.leave();
    await screen.back();
    await expect(screen.row).toBeVisible();
    await expect(screen.opened).toHaveCount(0);
  });
}

test("a Save refused by name on coming back is still said as a Task's finish on the page is refused", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await screen.title.fill(TITLE);
  await screen.add.click();
  const task = screen.opened.getByRole("checkbox", { name: TITLE });
  await expect(task).toHaveCount(1);
  const call = await sentOut(page, screen, SAVE, refuse);
  await screen.leave();
  await answered(page, "edit_entry", call);
  await screen.back();
  const said = `${SAVE.refused} ${REASON}`;
  await expect(screen.alerts).toHaveText([said]);
  await routeOnce(page, /\/tools\/finish_task$/, (route) =>
    route.fulfill({ json: { ok: false, error: { code: "refused", message: "Not that one." } } }),
  );
  await task.click();
  await expect(screen.alerts).toHaveText([said, "Not that one."]);
});

test("an Entry's page whose Entry cannot be read on coming back stays as it was kept, and says what was refused", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await screen.title.fill(TITLE);
  const call = await sentOut(page, screen, SAVE, refuse);
  await screen.leave();
  await answered(page, "edit_entry", call);
  await page.route(/\/tools\/get_entry$/, unreached);
  await screen.back();
  await expect(screen.alerts).toHaveText([`${SAVE.refused} ${REASON}`]);
  await SAVE.still(screen);
  await ADD.still(screen);
  await expect(screen.save).toBeEnabled();
});

test("a Save refused as its Entry was changed elsewhere, and changed back since, is said by name on coming back, and can be saved again", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const { version } = screen.entry;
  const call = await sentOut(page, screen, SAVE);
  await screen.leave();
  await screen.elsewhere("edit_entry", { words: "Paint the hall blue", version, tasks: [] });
  await screen.elsewhere("edit_entry", { words: WORDS, version: version + 1, tasks: [] });
  await answered(page, "edit_entry", call);
  await screen.backAndRead();
  await expect(screen.alerts).toHaveCount(1);
  await expect(screen.alerts).toContainText(SAVE.refused);
  // Its reason is not that Save would be refused, which it would not.
  await expect(screen.alerts).not.toContainText(STALE);
  await SAVE.still(screen);
  await screen.save.click();
  await SAVE.made(screen, page);
});

test("a Save refused while another Context is shown is said on coming back though its words were put back and its Entry changed elsewhere since", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, SAVE, refuse);
  await screen.field.fill(WORDS);
  await screen.leave();
  await screen.elsewhere("edit_entry", {
    words: "Paint the hall blue",
    version: screen.entry.version,
    tasks: [],
  });
  await answered(page, "edit_entry", call);
  await screen.backAndRead();
  await expect(screen.alerts).toHaveText([`${SAVE.refused} ${REASON}`]);
  // With nothing of its own to keep, the page has the newer words.
  await expect(screen.field).toHaveValue("Paint the hall blue");
});

test("an Entry's page left again before its Entry is read says what was refused only once it is read on the next coming back", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, SAVE, refuse);
  await screen.leave();
  await answered(page, "edit_entry", call);
  const reads = new RegExp(`/contexts/${screen.id}/tools/get_entry$`);
  const first = await holdNext(page, reads);
  await screen.back();
  await first.asked();
  await screen.leave();
  await first.release();
  await drawn(page);
  const second = await holdNext(page, reads);
  await screen.back();
  await second.asked();
  await SAVE.still(screen);
  await expect(screen.alerts).toHaveCount(0);
  await second.release();
  await expect(screen.alerts).toHaveText([`${SAVE.refused} ${REASON}`]);
});

test("a Task added on coming back, before the Entry is read, stays on the page as that read lands, and the page stays open, its field ready for the next", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await ADD.type(screen);
  await screen.leave();
  // Answered by the server before the Task is added.
  const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
  await screen.back();
  await read.served();
  await screen.title.press("Enter");
  const task = screen.opened.getByRole("checkbox", { name: TITLE });
  await expect(task).toHaveCount(1);
  await expect(screen.title).toHaveValue("");
  await read.release();
  await drawn(page);
  await expect(task).toHaveCount(1);
  await expect(screen.title).toBeFocused();
  await ADD.made(screen, page);
});

test("a new Task still on its way as the person is back, and made before the Entry is read, leaves the page open", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  const call = await sentOut(page, screen, ADD);
  await screen.leave();
  const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
  await screen.back();
  await read.served();
  await answered(page, "add_task", call);
  await expect(screen.title).toHaveValue("");
  await read.release();
  await drawn(page);
  await expect(screen.opened).toHaveCount(1);
  await expect(screen.opened.getByRole("checkbox", { name: TITLE })).toHaveCount(1);
});

test("an Entry deleted and restored elsewhere, its page left while the Trash is read, is not said to be in the Trash on coming back", async ({
  page,
}, testInfo) => {
  const screen = await pageOpen(page, testInfo);
  await SAVE.type(screen);
  const trash = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/list_trash$`));
  await screen.elsewhere("delete_entry", {});
  await trash.served();
  await screen.leave();
  await callContextTool(page, screen.id, "restore", { id: screen.entry.id });
  await screen.backAndRead();
  await expect(screen.save).toBeEnabled();
  await trash.release();
  await drawn(page);
  await expect(screen.save).toBeEnabled();
  await expect(screen.opened.getByText(/Sent to the Trash elsewhere/)).toHaveCount(0);
  await screen.save.click();
  await SAVE.made(screen, page);
});

for (const sent of [SAVE, ADD]) {
  for (const [how, ends, said] of [
    ["refused", refuse, `${sent.refused} ${REASON}`],
    ["never reached", unreached, `${sent.maybe} ${UNREACHED}`],
  ] as const) {
    test(`${sent.named} from an Entry's page ${how} while another Context is shown is read out once on coming back, by the screen's region alone, and marked on a phone's Journal tab until it is shown`, async ({
      page,
    }, testInfo) => {
      const screen = await pageOpen(page, testInfo);
      const call = await sentOut(page, screen, sent, ends);
      await screen.leave();
      await answered(page, sent.tool, call);
      await journalDot(page, testInfo, false);
      const times = await timesSaid(page, said);
      await screen.comeBack();
      await expect(heard(page, said)).toHaveCount(1);
      await journalDot(page, testInfo, true);
      await showTab(page, testInfo, "Journal");
      await expect(screen.alerts).toHaveText([said]);
      await expect(screen.opened.getByRole("alert")).toHaveCount(0);
      await expect(screen.field).not.toBeFocused();
      await journalDot(page, testInfo, false);
      await showTab(page, testInfo, "Attention");
      await journalDot(page, testInfo, false);
      expect(await times(), "read out").toBe(1);
      await showTab(page, testInfo, "Journal");
      await settled(screen.opened);
    });

    test(`${sent.named} from an Entry's page ${how} while another Context is shown, the focus in the page before its Entry is read, is announced by the page and never by the region`, async ({
      page,
    }, testInfo) => {
      const screen = await pageOpen(page, testInfo);
      const call = await sentOut(page, screen, sent, ends);
      await screen.leave();
      await answered(page, sent.tool, call);
      const times = await timesSaid(page, said);
      const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
      await screen.back();
      await read.asked();
      await screen.field.focus();
      await read.release();
      await expect(screen.opened.getByRole("alert")).toHaveText([said]);
      await screen.leavePage.focus();
      await showTab(page, testInfo, "Attention");
      await switcherOf(page).focus();
      await drawn(page);
      expect(await times(), "read out by the region").toBe(0);
    });
  }

  test(`${sent.named} from an Entry's page made with its answer lost while another Context is shown is neither marked nor read out on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    const call = await sentOut(page, screen, sent, madeUnheard);
    await screen.leave();
    await answered(page, sent.tool, call);
    const times = await timesSaid(page, sent.maybe.slice(0, -1));
    const read = await holdNext(page, new RegExp(`/contexts/${screen.id}/tools/get_entry$`));
    await screen.comeBack();
    await read.asked();
    await journalDot(page, testInfo, false);
    await read.release();
    await drawn(page);
    await journalDot(page, testInfo, false);
    await showTab(page, testInfo, "Journal");
    await expect(screen.opened).toHaveCount(0);
    await sent.made(screen, page);
    expect(await times(), "read out").toBe(0);
  });

  test(`${sent.named} seen refused on an Entry's page before a switch of Context is not read out on coming back`, async ({
    page,
  }, testInfo) => {
    const screen = await pageOpen(page, testInfo);
    await sent.type(screen);
    await routeOnce(page, new RegExp(`/tools/${sent.tool}$`), refuse);
    await sent.send(screen).click();
    await expect(screen.alerts).toHaveText([REASON]);
    await screen.leave();
    const times = await timesSaid(page, new RegExp(REASON));
    await screen.comeBack();
    await journalDot(page, testInfo, false);
    await showTab(page, testInfo, "Journal");
    await expect(screen.alerts).toHaveText([`${sent.refused} ${REASON}`]);
    await expect(screen.opened.getByRole("alert")).toHaveCount(0);
    await settled(screen.opened);
    expect(await times(), "read out").toBe(0);
  });
}
