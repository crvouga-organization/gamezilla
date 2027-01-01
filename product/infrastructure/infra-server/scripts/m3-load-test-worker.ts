#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { hostRuntime } from '@platform/os-server/host';
import { tofuLayout } from '@product/infra-server/tofu-layout';
import {
  fieldOf,
  isJsonRecord,
  parseShape,
} from '@product/infra-server/wire-shape';
import { ENV_FILES } from '@product/infra-shared/envs';
import { GLOBAL } from '@product/infra-shared/global';
import {
  initArgs,
  outputArgs,
  type Target,
  tofuEnvironment,
} from '@product/infra-shared/tofu-command';
import {
  databasePlacement,
  HYPERDRIVE_BINDING,
  SELF_BINDING,
  type WranglerConfig,
} from '@product/infra-shared/wrangler';
import { writeLine } from './cli-runtime';
import {
  assertIsolatedTargets,
  resolveTestTargets,
} from './m3-load-test-cleanup';
import { fail, spawnTool, tofuInit } from './tofu-process';
import { writeResolvedVarFiles } from './tofu-var-files';
import { runWrangler } from './wrangler-cli';

const ROOT = findWorkspaceRoot(import.meta.dir);
const APP_DIR = join(ROOT, 'apps/stack');
const { paths: PATHS } = tofuLayout(join(import.meta.dirname, '..'));
const CF_API = 'https://api.cloudflare.com/client/v4';
const TEST_SUFFIX = 'm3-load-test';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function reroot(path: string): string {
  return path.startsWith('/') ? path : `../${path.replace(/^\.\//, '')}`;
}

export function renderLoadTestWranglerConfig(
  base: WranglerConfig,
  input: {
    readonly workerName: string;
    readonly hyperdriveId: string;
    readonly apiOrigin: string;
  }
): WranglerConfig {
  if (!input.workerName.includes(TEST_SUFFIX))
    throw new Error(`refusing non-test workerName "${input.workerName}"`);
  const prd = ENV_FILES['prd'];
  if (prd !== undefined && input.workerName === prd.worker.name)
    throw new Error(
      'refusing to render load-test config for production worker'
    );
  const assets = isRecord(base['assets'])
    ? {
        ...base['assets'],
        directory:
          typeof base['assets']['directory'] === 'string'
            ? reroot(base['assets']['directory'])
            : base['assets']['directory'],
      }
    : base['assets'];
  const { build: _build, routes: _routes, route: _route, ...rest } = base;
  return {
    ...rest,
    name: input.workerName,
    workers_dev: true,
    preview_urls: false,
    main:
      typeof base['main'] === 'string' ? reroot(base['main']) : base['main'],
    assets,
    placement: databasePlacement(GLOBAL.planetscale.region),
    services: [{ binding: SELF_BINDING, service: input.workerName }],
    hyperdrive: [{ binding: HYPERDRIVE_BINDING, id: input.hyperdriveId }],
    triggers: { crons: [] },
    vars: {
      ...(isRecord(base['vars']) ? base['vars'] : {}),
      DEPLOYMENT_ENVIRONMENT: TEST_SUFFIX,
      DEPLOYMENT_PROTECTION: 'standard',
      API_URL: input.apiOrigin,
      VITE_API_URL: input.apiOrigin,
      OAUTH_CALLBACK_ORIGIN: input.apiOrigin,
      BILLING_PROVIDER: 'none',
    },
  };
}

function requiredOutput(raw: Record<string, unknown>, key: string): string {
  const value = fieldOf(raw[key], 'value');
  if (typeof value !== 'string' || value.length === 0)
    fail(`m3-load-test: missing tofu output ${key}`);
  return value;
}

async function readOutputs(): Promise<Record<string, unknown>> {
  const env = process.env['SECRETS_ENV']?.trim() || 'prd';
  const target: Target = { stack: 'm3-load-test', env };
  writeResolvedVarFiles(PATHS);
  const { env: toolEnv, missing } = tofuEnvironment(process.env, PATHS, target);
  if (missing.length > 0) fail(`missing secrets: ${missing.join(', ')}`);
  if ((await tofuInit(initArgs(PATHS, target), toolEnv)) !== 0)
    fail('m3-load-test: tofu init failed');
  const shown = spawnTool('tofu', outputArgs(PATHS, target), {
    env: toolEnv,
    capture: true,
  });
  if (shown.status !== 0)
    fail(`m3-load-test: tofu output failed: ${shown.stderr}`);
  return parseShape(isJsonRecord, JSON.parse(shown.stdout), 'tofu outputs');
}

async function lookupWorkersSubdomain(
  accountId: string,
  cfToken: string
): Promise<string> {
  const res = await fetch(
    `${CF_API}/accounts/${encodeURIComponent(accountId)}/workers/subdomain`,
    { headers: { Authorization: `Bearer ${cfToken}` } }
  );
  if (!res.ok)
    fail(`could not read workers.dev subdomain (HTTP ${String(res.status)})`);
  const parsed: unknown = await res.json();
  const result = fieldOf(parsed, 'result');
  const subdomain = fieldOf(result, 'subdomain');
  if (typeof subdomain !== 'string' || subdomain.length === 0)
    fail('Cloudflare account has no workers.dev subdomain configured');
  return subdomain;
}

