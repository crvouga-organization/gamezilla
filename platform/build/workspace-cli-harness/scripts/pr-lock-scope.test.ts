import { expect, test } from 'bun:test';
import { workspaceLockChanges } from './pr-lock-scope';

const base = {
  lockfileVersion: 2,
  workspaces: {
    '': { name: 'root' },
    'pkgs/os-shared-ts': { name: '@pkgs/os-shared-ts' },
  },
  packages: {
    external: ['external@1', '', {}, 'sha'],
    '@pkgs/os-shared-ts': ['@pkgs/os-shared-ts@workspace:pkgs/os-shared-ts'],
  },
};
const added = {
  ...base,
  workspaces: {
    ...base.workspaces,
    'pkgs/fs-server-ts': {
      name: '@pkgs/fs-server-ts',
      dependencies: { '@pkgs/os-shared-ts': 'workspace:*' },
    },
  },
  packages: {
    ...base.packages,
    '@pkgs/fs-server-ts': ['@pkgs/fs-server-ts@workspace:pkgs/fs-server-ts'],
  },
};
function scope(after: unknown): string[] | null {
  return workspaceLockChanges(JSON.stringify(base), JSON.stringify(after));
}
test('workspace additions and dependency edits are scoped to their owners', () => {
  expect(scope(added)).toEqual(['pkgs/fs-server-ts']);
  expect(
    scope({
      ...base,
      workspaces: {
        ...base.workspaces,
        'pkgs/os-shared-ts': {
          name: '@pkgs/os-shared-ts',
          dependencies: { external: '1' },
        },
      },
    })
  ).toEqual(['pkgs/os-shared-ts']);
  expect(scope(base)).toEqual([]);
});
test('external resolution, root configuration and format changes retain full verification', () => {
  for (const after of [
    { ...added, packages: { ...added.packages, external: ['external@2'] } },
    { ...added, packages: { ...added.packages, another: ['another@1'] } },
    { ...added, workspaces: { ...added.workspaces, '': { name: 'changed' } } },
    { ...added, lockfileVersion: 3 },
    { ...added, trustedDependencies: ['external'] },
    { ...added, packages: {} },
    { ...added, workspaces: { '': { name: 'root' } } },
    {
      ...added,
      packages: { ...added.packages, '@pkgs/fs-server-ts': ['external@1'] },
    },
  ])
    expect(scope(after)).toBeNull();
  expect(workspaceLockChanges('broken', '{}')).toBeNull();
});
