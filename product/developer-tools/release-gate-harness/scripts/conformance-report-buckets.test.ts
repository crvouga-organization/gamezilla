import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { reportBuckets } from './conformance-report-buckets';
import { writeWorkspaceRoot } from './workspace-root-fixture';

test('conformance discovers live objective evidence beside feature and gate evidence', () => {
  // regression: conformance-live-objectives-undiscovered
  const root = mkdtempSync(join(tmpdir(), 'conformance-objectives-'));
  const buckets = [
    'apps/stack/.cache/health-objectives-report',
    'apps/stack/.cache/health-report',
    'product/games/chess/chess-root-harness/.cache/harness-report/part-0',
    'product/games/chess/chess-root-harness/.cache/harness-report/models',
  ];
  try {
    writeWorkspaceRoot(root, [
      'apps/stack',
      'product/games/chess/chess-root-harness',
    ]);
    for (const bucket of [
      ...buckets,
      'product/games/chess/chess-root-harness/.cache/harness-report/all',
      'apps/stack/.cache/other-report',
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
