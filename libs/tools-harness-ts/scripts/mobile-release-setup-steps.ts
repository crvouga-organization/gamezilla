// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';
import {
  appleClient,
  configureIdentifier,
  confirmAppleTeam,
  findApp,
} from './mobile-release-asc-check';
import {
  MOBILE_RELEASE_SPEC as spec,
  updateIdentityAppleBundleId,
  MOBILE_VALIDATORS as validate,
} from './mobile-release-config';
import { internal, type Project, protect } from './mobile-release-setup-io';
import { backup, signing } from './mobile-release-signing';
import { prepareTester } from './mobile-release-testflight';
import type { Draft } from './mobile-setup/progress';

export const personalTeam = (team = '') => `
  <p>Open <a target="_blank" href="https://developer.apple.com/account#MembershipDetailsCard">Apple Developer → Membership details</a>. In the top right, select your own name. Scroll to <strong>Membership details</strong> and copy <strong>Team ID</strong>.</p>
  <label>Personal Team ID<input name="team" value="${escape(team)}" required pattern="[A-Z0-9]{10}" title="Enter exactly 10 uppercase letters or digits" placeholder="AB12345678" autocapitalize="characters" spellcheck="false"><small>Use exactly 10 uppercase letters or digits.</small></label>
  <details><summary>Membership still pending?</summary><p>Wait for Apple to activate your membership. If you already paid, avoid buying again. <a target="_blank" href="https://developer.apple.com/contact/topic/SC1101/subtopic/30006/solution/CONTACT.EML.GEN/details">Contact Apple about program enrollment</a>.</p></details>`;

export function iosForm(p: Project, draft: Draft = {}) {
  const identity = p.identity;
  const bundle =
    draft.bundle ??
    (validate.appleBundleId(identity.appleBundleId)
      ? 'app.' + identity.namespace + '.mobile'
      : identity.appleBundleId);
  return `<h3>1. Find your personal team</h3>${personalTeam(draft.team)}
    <details ${draft.bundle && validate.appleBundleId(draft.bundle) ? 'open' : ''}><summary>Bundle ID · <code>${escape(bundle)}</code></summary>
    <p>Keep this value for a new app. For an existing app, match its entry in <a target="_blank" href="https://developer.apple.com/account/resources/identifiers/list/bundleId">Bundle IDs</a>.</p>
    <label>Bundle ID<input name="bundle" pattern="[A-Za-z][A-Za-z0-9\\x2d]*(?:[.][A-Za-z0-9\\x2d]+)+" title="Use a reverse domain such as app.example.mobile" required value="${escape(bundle)}"></label></details>
    <button>Continue to Team Keys</button>`;
}

export function keyForm(p: Project, team: string, issuer = '', keyId = '') {
  return `<h3>2. Connect your Apple team</h3>
    <p>Open <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">App Store Connect → Team Keys</a>. Select your personal account for team <code>${escape(team)}</code>. If prompted, request access and wait for approval.</p>
    <details ${issuer ? '' : 'open'}><summary>In Apple · get your team key</summary>
    <p>Already have this team’s key and its .p8 file? Skip to “Back here”. Otherwise choose <strong>Generate API Key</strong> or <strong>+</strong>.</p>
    <dl><dt>Name</dt><dd><code>${escape(p.identity.brandName)} CI</code></dd>
    <dt>Access</dt><dd>Choose <strong>Admin</strong> · covers every app on this team</dd></dl>
    <small>Click the name once, then press ⌘C or Ctrl+C.</small>
    <p>Click <strong>Generate</strong>, then <strong>Download API Key</strong>. Keep the original filename. Apple allows one download.</p></details>
    <h4>${issuer ? 'Resume with your original .p8 file' : 'Back here'}</h4>
    <label>Issuer ID<small>Copy <strong>Issuer ID</strong> above the <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">Team Keys list</a>. It has five groups separated by hyphens.</small>
    <input name="issuer" value="${escape(issuer)}" required pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" spellcheck="false"></label>
    <label>Private key file (.p8)<small>Choose AuthKey_XXXXXXXXXX.p8 from Downloads. The filename supplies the Key ID.</small><input type="file" name="pem" accept=".p8" required></label>
    <details ${keyId ? 'open' : ''}><summary>Renamed the file?</summary><label>Key ID<small>Copy the Key ID from that key’s row in Apple.</small><input name="keyId" value="${escape(keyId)}" pattern="[A-Z0-9]{6,20}" title="Use 6 to 20 uppercase letters or digits" spellcheck="false"></label></details>
    <p>Next, review the account holder and apps. This check makes no changes.</p>
    <button>Check team and app</button> <button name="changeTeam" value="yes" formnovalidate>Change team and clear saved progress</button>`;
}

