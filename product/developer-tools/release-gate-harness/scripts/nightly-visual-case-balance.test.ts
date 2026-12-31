import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  requireNumberArray,
  requireRecord,
  requireString,
} from '@platform/workspace-cli-harness/checked-json';

const root = join(import.meta.dirname, '../../../..');
const SHARDS = 12;
const ui = join(root, 'product/developer-tools/storybook-harness');
type VisualJob = {
  readonly env: { readonly PWTEST_SHARD_WEIGHTS: string };
  readonly strategy: { readonly matrix: { readonly shard: readonly number[] } };
};

function visualJobOf(value: unknown, id: string): VisualJob {
  const job = requireRecord(value, `job ${id}`);
  const env = requireRecord(job['env'], `${id} env`);
  const matrix = requireRecord(
    requireRecord(job['strategy'], `${id} strategy`)['matrix'],
    `${id} matrix`
  );
  return {
    env: {
      PWTEST_SHARD_WEIGHTS: requireString(
        env['PWTEST_SHARD_WEIGHTS'],
        `${id} PWTEST_SHARD_WEIGHTS`
      ),
    },
    strategy: {
      matrix: { shard: requireNumberArray(matrix['shard'], `${id} shard`) },
    },
  };
}

const workflow = {
  jobs: Object.fromEntries(
    Object.entries(
      requireRecord(
        requireRecord(
          Bun.YAML.parse(
            readFileSync(
              join(root, '.github/workflows/verify-visual-regression.yml'),
              'utf8'
            )
          ),
          'nightly workflow'
        )['jobs'],
        'nightly workflow jobs'
      )
    )
      .filter(([id]) => id.startsWith('verify-nightly-visual'))
      .map(([id, job]) => [id, visualJobOf(job, id)])
  ),
};

async function collected(dir: string, shard: number, weights: string) {
  const result = Bun.spawn(
    [
      'node',
      join(ui, 'node_modules/@playwright/test/cli.js'),
      'test',
      '--list',
      '--fully-parallel',
      `--shard=${shard}/${String(SHARDS)}`,
    ],
    {
      cwd: dir,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        JEST_WORKER_ID: '',
        PWTEST_SHARD_WEIGHTS: weights,
      },
    }
  );
  const [code, stdout, stderr] = await Promise.all([
    result.exited,
    new Response(result.stdout).text(),
    new Response(result.stderr).text(),
  ]);
  expect(code, stderr).toBe(0);
  return Array.from(stdout.matchAll(/case (\d+)$/gm), (m) => Number(m[1]));
}

// regression: nightly-visual-end-shards-outlast-guard
test('all twelve jobs use the same Playwright allocation with smaller end partitions', async () => {
  const allocations = new Map<number, string>();
  for (const [id, job] of Object.entries(workflow.jobs)) {
    if (!id.startsWith('verify-nightly-visual')) continue;
    for (const shard of job.strategy.matrix.shard)
      allocations.set(shard, job.env.PWTEST_SHARD_WEIGHTS);
  }
  expect([...allocations.keys()].sort((a, b) => a - b)).toEqual(
    Array.from({ length: SHARDS }, (_, index) => index + 1)
  );
  expect(new Set(allocations.values()).size).toBe(1);
  const weights = present(allocations.get(1), 'allocations.get(1)');
  const shares = weights.split(':').map(Number);
  expect(shares).toHaveLength(SHARDS);
  expect(shares.every((n) => Number.isSafeInteger(n) && n > 0)).toBe(true);
  const average = shares.reduce((sum, value) => sum + value, 0) / SHARDS;
  expect(
    present(shares.at(-1), 'shares.at(-1)') +
      present(shares.at(-2), 'shares.at(-2)')
  ).toBeLessThan(2 * average);
  const cache = join(ui, '.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'visual-shard-contract-'));
  try {
    const total = 240;
    writeFileSync(
      join(dir, 'inventory.spec.ts'),
      `import { test } from '@playwright/test';
       for (let i = 0; i < ${total}; i++) test('case ' + i, () => {});`
    );
    const [first, last] = await Promise.all([
      collected(dir, 1, weights),
      collected(dir, SHARDS, weights),
    ]);
    expect(first[0]).toBe(0);
    expect(last.at(-1)).toBe(total - 1);
    expect(first.length).toBeLessThan(total / SHARDS);
    expect(last.length).toBeLessThan(total / SHARDS);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}, 15_000);
