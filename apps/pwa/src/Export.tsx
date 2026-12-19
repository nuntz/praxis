import { type ContextListing, exportZip, exportZipName } from "@praxis/domain";
import { createSignal } from "solid-js";
import { ChangeButton, Problem, SettingRow, SettingsGroup } from "./design/SettingRows.tsx";
import type { SectionChanges } from "./SettingsSection.tsx";
import { callDeploymentTool } from "./tools.ts";

/** Hand the person a file to keep, as the browser saves a download. */
export function download(blob: Blob, name: string): void {
  const address = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  // Some browsers, Safari on iOS among them, read the file after the click is handled, so its
  // address is kept a while rather than let go at once.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}

/**
 * Making an Export, in the Deployment's settings (section 8.6): the whole Deployment, every
 * Context in it, as a zip of Praxis's own JSON files the person keeps. Only their hand makes one.
 */
export function ExportSettings(props: { changes: SectionChanges }) {
  const [made, setMade] = createSignal<string | null>(null);
  return (
    <SettingsGroup
      heading="Export"
      region="export"
      problem={props.changes.problemAt("export")}
      below={<ExportMade name={made()} />}
    >
      <SettingRow
        title="The whole Deployment, as a zip"
        description="Every Context in it, retired ones too: the Journal with its Versions, the Trash and the Run records. Never a Conversation or a key. It is not encrypted, and once downloaded it is yours: Praxis cannot reach it."
        control={() => <MakeExport changes={props.changes} at="export" onMade={setMade} />}
      />
    </SettingsGroup>
  );
}

/**
 * The button that makes an Export and hands it to the person as a download, through its section's
 * changes, which say at `at` what stood in the way if it could not. `onMade` is given the file's
 * name once it is handed over, for `ExportMade` to say, and null as another is asked for. Offered
 * in the settings, and before a Context is deleted.
 */
export function MakeExport(props: {
  changes: SectionChanges;
  at: string;
  onMade: (name: string | null) => void;
  quiet?: boolean;
}) {
  const [making, setMaking] = createSignal(false);

  async function make() {
    props.onMade(null);
    setMaking(true);
    const made = await props.changes.change(props.at, () => callDeploymentTool("make_export", {}));
    setMaking(false);
    if (made === null) return;
    const name = exportZipName(made);
    download(new Blob([exportZip(made)], { type: "application/zip" }), name);
    props.onMade(name);
  }

  return (
    <ChangeButton
      classList={{ quiet: props.quiet === true }}
      sending={props.changes.sending()}
      onPress={make}
    >
      {making() ? "Making the Export…" : "Make an Export"}
    </ChangeButton>
  );
}

/**
 * That an Export is made, by its file's name (section 8.6), drawn empty before, so a screen reader
 * hears it come. Never "downloaded": Praxis cannot know that the browser kept the file.
 */
export function ExportMade(props: { name: string | null }) {
  return (
    <p class="settings-said" role="status">
      {props.name === null ? "" : `The Export is made: ${props.name}.`}
    </p>
  );
}

/**
 * Restoring an Export or a Backup (section 10.2), offered in place of making the first Context:
 * the zip, as downloaded or as kept in the bucket, comes back whole into this Deployment, which
 * holds nothing yet. Only the person's hand restores one, and only during setup. It sends through
 * the changes it shares with making the first Context, so each holds the other while it is out.
 */
export function RestoreExport(props: {
  changes: SectionChanges;
  onRestored: (contexts: ContextListing[]) => void;
}) {
  const { change, sending, problemAt, say } = props.changes;
  const [restoring, setRestoring] = createSignal(false);

  async function restore(event: SubmitEvent) {
    event.preventDefault();
    const picked = new FormData(event.currentTarget as HTMLFormElement).get("file");
    if (!(picked instanceof File) || picked.size === 0) {
      say("restore-export", "Choose the Export's zip first.");
      return;
    }
    setRestoring(true);
    const restored = await change("restore-export", async () =>
      callDeploymentTool("restore_export", { file: await base64Of(picked) }),
    );
    setRestoring(false);
    if (restored !== null) props.onRestored(restored.record.contexts);
  }

  return (
    <form
      class="new-context"
      aria-label="Restore an Export"
      onSubmit={(event) => void restore(event)}
    >
      <h2>Or restore an Export</h2>
      <p class="settings-note">
        Everything an Export or a Backup holds comes back here, every Context in it, while this
        Deployment holds nothing yet. Each Connection comes back ended, to be made again here.
      </p>
      <label>
        Export or Backup
        <input name="file" type="file" accept=".zip,application/zip" required />
      </label>
      <ChangeButton class="quiet" sending={sending()}>
        {restoring() ? "Restoring…" : "Restore it"}
      </ChangeButton>
      <Problem message={problemAt("restore-export")} />
    </form>
  );
}

/** A file's bytes in base64, as `restore_export` takes the zip. */
async function base64Of(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  // In parts, since a call is given only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(text);
}
