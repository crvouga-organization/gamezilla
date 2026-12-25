import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

import { resolveDevRepoRoot } from './dev-repo-root';

describe('development repository root', () => {
  test('survives moving the launcher within the product scripts', () => {
    // regression: bun-dev-repo-root-after-script-move
    // regression: dev-prepare-stale-manifest
    const repoRoot = mkdtempSync(join(tmpdir(), 'dev-repo-root-'));
    try {
      const scripts = join(repoRoot, 'apps/stack/scripts/moved');
      mkdirSync(scripts, { recursive: true });
      writeFileSync(
        join(repoRoot, 'package.json'),
        JSON.stringify({ workspaces: ['apps/*'] })
      );
      writeFileSync(
        join(scripts, 'package.json'),
        JSON.stringify({ name: 'script-fixture' })
      );
      expect(resolveDevRepoRoot(scripts)).toBe(repoRoot);
    } finally {
      removeTree(repoRoot, { whenLocked: 'leave' });
    }
  });
});
