import { expect, test } from 'bun:test';
import {
  mergeReport,
  mergeState,
  mergeSummary,
  type PullRequest,
  planMerges,
} from '../src/merge-plan';
import { runMergeQueue } from '../src/merge-queue-run';
import type { MergeAction, MergeQueue } from '../src/operations-ports';
import { Paused } from '../src/paused';
import { ago, NOW, request, running } from './merge-queue-fixture';

const id = (found: PullRequest | null) => Number(found?.id ?? 0);

test('a request that keeps being overtaken does not hold up green ones (regression: factory-merge-lane-livelock)', () => {
  const slow = request(1, running(5));
  expect(id(planMerges([slow, request(2), request(3)], NOW).update)).toBe(2);
  const overtaken = request(1, { ...running(5), integration: 'behind' });
  expect(id(planMerges([overtaken, request(2)], NOW).update)).toBe(2);
});

test('every behind request gets its turn before any gets a second one (regression: factory-merge-order-thrash)', () => {
  const turns = new Map([1, 2, 3, 4].map((number) => [number, 0]));
  const order: number[] = [];
  for (let round = 0; round < 8; round += 1) {
    const requests = [...turns].map(([number, count]) =>
      request(number, { ...running(count), integration: 'behind' })
    );
    const next = id(planMerges(requests, NOW).update);
    order.push(next);
    turns.set(next, (turns.get(next) ?? 0) + 1);
  }
  expect(order).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
});

test('a request on its first turn holds the merge queue, and two in flight always fill it', () => {
  expect(
    planMerges([request(1, running(1)), request(2)], NOW).update
  ).toBeNull();
  expect(
    planMerges(
      [request(1, running(4)), request(2, running(4)), request(3)],
      NOW
    ).update
  ).toBeNull();
  expect(
    id(
      planMerges(
        [request(1, running(0, { autoMerge: false })), request(2)],
        NOW
      ).update
    )
  ).toBe(2);
});

test('turns older than an hour are forgotten', () => {
  const old = request(1, { commits: [{ at: ago(61), fromTrunk: true }] });
  expect(id(planMerges([old, request(2)], NOW).update)).toBe(1);
});

test('each request state is classified by what it is waiting for', () => {
  const state = (change: Partial<PullRequest>) =>
    mergeState(request(1, change), NOW);
  const old = { name: 'verify', state: 'running' as const, startedAt: ago(30) };
  expect(state({ held: true, draft: true })).toBe('held');
  expect(state({ uncertainHold: true })).toBe('held');
  expect(state({ draft: true })).toBe('draft');
  expect(state({ integration: 'conflict' })).toBe('conflict');
  expect(state({ integration: 'unknown' })).toBe('unknown');
  expect(state({ integration: 'clean' })).toBe('ready');
  expect(state({ integration: 'clean', checks: [] })).toBe('ready');
  expect(state({ integration: 'clean', autoMerge: false })).toBe(
    'auto-merge-off'
  );
  expect(
    state({ integration: 'clean', autoMerge: false, author: 'factory' })
  ).toBe('ready');
  expect(state({ integration: 'blocked' })).toBe('blocked');
  expect(state({ integration: 'blocked', checks: [old] })).toBe('stalled');
  expect(state({ excluded: true, integration: 'clean' })).toBe('blocked');
  expect(state(running(1))).toBe('running');
});

test('only the newest run of a check counts', () => {
  const failed = {
    name: 'verify',
    state: 'failed' as const,
    startedAt: ago(9),
  };
  const passed = {
    name: 'verify',
    state: 'passed' as const,
    startedAt: ago(3),
  };
  expect(mergeState(request(1, { checks: [passed, failed] }), NOW)).toBe(
    'behind'
  );
  expect(mergeState(request(1, { checks: [failed] }), NOW)).toBe('failed');
});

test('held and draft requests do not use up the open limit, and an uncertain hold does', () => {
  const requests = [
    request(1),
    request(2, { held: true }),
    request(3, { draft: true }),
    request(4, { uncertainHold: true, excluded: true }),
  ];
  const report = mergeReport(requests, planMerges(requests, NOW).states, NOW);
  expect(report.openCount).toBe(2);
  expect(report.queued).toEqual(['1']);
  expect(report.held).toEqual(['2', '4']);
  expect(report.needsAttention.map((row) => row.id)).toEqual(['3']);
});

type Script = {
  readonly refuse?: (
    action: string,
    request: PullRequest
  ) => MergeAction | null;
  readonly paused?: (reads: number, refreshes: number) => boolean;
  readonly fresh?: (request: PullRequest) => PullRequest;
  readonly attempts?: number;
};

