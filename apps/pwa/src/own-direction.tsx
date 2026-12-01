import { For, type JSX } from "solid-js";

/**
 * Words of the person's own, drawn by `children` in an element that takes their direction
 * (`dir="auto"`, DESIGN.md), so a name in Arabic reads right to left while the interface around it
 * stays left to right. The element is made anew as the words change, since Chrome keeps the
 * direction it found for the words first shown (CODING_STANDARDS.md).
 */
export function InOwnDirection(props: { words: string; children: (words: string) => JSX.Element }) {
  return <For each={[props.words]}>{(words) => props.children(words)}</For>;
}

/** A letter of a script written right to left: Hebrew, Arabic, Syriac, Thaana, N'Ko and the like. */
const RIGHT_TO_LEFT = /[֐-ࣿיִ-﷿ﹰ-﻿\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * The direction of words the person typed, as their first letter sets it: "auto" when they hold
 * none, so what is shown with them finds its own.
 */
export function directionOf(words: string): "ltr" | "rtl" | "auto" {
  const first = /\p{L}/u.exec(words)?.[0];
  if (first === undefined) return "auto";
  return RIGHT_TO_LEFT.test(first) ? "rtl" : "ltr";
}
