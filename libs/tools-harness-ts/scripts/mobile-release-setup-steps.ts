// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { field, SetupError } from '@pkgs/os-server-ts/tool-form';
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

export function iosForm(p: Project, draft: Draft = {}) {
  const identity = p.identity;
  const bundle =
    draft.bundle ??
    (validate.appleBundleId(identity.appleBundleId)
      ? 'app.' + identity.namespace + '.mobile'
      : identity.appleBundleId);
  return {
    task: 'identify-team',
    bundle,
    team: draft.team ?? '',
    invalidBundle: Boolean(
      draft.bundle && validate.appleBundleId(draft.bundle)
    ),
  } as const;
}
export function keyForm(p: Project, team: string, issuer = '', keyId = '') {
  return {
    task: 'check-credentials',
    brand: p.identity.brandName,
    team,
    issuer,
    keyId,
  } as const;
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
  return {
    task: 'confirm-registration',
    owner: t.owner,
    team: t.team,
    evidence: t.evidence,
    bundle: t.bundle,
    brand: p.identity.brandName,
    registered: !!status.prefix,
    missing: status.missing,
  } as const;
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
  return {
    task: 'register-app',
    brand: p.identity.brandName,
    bundle: t.bundle,
  } as const;
}
export function releaseForm(
  p: Project,
  t: Team,
  appId: string,
  draft: Draft = {}
) {
  const saved = existsSync(backup(p, t.team) + '.p12');
  return {
    task: 'sign',
    sign: draft.sign ?? '',
    group: draft.group ?? 'Internal',
    saved,
    brand: p.identity.brandName,
    appId,
    owner: t.owner,
    bundle: t.bundle,
    secrets: spec.iosSecrets,
    variables: spec.iosVars,
  } as const;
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
  return { source: 'verified', invitation, appId: app.id } as const;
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
