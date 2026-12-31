import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  currentWebSource,
  requireReleaseWorkflow,
  requireRollbackWorkflow,
} from '@product/infra-server/release-context';
import fc from 'fast-check';

const RELEASE = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: 'owner/repository',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF:
    'owner/repository/.github/workflows/deploy-web.yml@refs/heads/main',
  GITHUB_EVENT_NAME: 'push',
};

test('changing any identity binding cannot authorize the Release context', () => {
  const mutation = fc
    .constantFrom(
      'GITHUB_ACTIONS',
      'GITHUB_REPOSITORY',
      'GITHUB_REF',
      'GITHUB_WORKFLOW_REF'
    )
    .chain((field) =>
      fc.tuple(
        fc.constant(field),
        fc.string().filter((value) => value !== RELEASE[field])
      )
    );
  assertProperty(
    'release-context-identity-bindings',
    fc.property(mutation, ([field, value]) => {
      expect(() =>
        requireReleaseWorkflow({ ...RELEASE, [field]: value })
      ).toThrow('Deploy Web workflow on main');
    })
  );
});

test('push and manual deployment use Deploy Web', () => {
  expect(() => requireReleaseWorkflow(RELEASE)).not.toThrow();
  expect(() =>
    requireReleaseWorkflow({
      ...RELEASE,
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    })
  ).not.toThrow();
});

// regression: cd-local-deployment-side-channel
test('local releases, other workflows, pull requests and non-main refs are refused', () => {
  for (const environment of [
    {},
    { ...RELEASE, GITHUB_ACTIONS: 'false' },
    { ...RELEASE, GITHUB_REPOSITORY: undefined },
    { ...RELEASE, GITHUB_REF: 'refs/heads/feature/change' },
    {
      ...RELEASE,
      GITHUB_WORKFLOW_REF:
        'owner/repository/.github/workflows/verify-health.yml@refs/heads/main',
    },
    {
      ...RELEASE,
      GITHUB_WORKFLOW_REF:
        'owner/repository/.github/workflows/deploy-web.yml@refs/heads/feature/change',
    },
    { ...RELEASE, GITHUB_EVENT_NAME: 'pull_request' },
  ]) {
    expect(() => requireReleaseWorkflow(environment)).toThrow(
      'Deploy Web workflow on main'
    );
  }
});

test('only a manual Repair Rollback run on main can initiate manual rollback', () => {
  const rollback = {
    ...RELEASE,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_WORKFLOW_REF:
      'owner/repository/.github/workflows/repair-rollback.yml@refs/heads/main',
  };
  expect(() => requireRollbackWorkflow(rollback)).not.toThrow();
  expect(() => requireReleaseWorkflow(rollback)).toThrow('Deploy Web');
  for (const wrong of [
    RELEASE,
    { ...RELEASE, GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { ...rollback, GITHUB_REF: 'refs/heads/other' },
    { ...rollback, GITHUB_EVENT_NAME: 'push' },
    { ...rollback, GITHUB_ACTIONS: 'false' },
    { ...rollback, GITHUB_REPOSITORY: 'other/repo' },
  ])
    expect(() => requireRollbackWorkflow(wrong)).toThrow('Repair Rollback');
});

test('desired release checks include renamed source paths and refuse incomplete comparisons', () => {
  const docs = { filename: 'docs/note.md' };
  const newer = (files: unknown[]) =>
    currentWebSource({ status: 'ahead', files });
  expect(currentWebSource({ status: 'identical' })).toBe(true);
  expect(newer([docs])).toBe(true);
  expect(
    newer([{ ...docs, previous_filename: 'apps/api/src/server.ts' }])
  ).toBe(false);
  expect(newer([{ filename: 'apps/stack/src/worker.ts' }])).toBe(false);
  expect(newer(Array.from({ length: 300 }, () => docs))).toBe(false);
  expect(currentWebSource({ status: 'diverged', files: [] })).toBe(false);
});
