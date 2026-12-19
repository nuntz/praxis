import { ChevronRight } from "lucide-solid";
import type { JSX } from "solid-js";

/**
 * Several records said in one line of a section of Settings, closed at first, which opens in place
 * to list each, as what a rule changed in Changes and what went with an item in the Trash. The
 * children are the list's items.
 */
export function Fold(props: { words: JSX.Element; children: JSX.Element }) {
  return (
    <details class="fold">
      <summary>
        <ChevronRight class="fold-chevron" size={14} aria-hidden="true" />
        {props.words}
      </summary>
      <ul>{props.children}</ul>
    </details>
  );
}
