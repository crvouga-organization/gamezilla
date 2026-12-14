import { escape, type Request } from './operation';
export const save =
  '<h4>Save to GitHub</h4><label><input type="checkbox" name="protect">For first-time setup, create any missing mobile environments and restrict deployments to main</label><label><input type="checkbox" name="save" required>Apply these changes, including replacing the indicated GitHub settings</label><button>Apply configuration</button>';

export function connection(data: Request<'connect-repository'>) {
  const options = data.testFlight
    ? '<fieldset><legend>What do you need?</legend><label><input type="radio" name="scope" value="ios" checked>Set up TestFlight for the first time or change signing</label><label><input type="radio" name="scope" value="reuse">Start another build with saved credentials</label></fieldset>'
    : '';
  return (
    options +
    '<p>Continue with the GitHub account on this machine. This step only checks the repository.</p><details><summary>Use a different GitHub account</summary><p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank">Create a fine-grained token</a> for this repository with access to Actions, environments, secrets and variables.</p><label>Temporary GitHub token<input name="github" type="password" autocomplete="off"></label></details><button>Check repository and continue</button>'
  );
}
export function appLinks(data: Request<'app-links'>) {
  return `<h3>1. Find the Play signing certificate</h3>
        <p>Use <a target="_blank" href="https://support.google.com/googleplay/android-developer/answer/16641489">Google’s SHA-256 instructions</a>. In Play Console select <code>${escape(data.packageId)}</code>, then go to Test and release → App integrity → App signing.</p>
        <h3>2. Copy the SHA-256 fingerprint</h3><p>Use the <strong>App signing key certificate</strong> section. The upload key is a separate certificate.</p>
        <label>SHA-256 fingerprint<input name="fingerprint" pattern="(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2}(?:, *(?:[0-9a-fA-F]{2}:){31}[0-9a-fA-F]{2})*" title="Enter 32 colon-separated hex bytes per fingerprint" required placeholder="AA:BB:…" spellcheck="false"></label><small>For multiple certificates, separate fingerprints with commas.</small>
        <label><input type="checkbox" name="save" required>Replace PLAY_APP_SIGNING_CERTIFICATES in production</label><button>Save fingerprints</button>`;
}
export function androidSetup(data: Request<'android'>) {
  return (
    '<h3>1. Choose an upload key</h3><p>Android package <code>' +
    escape(data.packageId) +
    '</code>. For a first release, create a new key. For later releases, reuse the backup on this host.</p>' +
    '<label>Upload key<select name="key"><option value="">Keep existing GitHub settings</option><option value="generate">Create a new upload key</option><option value="reuse">Reuse host backup</option></select></label>' +
    '<details><summary>Reuse or replace an existing key</summary><label>Keystore password if the backup has no saved password<input type="password" name="password"></label>' +
    '<label><input type="checkbox" name="replace">Replace existing GitHub upload credentials</label></details><h3>2. Prepare the release</h3>' +
    '<label><input type="checkbox" name="build">Build and sign the first release bundle using the selected key</label>' +
    '<details><summary>Optional · Automate future Google Play uploads</summary><p><a target="_blank" href="https://console.cloud.google.com/projectcreate">Create a dedicated Google Cloud project</a> or copy its ID from <a target="_blank" href="https://console.cloud.google.com/cloud-resource-manager">Manage resources</a>. Use host Application Default Credentials or a short-lived Google OAuth access token.</p>' +
    '<label>Project ID<input name="project" pattern="[a-z][a-z0-9\\x2d]{4,28}[a-z0-9]" title="Use 6 to 30 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit." value="' +
    escape(data.namespace) +
    '-mobile-play"></label><label>Google access token<input name="google" type="password"></label>' +
    '<label><input type="checkbox" name="create">Create this project using gcloud</label>' +
    '<label><input type="checkbox" name="apply">Apply the Play Publisher OpenTofu configuration to this project, including workload identity and GitHub variables for internal and production releases</label></details>' +
    save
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
