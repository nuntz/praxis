import type { Locator } from "@playwright/test";
import {
  contextOfOwn,
  enterSearch,
  expect,
  holdAnswers,
  openJournal,
  pickTime,
  test,
} from "./fixtures.ts";

// While a newer search is out, Nothing found, its lines and its offers stay where they were, dimmed
// and busy as hits are, until the newer answer lands, and after 300ms with no answer the status says
// "Searching…" (SPEC 8.4: "while a newer search is out, what is shown for the one before is dimmed
// and busy"). The list does not jump, and an offer never leaves from under the finger.

// The journey's route holds the server's answers, which a service worker claiming the page
// mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

test("Nothing found and its offer stay where they were, dimmed and busy, while a newer search is out, and the status says Searching…", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  await contextOfOwn(page, testInfo, "Nothing stays");
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  const status = found.getByRole("status");
  const muted = await field.evaluate((input) => getComputedStyle(input, "::placeholder").color);

  // Nothing found for the words, the time chip set: its line saying what the chip keeps out, and
  // its offer to lift it.
  await field.fill(`nowhere${tag}`);
  await pickTime(page, "Today");
  const title = found.getByText(`Nothing found for “nowhere${tag}”`);
  const kept = found.getByText("Nothing before today is searched.");
  const offer = found.getByRole("button", { name: "Search any time" });
  await expect(title).toBeVisible();
  await expect(kept).toBeVisible();
  await expect(offer).toBeVisible();
  const lines = { title, kept, offer };
  const at = async (line: Locator) => {
    const box = await line.boundingBox();
    if (!box) throw new Error(`${line} is shown`);
    return { x: Math.round(box.x), y: Math.round(box.y) };
  };
  const placed = async () => ({
    title: await at(title),
    kept: await at(kept),
    offer: await at(offer),
  });
  const before = await placed();
  // What a screen reader hears of a line: whether it, or what holds it, says it is busy.
  const busy = (line: Locator) => line.locator("xpath=ancestor-or-self::*[@aria-busy='true']");
  for (const line of Object.values(lines)) await expect(busy(line)).toHaveCount(0);
  await expect(title).not.toHaveCSS("color", muted);
  await expect(offer).not.toHaveCSS("color", muted);

  // Newer words out past 300ms: the status says Searching…, and what was shown stays, dimmed.
  const held = await holdAnswers(page, "search");
  const newer = `nowhere${tag} still`;
  await field.fill(newer);
  await held.sent({ words: newer });
  await expect(status).toHaveText("Searching…");
  for (const line of Object.values(lines)) {
    await expect(line).toBeVisible();
    await expect(busy(line)).not.toHaveCount(0);
    await expect(line).toHaveCSS("color", muted);
  }
  expect(await placed(), "Nothing found's lines and its offer, where they were").toEqual(before);
  // Searching… is drawn above Nothing found's line, as it is above hits, over none of it.
  const searching = await status.getByText("Searching…").boundingBox();
  if (!searching) throw new Error("Searching… is shown");
  expect(searching.y + searching.height, "Searching…'s foot").toBeLessThanOrEqual(before.title.y);

  // Released, the newer answer replaces it.
  await held.release();
  await expect(status).toContainText(`Nothing found for “${newer}”`);
  await expect(title).toHaveCount(0);
  const answered = found.getByText(`Nothing found for “${newer}”`);
  await expect(busy(answered)).toHaveCount(0);
  await expect(answered).not.toHaveCSS("color", muted);
  await expect(busy(offer)).toHaveCount(0);
  await expect(offer).not.toHaveCSS("color", muted);

  // Left with newer words out past the wait, so the accessibility check sees Nothing found dimmed.
  await field.fill(`nowhere${tag} again`);
  await held.sent({ words: `nowhere${tag} again` });
  await expect(status).toHaveText("Searching…");
  await expect(answered).toHaveCSS("color", muted);
  await expect(busy(offer)).not.toHaveCount(0);
});
