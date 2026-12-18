import { callDeploymentTool, expect, makeContext, sharedContext, test } from "./fixtures.ts";

// What a journey leaves on the Deployment every journey shares. Each once left the Contexts it
// made, so the last of a run opened a settings screen of over a thousand rows, and its
// accessibility check ran past the test's time on CI's runner.

test.describe(() => {
  // One after the other in one worker, so the second finds what the first left.
  test.describe.configure({ mode: "serial" });
  let left: string[] = [];

  test("a journey makes Contexts of its own, one of them retired", async ({ page }) => {
    const tag = crypto.randomUUID().slice(0, 8);
    const kept = await makeContext(page, { name: `Kept ${tag}`, time_zone: "UTC", accent: "teal" });
    const old = await makeContext(page, { name: `Old ${tag}`, time_zone: "UTC", accent: "slate" });
    await callDeploymentTool(page, "retire_context", { id: old.id });
    await page.goto("/");
    left = [kept.id, old.id];
  });

  test("the next journey finds none of them listed, and the shared Context still there", async ({
    page,
  }) => {
    expect(left).toHaveLength(2);
    const { items } = await callDeploymentTool(page, "list_contexts", {});
    const listed = items.map((context: { id: string }) => context.id);
    expect(listed.filter((id: string) => left.includes(id))).toEqual([]);
    expect((await sharedContext(page)).name).toBe("Personal");
    await page.goto("/");
  });
});
