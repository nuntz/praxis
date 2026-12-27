import type { Page, Route, TestInfo } from "@playwright/test";
import { conversationAddress } from "@praxis/domain";
import { answered } from "./coming-back.ts";
import { REASON } from "./entry-page-kept.ts";
import {
  agentTab,
  callContextTool,
  conversationOfOwn,
  drawn,
  expect,
  heard,
  holdCall,
  makeContext,
  showTab,
  switcherOf,
  switchTo,
} from "./fixtures.ts";

// What the journeys of the words to the Agent kept by their Context share (section 8.2): the
// Conversation of a Context of the journey's own, another Context to switch to, and a Message sent
// whose call is held, then ended as the journey has it.

export const WORDS = "Say: The paint is due on Friday";
export const SINCE = "Ask about the rugs";
export const NOT_SENT = "Your Message was not sent.";
export const MAYBE = "Your Message may not have been sent.";
export const REFUSED = `${NOT_SENT} ${REASON}`;

/** The screen open on a Context of the journey's own, its Conversation in view, and another. */
export async function toAgent(page: Page, testInfo: TestInfo, named: string) {
  const { tag, name, id, open } = await conversationOfOwn(page, testInfo, named);
  const elsewhere = `Elsewhere ${tag}`;
  const away = await makeContext(page, { name: elsewhere, time_zone: "UTC", accent: "rust" });
  const opened = await open();
  const { conversation, composer } = opened;
  await expect(composer).toBeVisible();
  return {
    ...opened,
    tag,
    name,
    id,
    elsewhere,
    /** The other Context's composer. */
    other: conversation.getByRole("textbox", {
      name: `Message the Agent in ${elsewhere}`,
      exact: true,
    }),
    /** The problem line at the Conversation's foot, found behind another tab too. */
    line: page.locator("#conversation .peer-foot > .problem"),
    tab: agentTab(page),
    leave: () => switchTo(page, elsewhere),
    /** A Notification's tap for the other Context, which shows its Conversation. */
    async tapElsewhere() {
      await page.evaluate((open) => {
        navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { open } }));
      }, conversationAddress(away.id));
      await expect(switcherOf(page)).toHaveAccessibleName(`Context: ${elsewhere}`);
    },
    /** Back in the Context, its newest page read since: so nothing said is said. */
    async back() {
      const read = page.waitForResponse(listOf(id));
      await switchTo(page, name);
      await (await read).finished();
      await drawn(page);
    },
    /** The person's Messages of the Context, as the server holds them, newest first. */
    async made(): Promise<string[]> {
      const { items } = await callContextTool(page, id, "list_messages", {});
      return items.flatMap((message: { from: string; words: string }) =>
        message.from === "person" ? [message.words] : [],
      );
    },
  };
}

export type ToAgent = Awaited<ReturnType<typeof toAgent>>;

/** Where one Context's newest Messages are read. */
export const listOf = (id: string) => new RegExp(`/contexts/${id}/tools/list_messages$`);

/** Send these words, the call held until it is let go, to end as `ends` has it. */
export async function sentHeld(
  page: Page,
  { send, id }: ToAgent,
  ends?: (route: Route) => Promise<void>,
  words = WORDS,
) {
  const call = await holdCall(page, new RegExp(`/contexts/${id}/tools/send_message$`), ends);
  await send(words);
  await call.asked();
  return call;
}

/** Send these words, their call ended as `ends` has it once another Context is shown. */
export async function endedAway(
  page: Page,
  screen: ToAgent,
  ends?: (route: Route) => Promise<void>,
) {
  const call = await sentHeld(page, screen, ends);
  await screen.leave();
  await answered(page, "send_message", call);
}

/** Another tab than the Agent's shown, which the phone and the side panel have. */
export async function anotherTab(page: Page, testInfo: TestInfo, { conversation }: ToAgent) {
  await showTab(page, testInfo, "Attention");
  await expect(conversation).toBeHidden();
}

/** The Agent tab has this name, and its unread dot where the name says more than "Agent". */
export async function named(screen: ToAgent, name: string) {
  await expect(screen.tab).toHaveAccessibleName(name);
  await expect(screen.tab.locator(".unread-mark")).toHaveCount(name === "Agent" ? 0 : 1);
}

/** Nothing is said of a Message not sent: no line, no mark on the tab, nothing read out. */
export async function saidNowhere(page: Page, screen: ToAgent) {
  await expect(screen.line).toHaveCount(0);
  await named(screen, "Agent");
  await expect(
    heard(page, /Your Message|Not now, for this journey|could not be reached/),
  ).toHaveCount(0);
}
