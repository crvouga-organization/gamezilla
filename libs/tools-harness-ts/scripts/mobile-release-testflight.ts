// @io-wall-ok filesystem process

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  type AppleClient,
  appleClient,
  configureIdentifier,
  findApp,
} from './mobile-release-asc-check';
import {
  parseMobileIdentityJson,
  MOBILE_RELEASE_SPEC as spec,
  updateIdentityAppleBundleId,
  MOBILE_VALIDATORS as validate,
} from './mobile-release-config';
import { ghClient, line, prompter, runExec } from './mobile-release-setup-io';
import { distribution } from './mobile-release-signing';
import {
  readEnvironmentState,
  readRawProductIdentity,
} from './mobile-release-status';

const environment = spec.envs.internal;

async function credentials() {
  line('\n1. Open https://appstoreconnect.apple.com/access/integrations/api');
  line(
    'Select the correct team → Users and Access → Integrations → Team Keys. Use a key with access to this app, Certificates, Identifiers & Profiles and uploads.'
  );
  line(
    'If needed, create a team key (+) and download AuthKey_….p8 once. Keep it private. Never paste a key into chat.'
  );
  const issuer = await prompter.validated(
    'Issuer ID (UUID)',
    validate.ascIssuerId
  );
  const keyId = await prompter.validated('Key ID', validate.ascKeyId);
  const name = 'AuthKey_' + keyId + '.p8';
  const candidate = [
    'Downloads',
    '.appstoreconnect/private_keys',
    'private_keys',
  ]
    .map((dir) => join(homedir(), dir, name))
    .find((file) => existsSync(file));
  let pem: Buffer;
  if (candidate && (await prompter.confirm('Use ' + candidate + '?')))
    pem = readFileSync(candidate);
  else if (await prompter.confirm('Is the .p8 file on this machine?')) {
    pem = readFileSync(
      await prompter.existingFile('Path to ' + name + ' (~/ is supported)')
    );
  } else {
    line(
      'On the computer with the key, run: openssl base64 -A -in ~/Downloads/' +
        name
    );
    pem = Buffer.from(
      await prompter.readHidden(
        'Paste the single line of base64 here (hidden): '
      ),
      'base64'
    );
  }
  return { apple: appleClient(keyId, issuer, pem), keyId, issuer, pem };
}

async function appRecord(apple: AppleClient, bundle: string, name: string) {
  let app = await findApp(apple, bundle);
  if (!app) {
    line('\nOpen https://appstoreconnect.apple.com/apps → + → New App.');
    line(
      'Choose iOS, name ' +
        name +
        ', your primary language, bundle ' +
        bundle +
        ' and a unique SKU such as ' +
        bundle +
        '.ios.'
    );
    line(
      'Check agreements at https://appstoreconnect.apple.com/business if creation is unavailable.'
    );
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!(await prompter.confirm('Check again for the saved app?'))) break;
      app = await findApp(apple, bundle);
      if (app) break;
    }
    if (!app)
      throw new Error(
        'No matching app. Rerun when Apple shows the app on this team.'
      );
  }
  const link =
    'https://appstoreconnect.apple.com/apps/' + app.id + '/testflight/ios';
  line('Verified ' + app.attributes['name'] + ' · ' + link);
  await internalTesting(apple, app.id);
  return link;
}

async function internalTesting(apple: AppleClient, appId: string) {
  const groups = await apple.list(
    'apps/' + encodeURIComponent(appId) + '/betaGroups?limit=200'
  );
  const internal = groups.filter(
    (group) => group.attributes['isInternalGroup'] === true
  );
  if (
    !internal.length &&
    (await prompter.confirm(
      'Create a private internal group with automatic distribution?',
      false
    ))
  ) {
    const group = await apple.create(
      'betaGroups',
      { name: 'Internal', isInternalGroup: true, hasAccessToAllBuilds: true },
      { app: { data: { type: 'apps', id: appId } } }
    );
    internal.push(group);
  }
  if (internal.length)
    line(
      'Internal groups: ' +
        internal.map((group) => group.attributes['name']).join(', ')
    );
  line(
    'In TestFlight → Internal Testing, create or select a group. Enable automatic distribution and add your Apple Account as a tester.'
  );
  line(
    'If your account is missing, check app access at https://appstoreconnect.apple.com/access/users'
  );
  if (internal.length === 1 && internal[0]) {
    const testers = await apple.list(
      'betaGroups/' +
        encodeURIComponent(internal[0].id) +
        '/betaTesters?limit=200'
    );
    line('Testers currently in this group: ' + testers.length);
    if (!testers.length)
      await prompter.askLine(
        'Add yourself via Invite Testers, then press Enter to continue'
      );
  }
}

async function configure(repo: string, raw: string) {
  const identity = parseMobileIdentityJson(raw);
  const { apple, keyId, issuer, pem } = await credentials();
  const matches = await apple.list(
    'apps?filter[name]=' + encodeURIComponent(identity.brandName)
  );
  const existing = matches.find(
    (app) => app.attributes['name'] === identity.brandName
  )?.attributes['bundleId'];
  line(
    '\n2. Verify the app · https://developer.apple.com/account/resources/identifiers/list'
  );
  const suggested =
    validate.appleBundleId(identity.appleBundleId) === null
      ? identity.appleBundleId
      : typeof existing === 'string'
        ? existing
        : 'app.' + identity.namespace + '.mobile';
  const bundle = await prompter.validated(
    'Explicit bundle ID',
    validate.appleBundleId,
    suggested
  );
  const prefix = await configureIdentifier(
    apple,
    bundle,
    identity.brandName,
    (question) => prompter.confirm(question, false)
  );
  const link = await appRecord(apple, bundle, identity.brandName);
  const { teamId, password, p12 } = await distribution(
    apple,
    identity.namespace,
    prefix
  );
  await upload(repo, raw, {
    teamId,
    password,
    p12,
    keyId,
    issuer,
    pem,
    prefix,
    bundle,
  });
  return link;
}

