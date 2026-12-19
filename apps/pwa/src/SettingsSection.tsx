import type { ToolResult } from "@praxis/domain";
import ChevronLeft from "lucide-solid/icons/chevron-left";
import { createContext, createSignal, type JSX, Show, useContext } from "solid-js";
import { onPhone } from "./media.ts";
import { followed, openSettings, type Section, sectionAddress } from "./place.ts";
import { followWrite, SignInLapsed, unreachableMessage } from "./tools.ts";

/** The section Settings shows, as its shell is given it: its address, its name, its heading. */
export const ShownSection = createContext<{
  section: Section;
  name: string;
  /** The heading drawn, which takes the focus as the section opens (section 8.6). */
  heading: (heading: HTMLHeadingElement) => void;
}>();

/** The id of a section's heading, which Settings opened from the gear focuses (section 8.6). */
export const sectionHeadingId = (section: Section) => `${section}-heading`;

/**
 * A section of Settings as the screen shows it (section 8.6): a region named by its heading, the
 * section's name, which takes the focus as it opens, then the one note of a sentence or two that
 * says what it is for, then what it holds.
 */
export function SettingsSection(props: { note?: JSX.Element; children?: JSX.Element }) {
  const shown = useContext(ShownSection);
  if (!shown) throw new Error("A section shown outside Settings");
  const headingId = sectionHeadingId(shown.section);
  return (
    <section id={shown.section} class="settings" aria-labelledby={headingId}>
      {/* On a phone the way back to the list heads the section, as a Task's page's Back does. */}
      <Show when={onPhone()}>
        <div class="settings-section-head">
          <a
            href={sectionAddress(null)}
            class="settings-to-list"
            onClick={(event) => followed(event, () => openSettings(null))}
          >
            <ChevronLeft size={20} aria-hidden="true" />
            Settings
          </a>
        </div>
      </Show>
      <h2 ref={shown.heading} id={headingId} class="column-heading" tabIndex={-1}>
        {shown.name}
      </h2>
      <Show when={props.note}>
        <p class="settings-note">{props.note}</p>
      </Show>
      {props.children}
    </section>
  );
}

/** What went wrong with a change, where it came from, and the field it chose a value in, if one. */
type Said = { at: string; message: string; field?: string | undefined };

/**
 * A section's changes as they are sent (CODING_STANDARDS.md, Reads and changes): whether one is
 * out, the problem the last one met and where it came from, and a way to send one. A section
 * makes one queue, whichever tools its changes call, and gives it to each of its parts.
 */
export function sectionChanges() {
  const [holding, setHolding] = createSignal(0);
  const [problem, setProblem] = createSignal<Said | null>(null);
  let queued: Promise<unknown> = Promise.resolve();

  /**
   * A change, sent once every change before it is answered, so they land in the order they were
   * made, and `send` reads the state as the ones before it left it. One made by a button of the
   * Deployment's sections holds those beside it while it is out (`holds`). One of a Context's
   * section holds nothing, so no control drops the focus, and a press on another waits behind it.
   * It answers with what the tool gave, or null once a refusal or an outage is said at `at`, the
   * group it came from; one that goes through clears what was said before it was pressed, and
   * leaves what a change before it in the queue was refused with since, which no one has read yet,
   * unless both chose a value in one `field`: the choice that went through is then in its place.
   */
  function change<T>(
    at: string,
    send: () => Promise<ToolResult<T>>,
    { holds = true, field }: { holds?: boolean; field?: string } = {},
  ): Promise<T | null> {
    if (holds) setHolding((count) => count + 1);
    const saidBefore = problem();
    // Followed among the writes on their way from now, queued or not, so a reload from the
    // Release button waits for it to land (section 8.8).
    let landed!: (did: boolean) => void;
    followWrite(
      new Promise<boolean>((resolve) => {
        landed = resolve;
      }),
    );
    const sent = queued
      .then(() => sendNow({ at, field }, send, landed, saidBefore))
      .finally(() => {
        if (holds) setHolding((count) => count - 1);
      });
    // A fault thrown on leaves the changes behind it to go.
    queued = sent.catch(() => {});
    return sent;
  }

  async function sendNow<T>(
    from: Pick<Said, "at" | "field">,
    send: () => Promise<ToolResult<T>>,
    landed: (did: boolean) => void,
    saidBefore: Said | null,
  ): Promise<T | null> {
    try {
      const result = await send();
      landed(result.ok);
      if (!result.ok) {
        setProblem({ ...from, message: result.error.message });
        return null;
      }
      const said = problem();
      const replaced = from.field !== undefined && said?.field === from.field;
      if (said === saidBefore || replaced) setProblem(null);
      return result.value;
    } catch (error) {
      // A lapsed sign-in lets a reload go on, to Access's login page and back.
      landed(error instanceof SignInLapsed);
      setProblem({ ...from, message: unreachableMessage(error) });
      return null;
    }
  }

  return {
    change,
    /** Whether a change that holds the section's buttons is out. */
    sending: () => holding() > 0,
    /** What went wrong with the last change, if it came from `at`. */
    problemAt: (at: string) => {
      const said = problem();
      return said?.at === at ? said.message : null;
    },
    /** Say a problem at `at` that no tool answered, such as a field that holds no amount. */
    say: (at: string, message: string) => setProblem({ at, message }),
    /** Take back what was said at `at`, as a field that now holds what it should. */
    unsay: (at: string) => {
      if (problem()?.at === at) setProblem(null);
    },
  };
}

export type SectionChanges = ReturnType<typeof sectionChanges>;

/** A count as the phone's list of sections shows it: only above zero (section 8.6). */
export function listedCount(held: number): string {
  return held > 0 ? String(held) : "";
}
