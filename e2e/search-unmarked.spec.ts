import {
  callContextTool,
  contextOfOwn,
  enterSearch,
  expect,
  holdAnswers,
  openJournal,
  test,
} from "./fixtures.ts";

// While a newer search is out, what was found for the words before is dimmed, and what matched in
// it is unmarked: drawn as its words are, at their colour and weight, with no padding or background,
// so it is not read as matching the newer words (DESIGN.md, Search field).

// The journey's route holds the server's answers, which a service worker claiming the page
// mid-journey would go past (CODING_STANDARDS.md, Browser journeys).
test.use({ serviceWorkers: "block" });

test("while a newer search is out, what matched in the hits before is drawn as their words are, and marked again once answered", async ({
  page,
}, testInfo) => {
  const tag = `${testInfo.project.name}${crypto.randomUUID().replaceAll("-", "")}`;
  const context = await contextOfOwn(page, testInfo, "Unmarked");
  await callContextTool(page, context.id, "record_entry", { words: `Lantern wick ${tag}` });
  await page.goto("/");
  const { journal } = await openJournal(page, testInfo);
  const field = await enterSearch(page);
  const found = journal.getByRole("region", { name: "Found" });
  const excerpt = found.getByTestId("search-excerpt");
  const matched = excerpt.locator("mark");

  const held = await holdAnswers(page, "search");
  await field.fill(tag);
  await held.sent({ words: tag });
  await held.release();
  await expect(excerpt).toHaveText([`Lantern wick ${tag}`]);
  await expect(matched).toHaveText([tag]);
  // Answered, what matched is marked: bolder than its words, padded on its match background.
  const words = await excerpt.evaluate((node) => getComputedStyle(node).fontWeight);
  await expect(matched).toHaveCSS("font-weight", "600");
  await expect(matched).not.toHaveCSS("font-weight", words);
  await expect(matched).toHaveCSS("padding", "0px 2px");

  // Newer words out: what matched before is drawn at its words' weight and colour, with no padding.
  await field.fill(`wick ${tag}`);
  await held.sent({ words: `wick ${tag}` });
  await expect(found.locator("[aria-busy=true]")).toHaveCount(1);
  const dimmed = await excerpt.evaluate((node) => getComputedStyle(node).color);
  const drawn = () =>
    matched.evaluate((node) => {
      const { fontWeight, padding } = getComputedStyle(node);
      return { fontWeight, padding };
    });
  await expect.poll(drawn).toEqual({ fontWeight: words, padding: "0px" });
  await expect(matched).toHaveCSS("color", dimmed);
  await expect(matched).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  // The newer answer marks what matched in it as before.
  await held.release();
  await expect(matched).toHaveText(["wick", tag]);
  await expect(matched.first()).toHaveCSS("font-weight", "600");
  await expect(matched.first()).toHaveCSS("padding", "0px 2px");

  // Left with newer words out, so the accessibility check sees what matched unmarked.
  await field.fill(`lantern ${tag}`);
  await held.sent({ words: `lantern ${tag}` });
  await expect(found.locator("[aria-busy=true]")).toHaveCount(1);
  await expect(matched.first()).toHaveCSS("padding", "0px");
});
