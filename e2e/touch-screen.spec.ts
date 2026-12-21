import type { Page } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  expect,
  lastShown,
  onPhone,
  opensPage,
  test,
} from "./fixtures.ts";

// The 44px Rule follows the finger, not the width: a phone held sideways is wider than 720px, so it
// takes the in-between layout, and still every touch target is at least 44px and every field at
// least 16px, or iOS zooms the page into it (DESIGN.md, the 44px Rule).

/** A phone held sideways: wider than 720px, so in between, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

test("on a phone held sideways, the top bar's controls, the side panel's tabs and a page's Back are at least 44px high", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { id, name } = await contextOfOwn(page, testInfo, "Sideways");
  const title = "Post the parcel";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.setViewportSize(SIDEWAYS);
  await page.goto("/");

  const bar = page.getByRole("banner");
  const tabs = page.getByRole("navigation", { name: "Side panel" });
  const controls = {
    "the Context switcher": bar.getByRole("button", { name: `Context: ${name}`, exact: true }),
    "the gear": bar.getByRole("button", { name: "Settings", exact: true }),
    "the Attention tab": tabs.getByRole("button", { name: /^Attention/ }),
    "the Agent tab": tabs.getByRole("button", { name: /^Agent/ }),
  };
  for (const [named, control] of Object.entries(controls)) {
    await expect(control, named).toBeVisible();
    expect((await boxOf(control)).height, named).toBeGreaterThanOrEqual(44);
  }
  const gear = await boxOf(controls["the gear"]);
  expect(gear.width, "the gear, a circle").toBeCloseTo(gear.height, 0);

  // A Task's page over Attention: its Back is 44px, under the side panel's tabs, which stay.
  const column = page.getByRole("region", { name: "Attention", exact: true });
  await column.getByRole("button", { name: opensPage(title) }).click();
  const back = column
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Back to Attention", exact: true });
  await expect(back).toBeVisible();
  const shownBack = await boxOf(back);
  expect(shownBack.height).toBeGreaterThanOrEqual(44);
  const pill = await boxOf(tabs);
  expect(shownBack.y).toBeGreaterThanOrEqual(pill.y + pill.height);
});

test("on a phone held sideways, an Entry's Edited mark is a 44px target", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { id } = await contextOfOwn(page, testInfo, "Marks sideways");
  const words = `Fix the gate ${crypto.randomUUID().slice(0, 8)}`;
  const { record } = await callContextTool(page, id, "record_entry", { words });
  await callContextTool(page, id, "edit_entry", {
    id: record.id,
    words: `${words}, again`,
    version: record.version,
  });
  await page.setViewportSize(SIDEWAYS);
  await page.goto("/");

  const mark = page
    .getByRole("region", { name: "Journal" })
    .getByTestId("entry")
    .filter({ hasText: words })
    .getByRole("button", { name: "Edited", exact: true });
  await expect(mark).toBeVisible();
  const target = await boxOf(mark);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.height).toBeGreaterThanOrEqual(44);
});

/**
 * Each field shown that is typed in, not pressed as a Task's checkbox is, named by what it is, its
 * id, label and classes, at the size its text is drawn.
 */
function fieldSizes(page: Page): Promise<Record<string, number>> {
  return page
    .locator("input:not([type=checkbox], [type=radio]):visible, textarea:visible, select:visible")
    .evaluateAll((shown) =>
      Object.fromEntries(
        shown.map((field) => [
          `${field.tagName.toLowerCase()}#${field.id} "${field.getAttribute("aria-label")}" .${field.className}`,
          Number.parseFloat(getComputedStyle(field).fontSize),
        ]),
      ),
    );
}

/**
 * The fields on the way to a Task's page in Attention: the composers and the search field first,
 * then the page's own. Below 720px each column is a tab, and the screen opens on Attention; wider,
 * the side panel beside the Journal opens on Attention, its Agent tab showing the Conversation.
 */
async function fieldsOnTheWay(page: Page, task: string, narrow: boolean) {
  const tab = (name: string) =>
    page
      .getByRole("navigation", { name: narrow ? "Tabs" : "Side panel" })
      .getByRole("button", { name: new RegExp(`^${name}`) });
  await page.goto("/");
  await tab(narrow ? "Journal" : "Agent").click();
  await expect(page.getByRole("textbox", { name: /^Record an Entry in / })).toBeVisible();
  // Wider, the Conversation's composer beside it.
  if (!narrow) {
    await expect(page.getByRole("textbox", { name: /^Message the Agent in / })).toBeVisible();
  }
  const columns = await fieldSizes(page);
  await tab("Attention").click();
  await page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("button", { name: opensPage(task) })
    .click();
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toBeVisible();
  return {
    columns,
    page: await fieldSizes(page),
    title: await title.evaluate((field) => getComputedStyle(field).fontSize),
  };
}

test("on a touch screen every field shown is at least 16px, so none zooms the page, and none is drawn smaller than without one", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { id } = await contextOfOwn(page, testInfo, "Fields by touch");
  const task = "Post the parcel";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title: task }] });
  // The same screen with a mouse alone, where no field is held to 16px: each field's own size.
  if (!baseURL) throw new Error("The journeys are run against the Worker's address");
  const mouse = await browser.newContext({ baseURL });
  // Closed however the journey ends, so a failure leaves no screen at work on the Deployment.
  try {
    const desk = await mouse.newPage();
    await lastShown(desk, id);

    // Held sideways, beside the side panel, and upright.
    for (const viewport of [SIDEWAYS, { width: 412, height: 839 }]) {
      await page.setViewportSize(viewport);
      await desk.setViewportSize(viewport);
      const narrow = viewport.width < 720;
      const touched = await fieldsOnTheWay(page, task, narrow);
      const own = await fieldsOnTheWay(desk, task, narrow);
      const at = `${viewport.width}px wide`;
      // The page's title keeps its 20px, the column title's.
      expect(touched.title, at).toBe("20px");
      expect(own.title, at).toBe("20px");
      for (const shown of ["columns", "page"] as const) {
        expect(Object.keys(touched[shown]), at).toEqual(Object.keys(own[shown]));
        for (const [field, size] of Object.entries(own[shown])) {
          expect(touched[shown][field], `${field}, ${at}`).toBeGreaterThanOrEqual(
            Math.max(16, size),
          );
        }
      }
    }
  } finally {
    await mouse.close();
  }
});
