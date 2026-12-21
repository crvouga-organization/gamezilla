import { save } from './mobile';
import { escape, type Request } from './operation';

const build =
  '<label><input type="checkbox" name="build">Start an internal TestFlight build from main</label><details><summary>Older workflows only</summary><label><input type="checkbox" name="both">Allow Android distribution too if main cannot build iOS alone</label></details>';
const install =
  '<h3>Install on your iPhone</h3><ol><li>Wait for the Mobile workflow to finish and for Apple to process the build.</li><li>Under TestFlight → Internal Testing, make sure your group has the build and your email. <a target="_blank" href="https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/">How to add a build and testers</a></li><li>Install <a target="_blank" href="https://apps.apple.com/app/testflight/id899247664">TestFlight on iPhone</a>. Open the invitation on your phone, accept it and tap Install.</li></ol>';

const personalTeam = (team = '') => `
  <p>Open <a target="_blank" href="https://developer.apple.com/account#MembershipDetailsCard">Apple Developer → Membership details</a>. In the top right, select your own name. Scroll to <strong>Membership details</strong> and copy <strong>Team ID</strong>.</p>
  <label>Personal Team ID<input name="team" value="${escape(team)}" required pattern="[A-Z0-9]{10}" title="Enter exactly 10 uppercase letters or digits" placeholder="AB12345678" autocapitalize="characters" spellcheck="false"><small>Use exactly 10 uppercase letters or digits.</small></label>
  <details><summary>Membership still pending?</summary><p>Wait for Apple to activate your membership. If you already paid, avoid buying again. <a target="_blank" href="https://developer.apple.com/contact/topic/SC1101/subtopic/30006/solution/CONTACT.EML.GEN/details">Contact Apple about program enrollment</a>.</p></details>`;

function identifyTeam(data: Request<'identify-team'>) {
  const { bundle } = data;
  return `<h3>1. Find your personal team</h3>${personalTeam(data.team)}
    <details ${data.invalidBundle ? 'open' : ''}><summary>Bundle ID · <code>${escape(bundle)}</code></summary>
    <p>Keep this value for a new app. For an existing app, match its entry in <a target="_blank" href="https://developer.apple.com/account/resources/identifiers/list/bundleId">Bundle IDs</a>.</p>
    <label>Bundle ID<input name="bundle" pattern="[A-Za-z][A-Za-z0-9\\x2d]*(?:[.][A-Za-z0-9\\x2d]+)+" title="Use a reverse domain such as app.example.mobile" required value="${escape(bundle)}"></label></details>
    <button>Continue to Team Keys</button>`;
}

function savedUpload(data: Request<'check-credentials' | 'sign'>) {
  if (data.uploadError)
    return '<p role="alert">' + escape(data.uploadError) + '</p>';
  if (!data.attachment) return '';
  return `<p>Saved on this host · <code>${escape(data.attachment.name)}</code>
    <input type="hidden" name="_attachment" value="${escape(data.attachment.revision)}">
    <button name="_removeFile" value="yes" formnovalidate>Remove file</button></p>`;
}

function checkCredentials(data: Request<'check-credentials'>) {
  const { team, issuer = '', keyId = '' } = data;

  return `<h3>2. Connect your Apple team</h3>
    <p>Open <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">App Store Connect → Team Keys</a>. Select your personal account for team <code>${escape(team)}</code>. If prompted, request access and wait for approval.</p>
    <details ${issuer ? '' : 'open'}><summary>In Apple · get your team key</summary>
    <p>Already have this team’s key and its .p8 file? Skip to “Back here”. Otherwise choose <strong>Generate API Key</strong> or <strong>+</strong>.</p>
    <dl><dt>Name</dt><dd><code>${escape(data.brand)} CI</code></dd>
    <dt>Access</dt><dd>Choose <strong>Admin</strong> · covers every app on this team</dd></dl>
    <small>Click the name once, then press ⌘C or Ctrl+C.</small>
    <p>Click <strong>Generate</strong>, then <strong>Download API Key</strong>. Keep the original filename. Apple allows one download.</p></details>
    <h4>Apple credentials</h4>
    <label>Issuer ID<small>Copy <strong>Issuer ID</strong> above the <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">Team Keys list</a>. It has five groups separated by hyphens.</small>
    <input name="issuer" value="${escape(issuer)}" required pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" spellcheck="false"></label>
    ${savedUpload(data)}<label>Private key file (.p8)<small>Choose AuthKey_XXXXXXXXXX.p8 from Downloads. The filename supplies the Key ID.</small><input type="file" name="pem" accept=".p8" ${data.attachment ? '' : 'required'}></label>
    <details ${keyId ? 'open' : ''}><summary>Renamed the file?</summary><label>Key ID<small>Copy the Key ID from that key’s row in Apple.</small><input name="keyId" value="${escape(keyId)}" pattern="[A-Z0-9]{6,20}" title="Use 6 to 20 uppercase letters or digits" spellcheck="false"></label></details>
    <p>Next, review the account holder and apps. This check makes no changes.</p>
    <button>Check team and app</button> <button name="changeTeam" value="yes" formnovalidate>Change team and clear saved progress</button>`;
}

