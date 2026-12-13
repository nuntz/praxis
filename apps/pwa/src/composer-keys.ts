/**
 * How a composer's field and its box answer Escape and Tab (section 8.2): Escape in an idle field
 * leaves it for the composer's box, its `form`, where the main screen's keys work again, and Tab
 * from the box goes back into the field. Both composers share it, the Journal's and the
 * Conversation's, and the search's field and box, left for with nothing asked (section 8.4).
 */

/**
 * How long after an input method's composition ends a key is still its own: desktop Safari ends
 * the composition before the keydown of the Return or the Escape that ended it.
 */
export const JUST_COMPOSED = 100;

/** What of a keydown tells whether an input method has it. */
export type KeyDown = Pick<KeyboardEvent, "isComposing" | "keyCode" | "timeStamp">;

/**
 * Follow a field's input method: told as each composition ends, it says whether a keydown is the
 * input method's, while it composes, as `isComposing` says, or `keyCode` 229 where that is not
 * set, and the first in the moment after the composition ends. Asked of every keydown, so only the
 * first after a composition is passed over.
 */
export function followInputMethod() {
  // When the last composition ended, on the events' clock, until the next keydown.
  let composedAt = Number.NEGATIVE_INFINITY;
  return {
    /** A composition ended, at this time on the events' clock. */
    ended(at: number) {
      composedAt = at;
    },
    /** Whether this keydown is the input method's. */
    owns(event: KeyDown): boolean {
      const justEnded = event.timeStamp - composedAt < JUST_COMPOSED;
      composedAt = Number.NEGATIVE_INFINITY;
      return event.isComposing || event.keyCode === 229 || justEnded;
    },
  };
}

/** What of a key pressed a field or its box reads, and what it does with it. */
type Pressed = Pick<KeyboardEvent, "key" | "shiftKey" | "defaultPrevented" | "preventDefault">;

/**
 * Escape in a composer's field, or the search's, that nothing else took, as a picker shutting, nor
 * an input method (`owned`): the focus goes to the box, the draft and the caret kept, and the
 * Escape is spent, so nothing under it, as the search's own Escape or a record's page, takes it too.
 */
export function leaveField(event: Pressed, owned: boolean, box: Pick<HTMLElement, "focus">) {
  if (event.key !== "Escape" || owned || event.defaultPrevented) return;
  event.preventDefault();
  // The box holds the field, already in view.
  box.focus({ preventScroll: true });
}

/**
 * A key on a composer's box or the search's itself, not on what is in it: Tab goes back into its
 * field, past a Follow-up's or an aim's button before it, and a second Escape does nothing. It is
 * spent, so the search, which ends on Escape from outside a field (`Search.tsx`), leaves it; a
 * record's page takes only an Escape from nowhere (`Inspector.tsx`), and the box is somewhere.
 * Shift and Tab is the browser's, to what comes before the box.
 */
export function onBoxKey(
  event: Pressed & Pick<KeyboardEvent, "target" | "currentTarget">,
  field: HTMLElement,
) {
  if (event.target !== event.currentTarget) return;
  if (event.key === "Escape") event.preventDefault();
  else if (event.key === "Tab" && !event.shiftKey) {
    event.preventDefault();
    field.focus({ preventScroll: true });
  }
}
