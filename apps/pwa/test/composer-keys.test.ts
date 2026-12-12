import { describe, expect, test } from "bun:test";
import { followInputMethod, JUST_COMPOSED, leaveField } from "../src/composer-keys.ts";

// Escape in an idle composer leaves its field for the composer's box, but never while an input
// method has it (section 8.2), since a journey cannot drive an input method.

/** A keydown as the composer reads it, and whether it was spent. */
function keydown(key: string, at: number, composing: { isComposing?: boolean; keyCode?: number }) {
  const event = {
    key,
    shiftKey: false,
    timeStamp: at,
    isComposing: composing.isComposing ?? false,
    keyCode: composing.keyCode ?? 0,
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  return event;
}

/** The composer's box, counting the times it took the focus. */
function testBox() {
  const box = {
    focused: 0,
    focus() {
      box.focused += 1;
    },
  };
  return box;
}

describe("Escape in a composer's field", () => {
  test("with no input method composing, leaves the field for the box and is spent", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    const pressed = keydown("Escape", 1000, {});
    leaveField(pressed, inputMethod.owns(pressed), box);
    expect(box.focused).toBe(1);
    expect(pressed.defaultPrevented).toBe(true);
  });

  test("while an input method composes, as isComposing says, stays in the field for it", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    const pressed = keydown("Escape", 1000, { isComposing: true });
    leaveField(pressed, inputMethod.owns(pressed), box);
    expect(box.focused).toBe(0);
    expect(pressed.defaultPrevented).toBe(false);
  });

  test("while an input method composes, as keyCode 229 says where isComposing is not set, stays", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    const pressed = keydown("Escape", 1000, { keyCode: 229 });
    leaveField(pressed, inputMethod.owns(pressed), box);
    expect(box.focused).toBe(0);
  });

  test("in the moment after a composition ends, stays, and the next Escape leaves", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    inputMethod.ended(1000);
    const first = keydown("Escape", 1000 + JUST_COMPOSED - 1, {});
    leaveField(first, inputMethod.owns(first), box);
    expect(box.focused).toBe(0);
    const second = keydown("Escape", 1000 + JUST_COMPOSED - 1, {});
    leaveField(second, inputMethod.owns(second), box);
    expect(box.focused).toBe(1);
  });

  test("once the moment after a composition has passed, leaves", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    inputMethod.ended(1000);
    const pressed = keydown("Escape", 1000 + JUST_COMPOSED, {});
    leaveField(pressed, inputMethod.owns(pressed), box);
    expect(box.focused).toBe(1);
  });

  test("a key the input method had in the moment after spends that moment, and the Escape next leaves", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    inputMethod.ended(1000);
    const confirm = keydown("Enter", 1010, {});
    expect(inputMethod.owns(confirm)).toBe(true);
    const pressed = keydown("Escape", 1020, {});
    leaveField(pressed, inputMethod.owns(pressed), box);
  });

  test("taken first, as a picker shut by it, or another key, leaves nothing", () => {
    const inputMethod = followInputMethod();
    const box = testBox();
    const taken = keydown("Escape", 1000, {});
    taken.preventDefault();
    leaveField(taken, inputMethod.owns(taken), box);
    const letter = keydown("a", 1100, {});
    leaveField(letter, inputMethod.owns(letter), box);
    expect(box.focused).toBe(0);
  });
});
