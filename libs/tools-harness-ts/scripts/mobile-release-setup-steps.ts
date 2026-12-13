// @io-wall-ok filesystem process
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MOBILE_RELEASE_SPEC,
  MOBILE_VALIDATORS,
  type ParsedMobileIdentity,
} from './mobile-release-config';
import {
  generateStrongPassword,
  ghClient,
  prompter,
  runExec,
  runInteractive,
  signingVaultDir,
} from './mobile-release-setup-io';
import { readMobileReadinessSnapshot } from './mobile-release-status';

const REPO_ROOT = join(import.meta.dirname, '../../..');
const PLAY_TOFU_DIR = join(
  REPO_ROOT,
  'apps/product-client-ts/infra/play-publisher'
);
const CLIENT_DIR = join(REPO_ROOT, 'apps/product-client-ts');
const INTERNAL_ENV = MOBILE_RELEASE_SPEC.envs.internal;

function createUploadKeystore(
  identity: ParsedMobileIdentity,
  vault: string,
  keystorePath: string,
  alias: string
): string {
  const password = generateStrongPassword();
  const gen = runExec(
    [
      'keytool',
      '-genkeypair',
      '-noprompt',
      '-keystore',
      keystorePath,
      '-alias',
      alias,
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-dname',
      `CN=${identity.brandName} Upload, O=${identity.brandName}`,
      '-storepass:env',
      'STORE_PASS',
      '-keypass:env',
      'KEY_PASS',
    ],
    { env: { STORE_PASS: password, KEY_PASS: password } }
  );
  if (!gen.ok) throw new Error(`keytool failed: ${gen.stderr}`);
  chmodSync(keystorePath, 0o600);
  const passFile = join(vault, 'android-upload.password.txt');
  writeFileSync(passFile, `${password}\n`, { mode: 0o600 });
  process.stdout.write(
    `[OK] Generated dedicated upload keystore: ${keystorePath}\n` +
      `     Password saved (0600) at: ${passFile}\n`
  );
  return password;
}

async function maybeBuildBootstrapAab(params: {
  readonly identity: ParsedMobileIdentity;
  readonly keystorePath: string;
  readonly alias: string;
  readonly password: string;
}): Promise<void> {
  const buildNow = await prompter.confirm(
    'Build & sign the one-time bootstrap Release .aab now for manual first upload in Play Console?',
    true
  );
  if (!buildNow) return;
  const apiUrl = `https://api.${params.identity.domain}`;
  process.stdout.write(`Building mobile bundle against ${apiUrl}...\n`);
  if (
    !runInteractive(['bun', 'run', 'mobile:sync'], {
      cwd: CLIENT_DIR,
      env: { VITE_API_URL: apiUrl, MOBILE_BUILD_NUMBER: '1' },
    })
  ) {
    throw new Error('mobile:sync failed');
  }
  const androidDir = join(CLIENT_DIR, 'android');
  if (
    !runInteractive(['./gradlew', ':app:bundleRelease', '--console=plain'], {
      cwd: androidDir,
      env: { MOBILE_BUILD_NUMBER: '1' },
    })
  ) {
    throw new Error('Gradle :app:bundleRelease failed');
  }
  const aabPath = join(
    androidDir,
    'app/build/outputs/bundle/release/app-release.aab'
  );
  const signed = runExec(
    [
      'jarsigner',
      '-keystore',
      params.keystorePath,
      '-storepass:env',
      'STORE_PASSWORD',
      '-keypass:env',
      'KEY_PASSWORD',
      aabPath,
      params.alias,
    ],
    { env: { STORE_PASSWORD: params.password, KEY_PASSWORD: params.password } }
  );
  if (!signed.ok) throw new Error(`jarsigner failed: ${signed.stderr}`);
  process.stdout.write(
    `[OK] Signed first Release AAB ready to upload manually in Play Console:\n` +
      `  File:         ${aabPath}\n` +
      '  Play Console: https://play.google.com/console\n' +
      `  Steps:        Create app (${params.identity.androidPackageId}) -> Testing -> Internal testing -> Create new release\n`
  );
}

export async function stepAndroidKeystore(
  repo: string,
  identity: ParsedMobileIdentity
): Promise<void> {
  process.stdout.write('\n=== 2. Android Upload Keystore (Automated) ===\n');
  const { snapshot } = readMobileReadinessSnapshot(repo);
  const hasKeystore =
    snapshot.mobileInternal.secrets.has('ANDROID_UPLOAD_STORE_B64') &&
    snapshot.mobileInternal.variables.has('ANDROID_KEY_ALIAS');
  if (
    hasKeystore &&
    !(await prompter.confirm(
      'Android upload keystore secrets are already set in mobile-internal. Regenerate?',
      false
    ))
  ) {
    return;
  }
  const vault = signingVaultDir(identity.namespace);
  const keystorePath = join(vault, 'android-upload.jks');
  const alias = 'upload';
  let password = '';
  if (
    existsSync(keystorePath) &&
    (await prompter.confirm(
      `Found existing keystore at ${keystorePath}. Reuse it?`,
      true
    ))
  ) {
    password = await prompter.readHidden('Enter existing keystore password: ');
  }
  if (password.length === 0) {
    password = createUploadKeystore(identity, vault, keystorePath, alias);
  }
  const b64 = readFileSync(keystorePath).toString('base64');
  ghClient.setEnvVar(repo, INTERNAL_ENV, 'ANDROID_KEY_ALIAS', alias);
  ghClient.setEnvSecret(repo, INTERNAL_ENV, 'ANDROID_UPLOAD_STORE_B64', b64);
  ghClient.setEnvSecret(repo, INTERNAL_ENV, 'ANDROID_STORE_PASSWORD', password);
  ghClient.setEnvSecret(repo, INTERNAL_ENV, 'ANDROID_KEY_PASSWORD', password);
  process.stdout.write(
    `[OK] Uploaded Android keystore & credentials to GitHub ${INTERNAL_ENV}\n`
  );
  await maybeBuildBootstrapAab({ identity, keystorePath, alias, password });
}

