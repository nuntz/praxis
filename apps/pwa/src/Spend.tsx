import type { Spend, ToolError } from "@praxis/domain";
import { batch, createSignal, createUniqueId, onMount, Show } from "solid-js";
import { ChangeButton, Problem, SettingRow, SettingsGroup } from "./design/SettingRows.tsx";
import { followRecord } from "./follow-record.ts";
import { latestRead } from "./latest-read.ts";
import { capWords, money, readNotices } from "./Notices.tsx";
import { CAP_FIELD } from "./SettingsLink.tsx";
import { SettingsSection, sectionChanges } from "./SettingsSection.tsx";
import { callDeploymentTool, unreachableMessage } from "./tools.ts";

/**
 * The Deployment's spend this month against its cap (section 5.7), as last read. It is the whole
 * Deployment's, whatever Context is current, so one copy serves the settings, Attention and the
 * Conversation. It is read when the screen opens or comes back into view, as the network returns,
 * after a Run ends and after the cap is set, so a month that turned or a cap raised elsewhere shows.
 */
const [spend, setSpend] = createSignal<Spend | null>(null);

export { spend };

/**
 * The cap as a write kept it, until the spend is read after it: the Notice the new cap gives is
 * the server's to say (ADR 0020), so the spend stays as last read beside it.
 */
const [capKept, setCapKept] = createSignal<number | null>(null);

/** The cap as Praxis holds it, or null unread. */
const capHeld = () => capKept() ?? spend()?.cap ?? null;

/** What went wrong with the last read of the spend, until one is read. */
const [notRead, setNotRead] = createSignal<string | null>(null);

/**
 * Read the month's spend afresh. A read that fails leaves what was shown, and with none read
 * before is said in its place (`SpendSettings`).
 */
export const { read: readSpend } = latestRead(async (current) => {
  try {
    const result = await callDeploymentTool("get_spend", {});
    if (!current()) return;
    if (!result.ok) {
      setNotRead(result.error.message);
      return;
    }
    batch(() => {
      setSpend(result.value);
      setCapKept(null);
      setNotRead(null);
    });
  } catch (error) {
    const message = unreachableMessage(error);
    if (current()) setNotRead(message);
  }
});

/**
 * Whether a call was refused for the spend cap. If so the spend and the Notices are read, so the
 * cap's Notice takes the composer's place and shows in Attention at once, and it alone says so:
 * the refusal's own words go in no problem line (section 8.5).
 */
export function readSpendAndNoticesIfRefusedAtCap(error: ToolError): boolean {
  if (!error.in_the_way?.some((thing) => thing.kind === "spend_cap")) return false;
  void readSpend();
  void readNotices();
  return true;
}

/**
 * Read the spend now, and again each time the screen comes back into view or the network returns,
 * so a read that failed without one is made good. Returns the stop.
 */
export function followSpend(): () => void {
  void readSpend();
  const again = () => {
    if (document.visibilityState === "visible") void readSpend();
  };
  document.addEventListener("visibilitychange", again);
  window.addEventListener("online", again);
  return () => {
    document.removeEventListener("visibilitychange", again);
    window.removeEventListener("online", again);
  };
}

/**
 * The cap's Notice in the Conversation, in place of its composer at the cap, as the spend last
 * read says, and said as it comes by the Conversation's one region. Attention shows it among the
 * standing Notices, from `list_notices`.
 */
export function CapNotice() {
  return (
    <Show when={spend()?.notice ? spend() : null}>
      {(shown) => (
        <p class="notice" data-testid="spend-notice">
          {capWords({ ...shown(), notice: shown().notice ?? "nearing_cap" })}
        </p>
      )}
    </Show>
  );
}

/** The month's spend against its cap, as in "$4.00 of $20.00", or null unread. */
export function spendListed(): string | null {
  const spent = spend();
  return spent && `${money.format(spent.spent)} of ${money.format(capHeld() ?? spent.cap)}`;
}

/** What the cap's field says of what was typed in it that is not an amount. */
const NOT_AN_AMOUNT = "Type an amount in US dollars, such as 40.";

/** What it says of an amount of 0. */
const NOT_ABOVE_ZERO = "The cap must be more than 0.";

/**
 * Whole dollars, with a comma before each group of three digits or none, and cents after a point.
 * A number grouped starts with no 0, so "0,500", meant as half a dollar, is not read as 500.
 */
