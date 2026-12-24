// @io-wall-ok process environment
import { spawnSync } from 'node:child_process';
import { configuredIdentity } from '@product/product-brand-shared/identity-input';
import { configuredCommandInput } from '@product/infra-secrets-server/configured-command-input';
import { fieldOf } from '@product/infra-secrets-server/json-shape';
import { REPO_ROOT } from '../src/paths';

const input = configuredCommandInput(
  process.argv.slice(2),
  process.env['PRODUCT_IDENTITY_MODE'],
  process.env['PRODUCT_IDENTITY_PREPARED']
);
const mode = input.mode;
const requested = input.command;
function repositoryIdentity(): string | undefined {
  const response = spawnSync(
    'gh',
    ['api', 'repos/{owner}/{repo}/actions/variables/PRODUCT_IDENTITY_JSON'],
    {
      cwd: REPO_ROOT,
      env: process.env,
      encoding: 'utf8',
    }
  );
  if (response.status !== 0) return undefined;
  try {
    const data: unknown = JSON.parse(response.stdout);
    const value = fieldOf(data, 'value');
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}
const identity =
  mode === 'configured'
    ? configuredIdentity(
        process.env['PRODUCT_IDENTITY_JSON'],
        repositoryIdentity
      )
    : undefined;
const configuredEnv = {
  ...process.env,
  PRODUCT_IDENTITY_MODE: mode,
  VERIFY_BRAND_IDENTITY_JSON:
    mode === 'fixture'
      ? (process.env['PRODUCT_IDENTITY_JSON'] ??
        process.env['VERIFY_BRAND_IDENTITY_JSON'])
      : undefined,
  PRODUCT_IDENTITY_JSON:
    identity === undefined ? undefined : JSON.stringify(identity),
};
const tasks =
  mode === 'fixture'
    ? [
        '@product/release-gate-harness#generate:brand-artifacts',
        '@product/infra-observability-server#generate:slo',
        '@product/release-gate-harness#generate:identity-agents',
      ]
    : ['@product/release-gate-harness#configure:brand'];

if (input.prepareIdentity) {
  const configured = spawnSync(
    process.execPath,
    ['x', 'turbo', 'run', ...tasks],
    { cwd: REPO_ROOT, env: configuredEnv, stdio: 'inherit' }
  );
  if (configured.status !== 0) process.exit(configured.status ?? 1);
}

const childEnv: NodeJS.ProcessEnv = input.prepareIdentity
  ? { ...configuredEnv, PRODUCT_IDENTITY_PREPARED: mode }
  : configuredEnv;

const result = spawnSync(requested[0] ?? '', requested.slice(1), {
  cwd: REPO_ROOT,
  env: childEnv,
  stdio: 'inherit',
  shell: requested.length === 1,
});
if (result.error !== undefined) throw result.error;
process.exit(result.status ?? 1);
