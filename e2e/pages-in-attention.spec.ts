import type { Locator, Page, TestInfo } from "@playwright/test";
import { callContextTool, contextOfOwn, expect, onPhone, test } from "./fixtures.ts";

// A Task's or a Project's page pushed inside Attention keeps the frame of the column it covers: its
// header as high as a peer's, Back at the column's inset, a hairline under the header once the page
// is scrolled, and on a phone the ground under its boxes (DESIGN.md, Spacing).

/** Rule, in light: the hairline under a header while what is under it is scrolled. */
const RULE = "rgb(213, 217, 224)";
/** No colour: the hairline's border at the top, there but not drawn. */
const NONE = "rgba(0, 0, 0, 0)";
/** Ground, in light: the phone's screen behind its column. */
const GROUND = "rgb(236, 238, 242)";
/** Surface, in light: a box on the ground. */
const SURFACE = "rgb(255, 255, 255)";

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("What is measured is shown");
  return box;
}

/**
 * The page shown over Attention holds the column's frame: a header as high as a peer's, Back at the
 * column's inset (44px high on a phone), an edge under the header only once scrolled, and on a phone
 * its boxes on surface over the ground.
 */
async function holdsTheFrame(page: Page, testInfo: TestInfo, name: string, back: string) {
  const attention = page.getByRole("region", { name: "Attention", exact: true });
  const shown = attention.getByRole("dialog", { name });
  const backButton = shown.getByRole("button", { name: back, exact: true });
  await expect(backButton).toBeVisible();

  const column = await boxOf(attention);
  const header = await boxOf(shown.locator("header"));
  const backBox = await boxOf(backButton);
  // On a phone Attention's own header, under the page, is the peers' header; wider, the Journal's.
  const peer = onPhone(testInfo)
    ? attention
    : page.getByRole("region", { name: "Journal", exact: true });
  const peers = await boxOf(peer.locator(".peer-header"));
  const title = await boxOf(peer.getByRole("heading", { level: 2 }));
  expect(header.height, name).toBeCloseTo(peers.height, 0);
  if (onPhone(testInfo)) {
    expect(backBox.x - column.x, name).toBeCloseTo(16, 0);
    expect(backBox.height, name).toBeGreaterThanOrEqual(44);
  } else {
    expect(header.height, name).toBeCloseTo(72, 0);
    expect(backBox.x - column.x, name).toBeCloseTo(20, 0);
  }
  // Back stands on the peers' line, centred where their titles are.
  expect(backBox.y + backBox.height / 2, name).toBeCloseTo(title.y + title.height / 2, 0);

  const scroller = shown.locator(".inspector-page");
  await expect(scroller, name).toHaveCSS("border-top-color", NONE);
  await scroller.evaluate((element) => element.scrollTo(0, 120));
  await expect(scroller, name).toHaveCSS("border-top-color", RULE);
  await scroller.evaluate((element) => element.scrollTo(0, 0));
  await expect(scroller, name).toHaveCSS("border-top-color", NONE);

  if (onPhone(testInfo)) {
    await expect(attention.locator(".inspector"), name).toHaveCSS("background-color", GROUND);
    await expect(shown.locator(".inspector-group").first(), name).toHaveCSS(
      "background-color",
      SURFACE,
    );
  }
}

test("a Task's page, a Project's and a Task's opened from it keep the column's header, inset and scroll edge", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  // Short, so each page scrolls under its header.
  await page.setViewportSize({ width: onPhone(testInfo) ? 412 : 1280, height: 520 });
  const { id } = await contextOfOwn(page, testInfo, "Frames");
  const loose = "Oil the hinges";
  const held = "Fix the gate";
  const { record } = await callContextTool(page, id, "record_entry", {
    words: "Errands",
    tasks: [{ title: loose }, { title: held }],
  });
  const { record: garden } = await callContextTool(page, id, "create_project", { name: "Garden" });
  const fix = (record.tasks as { id: string; title: string }[]).find((task) => task.title === held);
  await callContextTool(page, id, "move_task", { id: fix?.id, project_id: garden.id });
  await page.goto("/");
  const attention = page.getByRole("region", { name: "Attention", exact: true });

  await attention
    .getByRole("region", { name: "Loose", exact: true })
    .getByRole("button", { name: loose, exact: true })
    .click();
  await holdsTheFrame(page, testInfo, loose, "Back to Attention");
  await attention.getByRole("button", { name: "Back to Attention", exact: true }).click();

  await attention
    .getByRole("region", { name: "Projects", exact: true })
    .getByRole("button", { name: "Garden", exact: true })
    .click();
  await holdsTheFrame(page, testInfo, "Garden", "Back to Attention");

  await attention
    .getByRole("dialog", { name: "Garden" })
    .getByRole("button", { name: held, exact: true })
    .click();
  await holdsTheFrame(page, testInfo, held, "Back to Garden");
});
