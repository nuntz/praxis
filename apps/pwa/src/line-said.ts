import type { CallTool } from "./tools.ts";

/**
 * A way back, or a Try again, that the line offers: null once it is done, or why it was refused.
 * Its first call through `callTool` is the person's next change sent; one that makes its change
 * otherwise, as on this Device, says so with `sending`, and one that waits for an answer says none.
 */
export type LineAction = (callTool: CallTool, sending: () => void) => Promise<string | null>;

/** What a change said in Attention's status line, and how to undo it, where it can be. */
export type Said = {
  text: string;
  /**
   * Undoes the change, or tries again what it could not do: null once that is done, or why it was
   * refused.
   */
  undo?: { label: string; run: LineAction };
  /** The row an undo brings back, by its `data-open-key`, which the focus then goes to. */
  returnsTo?: string;
  /** What the line says once the undo is done: a Reopen is said, until another change. */
  undone?: string;
};
