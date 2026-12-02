import type { Page, TestInfo } from "@playwright/test";
import { expect, holdCall, lastShown, makeContext, onPhone, showTab, test } from "./fixtures.ts";

// The words typed in the Conversation's composer are never lost (section 8.2): not those typed
// while a Message is sending, nor its draft while the composer gives way to a Notice, and Return
// that confirms an input method's choice never sends. Each journey has a Context of its own, so
// the Messages it reads are its own. A draft kept through a Call is in e2e/call.spec.ts, and
// through the cap in e2e/spend.spec.ts.

/** A Context of the journey's own, its Conversation in view: on a phone, by its tab. */
async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const tag = `${testInfo.project.name}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `${named} ${tag}`;
  const context = await makeContext(page, { name, time_zone: "UTC", accent: "moss" });
  await lastShown(page, context.id);
  await page.goto("/");
  await showTab(page, testInfo, "Agent");
  const conversation = page.getByRole("region", { name: "Conversation" });
  const composer = conversation.getByRole("textbox", {
    name: `Message the Agent in ${name}`,
    exact: true,
  });
  const send = conversation.getByRole("button", { name: "Send", exact: true });
  const messages = conversation.getByRole("list", { name: "Messages" }).getByTestId("message");
  return { tag, conversation, composer, send, messages };
}

/** How many Messages the screen has asked to send, from now on. */
function sendsCounted(page: Page): () => number {
  let sends = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/tools/send_message")) sends += 1;
  });
  return () => sends;
}

test("words typed while a Message is sending are kept, and only the words sent leave the composer", async ({
  page,
}, testInfo) => {
  const { tag, composer, send, messages } = await conversationOfOwn(page, testInfo, "Typing on");
  // The Message is on its way until the journey lets it go, as on a slow network.
  const out = await holdCall(page, /\/tools\/send_message$/);
  const sent = `Say: The ferry leaves at nine ${tag}`;
  await composer.fill(sent);
  await send.click();
  await out.asked();

  // The person types on meanwhile, after the words on their way.
  await composer.press("End");
  await composer.pressSequentially("\nAsk about the bikes");
  out.send();
  await expect(messages.first()).toContainText(sent);
  await expect(composer).toHaveValue("Ask about the bikes");
  // Where the pointer hovers, Send keeps the focus in the composer, ready for the next Message.
  if (!onPhone(testInfo)) await expect(composer).toBeFocused();
});

test("a click on Send keeps the focus in the composer where the pointer hovers, and on a touch screen lets the composer fold", async ({
  page,
}, testInfo) => {
  const { tag, composer, send, messages } = await conversationOfOwn(page, testInfo, "Clicked");
  const frame = page.getByRole("region", { name: "Conversation" }).locator("form.composer");
  await composer.fill(`Say: Pack the tent ${tag}`);
  await send.click();
  await expect(messages).toHaveCount(2);
  await expect(composer).toHaveValue("");
  if (onPhone(testInfo)) {
    await expect(frame).toHaveAttribute("data-folded");
  } else {
    await expect(composer).toBeFocused();
    await expect(frame).not.toHaveAttribute("data-folded");
  }
});

test("the composer's draft comes back with it once the network is back, and nothing is sent meanwhile", async ({
  page,
}, testInfo) => {
  const { tag, conversation, composer } = await conversationOfOwn(page, testInfo, "Offline draft");
  const sends = sendsCounted(page);
  const draft = `Say: Book the ferry ${tag}\nand the bikes`;
  await composer.fill(draft);

  await page.context().setOffline(true);
  await expect(conversation.getByText(/^No network: the Conversation needs one\./)).toBeVisible();
  await expect(composer).toHaveCount(0);

  await page.context().setOffline(false);
  await expect(composer).toHaveValue(draft);
  expect(sends()).toBe(0);
});

test("Return that confirms an input method's choice never sends: while it composes and in the moment after", async ({
  page,
}, testInfo) => {
  test.skip(onPhone(testInfo), "On a touch screen Return never sends.");
  const { tag, composer, messages } = await conversationOfOwn(page, testInfo, "Composing");
  const sends = sendsCounted(page);
  // An emoji picked from an input method, as IBus picks one on Linux: Return confirms the choice.
  const words = `Say: see you at the party 🎉 ${tag}`;
  await composer.fill(words);

  // Each Return is left to the input method, its default untouched, as one that sends is not.
  // As Chromium and Firefox say it: keyCode 229.
  const leftAlone = await composer.evaluate((field) => {
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    Object.defineProperty(enter, "keyCode", { value: 229 });
    return field.dispatchEvent(enter);
  });
  expect(leftAlone).toBe(true);
  // As desktop Safari says it: the composition ended, then the Return that confirmed it.
  const afterComposing = await composer.evaluate((field) => {
    field.dispatchEvent(new CompositionEvent("compositionend", { data: "🎉", bubbles: true }));
    return field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }),
    );
  });
  expect(afterComposing).toBe(true);
  await expect(composer).toHaveValue(words);

  // The next Return, the choice made, sends it, once.
  await composer.press("Enter");
  await expect(messages).toHaveCount(2);
  await expect(messages.first()).toContainText(words);
  expect(sends()).toBe(1);
});
