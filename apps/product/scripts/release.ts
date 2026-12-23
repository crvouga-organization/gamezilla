#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requireReleaseWorkflow } from '@product/infra-server/release-context';
import {
  dataOutputLines,
  parseClaimRecord,
} from '@product/infra-server/release-outputs';
import {
  identityInput,
  requireConfiguredIdentity,
} from '@product/brand-shared/identity-input';
import { PRODUCT } from '@product/identity-shared/product-identity';
import { REPO_ROOT } from '@product/secrets-server/paths';
import { runAsync } from '@product/secrets-server/subprocess';

const PHASE_TASKS = {
  build: ['@apps/product#release:prepare'],
  claim: ['@product/runtime-server#release:claim'],
  data: ['@apps/product#release:data'],
  indexes: ['@product/runtime-server#migrate:indexes', '--only'],
  full: ['@apps/product#deploy', '@product/runtime-server#migrate:indexes'],
} as const;

type Phase = keyof typeof PHASE_TASKS;

function withSecrets(
  command: readonly string[],
  label: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<unknown> {
  return runAsync(
    'bun',
    ['run', 'product/secrets-server/scripts/secrets-run.ts', '--', ...command],
    { cwd: REPO_ROOT, env, label }
  );
}

function turbo(
  phase: Phase,
  env: NodeJS.ProcessEnv = process.env
): Promise<unknown> {
  return withSecrets(
    [
      'turbo',
      'run',
      ...PHASE_TASKS[phase],
      ...(phase === 'build' || phase === 'full' ? ['--cache=local:'] : []),
      ...(phase === 'data' ? ['--concurrency=100%'] : []),
    ],
    `Release pipeline (${phase})`,
    env
  );
}

async function buildVersion(): Promise<void> {
  if (process.env['PRODUCT_IDENTITY_PREPARED'] !== 'configured') {
    await turbo('build');
    return;
  }
  await withSecrets(
    ['bun', 'run', 'apps/product/scripts/deploy.ts', 'build-and-upload'],
    'Release pipeline (build)'
  );
  await runAsync(
    'bun',
    ['run', 'apps/product/scripts/release-prepared.ts'],
    {
      cwd: REPO_ROOT,
      label: 'Release pipeline (prepare)',
    }
  );
}

function runPackageScript(
  cwd: string,
  script: string,
  label: string,
  env: NodeJS.ProcessEnv
): Promise<unknown> {
  return runAsync('bun', ['run', '--cwd', cwd, script], {
    cwd: REPO_ROOT,
    env,
    label,
  });
}

function writeDataOutcome(outcome: 'applied' | 'superseded'): void {
  const lines = dataOutputLines(outcome);
  if (outcome === 'applied') {
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  const output = process.env['GITHUB_OUTPUT'];
  if (output) appendFileSync(output, `${lines.join('\n')}\n`);
}

function claimSuperseded(): boolean {
  const outcome = parseClaimRecord(
    readFileSync(
      join(REPO_ROOT, 'product/runtime-server/.cache/release-data.json'),
      'utf8'
    )
  );
  if (outcome !== 'superseded') return false;
  process.stdout.write(
    'A newer commit already claimed the release data; this commit publishes none.\n'
  );
  writeDataOutcome(outcome);
  return true;
}

async function runPreparedDataTasks(env: NodeJS.ProcessEnv): Promise<void> {
  const billing = runPackageScript(
    'product/billing-server',
    'billing:sync',
    'Release pipeline (billing:sync)',
    env
  );
  const schema = runAsync(
    'bun',
    [
      'run',
      '--cwd',
      'product/runtime-server',
      'scripts/migrate-cli.ts',
      '--phase=schema',
    ],
    { cwd: REPO_ROOT, env, label: 'Release pipeline (migrate:schema)' }
  );
  const postSchema = schema.then(() =>
    Promise.all([
      runPackageScript(
        'product/runtime-server',
        'migrate:packs',
        'Release pipeline (migrate:packs)',
        env
      ),
      runPackageScript(
        'product/chess-puzzle-server',
        'initialize:catalog',
        'Release pipeline (initialize:catalog)',
        env
      ),
      runPackageScript(
        'apps/product-api',
        'publish:permission-policy',
        'Release pipeline (publish:permission-policy)',
        env
      ),
    ])
  );
  await Promise.all([billing, postSchema]);
  writeDataOutcome('applied');
}

async function publishPreparedData(): Promise<void> {
  const identity = identityInput(process.env['PRODUCT_IDENTITY_JSON']);
  requireConfiguredIdentity(process.env['PRODUCT_IDENTITY_JSON'], PRODUCT);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PRODUCT_IDENTITY_MODE: 'configured',
    PRODUCT_IDENTITY_JSON: JSON.stringify(identity),
    PRODUCT_IDENTITY_PREPARED: 'configured',
  };
  await runPackageScript(
    'product/runtime-server',
    'release:claim',
    'Release pipeline (claim)',
    env
  );
  if (claimSuperseded()) return;
  await runPreparedDataTasks(env);
}

async function publishData(): Promise<void> {
  if (
    process.env['PRODUCT_IDENTITY_PREPARED'] === 'configured' &&
    process.env['PRODUCT_IDENTITY_MODE'] !== 'fixture'
  ) {
    await publishPreparedData();
    return;
  }
  await withSecrets(
    ['bun', 'run', '--cwd', 'product/runtime-server', 'release:claim'],
    'Release pipeline (claim)'
  );
  if (claimSuperseded()) return;
  const dataEnv: NodeJS.ProcessEnv =
    process.env['PRODUCT_IDENTITY_MODE'] === 'fixture'
      ? process.env
      : { ...process.env, PRODUCT_IDENTITY_PREPARED: 'configured' };
  await turbo('data', dataEnv);
}

const phase = process.argv[2];
if (
  phase !== 'build' &&
  phase !== 'data' &&
  phase !== 'indexes' &&
  phase !== 'full'
) {
  throw new Error('release.ts takes `build`, `data`, `indexes` or `full`');
}
requireReleaseWorkflow(process.env);
if (phase === 'build') await buildVersion();
else if (phase === 'data') await publishData();
else if (phase === 'indexes')
  await withSecrets(
    ['bun', 'run', '--cwd', 'product/runtime-server', 'migrate:indexes'],
    'Release pipeline (indexes)'
  );
else await turbo(phase);
