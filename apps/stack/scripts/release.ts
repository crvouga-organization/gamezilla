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
  webDeploySequence,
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

const dataRoot = join(import.meta.dirname, '../../..');
const database = 'product/app-shell/app-shell-server';

function writeDataOutcome(
  outcome: 'applied' | 'superseded',
  sequence: number
): void {
  const lines = dataOutputLines(outcome, sequence);
  if (outcome === 'applied') {
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  const output = process.env['GITHUB_OUTPUT'];
  if (output) appendFileSync(output, `${lines.join('\n')}\n`);
}

async function publishPreparedData(env: NodeJS.ProcessEnv): Promise<void> {
  const sequence = webDeploySequence(env['GITHUB_RUN_NUMBER']);
  const run = (script: string, ...args: string[]) =>
    runAsync('bun', [join(dataRoot, script), ...args], {
      cwd: dataRoot,
      env: { ...env, RELEASE_SEQUENCE: String(sequence) },
      label: script,
    });
  await run(`${database}/scripts/release-claim.js`);
  const outcome = parseClaimRecord(
    readFileSync(join(dataRoot, database, '.cache/release-data.json'), 'utf8'),
    sequence
  );
  if (outcome === 'applied') {
    await run(`${database}/scripts/migrate-cli.js`, '--phase=schema');
    await run('apps/api/scripts/publish-policy.js');
  }
  writeDataOutcome(outcome, sequence);
}

if (import.meta.main) {
  requireReleaseWorkflow(process.env);
  const env = preparedConfiguredReleaseEnv();
  if (env === null)
    throw new Error('Release requires a configured product identity');
  const phase = process.argv[2];
  if (phase === 'build') {
    await runAsync('bun', ['run', '--cwd', 'apps/stack', 'release:upload'], {
      cwd: REPO_ROOT,
      env,
      label: 'Release build',
    });
  } else if (phase === 'data') await publishPreparedData(env);
  else throw new Error('release.ts takes build or data');
}
