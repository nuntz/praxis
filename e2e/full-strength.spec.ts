import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  expect,
  firstFrameOut,
  holdCall,
  conversationOfOwn as ownConversation,
  settled,
  test,
} from "./fixtures.ts";

// A control that can be pressed again is at full strength at once (DESIGN.md, Motion: the one
// motion beside a page going deeper is a press fading back as it lifts). Its 50% as it could not
// be pressed takes no fade back, whatever made it so: Send once its Message is accepted, the Call
// button as the network comes back, Try again and Save this Run's transcript once their own call
// ends. Each journey has a Context
// of its own, so the Messages it reads are its own. A press fading back is in
// e2e/rows-and-pages.spec.ts.

/** A Context of the journey's own, its Conversation in view: on a phone, by its tab. */
async function conversationOfOwn(page: Page, testInfo: TestInfo, named: string) {
  const { tag, name, open } = await ownConversation(page, testInfo, named);
  return { tag, name, ...(await open()) };
}

/** Full strength: as drawn, neither faded nor filtered. */
const FULL = "opacity 1, filter none";

/**
 * How strong `control`, which cannot be pressed now, is drawn in the first frame in which it can
 * be pressed again: its opacity and its filter as that frame draws them. Returns once the page
 * watches, so what makes it pressable again is done after; a control taken away meanwhile fails it.
 */
async function strengthOnceAgain(control: Locator): Promise<() => Promise<string>> {
  const drawn = await firstFrameOut(control, ":disabled, [aria-disabled='true']");
  return async () => {
    const { opacity, filter } = await drawn();
    return `opacity ${opacity}, filter ${filter}`;
  };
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
  const out = await holdCall(page, /\/tools\/retry_run$/, (route) =>
    route.abort("internetdisconnected"),
  );

  await tryAgain.click();
  await out.asked();
  await expect(tryAgain, "Try again, while it is out").toBeDisabled();
  await settled(tryAgain);
  const strength = await strengthOnceAgain(tryAgain);
  out.send();
  expect(await strength(), "Try again, as the one that failed again ends").toBe(FULL);
  await expect(sent.getByText(/The model could not be reached/)).toBeVisible();
  await expect(tryAgain).toBeEnabled();
});

test("Save this Run's transcript, disabled while it saves, is at full strength in the first frame after its own call ends", async ({
  page,
}, testInfo) => {
  const { tag, composer, conversation, messages } = await conversationOfOwn(
    page,
    testInfo,
    "Saved again",
  );
  const words = `Unreachable once: is the hall free ${tag}`;
  await composer.fill(words);
  await conversation.getByRole("button", { name: "Send", exact: true }).click();
  // Under the failed Run's Notice, named for what it does as it does it.
  const save = messages
    .filter({ hasText: words })
    .getByRole("button", { name: /^(Save this Run's|Saving the) transcript/ });
  await expect(save).toHaveText("Save this Run's transcript");
  await expect(save).toBeEnabled();

  const out = await holdCall(page, /\/tools\/save_run_transcript$/);
  const saved = page.waitForEvent("download");
  await save.click();
  await out.asked();
  await expect(save, "Save this Run's transcript, while it saves").toBeDisabled();
  await settled(save);
  const strength = await strengthOnceAgain(save);
  out.send();
  expect(await strength(), "Save this Run's transcript, as its call ends").toBe(FULL);
  expect((await saved).suggestedFilename()).toMatch(/^praxis-run-.+\.json$/);
  await expect(save).toHaveText("Save this Run's transcript");
});
