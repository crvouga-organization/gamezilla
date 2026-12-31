import { expect, test } from 'bun:test';
import { countPullRequests, filterPullRequests } from '../src/pull-requests';
import {
  countRuns,
  filterRuns,
  isActive,
  reliability,
  runState,
  runTitle,
} from '../src/runs';
import { matches } from '../src/search';
import { filterWorkItems, oldestFirst, workItemFacts } from '../src/work-items';
import { item, request, run } from './overview-fixture';

test('a run is waiting, running, passed, failed or other', () => {
  expect(runState(run({ phase: 'waiting', outcome: 'none' }))).toBe('waiting');
  expect(runState(run({ phase: 'running', outcome: 'none' }))).toBe('running');
  expect(runState(run())).toBe('passed');
  expect(runState(run({ outcome: 'failure' }))).toBe('failed');
  expect(runState(run({ outcome: 'cancelled' }))).toBe('failed');
  expect(runState(run({ outcome: 'skipped' }))).toBe('other');
  expect(isActive(run({ phase: 'waiting' }))).toBe(true);
  expect(isActive(run())).toBe(false);
});

test('runs are counted by state and reliability ignores unfinished runs', () => {
  const runs = [
    run(),
    run({ outcome: 'failure' }),
    run({ phase: 'running', outcome: 'none' }),
    run({ outcome: 'skipped' }),
  ];
  expect(countRuns(runs)).toEqual({
    waiting: 0,
    running: 1,
    passed: 1,
    failed: 1,
    other: 1,
  });
  expect(reliability(runs)).toEqual({ passed: 1, finished: 2, percent: 50 });
  expect(reliability([])).toEqual({
    passed: 0,
    finished: 0,
    percent: undefined,
  });
  expect(countRuns(undefined).passed).toBe(0);
});

test('runs filter by state and by text', () => {
  const runs = [
    run({ id: 1, title: 'Factory · schedule' }),
    run({ id: 2, title: 'Deploy · push', outcome: 'failure' }),
    run({ id: 3, title: 'Factory · manual', phase: 'waiting' }),
  ];
  expect(filterRuns(runs, 'all', '').map((r) => r.id)).toEqual([1, 2, 3]);
  expect(filterRuns(runs, 'active', '').map((r) => r.id)).toEqual([3]);
  expect(filterRuns(runs, 'failed', '').map((r) => r.id)).toEqual([2]);
  expect(filterRuns(runs, 'passed', 'factory').map((r) => r.id)).toEqual([1]);
  expect(filterRuns(undefined, 'all', '')).toEqual([]);
});

test('a run title splits into its pipeline and its subject', () => {
  expect(runTitle('Factory · item #12')).toEqual({
    pipeline: 'Factory',
    subject: 'item #12',
  });
  expect(runTitle('Deploy')).toEqual({
    pipeline: 'Deploy',
    subject: undefined,
  });
  expect(runTitle('  ')).toEqual({ pipeline: 'Run', subject: undefined });
});

test('pull requests filter and count by auto-merge and by author', () => {
  const requests = [
    request({ id: '1', autoMerge: true }),
    request({ id: '2', author: 'person', branch: 'fix/clock' }),
    request({ id: '3', author: 'person', autoMerge: true }),
  ];
  const ids = (filter: Parameters<typeof filterPullRequests>[1], query = '') =>
    filterPullRequests(requests, filter, query).map((r) => r.id);
  expect(ids('auto-merge')).toEqual(['1', '3']);
  expect(ids('manual')).toEqual(['2']);
  expect(ids('factory')).toEqual(['1']);
  expect(ids('person')).toEqual(['2', '3']);
  expect(ids('all', '#2')).toEqual(['2']);
  expect(ids('all', 'fix/')).toEqual(['2']);
  expect(countPullRequests(requests)).toEqual({
    all: 3,
    'auto-merge': 2,
    manual: 1,
    factory: 1,
    person: 2,
  });
});

test('a work item gives its priority and its other labels', () => {
  expect(workItemFacts(item({ labels: ['P0', 'recovery', ' '] }))).toEqual({
    priority: 'P0',
    tags: ['recovery'],
  });
  expect(workItemFacts(item({ labels: ['priority:p2'] })).priority).toBe('P2');
  expect(workItemFacts(item()).priority).toBeUndefined();
});

test('work items sort oldest first and filter by text or label', () => {
  const items = [
    item({ id: '12' }),
    item({ id: '3', labels: ['recovery'] }),
    item({ id: 'x-1' }),
  ];
  expect(oldestFirst(items).map((i) => i.id)).toEqual(['3', '12', 'x-1']);
  expect(filterWorkItems(items, 'recov').map((i) => i.id)).toEqual(['3']);
  expect(filterWorkItems(items, '#12').map((i) => i.id)).toEqual(['12']);
});

test('an empty search matches everything and case is ignored', () => {
  expect(matches(' ', 'anything')).toBe(true);
  expect(matches('CLOCK', 'the clock drifts')).toBe(true);
  expect(matches('7', 17, undefined)).toBe(true);
  expect(matches('nope', 'the clock', undefined)).toBe(false);
});
