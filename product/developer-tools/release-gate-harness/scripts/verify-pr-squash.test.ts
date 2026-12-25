import { expect, test } from 'bun:test';
import {
  pr,
  runScope,
} from '@platform/workspace-cli-harness/factory-scope-fixture';

test('scope checks squash messages, metadata races and mixed closing links', () => {
  for (const text of [
    'Fixes #42',
    'CLOSED: owner/project#42',
    'Resolves https://github.com/owner/project/issues/42',
  ]) {
    expect(runScope({ pr: { ...pr, title: text } })).toBe(1);
    expect(runScope({ pr: { ...pr, body: text } })).toBe(1);
  }
  expect(
    runScope({ pr: { ...pr, title: 'Refs #42', body: 'Fixes #43' } })
  ).toBe(0);
  expect(runScope({ pr: { ...pr, body: 'Fixes other/project#42' } })).toBe(0);
  expect(runScope({ current: { ...pr, title: 'Fixes #42' } })).toBe(1);
  expect(runScope({ current: { ...pr, body: 'Fixes #42' } })).toBe(1);
  expect(runScope({ apiError: true })).toBe(1);
  const nodes = ['bug', 'slo-failure'].map((name, i) => ({
    number: i + 2,
    repository: { nameWithOwner: 'owner/project' },
    labels: { totalCount: 1, nodes: [{ name }] },
  }));
  expect(runScope({ closing: { totalCount: 2, nodes } })).toBe(1);
});

test('armed squash overrides must remain safe through the final read', () => {
  for (const key of ['commit_title', 'commit_message']) {
    const unsafe = {
      ...pr,
      body: 'Refs #42',
      auto_merge: { [key]: 'Fixes #42' },
    };
    expect(runScope({ pr: unsafe })).toBe(1);
    expect(
      runScope({ pr: { ...pr, body: unsafe.body }, current: unsafe })
    ).toBe(1);
  }
});
