import { expect, test } from 'bun:test';
import { workspaceLockChanges } from './pr-lock-scope';

const base = {
  lockfileVersion: 2,
  workspaces: { '': { name: 'root' }, 'platform/a': { name: '@platform/a' } },
  packages: {
    external: ['external@1', '', {}, 'sha'],
    '@platform/a': ['@platform/a@workspace:platform/a'],
  },
};
const added = {
  ...base,
  workspaces: {
    ...base.workspaces,
    'platform/b': { name: '@platform/b', dependencies: { '@platform/a': 'workspace:*' } },
  },
  packages: { ...base.packages, '@platform/b': ['@platform/b@workspace:platform/b'] },
};
function scope(after: unknown): string[] | null {
  return workspaceLockChanges(JSON.stringify(base), JSON.stringify(after));
}
test('workspace additions and dependency edits are scoped to their owners', () => {
  expect(scope(added)).toEqual(['platform/b']);
  expect(
    scope({
      ...base,
      workspaces: {
        ...base.workspaces,
        'platform/a': { name: '@platform/a', dependencies: { external: '1' } },
      },
    })
  ).toEqual(['platform/a']);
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
    { ...added, packages: { ...added.packages, '@platform/b': ['external@1'] } },
  ])
    expect(scope(after)).toBeNull();
  expect(workspaceLockChanges('broken', '{}')).toBeNull();
});