const CENTS_AFTER_POINT = /^(\d+|[1-9]\d{0,2}(,\d{3})+)(\.\d{1,2})?$/;

/** Whole dollars, and cents after a comma, the one mark some phones' number pads offer. */
const CENTS_AFTER_COMMA = /^\d+,\d{1,2}$/;

/**
 * The dollars typed in the cap's field, with a "$" before them or not, or null for what is no
 * amount, as the other forms a number takes, 0x10 or 1e3, are not.
 */
function dollarsTyped(typed: string): number | null {
  const amount = typed.trim().replace(/^\$/, "");
  if (CENTS_AFTER_POINT.test(amount)) return Number(amount.replaceAll(",", ""));
  if (CENTS_AFTER_COMMA.test(amount)) return Number(amount.replace(",", "."));
  return null;
}

/**
 * The spend cap in the Deployment's settings (section 8.6): the month's spend against it, and the
 * cap set here, by the person's hand, its field holding the cap as last read. Raising it takes
 * effect at once. Until the spend is read no cap is set, since the one it replaces is not known.
 */
export function SpendSettings() {
  const { change, sending, problemAt, say, unsay } = sectionChanges();
  // What the last cap set did, said until the person types in its field again.
  const [said, setSaid] = createSignal<string | null>(null);
  const problemId = createUniqueId();
  const problem = () => problemAt("cap");
  let field!: HTMLInputElement;
  const cap = followRecord(
    () => field,
    () => {
      const held = capHeld();
      return held === null ? "" : String(held);
    },
  );

  // Opened with none read once a read has failed, it reads again. Before any has been answered, the
  // one sent as the screen opened is on its way.
  onMount(() => {
    if (spend() === null && notRead() !== null) void readSpend();
  });

  async function save() {
    const dollars = dollarsTyped(field.value);
    if (!dollars) {
      say("cap", dollars === null ? NOT_AN_AMOUNT : NOT_ABOVE_ZERO);
      return;
    }
    unsay("cap");
    // The cap it has, however it is typed, is no change: the field shows it as Praxis holds it.
    if (dollars === capHeld()) {
      cap.showRecord();
      return;
    }
    // Kept, the cap is shown from what the write answered, should the read after it fail, and said
    // unless another was sent meanwhile, or what was typed since is said to be wrong.
    let kept = dollars;
    const last = await cap.send(async () => {
      const set = await change("cap", () => callDeploymentTool("set_spend_cap", { cap: dollars }));
      if (set === null) return false;
      kept = set.record.cap;
      setCapKept(kept);
      await Promise.all([readSpend(), readNotices()]);
      return true;
    });
    if (last && problem() === null) setSaid(`The cap is now ${money.format(kept)}.`);
  }

  return (
    <SettingsSection note="At the cap the Agent starts no new Run; the Journal and Connections keep working. Set a spend limit with your model's provider too: it is the hard backstop.">
      <Show when={spend() || !notRead()} fallback={<Problem message={notRead()} />}>
        <SettingsGroup heading="This month">
          <SettingRow
            title="Spent this month"
            control={() => (
              <span class="settings-row-value" data-testid="spend-against-cap">
                {spendListed() ?? "Reading…"}
              </span>
            )}
          />
        </SettingsGroup>
      </Show>
      <SettingsGroup
        heading="The cap"
        problem={problem()}
        problemId={problemId}
        below={
          <p class="settings-said" role="status">
            {said() ?? ""}
          </p>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <SettingRow
            title="Monthly cap, US dollars"
            description="Raising it takes effect at once"
            labels
            id={CAP_FIELD}
            control={(ids) => (
              <>
                {/* Text, so what is typed stays as typed and is said wrong in words, not refused. */}
                <input
                  ref={field}
                  id={ids.id}
                  aria-describedby={problem() ? `${problemId} ${ids.describedBy}` : ids.describedBy}
                  aria-invalid={
                    problem() === NOT_AN_AMOUNT || problem() === NOT_ABOVE_ZERO ? "true" : undefined
                  }
                  class="settings-amount"
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  onInput={() => {
                    setSaid(null);
                    cap.typed();
                  }}
                />
                <ChangeButton sending={sending() || spend() === null}>Set cap</ChangeButton>
              </>
            )}
          />
        </form>
      </SettingsGroup>
    </SettingsSection>
  );
}