async function upload(data: FormData, name: string) {
  const file = data.get(name);
  if (!file || typeof file === 'string' || !file.size || file.size > 262144)
    throw new SetupError(
      'Choose a nonempty key or certificate file under 256 KiB.'
    );
  return { bytes: Buffer.from(await file.arrayBuffer()), name: file.name };
}

export async function inspectTeam(p: Project, data: FormData) {
  const { team, issuer, file, keyId, bundle } = await keyInput(data);
  try {
    const apple = appleClient(keyId, issuer, file.bytes);
    const owners = await apple.list(
      'users?filter[roles]=ACCOUNT_HOLDER&fields[users]=username'
    );
    const owner = owners[0]?.attributes['username'];
    if (typeof owner !== 'string' || !owner)
      throw new SetupError(
        'Apple did not return the account holder. Check your personal Team Key permissions under Users and Access.'
      );
    let evidence = '';
    await confirmAppleTeam(apple, team, async (note) => {
      evidence = note;
      return true;
    });
    const matches = await apple.list(
      'apps?filter[name]=' + encodeURIComponent(p.identity.brandName)
    );
    const existing = matches.find(
      (row) => row.attributes['name'] === p.identity.brandName
    )?.attributes['bundleId'];
    if (existing && existing !== bundle)
      throw new SetupError(
        'An app with this name exists. Check its bundle ID in App Store Connect.'
      );
    return {
      apple,
      team,
      issuer,
      keyId,
      bundle,
      pem: file.bytes,
      evidence,
      owner,
    };
  } catch (error) {
    if (error instanceof SetupError) throw error;
    throw new SetupError(
      'Could not verify this team. Check Team ID, signing certificate ownership, key permissions, issuer and .p8 in the personal account.'
    );
  }
}

