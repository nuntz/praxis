import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  atTextSize,
  boxOf,
  contextMenu,
  drawn,
  drawnAsPill,
  expect,
  holdCall,
  makeContext,
  noContexts,
  onPhone,
  openSettings,
  sentTo,
  spills,
  switcherOf,
  test,
} from "./fixtures.ts";

// The screen of a Deployment with no Context, drawn as the rest of Praxis is (section 8.6): its
// fields edged and sized as Settings' are, its file field's button a pill, its headings over their
// labels, and one solid button. It is really empty only once in a run (first-context.setup.ts), so
// here the Contexts are listed as none. Its two forms hold each other while one is out, and hand
// the focus on once it is in (section 8.4): what they send is answered by a route standing in for
// the server, so nothing is made.

// A service worker that claims the page would take its requests past the routes.
test.use({ serviceWorkers: "block" });

/** A phone held sideways: wider than 720px, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

/** The screen with no Context listed, its two forms and each of its fields, the file's too. */
async function emptyDeployment(page: Page) {
  await noContexts(page);
  await page.goto("/");
  const screen = page.getByRole("main");
  const making = screen.getByRole("form", { name: "Make your first Context" });
  const restoring = screen.getByRole("form", { name: "Restore an Export" });
  await expect(making).toBeVisible();
  const file = restoring.getByLabel("Export or Backup", { exact: true });
  const fields = {
    Name: making.getByRole("textbox", { name: "Name", exact: true }),
    "Time zone": making.getByRole("combobox", { name: "Time zone", exact: true }),
    Accent: making.getByRole("combobox", { name: "Accent", exact: true }),
    "Export or Backup": file,
  };
  return { screen, making, restoring, file, fields };
}

/** A zip chosen to be restored, which no server reads. */
const ZIP = {
  name: "praxis-export.zip",
  mimeType: "application/zip",
  buffer: Buffer.from("a zip"),
};

/** Hold the next call of a tool, until it is let go to be answered with `value`, or refused. */
function holding(page: Page, tool: string, value?: unknown) {
  const json =
    value === undefined
      ? { ok: false, error: { code: "refused", message: "Not now." } }
      : { ok: true, value };
  return holdCall(page, new RegExp(`/tools/${tool}$`), (route) => route.fulfill({ json }));
}

/**
 * The contrast of a field's edge on each of its sides, as drawn: of the pixels from 3px outside it
 * to 3px inside, the one that stands out most, told against what is on either side of it.
 */
