import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  boxOf,
  contextOfOwn,
  drawnAsPill,
  expect,
  lastShown,
  makeContext,
  onPhone,
  test,
} from "./fixtures.ts";

// Settings keeps the main screen's top bar (section 8.6, DESIGN.md Navigation): the mark, the
// wordmark from 720px up and the Context switcher hold one place on every screen with the bar,
// whatever the Context's name, with Done in the gear's place.

/**
 * The main screen's column titles' line, where the Journal's title sits at every width a desktop
 * shows it.
 */
async function titleLine(page: Page) {
  await page.goto("/");
  const title = page
    .getByRole("region", { name: "Journal", exact: true })
    .getByRole("heading", { name: "Journal", exact: true, level: 2 });
  return (await boxOf(title)).y;
}

/** `panel-gap`, between one panel and the next, `panel-gap-wide` from 1024px (DESIGN.md Layout). */
const panelGapAt = (width: number) => (width >= 1024 ? 20 : 14);

/** The widths each Device is measured at: three of a desktop's, and a phone's. */
function widths(testInfo: TestInfo) {
  return onPhone(testInfo) ? [390] : [1280, 1000, 800];
}

const bar = (page: Page) => page.getByRole("banner");
const switcher = (page: Page) => bar(page).getByRole("button", { name: /^Context: / });

/**
 * Where what an element holds starts: its box's left, past its border and its padding, where a
 * heading's words and a box's own edge are. A group's box keeps its padding on its rows, inside.
 */
function startOf(element: Locator) {
  return element.evaluate((shown) => {
    const style = getComputedStyle(shown);
    return (
      shown.getBoundingClientRect().left +
      Number.parseFloat(style.borderLeftWidth) +
      Number.parseFloat(style.paddingLeft)
    );
  });
}

for (const [named, prefix] of [
  ["a short", "S"],
  ["a long", "Everything about the house on the hill"],
] as const) {
  test(`with ${named} name, the mark and the Context switcher stay where the main screen has them, in Settings and in a section`, async ({
    page,
  }, testInfo) => {
    const name = `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
    const context = await makeContext(page, { name, time_zone: "UTC", accent: "plum" });
    await lastShown(page, context.id);
    for (const width of widths(testInfo)) {
      await page.setViewportSize({ width, height: 800 });
      const seen: Record<string, { mark: number; switcher: number }> = {};
      for (const address of ["/", "/settings", "/settings/devices"]) {
        await page.goto(address);
        await expect(switcher(page)).toHaveAccessibleName(`Context: ${name}`);
        const mark = bar(page).getByRole("heading", { name: "Praxis", exact: true });
        await expect(mark, `the mark at ${address}, ${width}px`).toBeVisible();
        if (width >= 720) {
          await expect(
            bar(page).getByText("Praxis", { exact: true }),
            `the wordmark at ${address}, ${width}px`,
          ).toBeVisible();
        }
        seen[address] = { mark: (await boxOf(mark)).x, switcher: (await boxOf(switcher(page))).x };
      }
      expect(seen["/settings"], `Settings at ${width}px`).toEqual(seen["/"]);
      expect(seen["/settings/devices"], `a section at ${width}px`).toEqual(seen["/"]);
    }
  });
}

for (const name of ["Brief and Review", "Trash", "Backups and Export", "Contexts"]) {
  test(`${name}: the section's heading, its note, each group's heading and each group's box share one edge, and from 720px up the section's heading and the list's Settings sit on the column titles' line`, async ({
    page,
  }, testInfo) => {
    await contextOfOwn(page, testInfo, "Edges");
    const sections = page.getByRole("navigation", { name: "Settings sections" });
    for (const width of widths(testInfo)) {
      await page.setViewportSize({ width, height: 800 });
      const line = onPhone(testInfo) ? undefined : await titleLine(page);
      await page.goto("/settings");
      await sections.getByRole("link", { name, exact: true }).click();
      const section = page.getByRole("region", { name, exact: true });
      const heading = section.getByRole("heading", { name, exact: true, level: 2 });
      await expect(heading).toBeFocused();
      // Read: its groups are drawn, and its heading with them.
      await expect(section.locator(".settings-box, .settings-none").first()).toBeVisible();
      const edge = await startOf(heading);
      if (onPhone(testInfo)) {
        expect(edge, `${name}'s heading on the gutter`).toBe(16);
      } else {
        const list = await boxOf(sections);
        expect(edge, `${name}'s heading, panel-gap from the list`).toBe(
          list.x + list.width + panelGapAt(width),
        );
        const title = sections.getByRole("heading", { name: "Settings", exact: true, level: 2 });
        expect((await boxOf(title)).y, `the list's Settings at ${width}px`).toBe(line);
        expect((await boxOf(heading)).y, `${name}'s heading at ${width}px`).toBe(line);
        // 20px down to the top bar's 52px, 20px to the panel and its 28px inset, then 7px into the
        // 40px head line to the 26px title.
        if (width === 1280) expect(line, "the column titles' line at 1280px (#411)").toBe(127);
      }
      const starts = section.locator(
        ".settings-note, .settings-rows-heading, .settings-box, .settings-none",
      );
      expect(await starts.count(), `${name} has a note, groups and boxes`).toBeGreaterThan(2);
      for (const each of await starts.all()) {
        const what = await each.evaluate((element) => element.className);
        expect(await startOf(each), `${name}: ${what} at ${width}px`).toBe(edge);
      }
    }
  });
}

