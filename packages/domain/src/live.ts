import type { Message } from "./conversation.ts";
import type { Change } from "./effects.ts";

/**
 * What the live channel carries down to the screen (section 9.5). Nothing travels up it.
 *
 * - `changes`: changes in the Context, as `list_changes` gives them, with the cursor standing after
 *   them. The first message on opening holds none, and says where the change log stands.
 * - `answer`: the Agent's answer as it is being written in the Run going now: the words added to
 *   it, placed `from` that many characters into the answer so far, on a channel that asked for it
 *   in pieces (`ANSWER_IN_PIECES`), else all of it so far each time. A channel that opens
 *   part-way is first given all of it so far, `from` 0, as each Run's answer starts. A piece
 *   that does not go on from what the screen has, the channel is opened afresh for. It is not
 *   kept.
 * - `message`: a Message now whole in the Conversation, as `list_messages` would give it, placed by
 *   its id. A Message missed while away is read with `list_messages`.
 * - `gone`: a Message no longer in the Conversation, by its id: a Brief or a Review a newer one of
 *   its kind replaced unread (section 5.4).
 * - `cleared`: the Conversation was cleared (section 5.8): it holds no Message now.
 * - `tools`: how many tool calls have ended so far in the Run going now, answering the person's
 *   Message `answers`, carried as each ends, on a channel that asked for it (`TOOLS_COUNTED`).
 *   None of the calls' words, nor which tools they were (ADR 0010). A channel that opens part-way
 *   is first given the count so far. A Brief or a Review, which answers no Message, sends none.
 */
export type LiveMessage =
  | { kind: "changes"; items: Change[]; cursor: string }
  | { kind: "answer"; words: string; from: number }
  | { kind: "message"; message: Message }
  | { kind: "gone"; message: string }
  | { kind: "cleared" }
  | { kind: "tools"; answers: string; count: number };

/**
 * The query a screen opens its live channel with to be given the answer being written a piece at a
 * time, `{ kind: "answer", words, from }`. A screen of the release before asks for none, and is
 * given the answer so far whole at every piece, `{ kind: "answer", words }`, as it draws it.
 */
export const ANSWER_IN_PIECES = "answer=pieces";

/**
 * The query a screen opens its live channel with to be given how many tool calls the Run going
 * now has made, `{ kind: "tools", answers, count }`. A screen of the release before asks for none,
 * and is given none, since it knows no such kind.
 */
export const TOOLS_COUNTED = "tools=counted";

/** The query the screen opens its live channel with: the answer in pieces, and the tools counted. */
export const LIVE_QUERY = `${ANSWER_IN_PIECES}&${TOOLS_COUNTED}`;

/** A message of the live channel carrying changes. */
export type LiveChanges = Extract<LiveMessage, { kind: "changes" }>;

/** A message of the live channel carrying how many tool calls the Run going now has made. */
export type LiveTools = Extract<LiveMessage, { kind: "tools" }>;

/** The close code of a channel something was sent up: every send is a tool call. */
export const NOTHING_GOES_UP = 1003;
