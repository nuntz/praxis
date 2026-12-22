import { describe, expect, test } from "bun:test";
import { deviceBoxes, deviceChecksLeft, pullRequestFrom } from "./device-checks.ts";

// Whether a pull request that changes the screen's styles has done its checks on a real device.
// CI reads the pull request from GitHub, by `bun run check:devices`.

const styles = ["apps/pwa/src/styles.css", "e2e/side-panel.spec.ts"];

const body = (...lines: string[]) =>
  [
    "## Summary",
    "",
    "The tabs.",
    "",
    ...lines,
    "",
    "## Merge Danger",
    "",
    "- [ ] Not a device check.",
  ].join("\n");

describe("the checks on a real device", () => {
  test("are asked for only when the screen's styles change", () => {
    expect(deviceChecksLeft({ files: ["apps/pwa/src/Journal.tsx"], body: "" })).toEqual([]);
    expect(deviceChecksLeft({ files: styles, body: body() })).toHaveLength(1);
  });

  test("are listed under the heading, so a heading with no box asks for them too", () => {
    expect(
      deviceChecksLeft({ files: styles, body: body("## On a real device", "", "None.") }),
    ).toHaveLength(1);
  });

  test("hold the pull request while a box is unticked, naming each", () => {
    const left = deviceChecksLeft({
      files: styles,
      body: body(
        "## On a real device",
        "",
        "- [x] The screen draws, upright.",
        "- [ ] Held sideways: the tabs and the Call button.",
        "- [ ] During a Call: the Call's bar.",
      ),
    });
    expect(left).toHaveLength(2);
    expect(left[0]).toContain("Held sideways: the tabs and the Call button.");
  });

  test("say, when they fail, the heading and the two forms a box may take", () => {
    const missing = deviceChecksLeft({ files: styles, body: body() });
    const unticked = deviceChecksLeft({
      files: styles,
      body: body("## On a real device", "- [ ] Upright."),
    });
    for (const said of [...missing, ...unticked]) {
      expect(said).toContain('"## On a real device"');
      expect(said).toContain('"- [x] <the check>"');
      expect(said).toContain('"- [ ] Put off: <the check>, and why"');
    }
  });

  test("let it go once each is ticked, or put off with why", () => {
    expect(
      deviceChecksLeft({
        files: styles,
        body: body(
          "### On a real device",
          "- [X] The screen draws, upright.",
          "* [ ] Put off: during a Call, checked in production.",
        ),
      }),
    ).toEqual([]);
  });

  test("count a box put off with no reason as unticked", () => {
    expect(
      deviceChecksLeft({ files: styles, body: body("## On a real device", "- [ ] Put off:") }),
    ).toHaveLength(1);
  });

  test("end at the next heading, so a box below it is no device check", () => {
    expect(deviceBoxes(body("## On a real device", "- [x] Upright."))).toEqual([
      { ticked: true, words: "Upright." },
    ]);
  });

  test("read the pull request as gh gives it", () => {
    const view = JSON.stringify({ files: [{ path: "apps/pwa/src/styles.css" }], body: "Words" });
    expect(pullRequestFrom(view)).toEqual({ files: ["apps/pwa/src/styles.css"], body: "Words" });
  });
});
