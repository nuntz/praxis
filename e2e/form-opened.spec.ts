import type { Locator, Page } from "@playwright/test";
import type { ContextListing } from "@praxis/domain";
import {
  behindMore,
  boxesOf,
  boxOf,
  expect,
  lastShown,
  noContexts,
  onPhone,
  openSettings,
  outlineCut,
  scrollsAsAPage,
  sharedContext,
  test,
} from "./fixtures.ts";

// The forms opened on demand in Settings, New Context, New Connection and a record's Rename (section
// 8.6): brought into view as they open, and still as a time zone is picked in one.

// What is listed is the journey's own, by routes the service worker must not answer past: other
// journeys make theirs meanwhile, and the place of a form under its list is told here.
test.use({ serviceWorkers: "block" });

/** Open the screen on the shared Context, with these many Contexts and Connections made up. */
async function listing(page: Page, madeUp: number) {
  const shared = await sharedContext(page);
  await lastShown(page, shared.id);
  const each = <T>(make: (at: number) => T) => Array.from({ length: madeUp }, (_, at) => make(at));
  await page.route(/\/tools\/list_contexts$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.value.items = [
      ...(json.value.items as ContextListing[]).filter(({ id }) => id === shared.id),
      ...each((at) => ({ ...shared, id: `made-up-${at}`, name: `Made up ${at}` })),
    ];
    await route.fulfill({ response, json });
  });
  await page.route(/\/tools\/list_connections$/, (route) =>
    route.fulfill({
      json: {
        ok: true,
        value: {
          items: each((at) => ({
            id: `made-up-${at}`,
            name: `Made up ${at}`,
            context_id: shared.id,
            reading_only: false,
            address: `/mcp/made-up-${at}`,
          })),
        },
      },
    }),
  );
  await page.goto("/");
}

for (const { section, opens, named, makes, row } of [
  {
    section: "Contexts",
    opens: "New Context…",
    named: "New Context",
    makes: "Make the Context",
    row: "context-row",
  },
  {
    section: "Connections",
    opens: "New Connection…",
    named: "New Connection",
    makes: "Make the Connection",
    row: "connection-row",
  },
]) {
  test(`${named} opened under a list that fills the screen is whole in view, the focus in its Name, and shows its top where the screen is too short for it`, async ({
    page,
  }, testInfo) => {
    const size = onPhone(testInfo) ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    await page.setViewportSize(size);
    await listing(page, 14);
    const shown = await openSettings(page, section);
    await expect(shown.getByTestId(row).last()).toContainText("Made up 13");
    const form = shown.getByRole("form", { name: named });
    const name = form.getByRole("textbox", { name: "Name", exact: true });
    const opening = shown.getByRole("button", { name: opens, exact: true });

    const openedWhole = async () => {
      await opening.press("Enter");
      await expect(name).toBeFocused();
      await expect(form).toBeInViewport({ ratio: 1 });
      await expect(form.getByRole("button", { name: makes })).toBeInViewport({ ratio: 1 });
      expect(await outlineCut(name)).toBe(0);
      await page.keyboard.press("Escape");
      await expect(opening).toBeFocused();
    };
    await openedWhole();

    // On a screen that ends just under where its Name opens, which needs no scroll to be in view.
    await page.setViewportSize({ width: size.width, height: 4000 });
    const { y } = await boxOf(opening);
    await page.setViewportSize({ width: size.width, height: Math.ceil(y) + 116 });
    await openedWhole();

    await page.setViewportSize({ width: size.width, height: 240 });
    // So short, a phone's screen scrolls as a page, once it has been measured.
    await expect.poll(() => scrollsAsAPage(page)).toBe(onPhone(testInfo));
    await opening.press("Enter");
    await expect(name).toBeFocused();
    await expect(form).not.toBeInViewport({ ratio: 1 });
    await expect(form.getByRole("heading", { name: named })).toBeInViewport({ ratio: 1 });
    await expect(name).toBeInViewport({ ratio: 1 });
    expect(await outlineCut(name)).toBe(0);
  });
}

test("on a phone, Rename chosen on a Connection whose name is above the screen brings its field and its buttons into view, the name selected", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "A Connection's More is under its name on a phone's width.");
  await page.setViewportSize({ width: 390, height: 844 });
  await listing(page, 14);
  const connections = await openSettings(page, "Connections");
  const name = "Made up 6";
  const more = page.getByRole("button", { name: `More for ${name}`, exact: true });
  const row = connections.getByTestId("connection-row").filter({ has: more });
  const form = row.getByRole("form", { name: `Rename ${name}`, exact: true });
  const field = form.getByRole("textbox", { name: `Name of ${name}`, exact: true });

  for (const by of ["press", "keyboard"] as const) {
    await more.evaluate((button) => button.scrollIntoView({ block: "start" }));
    await expect(row.getByText(name, { exact: true })).not.toBeInViewport();
    await behindMore(row, name, "Rename", by);
    await expect(field).toBeFocused();
    await expect(form).toBeInViewport({ ratio: 1 });
    expect(await outlineCut(field)).toBe(0);
    expect(
      await field.evaluate((input: HTMLInputElement) =>
        input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
      ),
    ).toBe(name);
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
  }
});