async function ensureGcpReady(projectId: string): Promise<void> {
  const adcCheck = runExec([
    'gcloud',
    'auth',
    'application-default',
    'print-access-token',
  ]);
  if (!adcCheck.ok) {
    process.stdout.write(
      'Google Cloud Application Default Credentials not active. Launching login...\n'
    );
    if (!runInteractive(['gcloud', 'auth', 'application-default', 'login'])) {
      throw new Error('gcloud auth application-default login failed');
    }
  }
  if (runExec(['gcloud', 'projects', 'describe', projectId]).ok) return;
  const create = await prompter.confirm(
    `GCP project "${projectId}" was not found (or not accessible). Create it now with gcloud?`,
    true
  );
  if (!create) {
    throw new Error(`Create or grant access to GCP project "${projectId}".`);
  }
  if (!runInteractive(['gcloud', 'projects', 'create', projectId])) {
    throw new Error(`gcloud projects create ${projectId} failed`);
  }
}

function applyPlayPublisherTofu(
  identity: ParsedMobileIdentity,
  gcpProjectId: string
): string {
  const ghTokenRes = runExec(['gh', 'auth', 'token']);
  if (!ghTokenRes.ok || ghTokenRes.stdout.length === 0) {
    throw new Error('Unable to read GitHub token from `gh auth token`.');
  }
  const statePath = join(
    signingVaultDir(identity.namespace),
    'play-publisher.tfstate'
  );
  const tofuEnv = {
    GITHUB_TOKEN: ghTokenRes.stdout,
    TF_IN_AUTOMATION: '1',
    TF_VAR_gcp_project_id: gcpProjectId,
    TF_VAR_github_owner: identity.githubOwner,
    TF_VAR_github_repo: identity.githubRepo,
    TF_VAR_service_account_id: `${identity.namespace}-play-publisher`,
  };
  const initOk = runInteractive(
    ['tofu', `-chdir=${PLAY_TOFU_DIR}`, 'init', '-lockfile=readonly'],
    { env: tofuEnv }
  );
  const applyOk =
    initOk &&
    runInteractive(
      ['tofu', `-chdir=${PLAY_TOFU_DIR}`, 'apply', `-state=${statePath}`],
      { env: tofuEnv }
    );
  if (!applyOk) throw new Error('OpenTofu play-publisher init/apply failed');
  const saOut = runExec(
    [
      'tofu',
      `-chdir=${PLAY_TOFU_DIR}`,
      'output',
      `-state=${statePath}`,
      '-raw',
      'play_publisher_service_account',
    ],
    { env: tofuEnv }
  );
  return saOut.stdout;
}

export async function stepGcpPlayPublisherIaC(
  repo: string,
  identity: ParsedMobileIdentity
): Promise<void> {
  process.stdout.write(
    '\n=== 3. Google Play Publisher GCP WIF (OpenTofu IaC) ===\n'
  );
  const { snapshot } = readMobileReadinessSnapshot(repo);
  const alreadySet =
    snapshot.mobileInternal.variables.has('PLAY_WORKLOAD_IDENTITY_PROVIDER') &&
    snapshot.mobileInternal.variables.has('PLAY_PUBLISHER_SERVICE_ACCOUNT');
  if (
    alreadySet &&
    !(await prompter.confirm(
      'Play Publisher WIF variables are already set in mobile-internal. Re-apply OpenTofu?',
      false
    ))
  ) {
    return;
  }
  process.stdout.write(
    'Google Cloud Console (create or view your dedicated project):\n' +
      '  Create project: https://console.cloud.google.com/projectcreate\n' +
      '  All projects:   https://console.cloud.google.com/cloud-resource-manager\n\n'
  );
  const gcpProjectId = await prompter.validated(
    `Enter dedicated GCP project ID for ${identity.brandName} (do NOT reuse any other app's project)`,
    MOBILE_VALIDATORS.gcpProjectId,
    `${identity.namespace}-mobile-play`
  );
  await ensureGcpReady(gcpProjectId);
  const serviceAccount = applyPlayPublisherTofu(identity, gcpProjectId);
  process.stdout.write(
    '\n[MANUAL STEP — Google Play Console]\n' +
      '  Play Console:    https://play.google.com/console\n' +
      '  1. Left menu  -> Users and permissions -> Invite new users\n' +
      `  2. Email:        ${serviceAccount}\n` +
      `  3. App access -> ${identity.androidPackageId} -> Release to testing tracks -> Invite user\n` +
      '  4. Testing    -> Internal testing -> upload your first signed .aab manually once\n'
  );
}