async function edgesOf(page: Page, field: Locator) {
  await field.scrollIntoViewIfNeeded();
  const box = await boxOf(field);
  const clip = { x: Math.floor(box.x) - 4, y: Math.floor(box.y) - 4, width: 0, height: 0 };
  clip.width = Math.ceil(box.x + box.width) + 4 - clip.x;
  clip.height = Math.ceil(box.y + box.height) + 4 - clip.y;
  const shot = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(
    async ({ shot, clip, box }) => {
      const bytes = Uint8Array.from(atob(shot), (each) => each.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const drawing = canvas.getContext("2d");
      if (!drawing) throw new Error("A browser reads the pixels of what it drew");
      drawing.drawImage(image, 0, 0);
      const scale = image.width / clip.width;
      const luminanceAt = (x: number, y: number) => {
        const at = [Math.floor((x - clip.x) * scale), Math.floor((y - clip.y) * scale)] as const;
        const [r, g, b] = [...drawing.getImageData(...at, 1, 1).data].map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (one: number, other: number) =>
        (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
      const [midX, midY] = [box.x + box.width / 2, box.y + box.height / 2];
      const inward = {
        left: (by: number) => luminanceAt(box.x + by, midY),
        right: (by: number) => luminanceAt(box.x + box.width - by, midY),
        top: (by: number) => luminanceAt(midX, box.y + by),
        bottom: (by: number) => luminanceAt(midX, box.y + box.height - by),
      };
      return Object.entries(inward).map(([side, at]) => {
        const across = Array.from({ length: 6 * 4 + 1 }, (_, step) => at(step / 4 - 3));
        const [outside, inside] = [at(-3), at(3)];
        const most = Math.max(
          ...across.map((each) => Math.min(contrast(each, outside), contrast(each, inside))),
        );
        return { side, contrast: most };
      });
    },
    { shot, clip, box },
  );
}

test("with no Context, each field's edge, the file's too, is 3:1 or more against either side of it, in light and in dark", async ({
  page,
}) => {
  const { fields } = await emptyDeployment(page);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [named, field] of Object.entries(fields)) {
      for (const edge of await edgesOf(page, field)) {
        expect(edge.contrast, `${named}, ${edge.side}, in ${colorScheme}`).toBeGreaterThanOrEqual(
          3,
        );
      }
    }
  }
  await page.emulateMedia({ colorScheme: null });
});

test("with no Context, each field is 44px high on a touch screen at any width, and 40px with a mouse", async ({
  page,
}, testInfo) => {
  const { fields } = await emptyDeployment(page);
  const touch = onPhone(testInfo);
  const sizes = touch
    ? [{ width: 390, height: 844 }, SIDEWAYS]
    : [
        { width: 1280, height: 800 },
        { width: 1024, height: 800 },
      ];
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const [named, field] of Object.entries(fields)) {
      const { height } = await boxOf(field);
      expect(height, `${named}, at ${size.width}px`).toBeCloseTo(touch ? 44 : 40, 1);
    }
  }
});

test("the file field's button is a pill in the screen's own face, inside its field, and a file chosen with it is sent to be restored", async ({
  page,
}) => {
  const { restoring, file } = await emptyDeployment(page);
  const drawn = await file.evaluate((field) => {
    const button = getComputedStyle(field, "::file-selector-button");
    return {
      face: button.fontFamily,
      ownFace: getComputedStyle(document.body).fontFamily,
      height: Number.parseFloat(button.height),
      corner: Number.parseFloat(button.borderTopLeftRadius),
      field: field.clientHeight,
    };
  });
  expect(drawn.face).toBe(drawn.ownFace);
  expect(drawn.corner).toBeGreaterThanOrEqual(drawn.height / 2);
  expect(drawn.height).toBeLessThan(drawn.field);
  expect(drawn.height).toBeGreaterThanOrEqual(24);

  const sent: unknown[] = [];
  await page.route(/\/tools\/restore_export$/, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      json: { ok: false, error: { code: "refused", message: "This zip is not an Export." } },
    });
  });
  const choosing = page.waitForEvent("filechooser");
  await file.click({ position: { x: 24, y: drawn.field / 2 } });
  await (await choosing).setFiles({
    name: "praxis-export-2026-12-19-of-every-context-here.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("a zip"),
  });
  await restoring.getByRole("button", { name: "Restore it" }).click();
  await expect(restoring.getByRole("alert")).toBeVisible();
  expect(sent).toEqual([{ file: Buffer.from("a zip").toString("base64") }]);
});

/** How high a text's words are drawn on their first line. */
const wordsHigh = (text: Locator) =>
  text.evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(element);
    const [line] = words.getClientRects();
    if (!line) throw new Error("The words measured are shown");
    return line.height;
  });

test("with no Context, the two headings are second-level and larger than the labels under them", async ({
  page,
}) => {
  const { screen, making } = await emptyDeployment(page);
  const label = await wordsHigh(making.getByText("Time zone", { exact: true }));
  for (const name of ["Make your first Context", "Or restore an Export"]) {
    const heading = screen.getByRole("heading", { name, level: 2, exact: true });
    await expect(heading).toBeVisible();
    expect(await wordsHigh(heading), name).toBeGreaterThan(label);
  }
  const levels = await page
    .getByRole("heading")
    .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName.slice(1))));
  expect(levels).toEqual([1, 2, 2]);
});

