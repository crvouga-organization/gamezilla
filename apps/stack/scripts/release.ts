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
  await runAsync(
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
  await runPackageScript(
    'apps/api',
    'publish:permission-policy',
    'Publish runtime permission policy',
    env
  );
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

if (import.meta.main) {
  requireReleaseWorkflow(process.env);
  const env = preparedConfiguredReleaseEnv();
  if (env === null)
    throw new Error('Release requires a configured product identity');
  const phase = process.argv[2];
  if (phase === 'build') {
    await runPackageScript(
      'apps/stack',
      'release:upload',
      'Release build',
      env
    );
  } else if (phase === 'data') await publishPreparedData(env);
  else throw new Error('release.ts takes build or data');
}