async function confirmUpload(repo: string, prefix: string, bundle: string) {
  line('\n4. GitHub · https://github.com/' + repo + '/settings/environments');
  line(
    'Save three Apple secrets and three IDs in ' +
      environment +
      ', set production APPLE_APP_ID_PREFIX to ' +
      prefix +
      ' and set the repository bundle ID to ' +
      bundle +
      '.'
  );
  if (
    !(await prompter.confirm(
      'Apply these changes to ' + repo + ' (replaces existing values)?',
      false
    ))
  )
    throw new Error('GitHub configuration cancelled.');
}

async function upload(
  repo: string,
  raw: string,
  values: {
    teamId: string;
    password: string;
    p12: string;
    keyId: string;
    issuer: string;
    pem: Buffer;
    prefix: string;
    bundle: string;
  }
) {
  const { teamId, password, p12, keyId, issuer, pem, prefix, bundle } = values;
  const identity = parseMobileIdentityJson(raw);
  await confirmUpload(repo, prefix, bundle);
  if (readRawProductIdentity(repo) !== raw)
    throw new Error(
      'Product identity changed. Rerun to avoid overwriting another update.'
    );
  checkEnvironment(repo);
  ghClient.setEnvSecret(
    repo,
    environment,
    'ASC_KEY_P8_B64',
    pem.toString('base64')
  );
  ghClient.setEnvSecret(repo, environment, 'IOS_DISTRIBUTION_P12_B64', p12);
  ghClient.setEnvSecret(repo, environment, 'IOS_P12_PASSWORD', password);
  ghClient.setEnvVar(repo, environment, 'APPLE_TEAM_ID', teamId);
  ghClient.setEnvVar(repo, environment, 'ASC_KEY_ID', keyId);
  ghClient.setEnvVar(repo, environment, 'ASC_ISSUER_ID', issuer);
  ghClient.setEnvVar(
    repo,
    spec.envs.webProduction,
    'APPLE_APP_ID_PREFIX',
    prefix
  );
  if (identity.appleBundleId !== bundle)
    ghClient.setRepoVar(
      repo,
      'PRODUCT_IDENTITY_JSON',
      updateIdentityAppleBundleId(raw, bundle)
    );
  if (
    !checkEnvironment(repo) ||
    parseMobileIdentityJson(readRawProductIdentity(repo) ?? '{}')
      .appleBundleId !== bundle
  )
    throw new Error(
      'Incomplete GitHub configuration. Rerun setup with your existing .p12.'
    );
  line('Verified GitHub configuration names and bundle ID.');
}

function checkEnvironment(repo: string) {
  const state = readEnvironmentState(repo, environment);
  if (!state.mainOnlyPolicy)
    throw new Error(
      'Require a main-only branch policy for ' +
        environment +
        ' at https://github.com/' +
        repo +
        '/settings/environments'
    );
  return (
    spec.iosVars.every((key) => state.variables.has(key)) &&
    spec.iosSecrets.every((key) => state.secrets.has(key))
  );
}

export async function stepAppleTestFlight(repo: string) {
  const raw = readRawProductIdentity(repo);
  if (!raw)
    throw new Error(
      'Missing PRODUCT_IDENTITY_JSON or GitHub access. Run gh auth login.'
    );
  const identity = parseMobileIdentityJson(raw);
  if (identity.sourceRepository.toLowerCase() !== repo.toLowerCase())
    throw new Error('Product identity points to another GitHub repository.');
  line('\nTestFlight setup for ' + identity.brandName + ' · ' + repo);
  const ready =
    checkEnvironment(repo) && !validate.appleBundleId(identity.appleBundleId);
  let link = 'https://appstoreconnect.apple.com/apps';
  if (
    !ready ||
    (await prompter.confirm(
      'GitHub already has Apple credentials. Replace them?',
      false
    ))
  ) {
    if (!Bun.which('openssl') || !runExec(['openssl', 'version']).ok)
      throw new Error('Install OpenSSL to set up signing.');
    link = await configure(repo, raw);
  }
  await offerBuild(repo);
  line('After processing, check the internal group and build at ' + link);
  line(
    'On your iPhone install https://apps.apple.com/app/testflight/id899247664 and accept the invitation with the tester account. Tap Install beside ' +
      identity.brandName +
      '.'
  );
}

async function offerBuild(repo: string) {
  const workflow =
    'https://github.com/' + repo + '/actions/workflows/mobile.yml';
  line('\n5. Internal testing · ' + workflow);
  line(
    'This runs the current main branch, including Android internal testing. It does not publish to the public stores.'
  );
  if (await prompter.confirm('Start the Mobile workflow now?', false)) {
    const result = runExec(
      [
        'gh',
        'workflow',
        'run',
        'mobile.yml',
        '--repo',
        repo,
        '--ref',
        'main',
        '--json',
      ],
      { stdin: '{}' }
    );
    if (!result.ok)
      throw new Error(
        'Check ' + workflow + ' before retrying. ' + result.stderr
      );
    line(
      'Requested build. Check mobile:ios and mobile:testflight at ' +
        (result.stdout || workflow)
    );
  }
}
