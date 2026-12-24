import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  lockedProviders,
  retiredProviderAddresses,
  retiredStateRemoveArgs,
} from '@product/infra-shared/retired-provider-state';
import {
  stackDir,
  type Target,
  varFileArgs,
} from '@product/infra-shared/tofu-command';
import { removeTree } from '@platform/fs-server/remove-tree';
import { snapshotLockedProviders } from '../scripts/retired-provider-state';
import { pinnedTool } from '../scripts/tofu-process';

const target: Target = { stack: 'foundation', env: 'prd' };

const RETIRED = 'provider["registry.opentofu.org/example/retired"]';
const KEPT = 'registry.opentofu.org/example/kept';
const LOCK = `provider "${KEPT}" {\n  version = "1.0.0"\n}\n`;
const locked = lockedProviders(LOCK);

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
        module: 'module.telemetry',
        type: 'retired_policy',
        name: 'write',
      },
      RETIRED
    ),
    resource(
      {
        module: 'module.views[0]',
        type: 'retired_dashboard',
        name: 'this',
        instances: [{ index_key: 'a.json' }, { index_key: 'b.json' }],
      },
      `${RETIRED}.views`
    ),
    resource({ mode: 'data', type: 'retired_policies', name: 'kept' }, RETIRED),
    resource(
      { module: 'module.secrets', type: 'other_secret', name: 'managed' },
      'provider["registry.opentofu.org/example/other"]'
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

test('only resources of providers the lock file no longer declares are forgotten, each address once', () => {
  expect(locked).toEqual(new Set([KEPT]));
  expect(retiredProviderAddresses(legacyState(), locked)).toEqual([
    'data.retired_policies.kept',
    'module.secrets.other_secret.managed',
    'module.telemetry.retired_policy.write',
    'module.views[0].retired_dashboard.this',
  ]);
  expect(retiredProviderAddresses('', locked)).toEqual([]);
  expect(
    retiredProviderAddresses(
      JSON.stringify({ version: 4, resources: [] }),
      locked
    )
  ).toEqual([]);
});

test('state of a retired module is forgotten even when its provider is still locked, so refresh never reads it', () => {
  const grafana = 'provider["registry.opentofu.org/example/kept"]';
  const state = JSON.stringify({
    version: 4,
    resources: [
      resource(
        {
          module: 'module.observability_views',
          type: 'kept_folder',
          name: 'v',
        },
        `${grafana}.views`
      ),
      resource(
        {
          module: 'module.observability_views.module.inner[0]',
          type: 'kept_dashboard',
          name: 'd',
        },
        `${grafana}.views`
      ),
      resource(
        {
          module: 'module.observability_views_other',
          type: 'kept_x',
          name: 'x',
        },
        grafana
      ),
      resource(
        { module: 'module.observability', type: 'kept_y', name: 'y' },
        grafana
      ),
    ],
  });
  expect(retiredProviderAddresses(state, locked)).toEqual(
    [
      'module.observability_views.module.inner[0].kept_dashboard.d',
      'module.observability_views.kept_folder.v',
    ].sort()
  );
  expect(retiredProviderAddresses(state, locked, [])).toEqual([]);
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
    const addresses = retiredProviderAddresses(pulled, locked);
    const removed = tofu(
      ...retiredStateRemoveArgs(paths, target, addresses).slice(1)
    );
    expect(removed.stderr.toString()).toBe('');
    expect(removed.exitCode).toBe(0);
    expect(
      retiredProviderAddresses(tofu('state', 'pull').stdout.toString(), locked)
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

test('the lock snapshot taken before init (which re-adds state-required providers to the lock file) still counts a provider that init later re-adds for the state as retired', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-lock-snapshot-'));
  const paths = { tofuDir: dir, cacheDir: dir };
  const lockFile = join(stackDir(paths, target.stack), '.terraform.lock.hcl');
  const state = JSON.stringify({
    version: 4,
    resources: [
      resource(
        { module: 'module.old', type: 'retired_policy', name: 'p' },
        RETIRED
      ),
    ],
  });
  try {
    mkdirSync(stackDir(paths, target.stack), { recursive: true });
    writeFileSync(lockFile, LOCK);
    const snapshot = snapshotLockedProviders(paths, target);
    writeFileSync(
      lockFile,
      `${LOCK}provider "registry.opentofu.org/example/retired" {\n  version = "1.0.0"\n}\n`
    );
    expect(retiredProviderAddresses(state, snapshot)).toEqual([
      'module.old.retired_policy.p',
    ]);
    expect(
      retiredProviderAddresses(state, snapshotLockedProviders(paths, target))
    ).toEqual([]);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});
