import ChevronDown from "lucide-solid/icons/chevron-down";
import type { JSX } from "solid-js";

/**
 * What ends the words of every fold, a button or a summary of class `fold-words` (DESIGN.md,
 * Buttons): down while it is shut, up once it is open.
 */
export function FoldChevron() {
  return <ChevronDown class="fold-chevron" size={14} aria-hidden="true" />;
}

/**
 * Several records said in one line of a section of Settings, closed at first, which opens in place
 * to list each, as what a rule changed in Changes and what went with an item in the Trash. The
 * children are the list's items. Drawn `open`, it is as the person left it open.
 */
export function Fold(props: { words: JSX.Element; children: JSX.Element; open?: boolean }) {
  return (
    <details class="fold" open={props.open}>
      <summary class="fold-words">
        {props.words}
        <FoldChevron />
      </summary>
      <ul>{props.children}</ul>
    </details>
  );
}
