import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PRODUCT_HARNESS_TIMEOUT_MS } from '@product/test-world-harness/product-harness-timeout';

test(
  'a revoked session cannot retain puzzle progress on another device',
  () => {
    // regression: sync-boot-reuses-revoked-session
    const result = spawnSync(
      'bun',
      [
        'run',
        resolve(
          import.meta.dirname,
          '../../../developer-tools/test-world-harness/scripts/test-spec.ts'
        ),
        'product/play/specs/deleted-account-progress.feature',
        '-t',
        "Account deletion erases puzzle progress on the person's other device",
      ],
      {
        cwd: resolve(import.meta.dirname, '..'),
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      }
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('3 pass');
    expect(result.stderr).toContain('0 fail');
  },
  PRODUCT_HARNESS_TIMEOUT_MS
);