function review(t: Request<'confirm-registration'>) {
  const status = { prefix: t.registered, missing: t.missing ?? [] };
  const ready = status.prefix && !status.missing.length;
  const action = !status.prefix
    ? 'This ID is not listed on the selected team. Tools will register it and enable the required capabilities.'
    : ready
      ? 'Apple confirmed this bundle ID, Associated Domains and In-App Purchase. Continue to check the app record.'
      : 'Already registered. Tools will enable only ' +
        escape(status.missing.join(' and ')) +
        '.';
  return `<h3>3. Confirm your team and bundle ID</h3>
    <p><strong>${action}</strong> You can do this here. Leave Apple’s registration form blank.</p>
    ${t.evidence.startsWith('No certificate') ? '<p role="status">No certificate yet. Tools cannot verify the Team ID independently. Compare both accounts below before continuing.</p>' : ''}
    <dl><dt>Account holder</dt><dd><code>${escape(t.owner)}</code></dd>
    <dt>Team ID</dt><dd><code>${escape(t.team)}</code></dd>
    <dt>Bundle ID</dt><dd><code>${escape(t.bundle)}</code></dd></dl>
    <details><summary>How did Tools check the team?</summary><p>${escape(t.evidence)}</p>
    <p>For a first app, an empty certificate list is normal. You can confirm the team below without creating a certificate first.</p></details>
    <ol><li>Open <a target="_blank" href="https://developer.apple.com/account#MembershipDetailsCard">Membership details</a>. Select your own name and compare the Team ID above.</li>
    <li>In <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">Team Keys</a>, confirm you downloaded this key from your personal account. If you see your employer, stop and change teams.</li></ol>
    <label><input type="checkbox" name="verified" required>I verified my personal team and the exact bundle ID.</label>
    <button>${ready ? 'Continue to app record' : 'Register or update this bundle ID'}</button>
    <button name="changeTeam" value="yes" formnovalidate>Change team or bundle ID</button>
    <details><summary>Already registered it or need to use Apple’s form?</summary>
    <p>Search <a target="_blank" href="https://developer.apple.com/account/resources/identifiers/list/bundleId">Identifiers</a> first. If the ID exists, open it to check capabilities. Otherwise open <a target="_blank" href="https://developer.apple.com/account/resources/identifiers/bundleId/add/bundle">Register an App ID</a>. Click a code value once to select it, then copy.</p>
    <dl><dt>Description</dt><dd><code>${escape(t.brand ?? t.bundle)}</code></dd>
    <dt>App ID Prefix</dt><dd>Keep Apple’s default for this personal team.</dd>
    <dt>Bundle ID type</dt><dd>Explicit</dd><dt>Bundle ID</dt><dd><code>${escape(t.bundle)}</code></dd>
    <dt>Capabilities</dt><dd>Check <strong>Associated Domains</strong>. Leave <strong>In-App Purchase</strong> enabled. Keep other defaults.</dd></dl>
    <p>Click <strong>Continue → Register</strong> or save edits. Return here and check Apple again. If Apple says the ID is unavailable, check the team and existing IDs before choosing a different ID.</p>
    <a target="_blank" href="https://developer.apple.com/help/account/identifiers/register-an-app-id/">Apple’s registration guide</a></details>
    <button name="recheck" value="yes" formnovalidate>Check Apple again without making changes</button>`;
}
function register(t: Request<'register-app'>) {
  const bundle = escape(t.bundle);
  return `<h3>4. Create the app record</h3>
    <p>The bundle ID is registered. Apple still needs an app record before a build can be uploaded.</p>
    <ol><li>Open <a target="_blank" href="https://appstoreconnect.apple.com/apps">Apps in App Store Connect</a> under your personal account. Choose <strong>+ → New App</strong>.</li>
    <li>Click each code value once to select it. Press ⌘C or Ctrl+C, then paste it into Apple.
    <dl><dt>Platforms</dt><dd>iOS</dd><dt>Name</dt><dd><code>${escape(t.brand ?? t.bundle)}</code></dd><dt>Primary language</dt><dd>Choose the language of your listing.</dd><dt>Bundle ID</dt><dd><code>${bundle}</code></dd><dt>SKU</dt><dd><code>${bundle}.ios</code></dd></dl></li>
    <li>Click <strong>Create</strong> and return here. If creation is blocked, check <a target="_blank" href="https://appstoreconnect.apple.com/business">Business → Agreements</a> or <a target="_blank" href="https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/">Apple’s app record instructions</a>.</li></ol>
    <button>Check for the new app</button>`;
}

