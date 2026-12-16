import type { Locator, Page, Route, TestInfo } from "@playwright/test";
import { expect, holdCall, lastShown, makeContext, settled, showTab, test } from "./fixtures.ts";

// A control that can be pressed again is at full strength at once (DESIGN.md, Motion: the one
// motion beside a page going deeper is a press fading back as it lifts). Its 50% as it could not
// be pressed takes no fade back, whatever made it so: Send once its Message is accepted, the Call
// button as the network comes back, Try again once its own call ends. Each journey has a Context
// of its own, so the Messages it reads are its own. A press fading back is in
// e2e/rows-and-pages.spec.ts.

/** A Context of the journey's own, its Conversation in view: on a phone, by its tab. */
async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `${named} ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "teal" });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  return { tag, name, conversation, composer, messages };
}

/** Full strength: as drawn, neither faded nor filtered. */
const FULL = "opacity 1, filter none";

/**
 * How strong `control`, which cannot be pressed now, is drawn in the first frame in which it can
 * be pressed again: its opacity and its filter as that frame draws them. Returns once the page
 * watches, so what makes it pressable again is done after; a control taken away meanwhile fails it.
 */
async function strengthOnceAgain(control: Locator): Promise<() => Promise<string>> {
  const watch = await control.evaluateHandle((element) => {
    if (!element.matches(":disabled, [aria-disabled='true']")) {
      throw new Error("The control can already be pressed.");
    }
    const drawn = new Promise<string>((resolve, reject) => {
      const look = () => {
        if (!element.isConnected) {
          reject(new Error("The control was taken away before it could be pressed again."));
        } else if (element.matches(":disabled, [aria-disabled='true']")) {
          requestAnimationFrame(look);
        } else {
          const style = getComputedStyle(element);
          resolve(`opacity ${style.opacity}, filter ${style.filter}`);
        }
      };
      requestAnimationFrame(look);
    });
    // In an object, so the handle is to the watch and not to what it ends with.
    return { drawn };
  });
  return () => watch.evaluate((watching) => watching.drawn);
}

test("Send, disabled while its Message is on its way with words typed meanwhile, is at full strength in the first frame after the Message is accepted", async ({
  page,
}, testInfo) => {
  const { tag, conversation, composer, messages } = await conversationOfOwn(
    page,
    testInfo,
    "Sent again",
  );
  const send = conversation.getByRole("button", { name: "Send", exact: true });
  const out = await holdCall(page, /\/tools\/send_message$/);
  const sent = `Say: The ferry leaves at nine ${tag}`;
  await composer.fill(sent);
  await send.click();
  await out.asked();
  await composer.press("End");
  await composer.pressSequentially("\nAsk about the bikes");
  await expect(send, "Send, while its Message is on its way").toBeDisabled();
  // The click's own press fading back, which goes on while it is disabled, is over first.
  await settled(send);

  const strength = await strengthOnceAgain(send);
  out.send();
  expect(await strength(), "Send, as the Message is accepted").toBe(FULL);
  await expect(messages.first()).toContainText(sent);
  await expect(composer).toHaveValue("Ask about the bikes");
});

test("the Call button, shown but not pressable with the network cut, is at full strength in the first frame the network is back", async ({
  page,
}, testInfo) => {
  const { name, conversation } = await conversationOfOwn(page, testInfo, "Back online");
  const call = conversation.getByRole("button", {
    name: `Start a Call with the Agent in ${name}`,
    exact: true,
  });
  await expect(call).toBeEnabled();
  await page.context().setOffline(true);
  await expect(call, "the Call button, with the network cut").toBeDisabled();

  const strength = await strengthOnceAgain(call);
  await page.context().setOffline(false);
  expect(await strength(), "the Call button, as the network comes back").toBe(FULL);
  await expect(call).toBeEnabled();
});

test("Try again, disabled while it is out, is at full strength in the first frame after a Try again that failed again ends", async ({
  page,
}, testInfo) => {
  const { tag, composer, conversation, messages } = await conversationOfOwn(
    page,
    testInfo,
    "Tried again",
  );
  const words = `Unreachable once: is the van booked ${tag}`;
  await composer.fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  const sent = messages.filter({ hasText: words });
  const tryAgain = sent.getByRole("button", { name: "Try again", exact: true });
  await expect(tryAgain).toBeEnabled();

  // The Run tried again never reaches the Worker, as on a network that drops it, and is held till
  // the journey lets it fail.
  let fail!: () => void;
  const failing = new Promise<void>((resolve) => {
    fail = resolve;
  });
  let asked!: () => void;
  const wasAsked = new Promise<void>((resolve) => {
    asked = resolve;
  });
  await page.route(
    /\/tools\/retry_run$/,
    async (route: Route) => {
      asked();
      await failing;
      await route.abort("internetdisconnected");
    },
    { times: 1 },
  );

  await tryAgain.click();
  await wasAsked;
  await expect(tryAgain, "Try again, while it is out").toBeDisabled();
  await settled(tryAgain);
  const strength = await strengthOnceAgain(tryAgain);
  fail();
  expect(await strength(), "Try again, as the one that failed again ends").toBe(FULL);
  await expect(sent.getByText(/The model could not be reached/)).toBeVisible();
  await expect(tryAgain).toBeEnabled();
});
