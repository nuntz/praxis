import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The Agent's runtime comes as three packages released together, and docs/pi-durable.md says which
// release its account of them was checked against, a line a bump once left naming the release
// before. This holds the three to one exact version and the page to that version, so a bump fails
// here until the page is checked against the new release and says so.

const root = join(import.meta.dir, "..");
const PACKAGES = ["@earendil-works/chord", "@earendil-works/pi-ai", "@earendil-works/pi-durable"];

/** The version each of the runtime's packages is pinned at, by package. */
function pins(packageJson: string): Record<string, string | undefined> {
  const dependencies: Record<string, string> = JSON.parse(packageJson).dependencies ?? {};
  return Object.fromEntries(PACKAGES.map((name) => [name, dependencies[name]]));
}

/** The one exact version the three are pinned at, or why there is none. */
function pinned(packageJson: string): { version: string } | { problem: string } {
  const versions = Object.values(pins(packageJson));
  const [first] = versions;
  if (first === undefined || versions.some((version) => version !== first))
    return {
      problem: `the runtime's packages are pinned apart: ${JSON.stringify(pins(packageJson))}`,
    };
  if (!/^\d+\.\d+\.\d+$/.test(first))
    return { problem: `${first} is a range, not an exact version` };
  return { version: first };
}

/** The release the page says it was checked against. */
function checkedAgainst(page: string): string | undefined {
  return /^Checked against .*\*\*(\d+\.\d+\.\d+)\*\*/m.exec(page)?.[1];
}

describe("the Agent's runtime pin", () => {
  test("its three packages share one exact version, the one docs/pi-durable.md was checked against", () => {
    const pin = pinned(readFileSync(join(root, "apps/worker/package.json"), "utf8"));
    expect(pin).toHaveProperty("version");
    const page = readFileSync(join(root, "docs/pi-durable.md"), "utf8");
    expect(checkedAgainst(page)).toBe("version" in pin ? pin.version : undefined);
  });

  test("fails packages pinned apart or to a range, and a page that names another release", () => {
    const dependencies = (chord: string, ai: string, durable: string) =>
      JSON.stringify({
        dependencies: {
          "@earendil-works/chord": chord,
          "@earendil-works/pi-ai": ai,
          "@earendil-works/pi-durable": durable,
        },
      });
    expect(pinned(dependencies("1.8.0", "1.8.0", "1.8.0"))).toEqual({ version: "1.8.0" });
    expect(pinned(dependencies("1.8.0", "1.7.0", "1.8.0"))).toHaveProperty("problem");
    expect(pinned(dependencies("^1.8.0", "^1.8.0", "^1.8.0"))).toHaveProperty("problem");
    expect(pinned(JSON.stringify({ dependencies: {} }))).toHaveProperty("problem");
    expect(checkedAgainst("Checked against `pi-durable` **1.7.0**, which")).toBe("1.7.0");
    expect(checkedAgainst("Pinned at `pi-durable` **1.8.0**")).toBeUndefined();
  });
});