function writeSecretBindingsFile(
  outputs: Record<string, unknown>,
  authSecret: string,
  monitorToken: string
): { readonly dir: string; readonly path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'm3-worker-secrets-'));
  const path = join(dir, 'bindings.json');
  writeFileSync(
    path,
    JSON.stringify({
      SECRETS_ENV: TEST_SUFFIX,
      AUTH_SECRET: authSecret,
      SYNTHETIC_MONITOR_TOKEN: monitorToken,
      S3_BUCKET: requiredOutput(outputs, 'bucket'),
      S3_ENDPOINT: requiredOutput(outputs, 's3_endpoint'),
      S3_REGION: requiredOutput(outputs, 's3_region'),
      S3_ACCESS_KEY_ID: requiredOutput(outputs, 's3_access_key_id'),
      S3_SECRET_ACCESS_KEY: requiredOutput(outputs, 's3_secret_access_key'),
      SHARED_DATA_BUCKET: process.env['SHARED_DATA_BUCKET'] ?? '',
      SHARED_DATA_ENDPOINT: process.env['SHARED_DATA_ENDPOINT'] ?? '',
      SHARED_DATA_REGION: process.env['SHARED_DATA_REGION'] ?? 'auto',
      SHARED_DATA_ACCESS_KEY_ID: process.env['SHARED_DATA_ACCESS_KEY_ID'] ?? '',
      SHARED_DATA_SECRET_ACCESS_KEY:
        process.env['SHARED_DATA_SECRET_ACCESS_KEY'] ?? '',
    }),
    { mode: 0o600, flag: 'wx' }
  );
  return { dir, path };
}

async function deployWorkerWithSecrets(input: {
  readonly accountId: string;
  readonly cfToken: string;
  readonly workerName: string;
  readonly configPath: string;
  readonly outputs: Record<string, unknown>;
  readonly authSecret: string;
  readonly monitorToken: string;
}): Promise<void> {
  const secrets = writeSecretBindingsFile(
    input.outputs,
    input.authSecret,
    input.monitorToken
  );
  try {
    const env = { ...process.env, CLOUDFLARE_API_TOKEN: input.cfToken };
    const result = await runWrangler(
      input.accountId,
      ['deploy', '--config', input.configPath],
      env
    );
    if (result.exitCode !== 0) fail('wrangler deploy for m3-load-test failed');
    const secretResult = await runWrangler(
      input.accountId,
      ['secret', 'bulk', secrets.path, '--name', input.workerName],
      env
    );
    if (secretResult.exitCode !== 0)
      fail('wrangler secret bulk for m3-load-test failed');
  } finally {
    rmSync(secrets.path, { force: true });
    rmdirSync(secrets.dir);
  }
}

async function main(): Promise<void> {
  const cfToken = process.env['CLOUDFLARE_API_TOKEN']?.trim() ?? '';
  const authSecret = process.env['M3_EPHEMERAL_AUTH_SECRET']?.trim() ?? '';
  const monitorToken = process.env['M3_EPHEMERAL_MONITOR_TOKEN']?.trim() ?? '';
  if (!cfToken || !authSecret || !monitorToken)
    fail(
      'CLOUDFLARE_API_TOKEN, M3_EPHEMERAL_AUTH_SECRET, and M3_EPHEMERAL_MONITOR_TOKEN are required'
    );
  const targets = resolveTestTargets(
    process.env['M3_TEST_SUFFIX']?.trim() || TEST_SUFFIX
  );
  assertIsolatedTargets(targets);
  const outputs = await readOutputs();
  const hyperdriveId = requiredOutput(outputs, 'hyperdrive_id');
  const subdomain = await lookupWorkersSubdomain(targets.accountId, cfToken);
  const apiOrigin = `https://${targets.workerName}.${subdomain}.workers.dev`;
  const base = parseShape(
    isJsonRecord,
    Bun.TOML.parse(readFileSync(join(APP_DIR, 'wrangler.toml'), 'utf8')),
    'wrangler.toml'
  );
  const rendered = renderLoadTestWranglerConfig(base, {
    workerName: targets.workerName,
    hyperdriveId,
    apiOrigin,
  });
  const builder = Bun.spawn([hostRuntime.execPath, 'scripts/split-worker.ts'], {
    cwd: APP_DIR,
    env: { PATH: process.env['PATH'], NODE_ENV: 'production' },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if ((await builder.exited) !== 0) fail('Worker module build failed');
  const cacheDir = join(APP_DIR, '.cache');
  mkdirSync(cacheDir, { recursive: true });
  const configPath = join(cacheDir, 'wrangler.m3-load-test.json');
  writeFileSync(configPath, `${JSON.stringify(rendered, null, 2)}\n`);
  await deployWorkerWithSecrets({
    accountId: targets.accountId,
    cfToken,
    workerName: targets.workerName,
    configPath,
    outputs,
    authSecret,
    monitorToken,
  });
  writeLine(`M3_API_ORIGIN=${apiOrigin}`);
  writeLine(`M3_HYPERDRIVE_ID=${hyperdriveId}`);
}

if (import.meta.main) await main();
