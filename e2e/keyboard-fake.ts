import type { Page } from "@playwright/test";

// A phone's on-screen keyboard as iOS draws it: over the page, which keeps its size, so the layout
// does not follow it and only the visual viewport is the shorter, and says so as it resizes. A
// headless browser has no such keyboard, so this script, loaded before the page, stands in for the
// visual viewport's height, and a journey raises the keyboard through it (CODING_STANDARDS.md,
// Browser journeys). The screen's code reads the visual viewport as deployed.

/** The keyboard as a journey raises it, in the page. */
export type FakeKeyboard = {
  /** The keyboard comes up, its top this far down the screen, in the layout viewport's pixels. */
  raiseToPixels(top: number): void;
};

declare global {
  interface Window {
    __keyboardFake: FakeKeyboard;
  }
}

/** Put the stand-in in the visual viewport's place, before the page loads. Runs in the page. */
export function installFakeKeyboard(): void {
  const view = window.visualViewport;
  const height = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height")?.get;
  if (!view || !height) throw new Error("No visual viewport to stand the keyboard in.");
  let keyboardTop: number | null = null;
  Object.defineProperty(view, "height", {
    configurable: true,
    get: () => keyboardTop ?? height.call(view),
  });
  window.__keyboardFake = {
    raiseToPixels(top) {
      keyboardTop = top;
      view.dispatchEvent(new Event("resize"));
    },
  };
}

/**
 * Stand in for a phone's on-screen keyboard from the page's first load: before the journey goes to
 * the page. Gives how to raise it.
 */
export async function fakeKeyboard(page: Page) {
  await page.addInitScript(installFakeKeyboard);
  return {
    /**
     * The keyboard comes up, its top this share of the screen's height down from the screen's top:
     * where its top then is, in the layout viewport's pixels.
     */
    raiseToShare: (share: number) =>
      page.evaluate((at) => {
        const top = Math.round(document.documentElement.clientHeight * at);
        window.__keyboardFake.raiseToPixels(top);
        return top;
      }, share),
  };
}
