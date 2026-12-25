import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';

const ROOT = mkdtempSync(join(tmpdir(), 'harness-timeout-'));
const REPO = join(import.meta.dir, '../../../..');

afterAll(() => {
  removeTree(ROOT, { whenLocked: 'leave' });
});

const FIXTURE_RUN_TIMEOUT_MS = 30_000;

// regression: harness-timeout-probe-omits-cli-budget
// regression: harness-package-tests-default-five-second-timeout
test(
  "a package's own harness test runs under the product-harness wall clock",
  () => {
    const fixture = join(ROOT, 'slow-world.test.ts');
    writeFileSync(
      fixture,
      `import { test } from 'bun:test';\n` +
        `test('a world past five seconds', () => Bun.sleep(5_100));\n`,
      'utf8'
    );
    const run = spawnSync(
      'bun',
      [
        'test',
        '--timeout',
        String(PRODUCT_HARNESS_TIMEOUT_MS),
        '--tsconfig-override',
        join(REPO, 'tsconfig.json'),
        '--conditions=browser',
        '--conditions=development',
        '--preload',
        join(REPO, 'platform/testing/bun-test-solid-client/src/preload.ts'),
        '--preload',
        join(REPO, 'product/developer-tools/test-world-harness/src/preload.ts'),
        fixture,
      ],
      { cwd: ROOT, encoding: 'utf8' }
    );
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
  },
  FIXTURE_RUN_TIMEOUT_MS
);
