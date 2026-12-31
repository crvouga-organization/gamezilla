// @io-wall-ok filesystem process environment

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { envFile } from '@product/infra-shared/envs';
import {
  CONSOLE_APP,
  CONSOLE_CONFIG,
  consoleAccess,
  consoleWorkerConfig,
  consoleWorkerSecrets,
} from '@product/infra-shared/factory-console-worker';
import { requireConfiguredIdentity } from '@product/product-brand-shared/identity-input';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { writeLine } from './cli-runtime';
import { runWrangler } from './wrangler-cli';

const ROOT = findWorkspaceRoot(import.meta.dir);
const { env } = process;
const dryRun = process.argv.includes('--dry-run');
const config = join(ROOT, CONSOLE_CONFIG);
const secrets = join(dirname(config), 'wrangler-secrets.json');

if (!existsSync(join(ROOT, CONSOLE_APP, '.cache/dist/index.html')))
  throw new Error(
    'Build the console screens first: bun --filter @apps/factory-console build'
  );
if (!dryRun) requireConfiguredIdentity(env['PRODUCT_IDENTITY_JSON'], PRODUCT);

const rendered = consoleWorkerConfig({
  repository: env['GITHUB_REPOSITORY'] ?? '',
  access: consoleAccess(
    env['FACTORY_CONSOLE_ACCESS_ISSUER'],
    env['FACTORY_CONSOLE_ACCESS_AUDIENCE']
  ),
});
const sent = consoleWorkerSecrets(env);
mkdirSync(dirname(config), { recursive: true });
writeFileSync(config, JSON.stringify(rendered, undefined, 2));
writeFileSync(secrets, JSON.stringify(sent), { mode: 0o600 });

const { exitCode } = await runWrangler(envFile('prd').cloudflare.account_id, [
  'deploy',
  '--config',
  config,
  '--secrets-file',
  secrets,
  ...(dryRun ? ['--dry-run'] : []),
]).finally(() => rmSync(secrets, { force: true }));
if (exitCode !== 0) process.exit(exitCode);

const sign = rendered['vars'] !== undefined && 'ACCESS_ISSUER' in Object(rendered['vars']);
writeLine(
  `${dryRun ? 'Checked' : 'Deployed'} ${String(rendered['name'])}. Secrets sent: ${Object.keys(sent).join(', ') || 'none'}. Edge sign-in: ${sign ? 'on' : 'off'}.`
);
