// @io-wall-ok filesystem random platform

import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '@pkgs/os-server-ts/setup-command';
import { escape, field, SetupError } from '@pkgs/os-server-ts/tool-form';
import {
  MOBILE_RELEASE_SPEC as spec,
  MOBILE_VALIDATORS as validate,
} from '../mobile-release-config';
import {
  internal,
  type Project,
  project,
  protect,
} from '../mobile-release-setup-io';
import { confirmed, connected, save } from './connection';
import { checkGoogleProject } from './google-project';
import type { Draft } from './progress';

const client = join(import.meta.dirname, '../../../../apps/product-client-ts');
export function androidForm(p: Project, draft: Draft = {}) {
  const backup = existsSync(join(p.vault, 'android-upload.jks'));
  const key = backup ? 'reuse' : 'generate';
  const selected = draft.key === key || (backup && draft.key === 'generate');
  return (
    `<h3>1. Choose an upload key</h3><p>Android package <code>${escape(p.identity.androidPackageId)}</code></p>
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
    `<details ${draft.project && draft.project !== p.identity.namespace + '-mobile-play' ? 'open' : ''}><summary>Optional · Automate future Google Play uploads</summary>
    <p>For a first bundle you can skip this section. To automate uploads, open <a target="_blank" href="https://console.cloud.google.com/projectcreate">New Project</a>. Click a value to select it, then copy and paste.</p>
    <dl><dt>Project name</dt><dd><code>${escape(p.identity.brandName)} Play</code></dd><dt>Suggested ID</dt><dd><code>${escape(p.identity.namespace)}-mobile-play</code></dd></dl>
    <p>Copy the actual <strong>Project ID</strong> from <a target="_blank" href="https://console.cloud.google.com/cloud-resource-manager">Manage resources</a>. If you created it there, leave “Create this project” unchecked.</p>` +
    '<label>Project ID<input name="project" pattern="[a-z][a-z0-9\\x2d]{4,28}[a-z0-9]" title="Use 6 to 30 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit." value="' +
    escape(draft.project ?? p.identity.namespace + '-mobile-play') +
    '"></label><label>Google access token<small>Leave blank to use Application Default Credentials on this host. Otherwise paste a short-lived OAuth token.</small><input name="google" type="password"></label>' +
    '<label><input type="checkbox" name="create">Create this project using gcloud</label>' +
    '<label><input type="checkbox" name="apply">Apply the Play Publisher OpenTofu configuration to this project, including workload identity and GitHub variables for internal and production releases</label></details>'
  );
}

async function uploadKey(p: Project, data: FormData) {
  const key = field(data, 'key');
  if (!['generate', 'reuse'].includes(key))
    throw new SetupError('Select an upload key to build.');
  if (
    (await p.secretNames()).includes('ANDROID_UPLOAD_STORE_B64') &&
    !data.has('replace')
  )
    throw new SetupError(
      'Confirm replacement of the existing upload key or keep the current settings.'
    );
  p.prepareVault();
  const path = join(p.vault, 'android-upload.jks');
  const passFile = join(p.vault, 'android-upload.password.txt');
  let password = field(data, 'password');
  if (key === 'generate') {
    password = await generate(p, path, passFile);
  } else if (!password && existsSync(passFile))
    password = readFileSync(passFile, 'utf8').trim();
  await command(
    [
      'keytool',
      '-list',
      '-alias',
      'upload',
      '-keystore',
      path,
      '-storepass:env',
      'STORE_PASS',
    ],
    {
      env: { STORE_PASS: password },
      failure: 'Verify the keystore and password for alias upload.',
    }
  );
  await p.secrets({
    ANDROID_UPLOAD_STORE_B64: readFileSync(path).toString('base64'),
    ANDROID_STORE_PASSWORD: password,
    ANDROID_KEY_PASSWORD: password,
  });
  await p.save('ANDROID_KEY_ALIAS', 'upload', internal);
  return { path, password };
}

async function bundle(p: Project, key: { path: string; password: string }) {
  const env = {
    VITE_API_URL: 'https://api.' + p.identity.domain,
    MOBILE_BUILD_NUMBER: '1',
    PRODUCT_IDENTITY_MODE: 'configured',
    PRODUCT_IDENTITY_JSON: p.raw,
  };
  await command(['bun', 'run', 'identity:configure'], {
    cwd: join(client, '../..'),
    env,
    failure: 'Could not configure the product identity.',
  });
  await command(['bun', 'run', 'mobile:sync'], {
    cwd: client,
    env,
    failure: 'Check mobile dependencies and generated assets.',
  });
  await command(
    [
      process.platform === 'win32' ? 'gradlew.bat' : './gradlew',
      ':app:bundleRelease',
      '--console=plain',
    ],
    {
      cwd: join(client, 'android'),
      env,
      failure: 'Check the Android SDK and Java installation.',
    }
  );
  const path = join(
    client,
    'android/app/build/outputs/bundle/release/app-release.aab'
  );
  await command(
    [
      'jarsigner',
      '-keystore',
      key.path,
      '-storepass:env',
      'STORE_PASS',
      '-keypass:env',
      'STORE_PASS',
      path,
      'upload',
    ],
    {
      env: { STORE_PASS: key.password },
      failure: 'Could not sign the Android bundle.',
    }
  );
  return path;
}

async function publisher(p: Project, data: FormData) {
  const id = field(data, 'project');
  if (validate.gcpProjectId(id))
    throw new SetupError('Check the Google Cloud project ID.');
  p.prepareVault();
  const token = field(data, 'google');
  const env = {
    TF_IN_AUTOMATION: '1',
    TF_INPUT: '0',
    GITHUB_TOKEN: await p.gh(['auth', 'token']),
    TF_VAR_gcp_project_id: id,
    TF_VAR_github_owner: p.identity.githubOwner,
    TF_VAR_github_repo: p.identity.githubRepo,
    TF_VAR_service_account_id: p.identity.namespace + '-play-publisher',
    ...(token
      ? { CLOUDSDK_AUTH_ACCESS_TOKEN: token, GOOGLE_OAUTH_ACCESS_TOKEN: token }
      : {}),
  };
  if (data.has('create'))
    await command(['gcloud', 'projects', 'create', id, '--quiet'], {
      env,
      failure:
        'Check project creation permissions. If already created, deselect Create.',
    });
  const state = '-state=' + join(p.vault, 'play-publisher.tfstate');
  const tofu = (...args: string[]) =>
    command(['tofu', ...args], {
      cwd: join(client, 'infra/play-publisher'),
      env,
      failure:
        'Check OpenTofu, Google credentials, project permissions and the saved state before retrying.',
    });
  await tofu('init', '-input=false', '-lockfile=readonly');
  await tofu('apply', '-input=false', '-auto-approve', state);
  return tofu('output', state, '-raw', 'play_publisher_service_account');
}

function validateAndroid(data: FormData) {
  const apply = data.has('apply');
  const key = field(data, 'key');
  if ((key || data.has('build')) && !['generate', 'reuse'].includes(key))
    throw new SetupError('Select an upload key to build.');
  if (!apply && (field(data, 'google') || data.has('create')))
    throw new SetupError(
      'Select the Play Publisher configuration to create a project or use a Google token.'
    );
  if (!apply && !key)
    throw new SetupError('Choose a signing or publishing operation.');
  return apply;
}
async function validatePublisher(data: FormData) {
  const id = field(data, 'project');
  if (validate.gcpProjectId(id))
    throw new SetupError(
      'Invalid project ID. Use 6 to 30 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit.'
    );
  const token = field(data, 'google');
  if (token && !data.has('create')) await checkGoogleProject(id, token);
}

export async function android(p: Project, data: FormData) {
  const apply = validateAndroid(data);
  if (apply) await validatePublisher(data);
  await protect(p, internal, data.has('protect'));
  if (apply) await protect(p, spec.envs.production, data.has('protect'));
  const key = field(data, 'key') ? await uploadKey(p, data) : undefined;
  const file = key && data.has('build') ? await bundle(p, key) : undefined;
  const email = apply ? await publisher(p, data) : '';
  const html =
    '<p>Android configuration saved for ' +
    escape(p.identity.androidPackageId) +
    '.</p>' +
    (email
      ? '<p>In Google Play Console → Users and permissions, invite <code>' +
        escape(email) +
        '</code> with release access to testing tracks.</p>'
      : '') +
    (file
      ? '<p>Download the bundle below. In Play Console, choose the app and go to Test and release → Testing → Internal testing → Create new release. <a target="_blank" href="https://support.google.com/googleplay/android-developer/answer/9859348">Google’s release instructions</a>.</p>'
      : '');
  return {
    done: true,
    data: {
      packageId: p.identity.androidPackageId,
      bundlePath: file,
      serviceAccount: email,
    },
    html,
    ...(file ? { download: Bun.file(file) } : {}),
  };
}

async function generate(p: Project, path: string, passFile: string) {
  if (existsSync(path) || existsSync(passFile))
    throw new SetupError(
      'A backup exists. Select reuse to avoid overwriting it.'
    );
  const password = randomBytes(24).toString('hex');
  await command(
    [
      'keytool',
      '-genkeypair',
      '-noprompt',
      '-keystore',
      path,
      '-alias',
      'upload',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-dname',
      'CN=' + p.identity.namespace + ' Upload',
      '-storepass:env',
      'STORE_PASS',
      '-keypass:env',
      'STORE_PASS',
    ],
    {
      env: { STORE_PASS: password },
      failure: 'Check Java keytool and the host signing directory.',
    }
  );
  chmodSync(path, 0o600);
  writeFileSync(passFile, password + '\n', { flag: 'wx', mode: 0o600 });
  return password;
}

export function androidTool(connect = project) {
  return connected(
    'Android and Play',
    (p, draft) => ({
      view: () => androidForm(p, draft) + save,
      async submit(data) {
        confirmed(data);
        return android(p, data);
      },
    }),
    connect,
    {
      task: 'android',
      execute: async (data) =>
        android(await connect(field(data, 'github')), data),
      inputs: {
        key: ['generate', 'reuse'],
        password: 'string',
        project: 'string',
        google: 'string',
        protect: 'boolean',
        replace: 'boolean',
        build: 'boolean',
        create: 'boolean',
        apply: 'boolean',
      },
      writes:
        'Save Android signing settings. apply enables Play infrastructure changes including production.',
      notes:
        'Specify key or set apply with project. replace allows overwriting credentials. build creates a signed bundle. protect creates missing environments. github and google are optional access tokens.',
    }
  );
}