test("with no Context, Make the Context is the one solid button, and Restore it is shown quiet", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: "light" });
  const { screen } = await emptyDeployment(page);
  const restore = screen.getByRole("button", { name: "Restore it" });
  await expect(restore).toBeVisible();
  await drawnAsPill(restore, testInfo, "Restore it");
  // The buttons on a fill that is not surface, as only the primary is.
  const solid = await screen
    .locator("button:visible")
    .evaluateAll((buttons) =>
      buttons
        .filter(
          (button) =>
            !/^(rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\))$/.test(
              getComputedStyle(button).backgroundColor,
            ),
        )
        .map((button) => button.textContent),
    );
  expect(solid).toEqual(["Make the Context"]);
});

test("in Settings, New Context keeps its heading: third-level, no larger than its fields' labels", async ({
  page,
}) => {
  await page.goto("/");
  const contexts = await openSettings(page, "Contexts");
  await contexts.getByRole("button", { name: "New Context…", exact: true }).click();
  const heading = contexts.getByRole("heading", { name: "New Context", level: 3, exact: true });
  const form = contexts.getByRole("form", { name: "New Context" });
  const label = await wordsHigh(form.getByText("Time zone", { exact: true }));
  expect(await wordsHigh(heading)).toBeLessThanOrEqual(label);
});

test("with no Context, the screen scrolls nowhere sideways at 320px, nor at twice the text size", async ({
  page,
}) => {
  const { screen, file, fields } = await emptyDeployment(page);
  const { width, height } = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  await file.setInputFiles({
    name: "praxis-export-2026-12-19-of-every-context-here.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("never sent"),
  });
  await page.setViewportSize({ width: 320, height });
  expect(await spills(page, screen), "at 320px").toEqual([]);

  await atTextSize(screen, 32);
  // The file field's button, which no script reaches as an element.
  await page.evaluate(() => {
    const twice = new CSSStyleSheet();
    twice.replaceSync("::file-selector-button { font-size: 32px !important; }");
    document.adoptedStyleSheets.push(twice);
  });
  // The zone's name and the file's may then be longer than their fields: one scrolls it, and the
  // browser cuts the other short.
  const longer = { scrolling: [fields["Time zone"], file] };
  expect(await spills(page, screen, longer), "at 320px, at twice the text size").toEqual([]);
  await page.setViewportSize({ width, height });
  expect(await spills(page, screen, longer), `at ${width}px, at twice the text size`).toEqual([]);
});

test("with a restore out, Make the Context and Enter in its name send nothing, and once it is refused the Context can be made", async ({
  page,
}) => {
  const { making, restoring, file, fields } = await emptyDeployment(page);
  const sent = sentTo(page, "create_context", "restore_export");
  const make = making.getByRole("button", { name: "Make the Context" });
  await fields.Name.fill("Never made");
  await file.setInputFiles(ZIP);
  const restore = await holding(page, "restore_export");
  await restoring.getByRole("button", { name: "Restore it" }).press("Enter");
  await restore.asked();

  await expect(make).toBeDisabled();
  await make.press("Enter");
  await fields.Name.press("Enter");
  restore.letGo();
  await expect(restoring.getByRole("alert")).toHaveText("Not now.");
  await expect(make).toBeEnabled();
  expect(sent).toEqual([{ file: ZIP.buffer.toString("base64") }]);

  const creation = await holding(page, "create_context");
  await fields.Name.press("Enter");
  await creation.asked();
  creation.letGo();
  await expect(making.getByRole("alert")).toHaveText("Not now.");
  expect(sent).toHaveLength(2);
});