type Team = Awaited<ReturnType<typeof inspectTeam>>;
export async function checkBundle(t: Pick<Team, 'apple' | 'bundle'>) {
  const rows = await t.apple.list(
    'bundleIds?filter[identifier]=' + encodeURIComponent(t.bundle)
  );
  const match = rows[0];
  if (!match) return { prefix: '', missing: [] };
  if (
    rows.length !== 1 ||
    match.attributes['identifier'] !== t.bundle ||
    match.attributes['platform'] === 'MAC_OS'
  )
    throw new SetupError(
      'Apple returned a different or incompatible identifier. Check the explicit iOS Bundle ID and team.'
    );
  const prefix = match.attributes['seedId'];
  if (typeof prefix !== 'string' || validate.appleTeamId(prefix))
    throw new SetupError(
      'Apple has not returned a valid App ID prefix. Check the registered identifier in Apple Developer.'
    );
  const enabled = await t.apple.list(
    'bundleIds/' +
      encodeURIComponent(match.id) +
      '/bundleIdCapabilities?limit=200'
  );
  const has = (type: string) =>
    enabled.some((row) => row.attributes['capabilityType'] === type);
  const missing = [];
  if (!has('ASSOCIATED_DOMAINS')) missing.push('Associated Domains');
  if (!has('IN_APP_PURCHASE')) missing.push('In-App Purchase');
  return { prefix, missing };
}
type BundleCheck = Awaited<ReturnType<typeof checkBundle>>;
export function review(p: Project, t: Team, status: BundleCheck) {
  const ready = status.prefix && !status.missing.length;
  const action = !status.prefix
    ? 'This ID is not listed on the selected team. Tools will register it and enable the required capabilities.'
    : ready
      ? 'Apple confirmed this bundle ID, Associated Domains and In-App Purchase. Continue to check the app record.'
      : 'Already registered. Tools will enable only ' +
        status.missing.join(' and ') +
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
    <dl><dt>Description</dt><dd><code>${escape(p.identity.brandName)}</code></dd>
    <dt>App ID Prefix</dt><dd>Keep Apple’s default for this personal team.</dd>
    <dt>Bundle ID type</dt><dd>Explicit</dd><dt>Bundle ID</dt><dd><code>${escape(t.bundle)}</code></dd>
    <dt>Capabilities</dt><dd>Check <strong>Associated Domains</strong>. Leave <strong>In-App Purchase</strong> enabled. Keep other defaults.</dd></dl>
    <p>Click <strong>Continue → Register</strong> or save edits. Return here and check Apple again. If Apple says the ID is unavailable, check the team and existing IDs before choosing a different ID.</p>
    <a target="_blank" href="https://developer.apple.com/help/account/identifiers/register-an-app-id/">Apple’s registration guide</a></details>
    <button name="recheck" value="yes" formnovalidate>Check Apple again without making changes</button>`;
}
export async function register(p: Project, t: Team) {
  return configureIdentifier(
    t.apple,
    t.bundle,
    p.identity.brandName,
    async () => true
  );
}

export function recordForm(p: Project, t: Team) {
  const bundle = escape(t.bundle);
  return `<h3>4. Create the app record</h3>
    <p>The bundle ID is registered. Apple still needs an app record before a build can be uploaded.</p>
    <ol><li>Open <a target="_blank" href="https://appstoreconnect.apple.com/apps">Apps in App Store Connect</a> under your personal account. Choose <strong>+ → New App</strong>.</li>
    <li>Click each code value once to select it. Press ⌘C or Ctrl+C, then paste it into Apple.
    <dl><dt>Platforms</dt><dd>iOS</dd><dt>Name</dt><dd><code>${escape(p.identity.brandName)}</code></dd><dt>Primary language</dt><dd>Choose the language of your listing.</dd><dt>Bundle ID</dt><dd><code>${bundle}</code></dd><dt>SKU</dt><dd><code>${bundle}.ios</code></dd></dl></li>
    <li>Click <strong>Create</strong> and return here. If creation is blocked, check <a target="_blank" href="https://appstoreconnect.apple.com/business">Business → Agreements</a> or <a target="_blank" href="https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/">Apple’s app record instructions</a>.</li></ol>
    <button>Check for the new app</button>`;
}

export function releaseForm(
  p: Project,
  t: Team,
  appId: string,
  draft: Draft = {}
) {
  const saved = existsSync(backup(p, t.team) + '.p12');
  return `<h3>5. Sign and distribute</h3>
    <p>For an iPhone test, choose a certificate, check <strong>Invite me</strong> and <strong>Start an internal TestFlight build</strong>, then review the GitHub changes.</p>
    <p>Found <a href="https://appstoreconnect.apple.com/apps/${encodeURIComponent(appId)}/testflight/ios" target="_blank">${escape(p.identity.brandName)} in TestFlight</a> · <code>${escape(t.bundle)}</code></p>
    <h4>Signing certificate</h4>
    <p>${saved ? 'This host has a signing backup for your team.' : 'For your first build, choose a new distribution certificate. The signing files stay in a private folder on this host.'} <a target="_blank" href="https://developer.apple.com/account/resources/certificates/list">Review Apple certificates</a>.</p>
    <label>Signing method<select name="sign" required>
    ${saved ? '<option value="reuse">Reuse the saved certificate</option>' : '<option value="">Choose a signing method</option>'}
    <option value="generate" ${saved ? 'disabled' : draft.sign === 'generate' ? 'selected' : ''}>Issue a new Apple Distribution certificate</option><option value="upload" ${draft.sign === 'upload' ? 'selected' : ''}>Use an existing .p12 file</option></select></label>
    <details ${draft.sign === 'upload' ? 'open' : ''}><summary>Only for an existing .p12 file</summary>
    <label>Certificate<input type="file" name="cert" accept=".p12"></label><label>Certificate password<input type="password" name="password"></label></details>
    ${internalTesting(t.owner, draft.group)}
    <details><summary>What gets saved to GitHub?</summary><p>Replace ${spec.iosSecrets.join(', ')} and ${spec.iosVars.join(', ')} in mobile-internal, the production app prefix and the repository bundle ID.</p></details>`;
}

function internalTesting(owner: string, group = 'Internal') {
  return `<h4>Internal testing</h4>
    <label><input type="checkbox" name="invite">Invite me to test on my iPhone</label>
    <details ${group !== 'Internal' ? 'open' : ''}><summary>Tester · ${escape(owner) || 'Enter your email'} · ${escape(group)}</summary>
    <p>Use an email listed in <a target="_blank" href="https://appstoreconnect.apple.com/access/users">Users and Access</a>. A new group gets automatic distribution.</p>
    <label>Tester email<input type="email" name="email" pattern="[^@ ]+@[^@ ]+[.][^@ ]+" title="Enter a full email address listed in Users and Access" value="${escape(owner)}"></label>
    <label>Internal group<input name="group" value="${escape(group)}" maxlength="64"></label></details>`;
}

async function tester(t: Team, id: string, data: FormData) {
  if (!data.has('invite')) return async () => '';
  const email = field(data, 'email');
  const name = field(data, 'group');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || name.length > 64)
    throw new SetupError(
      'Enter the internal group and an existing App Store Connect user email.'
    );
  const groups = await t.apple.list(
    'apps/' + encodeURIComponent(id) + '/betaGroups?limit=200'
  );
  const existing = groups.find((g) => g.attributes['name'] === name);
  if (existing && existing.attributes['isInternalGroup'] !== true)
    throw new SetupError(
      'This name belongs to an external testing group. Choose an internal group.'
    );
  const invite = await prepareTester(t.apple, email);
  return async () => {
    const group =
      existing ??
      (await t.apple.create(
        'betaGroups',
        { name, isInternalGroup: true, hasAccessToAllBuilds: true },
        { app: { data: { type: 'apps', id } } }
      ));
    return invite(group, async () => true);
  };
}

export async function release(
  p: Project,
  t: Team,
  prefix: string,
  data: FormData
) {
  if ((await p.variable('PRODUCT_IDENTITY_JSON')) !== p.raw)
    throw new SetupError('Repository identity changed. Restart to review it.');
  const app = await findApp(t.apple, t.bundle);
  if (app && app.attributes['name'] !== p.identity.brandName)
    throw new SetupError('Check the app name and bundle ID before signing.');
  if (!app)
    throw new SetupError(
      'Create the iOS app with the indicated bundle ID, then submit again.'
    );
  const invite = await tester(t, app.id, data);
  const cert = await prepareSigning(p, t, data);
  const invitation = await invite();
  await p.secrets({ ...cert, ASC_KEY_P8_B64: t.pem.toString('base64') });
  for (const [name, value] of Object.entries({
    APPLE_TEAM_ID: t.team,
    ASC_KEY_ID: t.keyId,
    ASC_ISSUER_ID: t.issuer,
  }))
    await p.save(name, value, internal);
  await p.save('APPLE_APP_ID_PREFIX', prefix, spec.envs.webProduction);
  if (p.identity.appleBundleId !== t.bundle) {
    if ((await p.variable('PRODUCT_IDENTITY_JSON')) !== p.raw)
      throw new SetupError(
        'Repository identity changed. Check saved signing settings before restarting.'
      );
    await p.save(
      'PRODUCT_IDENTITY_JSON',
      updateIdentityAppleBundleId(p.raw, t.bundle)
    );
  }
  return (
    '<p>Signing configuration verified. ' +
    escape(invitation) +
    '</p><p><a href="https://appstoreconnect.apple.com/apps/' +
    encodeURIComponent(app.id) +
    '/testflight/ios">Open TestFlight builds</a></p>'
  );
}

async function keyInput(data: FormData) {
  const team = field(data, 'team');
  const issuer = field(data, 'issuer');
  const file = await upload(data, 'pem');
  const keyId =
    field(data, 'keyId') ||
    file.name.match(/^AuthKey_([A-Z0-9]+)\.p8$/)?.[1] ||
    '';
  const bundle = field(data, 'bundle');
  const problem =
    validate.appleTeamId(team) ??
    validate.appleBundleId(bundle) ??
    validate.ascIssuerId(issuer);
  if (problem) throw new SetupError(problem);
  if (validate.ascKeyId(keyId))
    throw new SetupError(
      'Open “Renamed the file?” and copy Key ID from your team key row. Select the .p8 file again.'
    );
  return { team, issuer, file, keyId, bundle };
}

async function prepareSigning(p: Project, t: Team, data: FormData) {
  const source = field(data, 'sign');
  if (source === 'generate') await protect(p, internal, data.has('protect'));
  const cert = await signing(
    p,
    t.apple,
    t.team,
    source === 'generate' || source === 'reuse'
      ? source
      : {
          bytes: (await upload(data, 'cert')).bytes,
          password: String(data.get('password') ?? ''),
        }
  );
  if (source !== 'generate') await protect(p, internal, data.has('protect'));
  return cert;
}
