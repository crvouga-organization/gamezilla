import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  retiredProviderAddresses,
  retiredStateRemoveArgs,
} from '@libs/infra-shared-ts/retired-provider-state';
import {
  stackDir,
  type Target,
  varFileArgs,
} from '@libs/infra-shared-ts/tofu-command';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { pinnedTool } from '../scripts/tofu-process';

const target: Target = { stack: 'foundation', env: 'prd' };

const GRAFANA = 'provider["registry.opentofu.org/grafana/grafana"]';

function resource(
  fields: Record<string, unknown>,
  provider: string
): Record<string, unknown> {
  return { mode: 'managed', provider, instances: [{}], ...fields };
}

function legacyState(): string {
  const resources = [
    resource(
      {
        module: 'module.observability',
        type: 'grafana_cloud_access_policy',
        name: 'write',
      },
      GRAFANA
    ),
    resource(
      {
        module: 'module.observability_views[0]',
        type: 'grafana_dashboard',
        name: 'this',
        instances: [{ index_key: 'a.json' }, { index_key: 'b.json' }],
      },
      `${GRAFANA}.views`
    ),
    resource(
      { mode: 'data', type: 'grafana_cloud_access_policies', name: 'kept' },
      GRAFANA
    ),
    resource(
      { mode: 'data', type: 'http', name: 'kept_rules' },
      'provider["registry.opentofu.org/hashicorp/http"]'
    ),
    resource(
      {
        module: 'module.secrets',
        type: 'infisical_secret',
        name: 'managed',
      },
      'provider["registry.opentofu.org/infisical/infisical"]'
    ),
    resource(
      {
        module: 'module.secrets',
        type: 'terraform_data',
        name: 'kept',
        instances: [{ attributes: { id: 'retained' } }],
      },
      'provider["terraform.io/builtin/terraform"]'
    ),
  ];
  return JSON.stringify({ version: 4, resources });
}

test('only resources of retired providers are forgotten, each address once', () => {
  expect(retiredProviderAddresses(legacyState())).toEqual([
    'data.grafana_cloud_access_policies.kept',
    'data.http.kept_rules',
    'module.observability.grafana_cloud_access_policy.write',
    'module.observability_views[0].grafana_dashboard.this',
    'module.secrets.infisical_secret.managed',
  ]);
  expect(retiredProviderAddresses('')).toEqual([]);
  expect(
    retiredProviderAddresses(JSON.stringify({ version: 4, resources: [] }))
  ).toEqual([]);
});

test('forgetting takes the state lock and keeps a backup', () => {
  const paths = { tofuDir: '/tofu', cacheDir: '/cache' };
  const args = retiredStateRemoveArgs(paths, target, ['a.b']);
  expect(args.slice(0, 4)).toEqual([
    '-chdir=/tofu/stacks/foundation',
    'state',
    'rm',
    '-no-color',
  ]);
  expect(args).toContain('-lock-timeout=30s');
  expect(args).toContain(
    '-backup=/cache/foundation-prd-retired-providers.tfstate.backup'
  );
  expect(args).not.toContain('-lock=false');
  expect(args.at(-1)).toBe('a.b');
  expect(() => retiredStateRemoveArgs(paths, target, [])).toThrow();
});

test('OpenTofu forgets retired provider state without the provider and without destroying anything', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-provider-state-'));
  const paths = { tofuDir: dir, cacheDir: dir };
  const stack = stackDir(paths, target.stack);
  const tofu = (...args: string[]) =>
    Bun.spawnSync([...pinnedTool('tofu'), `-chdir=${stack}`, ...args], {
      env: { PATH: process.env['PATH'] },
    });
  try {
    mkdirSync(stack, { recursive: true });
    mkdirSync(join(dir, 'vars/envs'), { recursive: true });
    writeFileSync(join(dir, 'vars/global.tfvars.json'), '{}');
    writeFileSync(join(dir, 'vars/envs/prd.tfvars.json'), '{}');
    mkdirSync(join(stack, 'secrets'));
    writeFileSync(
      join(stack, 'main.tf'),
      'module "secrets" { source = "./secrets" }\n'
    );
    writeFileSync(
      join(stack, 'secrets/main.tf'),
      'resource "terraform_data" "kept" {}\n'
    );
    expect(tofu('init', '-no-color').exitCode).toBe(0);
    writeFileSync(join(stack, 'terraform.tfstate'), legacyState());
    expect(tofu('plan', '-no-color').exitCode).toBe(1);
    const pulled = tofu('state', 'pull').stdout.toString();
    const addresses = retiredProviderAddresses(pulled);
    const removed = tofu(
      ...retiredStateRemoveArgs(paths, target, addresses).slice(1)
    );
    expect(removed.stderr.toString()).toBe('');
    expect(removed.exitCode).toBe(0);
    expect(
      retiredProviderAddresses(tofu('state', 'pull').stdout.toString())
    ).toEqual([]);
    expect(
      tofu('state', 'list', ...varFileArgs(paths, target)).stdout.toString()
    ).toBe('module.secrets.terraform_data.kept\n');
    const plan = tofu('plan', '-no-color', '-detailed-exitcode');
    expect(plan.stderr.toString()).toBe('');
    expect(plan.exitCode).toBe(0);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});