/** The fields of the form that makes a Context, where it asks for one. */
function fieldsOf(form: Locator) {
  return {
    name: form.getByRole("textbox", { name: "Name", exact: true }),
    zone: form.getByRole("combobox", { name: "Time zone", exact: true }),
    accent: form.getByRole("combobox", { name: "Accent", exact: true }),
    zones: form.getByRole("listbox", { name: "Time zones", exact: true }),
  };
}

/**
 * Have the time zone's field list one zone, every zone, then say that none is named so, and put each
 * away again, `still` asked of the form each time.
 */
async function pickingIn(form: Locator, still: () => Promise<void>) {
  const { zone, zones } = fieldsOf(form);
  const none = form.getByText("No time zone is named so.", { exact: true });
  for (const [opens, shown] of [
    [() => zone.fill("york"), zones],
    [() => zone.press("ArrowDown"), zones],
    [() => zone.fill("nowhere"), none],
  ] as const) {
    await opens();
    await expect(shown).toBeVisible();
    await still();
    await zone.press("Escape");
    await expect(shown).toHaveCount(0);
    await still();
  }
  // Left with its list open, for the accessibility check.
  await zone.fill("york");
  await expect(zones).toBeVisible();
}

test("New Context's Name and Accent stay where they are as a time zone is picked beside them, and as its list is put away", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "The three stand side by side on a desktop.");
  await listing(page, 0);
  const contexts = await openSettings(page, "Contexts");
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  const form = contexts.getByRole("form", { name: "New Context" });
  const { name, zone, accent } = fieldsOf(form);
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const before = await boxesOf(page, name, zone, accent);
    expect(before[1].y).toBe(before[0].y);
    expect(before[2].y).toBe(before[0].y);
    await pickingIn(form, async () => {
      expect(await boxesOf(page, name, zone, accent), `at ${width}px`).toEqual(before);
    });
  }
});

test("on a phone, no field of New Context lies over another as a time zone is picked, and nothing scrolls sideways", async ({
  page,
}, testInfo) => {
  test.skip(!onPhone(testInfo), "The widths are a phone's.");
  await listing(page, 0);
  const contexts = await openSettings(page, "Contexts");
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  const form = contexts.getByRole("form", { name: "New Context" });
  const { name, zone, accent } = fieldsOf(form);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await pickingIn(form, async () => {
      // The zone's field with what opened under it.
      const picker = zone.locator("..");
      const boxes = await boxesOf(page, name, picker, accent, form.getByRole("button").first());
      for (const [at, one] of boxes.entries()) {
        for (const other of boxes.slice(at + 1)) {
          const apart =
            one.x + one.width <= other.x ||
            other.x + other.width <= one.x ||
            one.y + one.height <= other.y ||
            other.y + other.height <= one.y;
          expect(apart, `at ${width}px, ${JSON.stringify([one, other])}`).toBe(true);
        }
      }
      expect(await scrolledSideways(form), `at ${width}px`).toBe(0);
    });
  }
});

/** How far the form, and whatever it is in, can be scrolled sideways. */
function scrolledSideways(form: Locator): Promise<number> {
  return form.evaluate((element) => {
    let most = 0;
    for (let at: Element | null = element; at; at = at.parentElement) {
      most = Math.max(most, at.scrollWidth - at.clientWidth);
    }
    return most;
  });
}

test("the first Context's Accent stays where it is as a time zone is picked beside it, every field on the line it was on", async ({
  page,
}) => {
  await noContexts(page);
  await page.goto("/");
  const form = page.getByRole("form", { name: "Make your first Context" });
  const { name, zone, accent } = fieldsOf(form);
  const make = form.getByRole("button", { name: "Make the Context" });
  const before = await boxesOf(page, name, zone, accent, make);
  expect(before[1].y).toBeGreaterThan(before[0].y + before[0].height);
  expect(before[2].y).toBe(before[1].y);
  expect(before[2].x).toBeGreaterThan(before[1].x + before[1].width);
  expect(before[3].y).toBeGreaterThan(before[1].y + before[1].height);
  await pickingIn(form, async () => {
    expect(await boxesOf(page, name, zone, accent)).toEqual(before.slice(0, 3));
  });
});