function world(
  reads: readonly (readonly PullRequest[])[],
  script: Script = {}
) {
  const actions: string[] = [];
  const count = { reads: 0, refreshes: 0 };
  const at = (index: number) =>
    reads[Math.max(0, Math.min(index, reads.length - 1))] ?? [];
  const act =
    (name: string) =>
    async (target: PullRequest): Promise<MergeAction> => {
      const refused = script.refuse?.(name, target) ?? null;
      if (refused) return refused;
      actions.push(`${name} ${target.id} ${target.head}`);
      return { ok: true };
    };
  const mergeQueue: MergeQueue = {
    open: async () => {
      count.reads += 1;
      return { requests: at(count.reads - 1), errors: [] };
    },
    refresh: async (wanted) => {
      count.refreshes += 1;
      return {
        requests: at(count.reads - 1)
          .filter((found) => found.id === wanted)
          .map((found) => script.fresh?.(found) ?? found),
        errors: [],
      };
    },
    merge: act('merge'),
    update: act('update'),
    enableAutoMerge: act('auto-merge'),
    close: act('close'),
  };
  const record = (name: string) => async (item: string) => {
    actions.push(`${name} ${item}`);
  };
  const ports = {
    mergeQueue,
    queue: {
      failed: async (item: string) => {
        actions.push(`failed ${item}`);
        return script.attempts ?? 1;
      },
      triage: record('triage'),
    },
    backlog: { enqueue: record('enqueue') },
    pause: {
      active: async () =>
        script.paused?.(count.reads, count.refreshes) ?? false,
    },
    clock: { now: () => NOW, sleep: () => Promise.resolve() },
  };
  return { ports, actions };
}
const declined = (reason: string, final: boolean): MergeAction => ({
  ok: false,
  reason,
  final,
});

test('one run merges the ready request and starts the next turn at once (regression: factory-clean-pr-never-merges)', async () => {
  const { ports, actions } = world([
    [request(1, { integration: 'clean' }), request(2)],
    [
      request(1, { integration: 'clean' }),
      request(2, { integration: 'unknown' }),
    ],
    [request(2)],
  ]);
  const report = await runMergeQueue(ports);
  expect(report.merged).toBe('1');
  expect(report.updated).toBe('2');
  expect(actions).toEqual(['merge 1 head-1', 'update 2 head-2']);
});

test('a pull request that is behind gets auto-merge enabled, whoever wrote it', async () => {
  const mine = world([[request(1, { autoMerge: false })]]);
  await runMergeQueue(mine.ports);
  expect(mine.actions).toEqual(['auto-merge 1 head-1', 'update 1 head-1']);
  const written = world([
    [request(1, { autoMerge: false, author: 'factory' })],
  ]);
  await runMergeQueue(written.ports);
  expect(written.actions).toEqual(['auto-merge 1 head-1', 'update 1 head-1']);
});

test('a pull request the factory wrote merges once its checks pass, with no person enabling auto-merge (regression: factory-own-pr-waits-for-a-person)', async () => {
  const own: Partial<PullRequest> = {
    integration: 'clean',
    autoMerge: false,
    author: 'factory',
  };
  const { ports, actions } = world([
    [request(1, { ...own })],
    [request(1, { ...own })],
    [],
  ]);
  const report = await runMergeQueue(ports);
  expect(report.merged).toBe('1');
  expect(actions).toEqual(['merge 1 head-1']);
  const failing = world([
    [
      request(1, {
        ...own,
        checks: [{ name: 'verify', state: 'failed', startedAt: ago(5) }],
      }),
    ],
  ]);
  const refused = await runMergeQueue(failing.ports);
  expect(refused.merged).toBeNull();
  expect(failing.actions).toEqual([]);
  const held = world([[request(1, { ...own, held: true })]]);
  expect((await runMergeQueue(held.ports)).merged).toBeNull();
  expect(held.actions).toEqual([]);
});

test('a refused action is reported instead of claimed', async () => {
  const { ports } = world([[request(1)]], {
    refuse: () => declined('refused', false),
  });
  const report = await runMergeQueue(ports);
  expect(report.updated).toBeNull();
  expect(report.errors).toEqual(['update #1: refused']);
});

test('refusing to enable auto-merge on a changed head skips its update and preserves the next turn', async () => {
  const { ports, actions } = world(
    [[request(1, { autoMerge: false }), request(2)]],
    {
      refuse: (name) =>
        name === 'auto-merge' ? declined('stale', false) : null,
    }
  );
  const report = await runMergeQueue(ports);
  expect(report.errors[0]).toContain('stale');
  expect(report.updated).toBe('2');
  expect(actions).toEqual(['update 2 head-2']);
});

test('only a definitive update refusal yields the next turn', async () => {
  for (const final of [true, false]) {
    const { ports, actions } = world([[request(1), request(2), request(3)]], {
      refuse: (_, target) =>
        target.id === '3' ? null : declined('rejected', final),
    });
    const result = await runMergeQueue(ports);
    expect(result.updated).toBe(final ? '3' : null);
    expect(actions).toHaveLength(final ? 1 : 0);
  }
});