function sign(t: Request<'sign'>) {
  const { saved, appId } = t;
  const draft = t;
  return `<h3>5. Sign and distribute</h3>
    <p>For an iPhone test, choose a certificate, check <strong>Invite me</strong> and <strong>Start an internal TestFlight build</strong>, then review the GitHub changes.</p>
    <p>Found <a href="https://appstoreconnect.apple.com/apps/${encodeURIComponent(appId)}/testflight/ios" target="_blank">${escape(t.brand ?? t.bundle)} in TestFlight</a> · <code>${escape(t.bundle)}</code></p>
    <h4>Signing certificate</h4>
    <p>${saved ? 'This host has a signing backup for your team.' : 'For your first build, choose a new distribution certificate. The signing files stay in a private folder on this host.'} <a target="_blank" href="https://developer.apple.com/account/resources/certificates/list">Review Apple certificates</a>.</p>
    <label>Signing method<select name="sign" required>
    ${saved ? '<option value="reuse">Reuse the saved certificate</option>' : '<option value="">Choose a signing method</option>'}
    <option value="generate" ${saved ? 'disabled' : draft.sign === 'generate' ? 'selected' : ''}>Issue a new Apple Distribution certificate</option><option value="upload" ${draft.sign === 'upload' ? 'selected' : ''}>Use an existing .p12 file</option></select></label>
    <details ${draft.sign === 'upload' ? 'open' : ''}><summary>Only for an existing .p12 file</summary>
    ${savedUpload(t)}<label>Certificate<input type="file" name="cert" accept=".p12"></label><label>Certificate password<input type="password" name="password"></label></details>
    ${internalTesting(t.owner, draft.group)}
    <details><summary>What gets saved to GitHub?</summary><p>Replace ${escape(t.secrets.join(', '))} and ${escape(t.variables.join(', '))} in mobile-internal, the production app prefix and the repository bundle ID.</p></details>`;
}

function internalTesting(owner: string, group = 'Internal') {
  return `<h4>Internal testing</h4>
    <label><input type="checkbox" name="invite">Invite me to test on my iPhone</label>
    <details ${group !== 'Internal' ? 'open' : ''}><summary>Tester · ${escape(owner) || 'Enter your email'} · ${escape(group)}</summary>
    <p>Use an email listed in <a target="_blank" href="https://appstoreconnect.apple.com/access/users">Users and Access</a>. A new group gets automatic distribution.</p>
    <label>Tester email<input type="email" name="email" pattern="[^@ ]+@[^@ ]+[.][^@ ]+" title="Enter a full email address listed in Users and Access" value="${escape(owner)}"></label>
    <label>Internal group<input name="group" value="${escape(group)}" maxlength="64"></label></details>`;
}

type Apple = Request<
  | 'identify-team'
  | 'check-credentials'
  | 'confirm-registration'
  | 'register-app'
  | 'sign'
  | 'reuse-signing'
>;
export function appleSetup(task: Apple) {
  const change =
    '<button name="changeTeam" value="yes" formnovalidate>Change team and clear saved progress</button>';
  if (task.task === 'reuse-signing')
    return (
      personalTeam(task.team) +
      build +
      '<button>Verify settings and continue</button>'
    );
  const step = {
    'identify-team': 1,
    'check-credentials': 2,
    'confirm-registration': 3,
    'register-app': 4,
    sign: 5,
  }[task.task];
  const checkpoint = 'checkpoint' in task ? task.checkpoint : undefined;
  const progress =
    `${
      `<small>Step ${step}` +
      ' of 5</small><progress aria-label="TestFlight setup" value="'
    }${step}` +
    '" max="5"></progress>' +
    (checkpoint
      ? '<p><strong>Saved on this host</strong> · ' +
        escape(checkpoint.step) +
        ' · <code>' +
        escape(checkpoint.bundle) +
        '</code></p>'
      : '');
  switch (task.task) {
    case 'identify-team':
      return progress + identifyTeam(task);
    case 'check-credentials':
      return progress + checkCredentials(task);
    case 'confirm-registration':
      return progress + review(task);
    case 'register-app':
      return progress + register(task) + change;
    case 'sign':
      return progress + sign(task) + build + save + change;
  }
}
export function distribution(data: Request<'distribution'>) {
  const verification =
    data.signing.source === 'existing'
      ? '<p>Saved signing settings found.</p>'
      : '<p>Signing configuration verified. ' +
        escape(data.signing.invitation) +
        '</p><p><a href="https://appstoreconnect.apple.com/apps/' +
        encodeURIComponent(data.signing.appId) +
        '/testflight/ios">Open TestFlight builds</a></p>';
  const status = {
    requested: '<p>Build requested.</p>',
    unconfirmed:
      '<p>Build request unconfirmed. Check Actions before retrying. Older workflows require allowing both internal jobs.</p>',
    skipped: '',
  };
  return (
    verification +
    status[data.result] +
    '<a href="https://github.com/' +
    escape(data.repo) +
    '/actions/workflows/mobile.yml">Check Mobile runs</a>' +
    (data.result === 'requested'
      ? install
      : '<p>Check the workflow before starting a new build.</p>')
  );
}
