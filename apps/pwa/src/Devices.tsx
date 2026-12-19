import { type Device, failure, type PushSubscription } from "@praxis/domain";
import { createEffect, createMemo, createSignal, createUniqueId, type JSX, Show } from "solid-js";
import {
  ChangeButton,
  Problem,
  placedBefore,
  SaidRow,
  SettingRow,
  SettingsGroup,
  SwitchInput,
} from "./design/SettingRows.tsx";
import {
  askToNotify,
  canNotify,
  deviceTimeZone,
  NotificationsRefused,
  subscribeHere,
  thisDevice,
  unsubscribeHere,
} from "./device.ts";
import { followedRead } from "./followed-read.ts";
import { focusIfLost, focusInView } from "./hand-focus.ts";
import { clearCopy, copyProblem, offlineCopy, startCopy } from "./offline-copy.ts";
import { closedByEscape } from "./opened-form.ts";
import { RecordRow } from "./RecordRow.tsx";
import { SettingsLink } from "./SettingsLink.tsx";
import {
  listedCount,
  type SectionChanges,
  SettingsSection,
  sectionChanges,
} from "./SettingsSection.tsx";
import { callDeploymentTool } from "./tools.ts";
import { unsentKeptQuestion } from "./Unsent.tsx";
import { discardUnsentWrites, unsent } from "./unsent.ts";

/**
 * The Deployment's Devices, in its settings (section 8.10): each browser with Notifications or an
 * Offline Copy switched on, by its name and when it was last seen, renamed or removed from here,
 * and this browser's own switches. Removing a Device switches it off and does not sign it out.
 * Switching the Offline Copy off here, or removing this Device, clears the copy, and the person is
 * asked first about any Unsent writes (section 8.8).
 */
