import { save } from './mobile';
import { escape, type Request } from './operation';

const build =
  '<label><input type="checkbox" name="build">Start an internal TestFlight build from main</label><details><summary>Older workflows only</summary><label><input type="checkbox" name="both">Allow Android distribution too if main cannot build iOS alone</label></details>';
const install =
  '<h3>Install on your iPhone</h3><ol><li>Wait for the Mobile workflow to finish and for Apple to process the build.</li><li>Under TestFlight → Internal Testing, make sure your group has the build and your email. <a target="_blank" href="https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/">How to add a build and testers</a></li><li>Install <a target="_blank" href="https://apps.apple.com/app/testflight/id899247664">TestFlight on iPhone</a>. Open the invitation on your phone, accept it and tap Install.</li></ol>';

const personalTeam = `
  <p>Open <a target="_blank" href="https://developer.apple.com/account#MembershipDetailsCard">Apple Developer → Membership details</a>. In the top right, select your own name. Scroll to <strong>Membership details</strong> and copy <strong>Team ID</strong>.</p>
  <label>Personal Team ID<input name="team" required pattern="[A-Z0-9]{10}" title="Enter exactly 10 uppercase letters or digits" placeholder="AB12345678" autocapitalize="characters" spellcheck="false"><small>Use exactly 10 uppercase letters or digits.</small></label>
  <details><summary>Membership still pending?</summary><p>Wait for Apple to activate your membership. If you already paid, avoid buying again. <a target="_blank" href="https://developer.apple.com/contact/topic/SC1101/subtopic/30006/solution/CONTACT.EML.GEN/details">Contact Apple about program enrollment</a>.</p></details>`;

function identifyTeam(data: Request<'identify-team'>) {
  const bundle = data.bundle;
  return `<h3>1. Find your personal team</h3>${personalTeam}
    <details><summary>Bundle ID · <code>${escape(bundle)}</code></summary>
    <p>Keep this value for a new app. For an existing app, match its entry in <a target="_blank" href="https://developer.apple.com/account/resources/identifiers/list/bundleId">Bundle IDs</a>.</p>
    <label>Bundle ID<input name="bundle" pattern="[A-Za-z][A-Za-z0-9\\x2d]*(?:[.][A-Za-z0-9\\x2d]+)+" title="Use a reverse domain such as app.example.mobile" required value="${escape(bundle)}"></label></details>
    <button>Continue to Team Keys</button>`;
}

function checkCredentials(data: Request<'check-credentials'>) {
  return `<h3>2. Connect App Store Connect</h3>
    <p>Team <code>${escape(data.team)}</code></p>
    <ol>
      <li>Open <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">Users and Access → Integrations → App Store Connect API</a>. Check that your personal account is selected here too.</li>
      <li>Choose <strong>Team Keys</strong>. If you see <strong>Request Access</strong>, submit the request and wait for approval.</li>
      <li>Use a team key whose private file you have. Otherwise click <strong>Generate API Key</strong> or <strong>+</strong>. Name it <code>${escape(data.brand)} CI</code>, select <strong>Admin</strong> and click <strong>Generate</strong>. This grants access to every app on the selected team.</li>
      <li>Click <strong>Download API Key</strong> beside the new key. Apple offers this download once. Keep the original filename.</li>
    </ol>
    <label>Issuer ID<input name="issuer" required pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" spellcheck="false"></label>
    <small>Copy the UUID above the list on the <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">Team Keys page</a>. It is different from the 10-character Team ID.</small>
    <label>Private key file (.p8)<input type="file" name="pem" accept=".p8" required></label>
    <details><summary>Renamed the file?</summary><label>Key ID<input name="keyId" pattern="[A-Z0-9]{6,20}" title="Use 6 to 20 uppercase letters or digits" spellcheck="false"></label><small>Copy Key ID from the same key’s row. Leave blank for AuthKey_XXXXXXXXXX.p8.</small></details>
    <p>This check reads the account holder and existing apps. You will review them before any changes.</p>
    <button>Check team and app</button> <button name="changeTeam" value="yes" formnovalidate>Change team</button>`;
}

