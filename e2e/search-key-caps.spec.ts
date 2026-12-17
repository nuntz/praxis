import { contextOfOwn, enterSearch, expect, onPhone, test } from "./fixtures.ts";

// The field's `/` and Esc key caps show only where there is hover, as a composer's key cap does
// (section 8.11): a touch screen has no keyboard to press them, however wide it is.

/** A phone held sideways: wider than 720px, so in between, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

test("on a touch screen wider than a phone, the search field shows neither its `/` nor its Esc key cap, empty or asking", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "Only the phone's Device has a touch screen.");
  await contextOfOwn(page, testInfo, "Touch key caps");
  await page.setViewportSize(SIDEWAYS);
  await page.goto("/");
  // In between, the Journal is in view beside the Conversation, with no tabs to bring it.
  const journal = page.getByRole("region", { name: "Journal" });
  const field = await enterSearch(page);
  const heading = journal.getByRole("heading", { name: "Journal" });
  const keyCaps = field
    .locator("..")
    .getByText(/^(\/|Esc)$/)
    .filter({ visible: true });

  // Empty and at rest, where a mouse would see the `/`: no key cap.
  await heading.click();
  await expect(field).toBeVisible();
  await expect(field).not.toBeFocused();
  await expect(keyCaps).toHaveCount(0);

  // Asking, at rest and focused, where a mouse would see the Esc: no key cap.
  await field.fill("touch");
  await expect(journal.getByRole("button", { name: "Clear the words" })).toBeVisible();
  await expect(keyCaps).toHaveCount(0);
  await heading.click();
  await expect(field).toHaveValue("touch");
  await expect(keyCaps).toHaveCount(0);
});