export function Devices() {
  // A Deployment's view, read as Settings opens it and again by none of a Context's changes. What
  // the read met is said in place of what it could not read; a write's refusal is said by its
  // group (`problemAt`).
  const listed = followedRead({
    read: () => callDeploymentTool("list_devices", {}),
    followsLive: false,
  });
  const devices = () => listed.answered()?.items ?? [];
  const pushKey = () => listed.answered()?.push_key ?? null;
  const everRead = () => listed.answered() !== null;
  const problem = listed.problem;
  const changes = sectionChanges();
  const { change, problemAt } = changes;
  const here = thisDevice();
  const hereListed = () => devices().find((device) => device.id === here);
  // What clears the copy here, waiting for the person to say what becomes of the Unsent writes.
  const [asking, setAsking] = createSignal<Asked | null>(null);
  const questionId = createUniqueId();
  let copySwitch!: HTMLInputElement;
  // What clears the copy here is on its way, once the person has said so.
  const [clearing, setClearing] = createSignal(false);
  // A Device removed, said where its row stood until the person's next act.
  const [said, setSaid] = createSignal<Said | null>(null);
  const saidId = createUniqueId();
  const byId = (id: string) => devices().find((device) => device.id === id);
  // Asked by Remove, it goes with its row, as once nothing is switched on here any more.
  createEffect(() => {
    if (asking()?.by === "remove" && !hereListed()) setAsking(null);
  });

  /** The rows of Every Device: each by its id, and what a removal said where its row stood. */
  const rows = createMemo((): (string | Said)[] => {
    const ids = devices().map((device) => device.id);
    const line = said();
    return line === null ? ids : placedBefore(ids, (id) => id, line, line.before);
  });

  /** Show a Device as a write returned it, or take it off the list once it has left. */
  function show(id: string, changed: Device | null) {
    listed.amend((view) => {
      if (view === null) return view;
      const shown = view.items;
      const items =
        changed === null
          ? shown.filter((device) => device.id !== id)
          : shown.some((device) => device.id === id)
            ? shown.map((device) => (device.id === id ? changed : device))
            : [...shown, changed];
      return { ...view, items };
    });
  }

  /**
   * Switch Notifications on here: the browser asks the person, in the press itself, then subscribes
   * once the changes before this one are answered. Says whether they are on.
   */
  async function switchOnHere(key: string): Promise<boolean> {
    setSaid(null);
    if (here === null) return false;
    const asked = askToNotify();
    const switched = await change("this-device", async () => {
      let subscription: PushSubscriptionJSON;
      try {
        subscription = await subscribeHere(key, asked);
      } catch (error) {
        return failure(
          "refused",
          error instanceof NotificationsRefused
            ? error.message
            : "This browser could not subscribe to Notifications. Try again shortly.",
        );
      }
      return callDeploymentTool("set_device_notifications", {
        id: here,
        on: true,
        // A browser's subscription carries its endpoint and both keys.
        subscription: subscription as PushSubscription,
        user_agent: navigator.userAgent,
      });
    });
    if (switched === null) return false;
    show(here, switched.record);
    return true;
  }

  /**
   * Clear the copy here once a write that switches it off has gone through, asking first what
   * becomes of the Unsent writes this Device holds, if any: the question takes the focus, and none
   * of its buttons does, so a key pressed twice answers nothing. Says whether it is switched off:
   * not yet, while it asks.
   */
  async function clearingCopy(asked: Asked): Promise<boolean> {
    if (offlineCopy() !== null && unsent().length > 0) {
      setAsking(asked);
      const question = document.getElementById(questionId);
      if (question) focusInView(question);
      return false;
    }
    const done = await asked.switchOff();
    if (done) clearCopy();
    return done;
  }

  /** The question goes, answered or cancelled, and puts the focus it held back on what asked it. */
  function putAway(): Asked | null {
    const asked = asking();
    setAsking(null);
    focusIfLost(asked?.from);
    return asked;
  }

  /**
   * The person said what becomes of the Unsent writes: the copy is switched off and cleared. What
   * asked has the focus meanwhile, and keeps it if the change is refused.
   */
  async function answered(discard: boolean) {
    setSaid(null);
    // Only the writes the person was asked about: one made while the switch is out is kept.
    const askedAbout = unsent().map((write) => write.id);
    const asked = putAway();
    if (!asked) return;
    setClearing(true);
    const done = await asked.switchOff().finally(() => setClearing(false));
    if (!done) return;
    if (discard) discardUnsentWrites(askedAbout);
    clearCopy();
  }

  /**
   * Remove a Device, from any Device; this one also gives up its copy, and its push subscription
   * as a part of the change, before one made after it is sent: Notifications switched on meanwhile
   * subscribe anew. Its row is replaced by a line saying so, which takes the focus that went with it.
   * Says whether it is removed: not yet, while it asks. `from` is its Remove button.
   */
  function remove(device: Device, from: HTMLElement): Promise<boolean> {
    setSaid(null);
    const removing = async () => {
      const at = device.id === here ? "this-device" : "devices";
      const removed = await change(at, async () => {
        const result = await callDeploymentTool("remove_device", { id: device.id });
        if (result.ok && device.id === here) await unsubscribeHere().catch(() => {});
        return result;
      });
      if (removed === null) return false;
      // Where its row stands now, read once the removal is answered.
      const ids = devices().map((each) => each.id);
      const next = ids[ids.indexOf(device.id) + 1] ?? null;
      show(device.id, null);
      setSaid({
        said: `${device.name} is removed. It is listed again when Notifications or an Offline Copy is switched on there.`,
        before: next,
      });
      focusIfLost(document.getElementById(saidId));
      return true;
    };
    return device.id === here
      ? clearingCopy({ by: "remove", from, switchOff: removing })
      : removing();
  }

  /** Rename a Device: whether the name was kept. */
  async function rename(id: string, name: string): Promise<boolean> {
    const renamed = await change("devices", () =>
      callDeploymentTool("rename_device", { id, name }),
    );
    if (renamed === null) return false;
    show(id, renamed.record);
    return true;
  }

  /**
   * Switch the Offline Copy on here: it is fetched at once, and kept fresh while Praxis is open.
   * Says whether it is on.
   */
  async function switchCopyOnHere(): Promise<boolean> {
    setSaid(null);
    if (here === null) return false;
    const switched = await change("this-device", () =>
      callDeploymentTool("set_device_offline_copy", {
        id: here,
        on: true,
        user_agent: navigator.userAgent,
      }),
    );
    if (switched === null) return false;
    show(here, switched.record);
    // Fetched on its own: the switch is on already, and can be switched off before it is whole.
    void startCopy();
    return true;
  }

  /**
   * Switch the Offline Copy off here, or ask first what becomes of the Unsent writes. Says whether
   * it is off.
   */
  async function switchCopyOffHere(): Promise<boolean> {
    setSaid(null);
    if (here === null) return false;
    const switchOff = async () => {
      const off = await change("this-device", () =>
        callDeploymentTool("set_device_offline_copy", { id: here, on: false }),
      );
      if (off === null) return false;
      show(here, off.record);
      return true;
    };
    return clearingCopy({ by: "switch", from: copySwitch, switchOff });
  }

  /** Switch Notifications off here, and give up the push subscription. Says whether they are off. */
  async function switchOffHere(): Promise<boolean> {
    setSaid(null);
    if (here === null) return false;
    const off = await change("this-device", () =>
      callDeploymentTool("set_device_notifications", { id: here, on: false }),
    );
    if (off === null) return false;
    show(here, off.record);
    await unsubscribeHere().catch(() => {});
    return true;
  }

  /** The question, drawn where what asked it stands. */
  const question = (by: Asked["by"]) => (
    <Show when={asking()?.by === by}>
      <ClearingQuestion
        id={questionId}
        by={by}
        onAnswer={(discard) => void answered(discard)}
        onCancel={() => putAway()}
      />
    </Show>
  );

  return (
    <SettingsSection note="A Device is listed while Notifications or an Offline Copy is switched on there. With Notifications it is told when the Agent leaves a Brief or a Review, in a Context whose Notifications are on, and of nothing else.">
      <Show when={!problem()} fallback={<Problem message={problem()} />}>
        <Show when={everRead()}>
          <SettingsGroup
            heading="This Device"
            problem={problemAt("this-device") ?? copyProblem()}
            below={question("switch")}
          >
            <ThisDevice
              listed={hereListed()}
              pushKey={pushKey()}
              onSwitchOn={(key) => switchOnHere(key)}
              onSwitchOff={() => switchOffHere()}
            />
            <SettingRow
              title="Offline Copy on this Device"
              description="Every Context's Attention, open Tasks and Projects, Persons, Standing Entries and last 30 days of Entries, kept unencrypted in this browser. No Conversation and no image."
              labels
              control={(ids) => (
                <SwitchInput
                  ref={copySwitch}
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  checked={hereListed()?.offline_copy ?? false}
                  disabled={here === null}
                  sending={clearing() || asking() !== null}
                  onTurn={(on) => (on ? switchCopyOnHere() : switchCopyOffHere())}
                />
              )}
            />
          </SettingsGroup>
          <SettingsGroup
            heading="Every Device"
            problem={problemAt("devices")}
            list={{
              each: rows(),
              empty: "No Device has Notifications or an Offline Copy switched on.",
              row: (row) =>
                typeof row === "string" ? (
                  <Show when={byId(row)}>
                    {(device) => (
                      <DeviceRow
                        device={device()}
                        here={row === here}
                        changes={changes}
                        onRename={(name) => {
                          setSaid(null);
                          return rename(row, name);
                        }}
                        onRemove={(from) => remove(device(), from)}
                        under={<Show when={row === here}>{question("remove")}</Show>}
                      />
                    )}
                  </Show>
                ) : (
                  <SaidRow id={saidId} said={row.said} />
                ),
            }}
            below={
              <Show when={devices().length > 0}>
                <p class="settings-note">
                  Removing a Device switches off everything on it. It stays signed in: the sign-in
                  is Cloudflare Access's, and ends there.
                </p>
              </Show>
            }
          />
        </Show>
      </Show>
    </SettingsSection>
  );
}

