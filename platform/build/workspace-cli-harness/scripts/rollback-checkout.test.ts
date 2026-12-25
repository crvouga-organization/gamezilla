import { expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { optionalOf, requireRecord, requireString } from './checked-json';
import { stepsIn } from './workflow-shape';

const ROOT = join(import.meta.dirname, '../../../..');

test.each(['rollback', 'promote', 'recover'])(
  'the sparse %s checkout runs in Node without installed workspace dependencies',
  (script) => {
    const jobs = requireRecord(
      requireRecord(
        Bun.YAML.parse(
          readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
        ),
        'deploy workflow'
      )['jobs'],
      'deploy workflow jobs'
    );
    const checkout = stepsIn(jobs['deploy-rollback'], 'deploy-rollback').find(
      (step) => step.uses?.startsWith('actions/checkout@')
    );
    const sparse = optionalOf(checkout?.with?.['sparse-checkout'], (value) =>
      requireString(value, 'sparse-checkout')
    );
    expect(sparse).toBeDefined();
    const cache = join(ROOT, '.cache');
    mkdirSync(cache, { recursive: true });
    const fixture = mkdtempSync(join(cache, 'rollback-checkout-'));
    try {
      for (const path of sparse?.trim().split(/\s+/) ?? []) {
        const target = join(fixture, path);
        mkdirSync(dirname(target), { recursive: true });
        cpSync(join(ROOT, path), target);
      }
      const result = Bun.spawnSync(
        [
          'node',
          '--permission',
          `--allow-fs-read=${fixture}`,
          join(
            fixture,
            `product/infrastructure/infra-server/scripts/${script}.ts`
          ),
        ],
        {
          cwd: fixture,
          env: { PATH: process.env['PATH'], GITHUB_ACTIONS: 'false' },
          stdout: 'pipe',
          stderr: 'pipe',
        }
      );
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr.toString()).toContain('Release workflow on main');
    } finally {
      removeTree(fixture, { whenLocked: 'leave' });
    }
  }
);

test('release data skips bulky documentation while integrity scans the full tree', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy workflow'
  );
  const jobs = requireRecord(deploy['jobs'], 'deploy workflow jobs');
  const checkout = (id: string) =>
    stepsIn(jobs[id], id).find((step) =>
      step.uses?.startsWith('actions/checkout@')
    )?.with;
  const integrity = checkout('release-integrity');
  expect(integrity).toBeDefined();
  expect(integrity?.['sparse-checkout']).toBeUndefined();
  for (const id of ['release-data', 'release-indexes']) {
    const inputs = checkout(id);
    expect(inputs?.['persist-credentials']).toBe(false);
    expect(inputs?.['sparse-checkout-cone-mode']).toBe(false);
    expect(
      requireString(inputs?.['sparse-checkout'], id).trim().split('\n')
    ).toEqual([
      '/*',
      '!/docs/competitive-intelligence/images/',
      '!/docs/audits/bdd/evidence/',
    ]);
  }
});

test('release indexes checks commit order before checkout so superseded commits release the lock immediately', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy workflow'
  );
  const jobs = requireRecord(deploy['jobs'], 'deploy workflow jobs');
  const steps = stepsIn(jobs['release-indexes'], 'release-indexes');
  const orderIndex = steps.findIndex((step) =>
    step.name?.includes('still the head of main')
  );
  const checkoutIndex = steps.findIndex((step) =>
    step.uses?.startsWith('actions/checkout@')
  );
  expect(orderIndex).toBeGreaterThanOrEqual(0);
  expect(checkoutIndex).toBeGreaterThan(orderIndex);
  for (const step of steps.slice(checkoutIndex)) {
    expect(step.if, step.name ?? step.uses ?? 'step').toContain(
      "steps.order.outputs.superseded != 'true'"
    );
  }
});
