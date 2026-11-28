import type { Locator } from "@playwright/test";
import { callContextTool, contextOfOwn, expect, onPhone, test } from "./fixtures.ts";

// The 44px Rule follows the finger, not the width: a phone held sideways is wider than 720px, so it
// takes the in-between layout, and still every touch target is at least 44px and every field at
// least 16px, or iOS zooms the page into it (DESIGN.md, the 44px Rule).

/** A phone held sideways: wider than 720px, so in between, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("What is measured is shown");
  return box;
}

test("on a phone held sideways, the top bar's controls, Close Attention and a page's Back are at least 44px high", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { id, name } = await contextOfOwn(page, testInfo, "Sideways");
  const title = "Post the parcel";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.setViewportSize(SIDEWAYS);
  await page.goto("/");

  const bar = page.getByRole("banner");
  const attention = bar.getByRole("button", { name: /^Attention/ });
  const controls = {
    "the Context switcher": bar.getByRole("button", { name: `Context: ${name}`, exact: true }),
    "the Attention button": attention,
    "the gear": bar.getByRole("button", { name: "Settings", exact: true }),
  };
  for (const [named, control] of Object.entries(controls)) {
    await expect(control, named).toBeVisible();
    expect((await boxOf(control)).height, named).toBeGreaterThanOrEqual(44);
  }
  const gear = await boxOf(controls["the gear"]);
  expect(gear.width, "the gear, a circle").toBeCloseTo(gear.height, 0);

  await attention.click();
  const close = page.getByRole("button", { name: "Close Attention", exact: true });
  await expect(close).toBeVisible();
  const shut = await boxOf(close);
  expect(shut.height).toBeGreaterThanOrEqual(44);
  expect(shut.width, "Close, a circle").toBeCloseTo(shut.height, 0);

  // A Task's page over Attention: its Back is 44px, and its header still as high as the Journal's.
  const column = page.getByRole("region", { name: "Attention", exact: true });
  await column.getByRole("button", { name: title, exact: true }).click();
  const back = column
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: "Back to Attention", exact: true });
  await expect(back).toBeVisible();
  expect((await boxOf(back)).height).toBeGreaterThanOrEqual(44);
  const header = await boxOf(column.getByRole("dialog", { name: title }).locator("header"));
  const journal = page.getByRole("region", { name: "Journal", exact: true });
  expect(header.height).toBeCloseTo((await boxOf(journal.locator(".peer-header"))).height, 0);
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

test("on a phone held sideways, every field shown is at least 16px, so none zooms the page", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  const { id } = await contextOfOwn(page, testInfo, "Fields sideways");
  const title = "Post the parcel";
  await callContextTool(page, id, "record_entry", { words: "Errands", tasks: [{ title }] });
  await page.setViewportSize(SIDEWAYS);
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: /^Record an Entry in / })).toBeVisible();
  const tooSmall = () =>
    page
      .locator("input:visible, textarea:visible, select:visible")
      .evaluateAll((shown) =>
        shown
          .filter((field) => Number.parseFloat(getComputedStyle(field).fontSize) < 16)
          .map((field) => `${field.outerHTML.slice(0, 80)} at ${getComputedStyle(field).fontSize}`),
      );

  // The Journal's composer and its search field, and the Conversation's composer, in between.
  expect(await tooSmall()).toEqual([]);

  // A Task's page in Attention: its title, its dates and the rest of its fields.
  await page
    .getByRole("banner")
    .getByRole("button", { name: /^Attention/ })
    .click();
  await page
    .getByRole("region", { name: "Attention", exact: true })
    .getByRole("button", { name: title, exact: true })
    .click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeVisible();
  expect(await tooSmall()).toEqual([]);
});
