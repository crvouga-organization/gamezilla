#!/usr/bin/env bun
// @io-wall-ok process environment
import { REPO_ROOT } from '@product/infra-secrets-server/paths';
import { runAsync } from '@product/infra-secrets-server/subprocess';
import { requireReleaseWorkflow } from '@product/infra-server/release-context';
import { webDeploySequence } from '@product/infra-server/release-outputs';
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
  } else if (phase === 'data') {
    Object.assign(process.env, env);
    const { publishReleaseData } = await import('./release-data');
    await publishReleaseData(webDeploySequence(env['GITHUB_RUN_NUMBER']));
  } else throw new Error('release.ts takes build or data');
}
