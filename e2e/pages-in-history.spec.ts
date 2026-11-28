import type { Page, TestInfo } from "@playwright/test";
import {
  callContextTool,
  closeSettings,
  contextOfOwn,
  expect,
  makeContext,
  onPhone,
  opensPage,
  test,
} from "./fixtures.ts";

// Each page opened over Attention, a Task's or a Project's, is an entry in the browser's history at
// the main screen's own address, so the browser's Back, and an iPhone's edge swipe, close the top
// page as its Back does; every other way a page closes takes the browser back over its entry
// (sections 8.3 and 8.6).

/**
 * A Context of this journey's own holding a Loose Task and a Project with one Task in it, the
 * screen opened on Attention.
 */
async function pagesToOpen(page: Page, testInfo: TestInfo) {
  const [loose, held] = ["Oil the hinges", "Wash the dishes"];
  const { id } = await contextOfOwn(page, testInfo, "History");
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: loose }, { title: held }],
  });
  const { record: kitchen } = await callContextTool(page, id, "create_project", {
    name: "Kitchen",
  });
  const tasks = record.tasks as { id: string; title: string }[];
  const washing = tasks.find((task) => task.title === held);
  await callContextTool(page, id, "move_task", { id: washing?.id, project_id: kitchen.id });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const looseRow = attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: opensPage(loose) });
  const projectRow = attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: opensPage("Kitchen") });
  const kitchenPage = attention.getByRole("dialog", { name: "Kitchen" });
  return {
    id,
    attention,
    loose,
    held,
    washing,
    looseRow,
    projectRow,
    kitchenPage,
    heldRow: kitchenPage.getByRole("button", { name: opensPage(held) }),
    loosePage: attention.getByRole("dialog", { name: loose }),
    heldPage: attention.getByRole("dialog", { name: held }),
  };
}

/** The browser's Back, which stays in Praxis, at the main screen's address. */
async function backInPraxis(page: Page) {
  await page.goBack();
  await expect(page).toHaveURL("/");
}

/**
 * The browser's Back from here leaves Praxis, as from the main screen's own entry, the first of
 * this tab's: no page's entry is left behind to go back to. Forward comes back to Praxis.
 */
async function backLeavesPraxis(page: Page) {
  await page.goBack({ waitUntil: "commit" });
  await expect(page).toHaveURL("about:blank");
  await page.goForward();
  await expect(page.getByRole("region", { name: "Attention", exact: true })).toBeVisible();
}

test("the browser's Back closes a Task's page, the focus on its row, and from a Task's page opened inside a Project's page goes back to that page first", async ({
  page,
}, testInfo) => {
  const { attention, looseRow, loosePage, projectRow, kitchenPage, heldRow, heldPage } =
    await pagesToOpen(page, testInfo);

  await looseRow.click();
  await expect(loosePage).toBeVisible();
  await backInPraxis(page);
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(looseRow).toBeFocused();

  await projectRow.click();
  await heldRow.click();
  await expect(heldPage).toBeVisible();
  await backInPraxis(page);
  await expect(heldPage).toHaveCount(0);
  await expect(kitchenPage).toBeVisible();
  await expect(heldRow).toBeFocused();
  await backInPraxis(page);
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(projectRow).toBeFocused();

  await backLeavesPraxis(page);
});

test("a page closed any other way takes its entry with it: Back after its own Back, Escape, a delete or the Attention tab neither reopens a page nor leaves Praxis", async ({
  page,
}, testInfo) => {
  const { attention, looseRow, loosePage, projectRow, kitchenPage, heldRow, heldPage } =
    await pagesToOpen(page, testInfo);

  // Its own Back, from a Task's page opened inside a Project's page: the browser's Back then
  // closes the Project's page, and does not open the Task's again.
  await projectRow.click();
  await heldRow.click();
  await heldPage.getByRole("button", { name: "Back to Kitchen", exact: true }).click();
  await expect(heldRow).toBeFocused();
  await backInPraxis(page);
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(projectRow).toBeFocused();

  // Escape.
  await looseRow.click();
  await expect(loosePage).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(loosePage).toHaveCount(0);

  // The Attention tab, on a phone, closes every page at once.
  if (onPhone(testInfo)) {
    await projectRow.click();
    await heldRow.click();
    await page
      .getByRole("navigation", { name: "Columns" })
      .getByRole("button", { name: /^Attention/ })
      .click();
    await expect(attention.getByRole("dialog")).toHaveCount(0);
  }

  // A delete made from a Task's page inside a Project's page leaves the Project's page, whose Back
  // through history is the browser's next.
  await projectRow.click();
  await heldRow.click();
  await heldPage.getByRole("button", { name: /^Delete/ }).click();
  await expect(heldPage).toHaveCount(0);
  await expect(kitchenPage.getByText("No Tasks yet.")).toBeVisible();
  await backInPraxis(page);
  await expect(attention.getByRole("dialog")).toHaveCount(0);

  await backLeavesPraxis(page);
});