/** This browser's own Notification switch, or why it has none. */
function ThisDevice(props: {
  listed: Device | undefined;
  pushKey: string | null;
  onSwitchOn: (key: string) => Promise<boolean>;
  onSwitchOff: () => Promise<boolean>;
}) {
  const title = "Notifications on this Device";
  return (
    <Show
      when={canNotify()}
      fallback={
        <SettingRow
          title={title}
          description="This browser cannot receive Notifications. On an iPhone or iPad, add Praxis to the Home Screen and open it from there."
        />
      }
    >
      <Show
        when={props.pushKey}
        fallback={
          <SettingRow
            title={title}
            description="This Deployment has no key to send Notifications with: the setup wizard makes one."
          />
        }
      >
        {(key) => (
          <SettingRow
            title={title}
            description={
              <>
                Told when the Agent leaves a Brief or a Review, in a Context whose Notifications are
                on <SettingsLink section="brief-and-review">in Brief and Review</SettingsLink>
              </>
            }
            labels
            control={(ids) => (
              <SwitchInput
                id={ids.id}
                aria-describedby={ids.describedBy}
                checked={props.listed?.notifications ?? false}
                onTurn={(on) => (on ? props.onSwitchOn(key()) : props.onSwitchOff())}
              />
            )}
          />
        )}
      </Show>
    </Show>
  );
}