function review(t: Request<'confirm-registration'>) {
  return (
    '<h3>3. Confirm Apple team</h3><p>Account holder ' +
    escape(t.owner) +
    ' · ' +
    escape(t.team) +
    '</p><p>' +
    escape(t.evidence) +
    '</p>' +
    '<p>Register <strong>' +
    escape(t.bundle) +
    '</strong> if missing and enable Associated Domains and In-App Purchase. Review <a href="https://developer.apple.com/account/resources/identifiers/list/bundleId" target="_blank">registered bundle IDs</a>.</p>' +
    '<label><input type="checkbox" name="verified" required>I checked that this is my personal team and the bundle ID is correct.</label><button>Register or update this bundle ID</button><button name="changeTeam" value="yes" formnovalidate>Change team</button>'
  );
}
function register(t: Request<'register-app'>) {
  const bundle = escape(t.bundle);
  return `<h3>4. Create the app record</h3>
    <p>The bundle ID is registered. Apple still needs an app record before a build can be uploaded.</p>
    <ol><li>Open <a target="_blank" href="https://appstoreconnect.apple.com/apps">Apps in App Store Connect</a> under your personal account. Choose <strong>+ → New App</strong>.</li>
    <li>Select <strong>iOS</strong>, choose the primary language and enter these values.
    <dl><dt>Name</dt><dd><code>${escape(t.brand)}</code></dd><dt>Bundle ID</dt><dd><code>${bundle}</code></dd><dt>SKU</dt><dd><code>${bundle}.ios</code></dd></dl></li>
    <li>Click <strong>Create</strong> and return here. If creation is blocked, check <a target="_blank" href="https://appstoreconnect.apple.com/business">Business → Agreements</a> or <a target="_blank" href="https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/">Apple’s app record instructions</a>.</li></ol>
    <button>Check for the new app</button>`;
}

function sign(t: Request<'sign'>) {
  const saved = t.saved;
  return `<h3>Sign and distribute</h3>
    <p>Found <a href="https://appstoreconnect.apple.com/apps/${encodeURIComponent(t.appId)}/testflight/ios" target="_blank">${escape(t.brand)} in TestFlight</a> · <code>${escape(t.bundle)}</code></p>
    <h4>Signing certificate</h4>
    <p>${saved ? 'This host has a signing backup for your team.' : 'For your first build, choose a new distribution certificate. The signing files stay in a private folder on this host.'} <a target="_blank" href="https://developer.apple.com/account/resources/certificates/list">Review Apple certificates</a>.</p>
    <label>Signing method<select name="sign" required>
    ${saved ? '<option value="reuse">Reuse the saved certificate</option>' : '<option value="" selected>Choose a signing method</option>'}
    <option value="generate">Issue a new Apple Distribution certificate</option><option value="upload">Use an existing .p12 file</option></select></label>
    <details><summary>Only for an existing .p12 file</summary>
    <label>Certificate<input type="file" name="cert" accept=".p12"></label><label>Certificate password<input type="password" name="password"></label></details>
    <h4>Internal testing</h4>
    <label><input type="checkbox" name="invite">Invite me to test on my iPhone</label>
    <details><summary>Tester · ${escape(t.owner) || 'Enter your email'} · Internal</summary>
    <p>Use an email listed in <a target="_blank" href="https://appstoreconnect.apple.com/access/users">Users and Access</a>. A new group gets automatic distribution.</p>
    <label>Tester email<input type="email" name="email" pattern="[^@ ]+@[^@ ]+[.][^@ ]+" title="Enter a full email address listed in Users and Access" value="${escape(t.owner)}"></label>
    <label>Internal group<input name="group" value="Internal" maxlength="64"></label></details>
    <details><summary>What gets saved to GitHub?</summary><p>Replace ${escape(t.secrets.join(', '))} and ${escape(t.variables.join(', '))} in mobile-internal, the production app prefix and the repository bundle ID.</p></details>`;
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
  switch (task.task) {
    case 'identify-team':
      return identifyTeam(task);
    case 'check-credentials':
      return checkCredentials(task);
    case 'confirm-registration':
      return review(task);
    case 'register-app':
      return register(task);
    case 'sign':
      return sign(task) + build + save;
    case 'reuse-signing':
      return (
        personalTeam + build + '<button>Verify settings and continue</button>'
      );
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
