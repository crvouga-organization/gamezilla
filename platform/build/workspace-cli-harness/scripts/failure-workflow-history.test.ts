import { expect, test } from 'bun:test';
import { reconcile } from './failure-reconciliation';
import {
  currentIssueKey,
  currentRun,
  resultScope,
} from './failure-workflow-history';
import type { Run } from './workflow-evidence';

const run: Run = {
  id: 11,
  path: '.github/workflows/verify-source.yml',
  head_sha: 'a'.repeat(40),
  html_url: 'https://github.com/example/repo/actions/runs/11',
  event: 'push',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:01:00Z',
  conclusion: 'success',
  run_attempt: 1,
};
const dir = '.github/workflows/';
test('retired schedule gaps remain distinct until replacement verification passes', () => {
  const known = new Map(
    ['verify-game-tests', 'verify-contracts', 'verify-secret-scanning'].map(
      (file, i) => {
        const key =
          resultScope(dir + file + '.yml', 'schedule-watch') + '.schedule';
        expect(currentIssueKey(key)).toBe(key);
        return [
          key,
          { number: i + 1, body: '<!-- ci-result:' + key + ' 10 1 -->' },
        ] as const;
      }
    )
  );
  const green = currentRun({ ...run, event: 'workflow_dispatch' });
  const jobs = [
    'Fast unit tests',
    'Game Tests',
    'Other unit tests',
    'Contracts',
  ].map((name) => ({ name, conclusion: 'success' }));
  expect(
    reconcile(green, jobs, known)
      .map((c) => c.number)
      .sort()
  ).toEqual([1, 2]);
  expect(
    reconcile({ ...green, conclusion: 'failure' }, jobs, known).some(
      (c) => c.state === 'closed'
    )
  ).toBe(false);
  expect(
    reconcile(green, [{ name: 'Contracts', conclusion: 'skipped' }], known)
  ).toMatchObject([{ state: 'open' }]);
  expect(
    reconcile(green, [{ name: 'Contracts', conclusion: 'success' }], known).map(
      (change) => change.number
    )
  ).toEqual([2]);
  expect(
    reconcile(
      { ...green, path: dir + 'verify-secret-scanning.yml' },
      [{ name: 'Secrets', conclusion: 'success' }],
      known
    ).map((change) => change.number)
  ).toEqual([3]);
  expect(currentIssueKey('garbage%5D.%')).toBeUndefined();
});
