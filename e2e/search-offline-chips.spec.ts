import type { Locator } from "@playwright/test";
import {
  boxOf,
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  onPhone,
  openJournal,
  test,
} from "./fixtures.ts";

// On a phone the chips are one row that scrolls sideways, faded at an edge past which a chip lies.
// Offline, while the chips cannot be used, the row does not scroll, so nothing on the screen
// scrolls with nothing in it the keyboard can reach; its fade still shows at the edge a chip lies
// past (section 8.4, section 8.11).

/** A Project whose name, on its chip, takes the row of chips past a phone's width. */
const ROOFING = "Battens, flashing and gutters for the outbuilding";

/** A sideways swipe of the wheel over the row, toward its end. */
async function swipeAlong(chips: Locator) {
  const row = await boxOf(chips);
  const page = chips.page();
  await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
  await page.mouse.wheel(400, 0);
}

/** How far the row is scrolled along, read once the frames after a swipe are drawn. */
function scrolledAlong(chips: Locator): Promise<number> {
  return chips.evaluate(
    (shown) =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(shown.scrollLeft))),
      ),
  );
}

test("on a phone, offline, the chips' row does not scroll, and still fades where a chip lies past its edge", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only a phone's chips scroll sideways.");
  const context = await contextOfOwn(page, testInfo, "Offline chips");
  await callContextTool(page, context.id, "record_entry", { words: "Felt for the shed roof" });
  await callContextTool(page, context.id, "create_project", { name: ROOFING });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const chips = journal.getByRole("group", { name: "Narrow the search" });
  await field.fill("felt");
  await expect(
    journal.getByRole("region", { name: "Found" }).getByTestId("search-hit"),
  ).toHaveCount(1);

  // Its Project chip set to a long name, the row runs past the screen, faded at its end.
  await chips.getByRole("button", { name: "Project", exact: true }).click();
  await journal
    .getByRole("dialog", { name: "Project" })
    .getByRole("option", { name: new RegExp(`^${ROOFING}`) })
    .click();
  await expect(chips.getByRole("button", { name: `Project: ${ROOFING}, remove` })).toBeVisible();
  const author = chips.getByRole("button", { name: "Author", exact: true });
  await expect(author).not.toBeInViewport({ ratio: 1 });
  await expect(chips).toHaveAttribute("data-cut", "end");

  // Online, a swipe along the row scrolls it toward the chips past its edge, faded at its start.
  await swipeAlong(chips);
  await expect.poll(() => chips.evaluate((shown) => shown.scrollLeft)).toBeGreaterThan(0);
  await expect(chips).toHaveAttribute("data-cut", /start/);

  // Offline the chips cannot be used, and the row is shown from its start, faded only at its end,
  // where the chips past it lie, and stays there under a swipe.
  await page.context().setOffline(true);
  await expect(journal.getByText("Search needs the network.").first()).toBeVisible();
  const first = chips.getByRole("button", { name: "Any time" });
  await expect(first).toBeDisabled();
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(chips).toHaveAttribute("data-cut", "end");
  await swipeAlong(chips);
  expect(await scrolledAlong(chips)).toBe(0);
  await expect(author).not.toBeInViewport({ ratio: 1 });
  await expect(chips).toHaveAttribute("data-cut", "end");
  await expect(chips).not.toHaveCSS("mask-image", "none");

  // Left offline, so the accessibility check sees the row that does not scroll, in light and dark.
});
