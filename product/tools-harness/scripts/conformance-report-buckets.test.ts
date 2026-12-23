import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { reportBuckets } from './conformance-report-buckets';

test('conformance discovers live objective evidence beside feature and gate evidence', () => {
  // regression: conformance-live-objectives-undiscovered
  const root = mkdtempSync(join(tmpdir(), 'conformance-objectives-'));
  const buckets = [
    'apps/product/.cache/health-objectives-report',
    'apps/product/.cache/health-report',
    'product/chess-harness/.cache/harness-report/part-0',
    'product/chess-harness/.cache/harness-report/models',
  ];
  try {
    for (const bucket of [
      ...buckets,
      'product/chess-harness/.cache/harness-report/all',
      'apps/product/.cache/other-report',
    ]) {
      mkdirSync(join(root, bucket, 'evidence'), { recursive: true });
    }
    expect([...reportBuckets(root)].sort()).toEqual(
      buckets.map((bucket) => join(root, bucket)).sort()
    );
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