/**
 * What clears the copy here once the person has said what becomes of the Unsent writes: which
 * control asked, the switch or this Device's Remove, and the control itself.
 */
type Asked = {
  by: "switch" | "remove";
  from: HTMLElement;
  switchOff: () => Promise<boolean>;
};

/**
 * What becomes of the Unsent writes kept beside the Offline Copy, asked before what clears it here
 * (section 8.8): named by its words, so it is read out as it takes the focus, by script alone.
 * Escape in it cancels it, as its Cancel does.
 */
function ClearingQuestion(props: {
  id: string;
  by: Asked["by"];
  onAnswer: (discard: boolean) => void;
  onCancel: () => void;
}) {
  const wordsId = createUniqueId();
  return (
    <fieldset
      ref={(question) => closedByEscape(question, () => props.onCancel())}
      id={props.id}
      class="clearing-copy"
      aria-labelledby={wordsId}
      tabindex="-1"
    >
      <p id={wordsId}>
        {props.by === "switch" ? "Switching off" : "Removing this Device"} clears the Offline Copy
        from this browser. {unsentKeptQuestion(unsent().length)}
      </p>
      <div class="held-change-actions">
        <button type="button" onClick={() => props.onAnswer(false)}>
          Keep Unsent writes
        </button>
        <button type="button" class="quiet" onClick={() => props.onAnswer(true)}>
          Discard them too
        </button>
        <button type="button" class="quiet" onClick={() => props.onCancel()}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}

/** What a removal said where its Device's row stood, and the row it stood before. */
type Said = { said: string; before: string | null };

function DeviceRow(props: {
  device: Device;
  here: boolean;
  changes: SectionChanges;
  onRename: (name: string) => Promise<boolean>;
  /** Remove it, given its Remove button. */
  onRemove: (from: HTMLElement) => Promise<boolean>;
  /** Under the row: what its Remove asks first. */
  under: JSX.Element;
}) {
  let removeButton!: HTMLButtonElement;
  const sending = () => props.changes.sending();
  return (
    <RecordRow
      testId="device-row"
      name={props.device.name}
      note={
        <>
          {props.here ? "This Device · " : ""}
          {switchedOn(props.device)} · Last seen{" "}
          <time datetime={props.device.seen}>{seenAt(props.device.seen)}</time>
        </>
      }
      act={
        <ChangeButton
          ref={removeButton}
          class="quiet"
          aria-label={`Remove ${props.device.name}`}
          sending={sending()}
          onPress={() => props.onRemove(removeButton)}
        >
          Remove
        </ChangeButton>
      }
      more={[]}
      under={props.under}
      sending={sending()}
      onRename={props.onRename}
    />
  );
}

/** What is switched on at a Device, as its row says. */
function switchedOn(device: Device): string {
  if (device.notifications && device.offline_copy) return "Notifications and Offline Copy";
  return device.notifications ? "Notifications" : "Offline Copy";
}

/** The day a Device was last seen, in the Device's own locale, with its year if not this one's. */
function seenAt(seen: string): string {
  const zone = deviceTimeZone();
  const year = (at: Date) =>
    new Intl.DateTimeFormat("en", { year: "numeric", timeZone: zone }).format(at);
  const at = new Date(seen);
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    ...(year(at) === year(new Date()) ? {} : { year: "numeric" }),
    timeZone: zone,
  }).format(at);
}

/** How many Devices there are, as the phone's list of sections shows it, or null unread. */
export async function devicesListed(): Promise<string | null> {
  const result = await callDeploymentTool("list_devices", {});
  return result.ok ? listedCount(result.value.items.length) : null;
}