test("with the first Context being made, Restore it sends nothing, and once that is refused an Export can be restored", async ({
  page,
}) => {
  const { making, restoring, file, fields } = await emptyDeployment(page);
  const sent = sentTo(page, "create_context", "restore_export");
  const restore = restoring.getByRole("button", { name: "Restore it" });
  await fields.Name.fill("Never made");
  await file.setInputFiles(ZIP);
  const creation = await holding(page, "create_context");
  await fields.Name.press("Enter");
  await creation.asked();

  await expect(restore).toBeDisabled();
  await restore.press("Enter");
  creation.letGo();
  await expect(making.getByRole("alert")).toHaveText("Not now.");
  await expect(restore).toBeEnabled();
  expect(sent).toMatchObject([{ name: "Never made" }]);

  const restored = await holding(page, "restore_export");
  await restore.press("Enter");
  await restored.asked();
  restored.letGo();
  await expect(restoring.getByRole("alert")).toHaveText("Not now.");
  expect(sent).toHaveLength(2);
});

/**
 * A Context of the journey's own, for a staged answer to bring: the screen opens on it as on any.
 * This browser has not shown it before, as `contextOfOwn()` has it.
 */
function contextToCome(page: Page, testInfo: TestInfo, named: string) {
  const tag = crypto.randomUUID().slice(0, 8);
  const name = `${named} ${testInfo.project.name} ${tag}`;
  return makeContext(page, { name, time_zone: "UTC", accent: "teal" });
}

/** The focus is on the Context switcher, which names this Context, its list shut. */
async function onTheSwitcher(page: Page, name: string) {
  const switcher = switcherOf(page);
  await expect(switcher).toHaveAccessibleName(`Context: ${name}`);
  await expect(switcher).toBeFocused();
  await expect(switcher).toHaveAttribute("aria-expanded", "false");
  await expect(contextMenu(page)).toHaveCount(0);
}

test("the first Context made from the keyboard, in its name or on its button, leaves the focus on the Context switcher, named for it, its list shut", async ({
  page,
}, testInfo) => {
  const record = await contextToCome(page, testInfo, "First made");
  for (const pressed of ["Name", "Make the Context"]) {
    const { making, fields } = await emptyDeployment(page);
    await fields.Name.fill(record.name);
    const creation = await holding(page, "create_context", { record });
    const from = pressed === "Name" ? fields.Name : making.getByRole("button", { name: pressed });
    await from.press("Enter");
    await creation.asked();
    creation.letGo();
    await onTheSwitcher(page, record.name);
  }
});

test("an Export restored from the keyboard leaves the focus on the Context switcher, named for the first Context not retired, its list shut", async ({
  page,
}, testInfo) => {
  const shown = await contextToCome(page, testInfo, "First restored");
  const { restoring, file } = await emptyDeployment(page);
  await file.setInputFiles(ZIP);
  const contexts = [
    { id: crypto.randomUUID(), name: "Retired before", accent: "rust", retired: true },
    shown,
    { id: crypto.randomUUID(), name: "Restored after", accent: "plum", retired: false },
  ];
  const restore = await holding(page, "restore_export", { record: { contexts } });
  await restoring.getByRole("button", { name: "Restore it" }).press("Enter");
  await restore.asked();
  restore.letGo();
  await onTheSwitcher(page, shown.name);
});

test("the first Context made by a press that gave its form no focus, as a tap in Safari, leaves the focus where it was", async ({
  page,
}, testInfo) => {
  const record = await contextToCome(page, testInfo, "First tapped");
  const { making, fields } = await emptyDeployment(page);
  await fields.Name.fill(record.name);
  await fields.Name.blur();
  const creation = await holding(page, "create_context", { record });
  // A click dispatched to it alone gives it no focus, as a tap in Safari gives none.
  await making.getByRole("button", { name: "Make the Context" }).dispatchEvent("click");
  await creation.asked();
  creation.letGo();
  await expect(switcherOf(page)).toHaveAccessibleName(`Context: ${record.name}`);
  await drawn(page);
  await expect(page.locator("body")).toBeFocused();
});
