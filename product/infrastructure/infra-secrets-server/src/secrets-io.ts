// @io-wall-ok process environment
import {
  LOCAL_SECRETS_ENV,
  SECRETS_ENVS,
  type SecretsEnv,
  secretsEnv,
} from '@product/infra-shared/envs';
import { FOUNDATION_SECRETS } from '@product/infra-shared/foundation-secrets';
import { GITHUB_REPOSITORY } from '@product/infra-shared/global';
import { REPO_ROOT } from './paths';

const REPO_LEVEL_SECRETS = new Set<string>(['TURBO_TOKEN']);

const VARIABLE_NAMES = new Set<string>([
  'CLOUDFLARE_ACCOUNT_ID',
  'PRODUCT_IDENTITY_JSON',
  'STRIPE_PUBLISHABLE_KEY',
  'WEB_CLIENT_GOOGLE_CLIENT_ID',
  ...FOUNDATION_SECRETS.derived_variables,
  ...FOUNDATION_SECRETS.shared_derived_variables,
]);

const GITHUB_SECRET_ALIAS: Readonly<Record<string, string>> = {
  GITHUB_ADMIN_TOKEN: 'GH_ADMIN_TOKEN',
};

function githubSecretName(name: string): string {
  return GITHUB_SECRET_ALIAS[name] ?? name;
}

export function activeSecretsEnv(): SecretsEnv {
  return secretsEnv((process.env['SECRETS_ENV'] ?? LOCAL_SECRETS_ENV).trim());
}

function githubEnvFor(env?: string): string | null {
  const resolved = (env ?? activeSecretsEnv().env).trim();
  if (resolved === 'shared' || resolved === 'prd') return 'production';
  return SECRETS_ENVS[resolved]?.githubEnvironment ?? resolved;
}

function isVariable(name: string): boolean {
  return VARIABLE_NAMES.has(name);
}

function envSnapshot(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string' && v.length > 0) map.set(k, v);
  }
  return map;
}

export async function fetchSecret(name: string): Promise<string> {
  const value = process.env[name];
  if (typeof value === 'string' && value.trim().length > 0) return value;
  const alias = GITHUB_SECRET_ALIAS[name];
  if (alias !== undefined) {
    const aliased = process.env[alias];
    if (typeof aliased === 'string' && aliased.trim().length > 0)
      return aliased;
  }
  throw new Error(
    `Secret ${name} is not set in the environment. Inject it via GitHub Actions Secrets/Variables or export it locally.`
  );
}

export async function setSecretIn(
  env: string,
  name: string,
  value: string,
  token?: string
): Promise<void> {
  const kind = isVariable(name) ? 'variable' : 'secret';
  const remoteName = kind === 'secret' ? githubSecretName(name) : name;
  const args = [kind, 'set', remoteName, '-R', GITHUB_REPOSITORY];
  if (!REPO_LEVEL_SECRETS.has(name) && name !== 'PRODUCT_IDENTITY_JSON') {
    const ghEnv = githubEnvFor(env);
    if (ghEnv !== null) args.push('--env', ghEnv);
  }
  const child = Bun.spawn(['gh', ...args], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: '1',
      ...(token ? { GH_TOKEN: token } : {}),
    },
    stdin: new Blob([value]),
    stdout: 'ignore',
    stderr: 'ignore',
  });
  if ((await child.exited) !== 0)
    throw new Error('Could not write GitHub ' + kind + ' ' + remoteName);
}

export async function setSecret(name: string, value: string): Promise<void> {
  await setSecretIn(activeSecretsEnv().env, name, value);
}

export async function exportSecretsMapLive(
  _envOverride?: string
): Promise<ReadonlyMap<string, string>> {
  return envSnapshot();
}

export async function exportSecretsMap(
  envOverride?: string
): Promise<ReadonlyMap<string, string>> {
  return exportSecretsMapLive(envOverride);
}

export async function exportOwnSecretsLive(
  _env: string
): Promise<ReadonlyMap<string, string>> {
  return envSnapshot();
}
