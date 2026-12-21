import { expect, test } from 'bun:test';
import {
  type Gh,
  type LanePull,
  laneReport,
  laneState,
  planLane,
  runLane,
} from './factory-merge-lane';

const NOW = Date.parse('2026-12-21T21:00:00Z');

function ago(minutes: number): string {
  return new Date(NOW - minutes * 60_000).toISOString();
}

function pull(number: number, change: Partial<LanePull> = {}): LanePull {
  return {
    number,
    title: `PR ${number}`,
    branch: `branch-${number}`,
    head: `head-${number}`,
    draft: false,
    armed: true,
    mergeable: 'MERGEABLE',
    mergeState: 'BEHIND',
    labels: [],
    checks: [{ name: 'verify', result: 'SUCCESS', startedAt: ago(90) }],
    commits: [{ at: ago(90), headline: 'fix: change' }],
    ...change,
  };
}

function running(turns: number, change: Partial<LanePull> = {}) {
  return {
    mergeState: 'BLOCKED',
    checks: [{ name: 'verify', result: null, startedAt: ago(1) }],
    commits: Array.from({ length: turns }, (_, index) => ({
      at: ago(turns - index),
      headline: "Merge branch 'main' into branch",
    })),
    ...change,
  };
}

test('a PR that keeps being overtaken does not hold up green PRs (regression: factory-merge-lane-livelock)', () => {
  const slow = pull(1, running(5));
  expect(planLane([slow, pull(2), pull(3)], NOW).update?.number).toBe(2);
  const overtaken = pull(1, { ...running(5), mergeState: 'BEHIND' });
  expect(planLane([overtaken, pull(2)], NOW).update?.number).toBe(2);
});

test('every behind PR gets its turn before any PR gets a second one', () => {
  const turns = new Map([1, 2, 3, 4].map((number) => [number, 0]));
  const order: number[] = [];
  for (let round = 0; round < 8; round += 1) {
    const pulls = [...turns].map(([number, count]) =>
      pull(number, { ...running(count), mergeState: 'BEHIND' })
    );
    const next = planLane(pulls, NOW).update?.number ?? 0;
    order.push(next);
    turns.set(next, (turns.get(next) ?? 0) + 1);
  }
  expect(order).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
});

test('a PR on its first turn holds the lane, and two in flight always fill it', () => {
  expect(planLane([pull(1, running(1)), pull(2)], NOW).update).toBeNull();
  expect(
    planLane([pull(1, running(4)), pull(2, running(4)), pull(3)], NOW).update
  ).toBeNull();
  expect(
    planLane([pull(1, running(0, { armed: false })), pull(2)], NOW).update
      ?.number
  ).toBe(2);
});

test('turns older than an hour are forgotten', () => {
  const old = pull(1, {
    commits: [{ at: ago(61), headline: "Merge branch 'main' into branch" }],
  });
  expect(planLane([old, pull(2)], NOW).update?.number).toBe(1);
});

test('each PR state is classified by what it is waiting for', () => {
  const state = (change: Partial<LanePull>) => laneState(pull(1, change), NOW);
  const old = { name: 'verify', result: null, startedAt: ago(30) };
  expect(state({ labels: ['do-not-merge'], draft: true })).toBe('held');
  expect(state({ draft: true })).toBe('draft');
  expect(state({ mergeState: 'DIRTY' })).toBe('conflict');
  expect(state({ mergeable: 'CONFLICTING' })).toBe('conflict');
  expect(state({ mergeable: 'UNKNOWN' })).toBe('unknown');
  expect(state({ mergeState: 'CLEAN' })).toBe('ready');
  expect(state({ mergeState: 'CLEAN', armed: false })).toBe('unarmed');
  expect(state({ mergeState: 'BLOCKED' })).toBe('blocked');
  expect(state({ mergeState: 'BLOCKED', checks: [old] })).toBe('stalled');
  expect(state(running(1))).toBe('running');
});

test('only the newest run of a check counts', () => {
  const failed = { name: 'verify', result: 'FAILURE', startedAt: ago(9) };
  const passed = { name: 'verify', result: 'SUCCESS', startedAt: ago(3) };
  expect(laneState(pull(1, { checks: [passed, failed] }), NOW)).toBe('behind');
  expect(laneState(pull(1, { checks: [failed] }), NOW)).toBe('failed');
});

test('held and draft PRs do not use up the open PR limit', () => {
  const pulls = [
    pull(1),
    pull(2, { labels: ['do-not-merge'] }),
    pull(3, { draft: true }),
  ];
  const report = laneReport(pulls, planLane(pulls, NOW).states, NOW);
  expect(report.openCount).toBe(1);
  expect(report.queued).toEqual([1]);
  expect(report.held).toEqual([2]);
  expect(report.needsWorker.map(({ number }) => number)).toEqual([3]);
});

function fakeGitHub(reads: readonly (readonly LanePull[])[], refuse = false) {
  const actions: string[] = [];
  let read = 0;
  const gh: Gh = (args) => {
    if (args[0] === 'api') {
      const pulls = reads[Math.min(read, reads.length - 1)];
      read += 1;
      return { ok: true, text: JSON.stringify(pulls) };
    }
    actions.push(args.join(' '));
    return { ok: !refuse, text: refuse ? 'refused' : '' };
  };
  const io = { gh, now: () => NOW, sleep: () => Promise.resolve() };
  return { io, actions };
}

test('one run merges the ready PR and starts the next turn at once', async () => {
  const { io, actions } = fakeGitHub([
    [pull(1, { mergeState: 'CLEAN' }), pull(2)],
    [pull(1, { mergeState: 'CLEAN' }), pull(2, { mergeable: 'UNKNOWN' })],
    [pull(2)],
  ]);
  const report = await runLane('owner/repo', io);
  expect(report.merged).toBe(1);
  expect(report.updated).toBe(2);
  expect(actions).toEqual([
    'pr merge 1 --squash --match-head-commit head-1 --repo owner/repo',
    'pr update-branch 2 --repo owner/repo',
  ]);
});

test('a green PR without auto-merge is armed', async () => {
  const { io, actions } = fakeGitHub([[pull(1, { armed: false })]]);
  await runLane('owner/repo', io);
  expect(actions[0]).toBe('pr merge 1 --auto --squash --repo owner/repo');
});

test('a refused action is reported instead of claimed', async () => {
  const { io } = fakeGitHub([[pull(1)]], true);
  const report = await runLane('owner/repo', io);
  expect(report.updated).toBeNull();
  expect(report.errors).toEqual(['gh pr update-branch 1: refused']);
});

test('a response in another shape stops the run before any action', async () => {
  const actions: string[] = [];
  const gh: Gh = (args) => {
    actions.push(args[0] ?? '');
    return { ok: true, text: '[{"number":1}]' };
  };
  const io = { gh, now: () => NOW, sleep: () => Promise.resolve() };
  await expect(runLane('owner/repo', io)).rejects.toThrow('unknown shape');
  expect(actions).toEqual(['api']);
});
