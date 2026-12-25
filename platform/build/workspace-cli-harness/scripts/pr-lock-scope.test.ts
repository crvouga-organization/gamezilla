import { expect, test } from 'bun:test';
import { workspaceLockChanges } from './pr-lock-scope';

const base = {
  lockfileVersion: 2,
  workspaces: {
    '': { name: 'root' },
    'platform/system/os-shared': { name: '@platform/os-shared' },
  },
  packages: {
    external: ['external@1', '', {}, 'sha'],
    '@platform/os-shared': [
      '@platform/os-shared@workspace:platform/system/os-shared',
    ],
  },
};
const added = {
  ...base,
  workspaces: {
    ...base.workspaces,
    'platform/system/fs-server': {
      name: '@platform/fs-server',
      dependencies: { '@platform/os-shared': 'workspace:*' },
    },
  },
  packages: {
    ...base.packages,
    '@platform/fs-server': [
      '@platform/fs-server@workspace:platform/system/fs-server',
    ],
  },
};
function scope(after: unknown): string[] | null {
  return workspaceLockChanges(JSON.stringify(base), JSON.stringify(after));
}
test('workspace additions and dependency edits are scoped to their owners', () => {
  expect(scope(added)).toEqual(['platform/system/fs-server']);
  expect(
    scope({
      ...base,
      workspaces: {
        ...base.workspaces,
        'platform/system/os-shared': {
          name: '@platform/os-shared',
          dependencies: { external: '1' },
        },
      },
    })
  ).toEqual(['platform/system/os-shared']);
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
      packages: { ...added.packages, '@platform/fs-server': ['external@1'] },
    },
  ])
    expect(scope(after)).toBeNull();
  expect(workspaceLockChanges('broken', '{}')).toBeNull();
});
