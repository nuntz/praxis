import { browserFontSize, textInStep } from "./browser-font-size.ts";
import { test } from "./fixtures.ts";

// The screen with the browser's own font size at 20px, the first step up from the usual 16px in
// Chrome's settings, "Large" (DESIGN.md, the Browser's Size Rule).

test.use(browserFontSize(20));

textInStep(20);
