import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '../src/remove-tree';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '../src/workspaces';

test('finds names and owning manifests across mixed workspace depths', () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-manifests-'));
  const write = (path: string, manifest: object) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(manifest));
  };
  try {
    write('package.json', {
      workspaces: [
        'apps/*',
        'product/*/*',
        'product/games/*/*',
        'platform/*/*',
      ],
    });
    write('apps/api/package.json', { name: '@apps/api' });
    write('product/games/pong/pong-shared/package.json', {
      name: '@product/pong-shared',
      game: 'pong',
      category: 'shared',
    });
    write('platform/std/clock/package.json', {
      name: '@platform/clock-shared',
      category: 'isomorphic',
    });
    write('platform/std/clock/src/fixture/package.json', { name: 'fixture' });
    write('product/billing/specs/fixture/package.json', {
      name: 'other-fixture',
    });
    const workspaces = readWorkspaces(root);
    expect(workspaces.map(({ name }) => name)).toEqual([
      '@apps/api',
      '@platform/clock-shared',
      '@product/pong-shared',
    ]);
    const pong = workspaceByName(workspaces, '@product/pong-shared');
    expect(workspaceTier(pong)).toBe('product');
    expect(
      workspaceCategory(workspaceByName(workspaces, '@platform/clock-shared'))
    ).toBe('shared');
    expect(findWorkspaceRoot(join(pong.directory, 'src'))).toBe(root);
    const owner = workspaceOwner(workspaces, root);
    expect(owner('product/games/pong/pong-shared/src/index.ts')).toBe(pong);
    expect(
      owner('product/games/pong/pong-shared-other/src/index.ts')
    ).toBeUndefined();
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
