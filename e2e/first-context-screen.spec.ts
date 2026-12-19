import type { Locator, Page } from "@playwright/test";
import { atTextSize, boxOf, expect, onPhone, openSettings, spills, test } from "./fixtures.ts";

// The screen of a Deployment with no Context, drawn as the rest of Praxis is (section 8.6): its
// fields edged and sized as Settings' are, its file field's button a pill, its headings over their
// labels, and one solid button. It is really empty only once in a run (first-context.setup.ts), so
// here the Contexts are listed as none.

// A service worker that claims the page would take its requests past the routes.
test.use({ serviceWorkers: "block" });

/** A phone held sideways: wider than 720px, on the phone's touch screen. */
const SIDEWAYS = { width: 844, height: 390 };

/** The screen with no Context listed, its two forms and each of its fields, the file's too. */
async function emptyDeployment(page: Page) {
  await page.route(/\/tools\/list_contexts$/, (route) =>
    route.fulfill({ json: { ok: true, value: { items: [] } } }),
  );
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

test("with no Context, the two headings are second-level and larger than the labels under them", async ({
  page,
}) => {
  const { screen, making } = await emptyDeployment(page);
  const sizeOf = (text: Locator) =>
    text.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  const label = await sizeOf(making.getByText("Time zone", { exact: true }));
  for (const name of ["Make your first Context", "Or restore an Export"]) {
    const heading = screen.getByRole("heading", { name, level: 2, exact: true });
    await expect(heading).toBeVisible();
    expect(await sizeOf(heading), name).toBeGreaterThan(label);
  }
  const levels = await page
    .getByRole("heading")
    .evaluateAll((headings) => headings.map((heading) => Number(heading.tagName.slice(1))));
  expect(levels).toEqual([1, 2, 2]);
});

test("with no Context, Make the Context is the one solid button, and Restore it is shown quiet", async ({
  page,
}) => {
  const { screen } = await emptyDeployment(page);
  await expect(screen.getByRole("button", { name: "Restore it" })).toBeVisible();
  // The buttons with words on a fill, as only the primary is.
  const solid = await screen
    .locator("button:visible")
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => getComputedStyle(button).backgroundColor !== "rgba(0, 0, 0, 0)")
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
  await expect(heading).toHaveCSS("font-size", "13px");
});

test("with no Context, the screen scrolls nowhere sideways at 320px, nor at twice the text size", async ({
  page,
}) => {
  const { screen, file } = await emptyDeployment(page);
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
  expect(await spills(page, screen), "at 320px, at twice the text size").toEqual([]);
  await page.setViewportSize({ width, height });
  expect(await spills(page, screen), `at ${width}px, at twice the text size`).toEqual([]);
});