test("Done in the gear's place leaves Settings from a section in one tap, and on a phone a section's way back to the list is in its own header, not the bar", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Done");
  await page.goto("/");
  const gear = bar(page).getByRole("button", { name: "Settings", exact: true });
  await gear.click();
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await sections.getByRole("link", { name: "Devices", exact: true }).click();
  const devices = page.getByRole("region", { name: "Devices", exact: true });
  await expect(devices).toBeVisible();

  // Nothing in the bar but the main screen's: no way back to the list, no Back to the Context, no
  // title of Settings' own, and no gear or Attention button.
  await expect(bar(page).getByRole("link")).toHaveCount(0);
  await expect(bar(page).getByRole("heading", { name: "Settings" })).toHaveCount(0);
  await expect(gear).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: /^Attention/ })).toHaveCount(0);
  const done = bar(page).getByRole("button", { name: "Done", exact: true });
  const end = await boxOf(done);
  await drawnAsPill(done, testInfo, "Done");
  expect(end.x + end.width, "Done at the bar's end").toBeGreaterThan(
    (await boxOf(bar(page))).width - 40,
  );

  if (onPhone(testInfo)) {
    // The way back to the list heads the section, over its heading.
    const toList = devices.getByRole("link", { name: "Settings", exact: true });
    const heading = devices.getByRole("heading", { name: "Devices", exact: true, level: 2 });
    const back = await boxOf(toList);
    expect(back.y + back.height).toBeLessThanOrEqual((await boxOf(heading)).y);
    expect(back.height).toBeGreaterThanOrEqual(44);
    await toList.tap();
    await expect(sections.getByRole("link", { name: "Devices", exact: true })).toBeFocused();
    await expect(sections.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await sections.getByRole("link", { name: "Devices", exact: true }).tap();
    await expect(devices).toBeVisible();
    await done.tap();
  } else {
    await done.click();
  }

  // One tap, back on the main screen, the gear where it was and the focus on it.
  await expect(page).toHaveURL("/");
  await expect(sections).toBeHidden();
  await expect(gear).toBeFocused();
});

test("focus in Settings starts with the switcher, then the bar's controls, then the list of sections", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Order");
  await page.goto("/settings");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await expect(sections).toBeVisible();
  for (const next of [
    switcher(page),
    bar(page).getByRole("button", { name: "Done", exact: true }),
    sections.getByRole("link", { name: "General", exact: true }),
  ]) {
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  }
});
