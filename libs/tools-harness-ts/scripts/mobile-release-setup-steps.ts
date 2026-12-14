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
import { inviteInternalTester } from './mobile-release-testflight';

export function iosForm(p: Project) {
  const identity = p.identity;
  const bundle = validate.appleBundleId(identity.appleBundleId)
    ? 'app.' + identity.namespace + '.mobile'
    : identity.appleBundleId;
  return (
    '<p>Choose your personal team in <a target="_blank" href="https://developer.apple.com/account/">Developer membership details</a> and <a target="_blank" href="https://appstoreconnect.apple.com/">App Store Connect</a>. If pending, avoid buying again. <a target="_blank" href="https://developer.apple.com/contact/">Enrollment support</a></p>' +
    '<label>Team ID<input name="team" pattern="[A-Z0-9]{10}" required></label>' +
    '<label>Bundle ID<input name="bundle" required value="' +
    escape(bundle) +
    '"></label>' +
    '<p>In <a target="_blank" href="https://appstoreconnect.apple.com/access/integrations/api">Integrations → Team Keys</a>, request access if necessary. Reuse a dedicated key or generate <strong>' +
    escape(identity.brandName) +
    ' CI</strong> with Admin access. This covers the entire selected team. Download the private key once.</p>' +
    '<label>Issuer ID<input name="issuer" required></label><label>Key ID (inferred from AuthKey filename if blank)<input name="keyId"></label>' +
    '<label>Apple team key<input type="file" name="pem" accept=".p8" required></label><button>Check team and app</button>'
  );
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
      owner: typeof owner === 'string' ? owner : '',
    };
  } catch (error) {
    if (error instanceof SetupError) throw error;
    throw new SetupError(
      'Could not verify this team. Check Team ID, signing certificate ownership, key permissions, issuer and .p8 in the personal account.'
    );
  }
}

type Team = Awaited<ReturnType<typeof inspectTeam>>;
export function review(t: Team) {
  return (
    '<h2>Confirm Apple team</h2><p>Account holder ' +
    escape(t.owner) +
    ' · ' +
    escape(t.team) +
    '</p><p>' +
    escape(t.evidence) +
    '</p>' +
    '<p>Register <strong>' +
    escape(t.bundle) +
    '</strong> if missing and enable Associated Domains and In-App Purchase. Check <a href="https://developer.apple.com/account/resources/identifiers/list" target="_blank">Identifiers</a>.</p>' +
    '<label><input type="checkbox" name="verified" required>I verified this team owns the app.</label><button>Configure identifier</button>'
  );
}
export async function register(p: Project, t: Team) {
  return configureIdentifier(
    t.apple,
    t.bundle,
    p.identity.brandName,
    async () => true
  );
}

export function releaseForm(p: Project, t: Team, appId: string) {
  const name = escape(p.identity.brandName);
  const bundle = escape(t.bundle);
  const saved = existsSync(backup(p, t.team) + '.p12');
  const record = appId
    ? '<p><a href="https://appstoreconnect.apple.com/apps/' +
      encodeURIComponent(appId) +
      '/testflight/ios" target="_blank">View TestFlight</a></p>'
    : '<p>In <a href="https://appstoreconnect.apple.com/apps" target="_blank">Apps → + → New App</a>, select iOS, choose your primary language and click Create. Check <a href="https://appstoreconnect.apple.com/business" target="_blank">agreements</a> if unavailable.</p>' +
      '<dl><dt>Name</dt><dd>' +
      name +
      '</dd><dt>Bundle ID</dt><dd>' +
      bundle +
      '</dd><dt>SKU</dt><dd>' +
      bundle +
      '.ios</dd></dl>';
  return (
    record +
    '<label>Internal group<input name="group" value="Internal" maxlength="64"></label>' +
    '<label>Tester email<input type="email" name="email" value="' +
    escape(t.owner) +
    '"></label>' +
    '<label><input type="checkbox" name="invite">Create the internal group with automatic distribution if missing and invite this account</label>' +
    '<p><a target="_blank" href="https://developer.apple.com/account/resources/certificates/list">Distribution certificates</a>. New signing files stay in a private host directory.</p>' +
    '<label>Signing<select name="sign">' +
    (saved ? '<option value="reuse">Reuse saved certificate</option>' : '') +
    '<option value="upload">Upload .p12 below</option><option value="generate">Issue a new Apple Distribution certificate</option></select></label>' +
    '<label>Existing certificate<input type="file" name="cert" accept=".p12"></label><label>Certificate password<input type="password" name="password"></label>' +
    '<p>Save or replace ' +
    spec.iosSecrets.join(', ') +
    ' in GitHub Secrets, ' +
    spec.iosVars.join(', ') +
    ' in mobile-internal variables, the production app prefix and the repository bundle ID.</p>'
  );
}

async function tester(t: Team, id: string, data: FormData) {
  const email = field(data, 'email');
  const name = field(data, 'group');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || name.length > 64)
    throw new SetupError(
      'Enter the internal group and an existing App Store Connect user email.'
    );
  const groups = await t.apple.list(
    'apps/' + encodeURIComponent(id) + '/betaGroups?limit=200'
  );
  const group =
    groups.find((g) => g.attributes['name'] === name) ??
    (await t.apple.create(
      'betaGroups',
      { name, isInternalGroup: true, hasAccessToAllBuilds: true },
      { app: { data: { type: 'apps', id } } }
    ));
  return inviteInternalTester(t.apple, group, email, async () => true);
}

export async function release(
  p: Project,
  t: Team,
  prefix: string,
  data: FormData
) {
  if ((await p.variable('PRODUCT_IDENTITY_JSON')) !== p.raw)
    throw new SetupError('Repository identity changed. Restart to review it.');
  await protect(p, internal, data.has('protect'));
  const app = await findApp(t.apple, t.bundle);
  if (!app)
    throw new SetupError(
      'Create the iOS app with the indicated bundle ID, then submit again.'
    );
  const invitation = await invite(t, app.id, data);
  const source = field(data, 'sign');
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
  if (
    validate.appleBundleId(bundle) ||
    validate.appleTeamId(team) ||
    validate.ascIssuerId(issuer) ||
    validate.ascKeyId(keyId)
  )
    throw new SetupError(
      'Check the bundle ID, 10-character Team ID, issuer UUID and Apple Key ID.'
    );
  return { team, issuer, file, keyId, bundle };
}

async function invite(t: Team, id: string, data: FormData) {
  let invitation = '';
  if (data.has('invite')) {
    try {
      invitation = await tester(t, id, data);
    } catch {
      throw new SetupError(
        'Check internal group and tester access, or deselect invitation and add the tester manually in TestFlight.'
      );
    }
  }
  return invitation;
}
