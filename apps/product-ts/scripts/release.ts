#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requireReleaseWorkflow } from '@libs/infra-server-ts/release-context';
import {
  dataOutputLines,
  parseClaimRecord,
} from '@libs/infra-server-ts/release-outputs';
import {
  identityInput,
  requireConfiguredIdentity,
} from '@libs/product-brand-shared-ts/identity-input';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { REPO_ROOT } from '@libs/secrets-server-ts/paths';
import { runAsync } from '@libs/secrets-server-ts/subprocess';

const PHASE_TASKS = {
  build: ['@apps/product-ts#release:prepare'],
  claim: ['@libs/runtime-server-ts#release:claim'],
  data: ['@apps/product-ts#release:data'],
  indexes: ['@libs/runtime-server-ts#migrate:indexes', '--only'],
  full: ['@apps/product-ts#deploy', '@libs/runtime-server-ts#migrate:indexes'],
} as const;

type Phase = keyof typeof PHASE_TASKS;

function withSecrets(
  command: readonly string[],
  label: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<unknown> {
  return runAsync(
    'bun',
    ['run', 'libs/secrets-server-ts/scripts/secrets-run.ts', '--', ...command],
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

export function preparedConfiguredReleaseEnv(
  source: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv | null {
  if (
    source['PRODUCT_IDENTITY_PREPARED'] !== 'configured' ||
    source['PRODUCT_IDENTITY_MODE'] === 'fixture'
  ) {
    return null;
  }
  const identity = identityInput(source['PRODUCT_IDENTITY_JSON']);
  requireConfiguredIdentity(source['PRODUCT_IDENTITY_JSON'], PRODUCT);
  return {
    ...source,
    PRODUCT_IDENTITY_MODE: 'configured',
    PRODUCT_IDENTITY_JSON: JSON.stringify(identity),
    PRODUCT_IDENTITY_PREPARED: 'configured',
  };
}

async function buildVersion(): Promise<void> {
  if (process.env['PRODUCT_IDENTITY_PREPARED'] !== 'configured') {
    await turbo('build');
    return;
  }
  const preparedEnv = preparedConfiguredReleaseEnv();
  if (preparedEnv !== null) {
    await runAsync(
      'bun',
      ['run', 'apps/product-ts/scripts/deploy.ts', 'build-and-upload'],
      { cwd: REPO_ROOT, env: preparedEnv, label: 'Release pipeline (build)' }
    );
  } else {
    await withSecrets(
      ['bun', 'run', 'apps/product-ts/scripts/deploy.ts', 'build-and-upload'],
      'Release pipeline (build)'
    );
  }
  await runAsync(
    'bun',
    ['run', 'apps/product-ts/scripts/release-prepared.ts'],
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
      join(REPO_ROOT, 'libs/runtime-server-ts/.cache/release-data.json'),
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
    'libs/billing-server-ts',
    'billing:sync',
    'Release pipeline (billing:sync)',
    env
  );
  const schema = runAsync(
    'bun',
    [
      'run',
      '--cwd',
      'libs/runtime-server-ts',
      'scripts/migrate-cli.ts',
      '--phase=schema',
    ],
    { cwd: REPO_ROOT, env, label: 'Release pipeline (migrate:schema)' }
  );
  const postSchema = schema.then(() =>
    Promise.all([
      runPackageScript(
        'libs/runtime-server-ts',
        'migrate:packs',
        'Release pipeline (migrate:packs)',
        env
      ),
      runPackageScript(
        'libs/chess-puzzle-server-ts',
        'initialize:catalog',
        'Release pipeline (initialize:catalog)',
        env
      ),
      runPackageScript(
        'apps/product-api-ts',
        'publish:permission-policy',
        'Release pipeline (publish:permission-policy)',
        env
      ),
    ])
  );
  await Promise.all([billing, postSchema]);
  writeDataOutcome('applied');
}

async function publishPreparedData(env: NodeJS.ProcessEnv): Promise<void> {
  await runPackageScript(
    'libs/runtime-server-ts',
    'release:claim',
    'Release pipeline (claim)',
    env
  );
  if (claimSuperseded()) return;
  await runPreparedDataTasks(env);
}

async function publishData(): Promise<void> {
  const preparedEnv = preparedConfiguredReleaseEnv();
  if (preparedEnv !== null) {
    await publishPreparedData(preparedEnv);
    return;
  }
  await withSecrets(
    ['bun', 'run', '--cwd', 'libs/runtime-server-ts', 'release:claim'],
    'Release pipeline (claim)'
  );
  if (claimSuperseded()) return;
  const dataEnv: NodeJS.ProcessEnv =
    process.env['PRODUCT_IDENTITY_MODE'] === 'fixture'
      ? process.env
      : { ...process.env, PRODUCT_IDENTITY_PREPARED: 'configured' };
  await turbo('data', dataEnv);
}

async function reconcileIndexes(): Promise<void> {
  const preparedEnv = preparedConfiguredReleaseEnv();
  if (preparedEnv !== null) {
    await runPackageScript(
      'libs/runtime-server-ts',
      'migrate:indexes',
      'Release pipeline (indexes)',
      preparedEnv
    );
    return;
  }
  await withSecrets(
    ['bun', 'run', '--cwd', 'libs/runtime-server-ts', 'migrate:indexes'],
    'Release pipeline (indexes)'
  );
}

if (import.meta.main) {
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
  else if (phase === 'indexes') await reconcileIndexes();
  else await turbo(phase);
}
