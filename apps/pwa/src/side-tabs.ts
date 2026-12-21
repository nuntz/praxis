/**
 * The side panel's tab for a column, from 720px to 1799px (section 8.1), as that column draws it at
 * its head: each of the two columns draws both tabs, so the one shown's are those in view.
 */
export function sideTabOf(column: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(
    `#${column} .side-tabs [aria-controls="${column}"]`,
  );
}
