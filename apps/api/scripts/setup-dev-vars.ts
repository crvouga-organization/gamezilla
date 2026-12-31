// @io-wall-ok random process environment

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNonProductionSecretsEnv } from '@platform/database-url-policy-shared/database-url-policy';
import { replacePrivateTextFile } from '@platform/fs-server/rename-replacing';
import { createRepoTreeObjectStore } from '@platform/object-store-node-fs-server/repo-tree-store';
import { LOCAL_DATABASE_URL } from '@platform/postgres-local-shared/ports';
import { resolveSecretsScope } from '@platform/secrets-config-server/secrets-scope';
import {
  DEFAULT_LOCAL_PREVIEW_API_ORIGIN,
  loopbackHttpOrigin,
} from '@product/app-config-shared/local-preview-api-origin';
import { assertNonProdDatabaseUrlForTooling } from '@product/infra-database-server/database-url-policy-tooling';
import {
  DEV_VARS_PATH,
  encodeDevVarValue,
} from '@product/infra-database-server/dev-vars';
import { getApiWorkerSecrets } from '@product/infra-secrets-server/registry';
import { loadSecretsIntoEnv } from '@product/infra-secrets-server/secrets';
import { PRODUCTION_ENV_NAMES } from '@product/infra-shared/envs';

const apiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(apiRoot, '../..');
const configStore = createRepoTreeObjectStore({ rootDir: repoRoot });
const outPath = DEV_VARS_PATH;

const LOCAL_POSTGRES_DATABASE_URL = LOCAL_DATABASE_URL;

const OPTIONAL_FEATURE_WORKER_SECRETS: ReadonlySet<string> = new Set([
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_BUCKET',
  'S3_ENDPOINT',
  'S3_REGION',
  'WEB_CLIENT_GOOGLE_CLIENT_ID',
  'WEB_CLIENT_GOOGLE_CLIENT_SECRET',
  'SYNTHETIC_MONITOR_TOKEN',
  'API_URL',
  'VITE_API_URL',
  'LOCAL_PREVIEW_API_ORIGIN',
  'VITE_COMMIT_HASH',
  'VITE_COMMIT_DATE',
]);

export function readApiUrlForDevVars(env: NodeJS.ProcessEnv): string {
  const localApi = env['LOCAL_PREVIEW_API_ORIGIN']?.trim();
  if (localApi) return localApi;
  return (
    loopbackHttpOrigin(env['VITE_API_URL'] ?? '') ??
    DEFAULT_LOCAL_PREVIEW_API_ORIGIN
  );
}

function ensureAuthSecret(): string {
  const existing = process.env['AUTH_SECRET']?.trim() ?? '';
  if (existing.length >= 32) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const seeded = Buffer.from(bytes).toString('base64url');
  process.env['AUTH_SECRET'] = seeded;
  process.stdout.write(
    '[setup-dev-vars] AUTH_SECRET missing; seeded local random secret.\n'
  );
  return seeded;
}

function preferLocalSecretsOnly(): boolean {
  const raw = process.env['LOCAL_SECRETS']?.trim().toLowerCase() ?? '';
  return raw === '1' || raw === 'true';
}

async function loadOptionalSecretsOverlay(): Promise<void> {
  if (preferLocalSecretsOnly()) {
    process.stdout.write(
      '[setup-dev-vars] LOCAL_SECRETS=1 — using local environment only.\n'
    );
    return;
  }
  try {
    await loadSecretsIntoEnv();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(
      `[setup-dev-vars] secret overlay skipped (${message}); continuing with local defaults.\n`
    );
  }
}

async function main(): Promise<void> {
  const { env: secretsEnv } = await resolveSecretsScope(configStore);
  assertNonProductionSecretsEnv(secretsEnv, PRODUCTION_ENV_NAMES);
  await loadOptionalSecretsOverlay();

  await assertNonProdDatabaseUrlForTooling(LOCAL_POSTGRES_DATABASE_URL, {
    surface: 'setup-dev-vars',
    secretsEnv,
  });

  const lines: string[] = [`SECRETS_ENV=${encodeDevVarValue(secretsEnv)}`];
  lines.push(`API_URL=${encodeDevVarValue(readApiUrlForDevVars(process.env))}`);
  lines.push(`DATABASE_URL=${encodeDevVarValue(LOCAL_POSTGRES_DATABASE_URL)}`);
  const written = new Set<string>(['SECRETS_ENV', 'API_URL', 'DATABASE_URL']);

  process.stdout.write(
    '[setup-dev-vars] DATABASE_URL → loopback Emulates Postgres.\n'
  );

  const authSecret = ensureAuthSecret();
  lines.push(`AUTH_SECRET=${encodeDevVarValue(authSecret)}`);
  written.add('AUTH_SECRET');

  for (const entry of getApiWorkerSecrets()) {
    if (written.has(entry.name)) continue;
    const value = (process.env[entry.name] ?? '').trim();
    if (value.length === 0) {
      if (entry.optional || OPTIONAL_FEATURE_WORKER_SECRETS.has(entry.name)) {
        process.stdout.write(
          `[setup-dev-vars] ${entry.name} unset; feature will degrade if needed.\n`
        );
        continue;
      }
      throw new Error(`setup-dev-vars: missing secret ${entry.name}`);
    }
    lines.push(`${entry.name}=${encodeDevVarValue(value)}`);
    written.add(entry.name);
  }

  const body = `${lines.join('\n')}\n`;
  replacePrivateTextFile(outPath, body);

  process.stdout.write(
    `[setup-dev-vars] wrote .dev.vars with keys: ${lines
      .map((l) => l.split('=')[0])
      .join(', ')}\n`
  );
}

if (import.meta.main) await main();