test("switching Context with a page open takes the browser back over its entries", async ({
  page,
}, testInfo) => {
  const other = await makeContext(page, {
    name: `Elsewhere ${testInfo.project.name} ${crypto.randomUUID().slice(0, 8)}`,
    time_zone: "UTC",
    accent: "teal",
  });
  const { projectRow, heldRow, heldPage } = await pagesToOpen(page, testInfo);

  await projectRow.click();
  await heldRow.click();
  await expect(heldPage).toBeVisible();
  // Picked by its key: an open page covers the switcher's list, which a pointer then cannot reach.
  const switcher = page.getByRole("banner").getByRole("button", { name: /^Context: / });
  await switcher.click();
  await page
    .getByRole("banner")
    .getByRole("list", { name: "Contexts" })
    .getByRole("button", { name: other.name })
    .press("Enter");
  await expect(switcher).toHaveAccessibleName(`Context: ${other.name}`);
  await expect(heldPage).toHaveCount(0);

  await backLeavesPraxis(page);
});

test("Settings opened over a page and left, by Escape or the browser's Back, shows the page still open, which Back then closes", async ({
  page,
}, testInfo) => {
  const { attention, looseRow, loosePage } = await pagesToOpen(page, testInfo);
  const gear = page.getByRole("banner").getByRole("button", { name: "Settings", exact: true });

  await looseRow.click();
  await expect(loosePage).toBeVisible();
  await gear.click();
  await expect(page).toHaveURL("/settings");
  await closeSettings(page);
  await expect(page).toHaveURL("/");
  await expect(loosePage).toBeVisible();

  await gear.click();
  await expect(page).toHaveURL("/settings");
  await backInPraxis(page);
  await expect(loosePage).toBeVisible();

  await backInPraxis(page);
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(looseRow).toBeFocused();
  await backLeavesPraxis(page);
});

test("forward after Back opens no page again, and a reload with a page open opens Attention with none", async ({
  page,
}, testInfo) => {
  const { attention, looseRow, loosePage, projectRow, kitchenPage } = await pagesToOpen(
    page,
    testInfo,
  );

  await looseRow.click();
  await expect(loosePage).toBeVisible();
  await backInPraxis(page);
  await expect(loosePage).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL("/");
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  // The entry gone forward to is the main screen's now: a page opened from it closes with Back.
  await projectRow.click();
  await expect(kitchenPage).toBeVisible();
  await backInPraxis(page);
  await expect(kitchenPage).toHaveCount(0);

  await projectRow.click();
  await expect(kitchenPage).toBeVisible();
  await page.reload();
  await expect(projectRow).toBeVisible();
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  // The entry is the main screen's once more: a page opened now closes with one Back.
  await looseRow.click();
  await expect(loosePage).toBeVisible();
  await backInPraxis(page);
  await expect(loosePage).toHaveCount(0);
  await expect(looseRow).toBeFocused();
});

test("the browser's Back while a change made from a page is on its way leaves the page open, its entry in place", async ({
  page,
}, testInfo) => {
  const { attention, looseRow, loosePage } = await pagesToOpen(page, testInfo);
  // The change is refused once Back has been pressed, so the page stays as it was, open.
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route(
    /\/tools\/make_project_from_task$/,
    async (route) => {
      await answered;
      await route.fulfill({
        json: { ok: false, error: { code: "refused", message: "Not made, for this journey." } },
      });
    },
    { times: 1 },
  );

  await looseRow.click();
  const turn = loosePage.getByRole("button", { name: /^Turn into a Project/ });
  await turn.click();
  await expect(turn).toBeDisabled();
  await backInPraxis(page);
  await expect(loosePage).toBeVisible();
  answer();
  await expect(loosePage.getByText("Not made, for this journey.")).toBeVisible();
  await expect(turn).toBeEnabled();

  // Its entry is still there for the next Back to close it.
  await backInPraxis(page);
  await expect(attention.getByRole("dialog")).toHaveCount(0);
  await expect(looseRow).toBeFocused();
  await backLeavesPraxis(page);
});