test('refresh before each write catches same-head changes', async () => {
  for (const change of [
    { held: true },
    { excluded: true },
    { head: 'moved' },
    { handle: 'other' },
  ]) {
    for (const scenario of [
      request(1),
      request(1, { autoMerge: false }),
      request(1, { integration: 'clean' }),
    ]) {
      const { ports, actions } = world([[scenario]], {
        fresh: (found) => ({ ...found, ...change }),
      });
      const report = await runMergeQueue(ports);
      expect(report.errors.length).toBeGreaterThan(0);
      expect(actions).toEqual([]);
    }
  }
});

test('a pause stops the merge queue on discovery and before every write', async () => {
  const onDiscovery = world([[request(1), request(2)]], { paused: () => true });
  await expect(runMergeQueue(onDiscovery.ports)).rejects.toBeInstanceOf(Paused);
  const beforeWrite = world([[request(1), request(2)]], {
    paused: (reads) => reads > 0,
  });
  await expect(runMergeQueue(beforeWrite.ports)).rejects.toBeInstanceOf(Paused);
  expect([...onDiscovery.actions, ...beforeWrite.actions]).toEqual([]);
});

test('the run summary names each request and why it needs attention, without its title', async () => {
  const { ports } = world([
    [request(1, { title: '<img src=x>', integration: 'conflict' })],
  ]);
  const summary = mergeSummary(await runMergeQueue(ports));
  expect(summary).toContain('- #1 needs attention: conflict');
  expect(summary).toContain('- Merged: none');
  expect(summary).not.toContain('img');
});

const broken: Partial<PullRequest> = {
  author: 'factory',
  item: '7',
  autoMerge: false,
  integration: 'blocked',
  checks: [
    { name: 'verify', state: 'failed', startedAt: ago(5) },
    { name: 'lint', state: 'passed', startedAt: ago(5) },
  ],
};

test('a factory pull request whose checks failed is closed and its work item is tried again (regression: factory-failed-pr-waits-forever)', async () => {
  const { ports, actions } = world([[request(1, broken), request(2)]]);
  const report = await runMergeQueue(ports);
  expect(actions).toEqual([
    'failed 7',
    'enqueue 7',
    'close 1 head-1',
    'update 2 head-2',
  ]);
  expect(report.retried).toEqual(['1']);
  expect(report.needsAttention).toEqual([]);
  expect(mergeSummary(report)).toContain('- Closed to try again: #1');
});

test('the third failed pull request sends the work item to triage instead of the queue', async () => {
  const second = world([[request(1, broken)]], { attempts: 2 });
  await runMergeQueue(second.ports);
  expect(second.actions).toEqual(['failed 7', 'enqueue 7', 'close 1 head-1']);
  const third = world([[request(1, broken)]], { attempts: 3 });
  await runMergeQueue(third.ports);
  expect(third.actions).toEqual(['failed 7', 'triage 7', 'close 1 head-1']);
});

test('a failed pull request stays open while it is still running, held, written by a person or paused', async () => {
  const rerun = {
    name: 'verify',
    state: 'running' as const,
    startedAt: ago(1),
  };
  const { item: _, ...unnamed } = broken;
  const kept: readonly Partial<PullRequest>[] = [
    { ...broken, checks: [...(broken.checks ?? []), rerun] },
    { ...broken, held: true },
    { ...broken, author: 'person' },
    unnamed,
  ];
  for (const change of kept) {
    const { ports, actions } = world([[request(1, change)]]);
    const report = await runMergeQueue(ports);
    expect(actions).toEqual([]);
    expect(report.retried).toEqual([]);
  }
  const paused = world([[request(1, broken)]], {
    paused: (reads) => reads > 0,
  });
  await expect(runMergeQueue(paused.ports)).rejects.toBeInstanceOf(Paused);
  expect(paused.actions).toEqual([]);
});

test('a head that moved since the read keeps its pull request open', async () => {
  const { ports, actions } = world([[request(1, broken)]], {
    fresh: (found) => ({ ...found, head: 'pushed' }),
  });
  const report = await runMergeQueue(ports);
  expect(actions).toEqual([]);
  expect(report.errors).toEqual(['#1: eligibility changed']);
});

test('a factory pull request that conflicts with the trunk is closed and tried again, and a person keeps theirs', async () => {
  const stuck: Partial<PullRequest> = {
    author: 'factory',
    item: '7',
    integration: 'conflict',
  };
  const { ports, actions } = world([[request(1, stuck)]]);
  expect((await runMergeQueue(ports)).retried).toEqual(['1']);
  expect(actions).toEqual(['failed 7', 'enqueue 7', 'close 1 head-1']);
  for (const change of [
    { ...stuck, held: true },
    { ...stuck, author: 'person' as const },
  ]) {
    const kept = world([[request(1, change)]]);
    expect((await runMergeQueue(kept.ports)).retried).toEqual([]);
    expect(kept.actions).toEqual([]);
  }
});
