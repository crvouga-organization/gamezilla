import { escape, type Request } from './operation';
export const save =
  '<h4>Save to GitHub</h4><label><input type="checkbox" name="protect">For first-time setup, create any missing mobile environments and restrict deployments to main</label><label><input type="checkbox" name="save" required>Apply these changes, including replacing the indicated GitHub settings</label><button>Apply configuration</button>';

export function connection(data: Request<'connect-repository'>) {
  const options = data.testFlight
    ? '<fieldset><legend>What do you need?</legend><label><input type="radio" name="scope" value="ios" checked>Set up TestFlight, resume saved progress or change signing</label><label><input type="radio" name="scope" value="reuse">Start another build with saved credentials</label></fieldset>'
    : '';
  return (
    options +
    '<h2>Connect to GitHub</h2><p>Use the account signed in on this host to check the repository and load your draft. This step only reads settings.</p><details><summary>Use a different GitHub account</summary><p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank">Create a fine-grained token</a> and select your personal repository. Grant access to Actions, environments, secrets and variables. Generate the token, then paste it below.</p><label>Temporary GitHub token<input name="github" type="password" autocomplete="off"></label></details><button>Check repository and continue</button>'
  );
}
export function appLinks(data: Request<'app-links'>) {
  return `<h3>1. Find the Play signing certificate</h3>
        <p>Use <a target="_blank" href="https://support.google.com/googleplay/android-developer/answer/16641489">Google’s SHA-256 instructions</a>. Open <a target="_blank" href="https://play.google.com/console/">Play Console</a>. Search for <code>${escape(data.packageId)}</code>, then go to Test and release → App integrity → App signing.</p>
        <h3>2. Copy the SHA-256 fingerprint</h3><p>Under <strong>App signing key certificate</strong>, copy the SHA-256 certificate fingerprint. Skip the upload key section.</p>
        <label>SHA-256 fingerprint<input name="fingerprint" value="${escape(data.fingerprint ?? '')}" pattern="(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2}(?:, *(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2})*" title="Enter 32 colon-separated hex bytes per fingerprint" required placeholder="AA:BB:…" spellcheck="false"></label><small>For multiple certificates, separate fingerprints with commas.</small>
        <label><input type="checkbox" name="save" required>Replace PLAY_APP_SIGNING_CERTIFICATES in production</label><button>Save fingerprints</button>`;
}
export function androidSetup(data: Request<'android'>) {
  const backup = data.backup ?? false;
  const draft = data;
  const key = backup ? 'reuse' : 'generate';
  const selected = draft.key === key || (backup && draft.key === 'generate');
  return (
    `<h3>1. Choose an upload key</h3><p>Android package <code>${escape(data.packageId)}</code></p>
    <label>Upload key<select name="key">
      <option value="">Keep existing GitHub settings</option>
      <option value="${key}" ${selected ? 'selected' : ''}>${backup ? 'Reuse host backup' : 'Create a new upload key'}</option>
    </select></label>` +
    (backup
      ? '<p>Backup found. Choose Reuse host backup to sign a build with it.</p>'
      : '<p>No backup on this host. Only create a key for a new app.</p>') +
    '<details><summary>Reuse or replace an existing key</summary><label>Keystore password if the backup has no saved password<input type="password" name="password"></label>' +
    '<label><input type="checkbox" name="replace">Replace existing GitHub upload credentials</label></details><h3>2. Prepare the release</h3>' +
    '<label><input type="checkbox" name="build">Build and sign the first release bundle using the selected key</label>' +
    playProject(data) +
    save
  );
}

function playProject(data: Request<'android'>) {
  const draft = data;
  return (
    `<details ${draft.project && draft.project !== data.namespace + '-mobile-play' ? 'open' : ''}><summary>Optional · Automate future Google Play uploads</summary>
    <p>For a first bundle you can skip this section. To automate uploads, open <a target="_blank" href="https://console.cloud.google.com/projectcreate">New Project</a>. Click a value to select it, then copy and paste.</p>
    <dl><dt>Project name</dt><dd><code>${escape(data.brand ?? data.namespace)} Play</code></dd><dt>Suggested ID</dt><dd><code>${escape(data.namespace)}-mobile-play</code></dd></dl>
    <p>Copy the actual <strong>Project ID</strong> from <a target="_blank" href="https://console.cloud.google.com/cloud-resource-manager">Manage resources</a>. If you created it there, leave “Create this project” unchecked.</p>` +
    '<label>Project ID<input name="project" pattern="[a-z][a-z0-9\\x2d]{4,28}[a-z0-9]" title="Use 6 to 30 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit." value="' +
    escape(draft.project ?? data.namespace + '-mobile-play') +
    '"></label><label>Google access token<small>Leave blank to use Application Default Credentials on this host. Otherwise paste a short-lived OAuth token.</small><input name="google" type="password"></label>' +
    '<label><input type="checkbox" name="create">Create this project using gcloud</label>' +
    '<label><input type="checkbox" name="apply">Apply the Play Publisher OpenTofu configuration to this project, including workload identity and GitHub variables for internal and production releases</label></details>'
  );
}
export function androidResult(data: Request<'android-result'>) {
  return (
    '<p>Android configuration saved for ' +
    escape(data.packageId) +
    '.</p>' +
    (data.email
      ? '<p>Invite ' +
        escape(data.email) +
        ' under Users and permissions with release access to testing tracks.</p>'
      : '') +
    (data.hasBundle
      ? '<p>Download the bundle below. In Play Console, choose the app and go to Test and release → Testing → Internal testing → Create new release. <a target="_blank" href="https://support.google.com/googleplay/android-developer/answer/9859348">Google’s release instructions</a>.</p>'
      : '')
  );
}
