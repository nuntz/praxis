import type { Page } from "@playwright/test";
import {
  CONTEXTS_SECTIONS,
  callContextTool,
  contextOfOwn,
  expect,
  keepCopyHere,
  onPhone,
  openSettings,
  showSection,
  test,
} from "./fixtures.ts";

// The Context's settings that could not be read for another reason than the network (section 8.6):
// the section that needs them says what went wrong, in place of what it could not read, and the
// line at the top of the screen says it only where no section does.

// Routes stand in for the server's answers here, and a request from a page the service worker controls
// goes past them once it has claimed the page, as it may by then under load.
test.use({ serviceWorkers: "block" });

/** The read of the Context's settings, which each journey answers with a server error. */
const READ = /\/tools\/get_settings$/;
const WENT_WRONG = "Praxis could not answer just now.";

/** What the screen's top says when a read never reached Praxis. */
const UNREACHED = "Praxis could not be reached";

/** What the sections that need the settings say with no network. */
const NEEDS_NETWORK = "This Context's settings and its Trash need the network.";

const sections = (page: Page) => page.getByRole("navigation", { name: "Settings sections" });
/** What went wrong, said anywhere on the screen. */
const said = (page: Page) => page.getByRole("alert").filter({ hasText: WENT_WRONG });

/** Open the main screen with the settings answered by a server error, said at its top. */
async function openUnread(page: Page) {
  await page.route(READ, (route) => route.fulfill({ status: 500, body: "" }));
  await page.goto("/");
  await expect(said(page)).toHaveCount(1);
}

test("each of the Context's sections says under its heading, once, that its settings could not be read", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Unread");
  await openUnread(page);
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();

  for (const name of CONTEXTS_SECTIONS) {
    const section = await showSection(page, name);
    await expect(section.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
    await expect(section.getByRole("alert")).toHaveText(WENT_WRONG);
    // Not at the top of the screen too.
    await expect(said(page)).toHaveCount(1);
  }
});

test("where no section says that the settings could not be read, the top of the screen does: beside the Deployment's sections, shown as they were, and over a phone's list", async ({
  page,
}, testInfo) => {
  const { name } = await contextOfOwn(page, testInfo, "Unread beside");
  await openUnread(page);

  const contexts = await openSettings(page, "Contexts");
  await expect(contexts.getByRole("list", { name: "Contexts", exact: true })).toContainText(name);
  await expect(contexts.getByRole("alert")).toHaveCount(0);
  await expect(said(page)).toHaveCount(1);

  if (onPhone(testInfo)) {
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(sections(page)).toBeVisible();
    await expect(said(page)).toHaveCount(1);
    await expect(said(page)).toBeVisible();
  }
});

test("a section that said the settings could not be read is shown once a change has them read, and nothing says it any more", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Unread then read");
  await openUnread(page);
  const review = await openSettings(page, "Brief and Review");
  await expect(review.getByRole("alert")).toHaveText(WENT_WRONG);

  // Read again as the live channel brings a change made elsewhere.
  await page.unroute(READ);
  await callContextTool(page, id, "set_brief_time", { time: "06:15" });

  await expect(review.getByRole("switch", { name: "Daily Brief" })).toBeChecked();
  await expect(said(page)).toHaveCount(0);
  await expect(
    review.getByRole("heading", { level: 2, name: "Brief and Review", exact: true }),
  ).toBeFocused();
});

test("with Praxis out of reach while the Device says it is online, and no Offline Copy, each section that needs the settings says it needs the network, and the top of the screen that Praxis could not be reached", async ({
  page,
}, testInfo) => {
  await contextOfOwn(page, testInfo, "Out of reach");
  await page.route(/\/api\/contexts\/[^/]+\/tools\//, (route) => route.abort());
  await page.goto("/");
  const atTop = page.getByRole("alert").filter({ hasText: UNREACHED });
  await expect(atTop.first()).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: "Settings", exact: true }).click();
  for (const name of CONTEXTS_SECTIONS) {
    const section = await showSection(page, name);
    await expect(section.getByText(NEEDS_NETWORK, { exact: true }), name).toBeVisible();
    await expect(atTop.first()).toBeVisible();
  }
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
});

test("once the network is lost, a section that said the settings could not be read says it needs the network, and the Standing Entries are the Offline Copy's", async ({
  page,
}, testInfo) => {
  const { id } = await contextOfOwn(page, testInfo, "Unread then offline");
  const { record } = await callContextTool(page, id, "record_entry", { words: "Ask first" });
  await callContextTool(page, id, "mark_standing", { id: record.id });
  await page.goto("/");
  await keepCopyHere(page, [id]);
  await openUnread(page);
  const general = await openSettings(page, "General");
  await expect(general.getByRole("alert")).toHaveText(WENT_WRONG);
  const standing = await showSection(page, "Standing Entries");
  await expect(standing.getByRole("alert")).toHaveText(WENT_WRONG);

  await page.context().setOffline(true);

  await expect(standing.getByText(NEEDS_NETWORK, { exact: true })).toBeVisible();
  await expect(standing.getByRole("list", { name: "Standing Entries" })).toContainText("Ask first");
  await expect(standing.getByRole("alert")).toHaveCount(0);
  await showSection(page, "General");
  await expect(general.getByText(NEEDS_NETWORK, { exact: true })).toBeVisible();
  await expect(general.getByRole("alert")).toHaveCount(0);
});
