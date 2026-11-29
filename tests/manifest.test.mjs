import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const manifestUrl = new URL("../manifest.json", import.meta.url);
const packageUrl = new URL("../package.json", import.meta.url);
const backgroundUrl = new URL("../background.js", import.meta.url);
const headerControlsUpdatesUrl = new URL(
  "../updates/header-controls.json",
  import.meta.url,
);

test("the standard manifest includes the header controls experiment", async () => {
  const manifest = JSON.parse(await readFile(manifestUrl, "utf8"));
  const packageJson = JSON.parse(await readFile(packageUrl, "utf8"));
  const gecko = manifest.browser_specific_settings?.gecko;

  assert.equal(manifest.version, packageJson.version);
  assert.equal(manifest.experiment_apis.notesHeader.schema, "experiments/notesHeader/schema.json");
  assert.equal(manifest.theme_experiment, undefined);
  assert.equal(gecko?.strict_max_version, "154.*");
  assert.equal(gecko?.update_url, undefined);
  assert.equal(manifest.browser_action.default_label, "__MSG_refreshNotes__");
  assert.deepEqual(manifest.browser_action.allowed_spaces, ["mail"]);
});

test("the runtime toggles the notes header experiment", async () => {
  const background = await readFile(backgroundUrl, "utf8");
  assert.match(background, /browser\.notesHeader\.setNoteMode\(tabId, appleNote\)/);
});

test("legacy Header Controls updates migrate to the standard XPI", async () => {
  const [updatesText, packageText] =
    await Promise.all([
      readFile(headerControlsUpdatesUrl, "utf8"),
      readFile(packageUrl, "utf8"),
    ]);
  const updates = JSON.parse(updatesText);
  const packageJson = JSON.parse(packageText);
  const update = updates.addons["iOSNotes@siliconvenice.net"].updates.at(-1);

  assert.equal(update.version, packageJson.version);
  assert.equal(
    update.update_link,
    `https://github.com/ecxod/iOS-IMAP-Notes/releases/download/v${packageJson.version}/thunderbird-ios-imap-notes-${packageJson.version}.xpi`,
  );
  assert.match(update.update_link, /^https:\/\//);
  assert.match(update.update_hash, /^sha256:[0-9a-f]{64}$/);
});
