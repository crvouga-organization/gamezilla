#!/usr/bin/env bun
// @io-wall-ok filesystem process environment
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '@product/infra-secrets-server/paths';
import { runAsync } from '@product/infra-secrets-server/subprocess';
import { requireReleaseWorkflow } from '@product/infra-server/release-context';
import {
  dataOutputLines,
  parseClaimRecord,
} from '@product/infra-server/release-outputs';
import {
  identityInput,
  requireConfiguredIdentity,
} from '@product/product-brand-shared/identity-input';
import { PRODUCT } from '@product/product-identity-shared/product-identity';

const PHASE_TASKS = {
  build: ['@apps/stack#release:prepare'],
  claim: ['@product/app-shell-server#release:claim'],
  data: ['@apps/stack#release:data'],
  indexes: ['@product/app-shell-server#migrate:indexes', '--only'],
  full: ['@apps/stack#deploy', '@product/app-shell-server#migrate:indexes'],
} as const;

type Phase = keyof typeof PHASE_TASKS;

function withSecrets(
  command: readonly string[],
  label: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<unknown> {
  return runAsync(
    'bun',
    [
      'run',
      'product/infrastructure/infra-secrets-server/scripts/secrets-run.ts',
      '--',
      ...command,
    ],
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
      ['run', 'apps/stack/scripts/deploy.ts', 'build-and-upload'],
      { cwd: REPO_ROOT, env: preparedEnv, label: 'Release pipeline (build)' }
    );
  } else {
    await withSecrets(
      ['bun', 'run', 'apps/stack/scripts/deploy.ts', 'build-and-upload'],
      'Release pipeline (build)'
    );
  }
  await runAsync('bun', ['run', 'apps/stack/scripts/release-prepared.ts'], {
    cwd: REPO_ROOT,
    label: 'Release pipeline (prepare)',
  });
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
      join(
        REPO_ROOT,
        'product/app-shell/app-shell-server/.cache/release-data.json'
      ),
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
    'product/billing/billing-server',
    'billing:sync',
    'Release pipeline (billing:sync)',
    env
  );
  const schema = runAsync(
    'bun',
    [
      'run',
      '--cwd',
      'product/app-shell/app-shell-server',
      'scripts/migrate-cli.ts',
      '--phase=schema',
    ],
    { cwd: REPO_ROOT, env, label: 'Release pipeline (migrate:schema)' }
  );
  const postSchema = schema.then(() =>
    Promise.all([
      runPackageScript(
        'product/app-shell/app-shell-server',
        'migrate:packs',
        'Release pipeline (migrate:packs)',
        env
      ),
      runPackageScript(
        'product/games/chess/chess-puzzle-server',
        'initialize:catalog',
        'Release pipeline (initialize:catalog)',
        env
      ),
      runPackageScript(
        'apps/api',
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
    'product/app-shell/app-shell-server',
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
    [
      'bun',
      'run',
      '--cwd',
      'product/app-shell/app-shell-server',
      'release:claim',
    ],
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
      'product/app-shell/app-shell-server',
      'migrate:indexes',
      'Release pipeline (indexes)',
      preparedEnv
    );
    return;
  }
  await withSecrets(
    [
      'bun',
      'run',
      '--cwd',
      'product/app-shell/app-shell-server',
      'migrate:indexes',
    ],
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
