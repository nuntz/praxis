/**
 * One exchange of the screenshots' Conversation (scripts/screenshot/seed.json), read by the capture
 * (scripts/screenshot.ts) and by the screenshot Worker's model (apps/worker/test/screenshot-model.ts),
 * so it imports nothing either could not.
 */

/** A value JSON can hold. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** The person's words, and the Agent's answer to them. */
export interface Exchange {
  person: string;
  /**
   * A call the Agent makes before it answers. Its input is sent as written: no `$` in it is filled
   * in, since the model has no records' ids to fill it with.
   */
  call?: { tool: string; input: { [key: string]: Json } };
  agent: string;
}
