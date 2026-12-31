import { expect, test } from 'bun:test';
import { currentIssueKey, resultKey } from './failure-workflow-history';

test('only equivalent verification triggers share active issues', () => {
  for (const [file, trigger, same] of [
    ['verify-source', 'push', true],
    ['verify-health', 'schedule', true],
    ['verify-browser-journeys', 'schedule', false],
    ['verify-randomized-tests', 'schedule', false],
    ['deploy-web', 'push', false],
  ] as const) {
    const path = '.github/workflows/' + file + '.yml';
    const manual = resultKey(path, 'workflow_dispatch', 'check');
    expect(currentIssueKey(manual)).toBe(manual);
    expect(manual === resultKey(path, trigger, 'check')).toBe(same);
  }
  expect(currentIssueKey('garbage%5D.%')).toBeUndefined();
});
