import { expect, test } from 'bun:test';
import { arrayOf, checked, isObjectValue, objectOf } from './checked-shape';
import { FactoryPauseError, readPulls } from './factory-lane-input';
import {
  type Gh,
  type LanePull,
  laneReport,
  laneState,
  laneSummary,
  planLane,
  runLane,
  waitsForGitHub,
} from './factory-merge-lane';

const NOW = Date.parse('2026-12-21T21:00:00Z');

function ago(minutes: number): string {
  return new Date(NOW - minutes * 60_000).toISOString();
}

function pull(number: number, change: Partial<LanePull> = {}): LanePull {
  return {
    number,
    id: `node-${number}`,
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

test('every behind PR gets its turn before any PR gets a second one (regression: factory-merge-order-thrash)', () => {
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
  expect(state({ labels: ['Do-Not-Merge'] })).toBe('held');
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

function fakeGitHub(
  reads: readonly (readonly LanePull[])[],
  refuse = false,
  metadata: Record<number, Record<string, unknown>> = {},
  pages: unknown = [[]]
) {
  const actions: string[] = [];
  let read = 0;
  const gh: Gh = (args) => {
    if (args.includes('--paginate'))
      return { ok: pages !== null, text: JSON.stringify(pages) };
    if (args.some((arg) => arg.startsWith('query=query'))) {
      const refresh = args.find((a) => a.startsWith('number='));
      const pulls = refresh
        ? reads[Math.max(0, Math.min(read - 1, reads.length - 1))]?.filter(
            (p) => p.number === Number(refresh.slice(7))
          )
        : reads[Math.min(read++, reads.length - 1)];
      return {
        ok: true,
        text: JSON.stringify({
          pauseCount: 0,
          pulls: pulls?.map((pull) => ({
            ...pull,
            labelCount: pull.labels.length,
            checkCount: pull.checks.length,
            body: '',
            closingIssuesReferences: { totalCount: 0, nodes: [] },
            autoMergeRequest: pull.armed
              ? { commitHeadline: null, commitBody: null }
              : null,
            ...metadata[pull.number],
          })),
        }),
      };
    }
    actions.push(args.join(' '));
    return { ok: !refuse, text: refuse ? 'refused' : '' };
  };
  const io = { gh, now: () => NOW, sleep: () => Promise.resolve() };
  return { io, actions };
}

test('one run merges the ready PR and starts the next turn at once (regression: factory-clean-pr-never-merges)', async () => {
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
    'api --method PUT repos/owner/repo/pulls/2/update-branch -f expected_head_sha=head-2',
  ]);
});

test('a green PR without auto-merge is armed', async () => {
  const { io, actions } = fakeGitHub([[pull(1, { armed: false })]]);
  await runLane('owner/repo', io);
  expect(actions[0]).toContain(
    'enablePullRequestAutoMerge(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:SQUASH})'
  );
  expect(actions[0]).toContain('-f id=node-1 -f head=head-1');
  expect(actions.join(' ')).not.toContain('pr merge');
});

test('a pull request the factory wrote waits for a person to arm it', async () => {
  const { io, actions } = fakeGitHub([
    [pull(1, { armed: false, branch: 'factory/issue-12-abc' })],
  ]);
  await runLane('owner/repo', io);
  expect(actions.join(' ')).not.toContain('enablePullRequestAutoMerge');
});

test('a refused action is reported instead of claimed', async () => {
  const { io } = fakeGitHub([[pull(1)]], true);
  const report = await runLane('owner/repo', io);
  expect(report.updated).toBeNull();
  expect(report.errors).toEqual([
    'gh api --method PUT repos/owner/repo/pulls/1/update-branch -f expected_head_sha=head-1: refused',
  ]);
});

test('a response in another shape stops the run before any action', async () => {
  const actions: string[] = [];
  const gh: Gh = (args) => {
    actions.push(args[0] ?? '');
    return { ok: true, text: '{"pauseCount":0,"unexpected":[]}' };
  };
  const io = { gh, now: () => NOW, sleep: () => Promise.resolve() };
  await expect(runLane('owner/repo', io)).rejects.toThrow('unknown shape');
  expect(actions).toEqual(['api']);
});

const slo = { name: 'SLO-Failure' };
function links(
  labels: unknown[],
  totalCount = labels.length,
  nameWithOwner = 'owner/repo'
) {
  return {
    totalCount: 1,
    nodes: [
      {
        number: 7,
        repository: { nameWithOwner },
        labels: { totalCount, nodes: labels },
      },
    ],
  };
}

test('incomplete metadata and unsafe closures exclude only the affected PR', async () => {
  for (const change of [
    { labelCount: 1 },
    { checkCount: 2 },
    { checkCount: null },
    { labels: [null] },
    { closingIssuesReferences: { totalCount: 1, nodes: [] } },
    { closingIssuesReferences: links([], 1) },
    { closingIssuesReferences: links([slo], 1, 'other/repo') },
    { closingIssuesReferences: links([{ name: '' }]) },
    { title: 'fixes #7' },
    { body: 'RESOLVED: https://github.com/OWNER/Repo/issues/7' },
    {
      autoMergeRequest: {
        commitHeadline: 'Close owner/repo#7',
        commitBody: null,
      },
    },
    { autoMergeRequest: { commitHeadline: null, commitBody: 'Fixed #7' } },
    { autoMergeRequest: {} },
    { body: 'fix #0' },
  ]) {
    const { io, actions } = fakeGitHub(
      [[pull(1, { mergeState: 'CLEAN' }), pull(2)]],
      false,
      { 1: change },
      [[], [slo]]
    );
    const report = await runLane('owner/repo', io);
    expect(report.errors).toHaveLength(1);
    expect(report.merged).toBeNull();
    expect(report.updated).toBe(2);
    expect(actions).toHaveLength(1);
  }
});

test('local linked issues are checked once and foreign text and Refs are ignored', async () => {
  const { io } = fakeGitHub(
    [[pull(1)]],
    false,
    {
      1: {
        body: 'Refs #9. Fixes #7. Close foreign/project#8',
        closingIssuesReferences: links([], 0, 'OWNER/Repo'),
      },
    },
    null
  );
  expect((await runLane('owner/repo', io)).updated).toBe(1);
});

test('failed lookup and foreign link with the same number cannot authorize local closures', async () => {
  for (const pages of [null, [], [[slo]]]) {
    const { io, actions } = fakeGitHub(
      [[pull(1, { armed: false }), pull(2)]],
      false,
      {
        1: {
          body: 'Closes #7',
          closingIssuesReferences: links([], 0, 'foreign/repo'),
        },
      },
      pages
    );
    expect((await runLane('owner/repo', io)).updated).toBe(2);
    expect(actions).toHaveLength(1);
  }
});

test('refusing to arm a changed head skips its update and preserves the next turn', async () => {
  const { io, actions } = fakeGitHub([[pull(1, { armed: false }), pull(2)]]);
  const gh: Gh = (args) =>
    args.includes('head=head-1') ? { ok: false, text: 'stale' } : io.gh(args);
  const report = await runLane('owner/repo', { ...io, gh });
  expect(report.errors[0]).toContain('stale');
  expect(report.updated).toBe(2);
  expect(actions).toHaveLength(1);
});

test('incomplete holds suppress dispatch and count against the open limit', async () => {
  const { io, actions } = fakeGitHub(
    [[pull(1), pull(2, { labels: ['DO-NOT-MERGE'] })]],
    false,
    { 1: { labelCount: 101 } }
  );
  const report = await runLane('owner/repo', io);
  expect(report.openCount).toBe(1);
  expect(report.held).toEqual([1, 2]);
  expect(report.needsWorker).toEqual([]);
  expect(actions).toEqual([]);
});

test('null rollup stays visible and cannot hide a hold', async () => {
  const { io, actions } = fakeGitHub(
    [[pull(1), pull(2, { labels: ['DO-NOT-MERGE'] }), pull(3)]],
    false,
    {
      1: { checks: null, checkCount: null },
      2: { checks: null, checkCount: null },
    }
  );
  const report = await runLane('owner/repo', io);
  expect(report.openCount).toBe(2);
  expect(report.held).toEqual([2]);
  expect(report.needsWorker.map((p) => p.number)).toEqual([1]);
  expect(report.updated).toBe(3);
  expect(actions).toHaveLength(1);
});

test('refresh before each write catches same-head metadata changes', async () => {
  for (const change of [
    { labels: ['do-not-merge'], labelCount: 1 },
    { closingIssuesReferences: links([slo]) },
    { body: 'Fixes #7' },
  ]) {
    for (const scenario of [
      pull(1),
      pull(1, { armed: false }),
      pull(1, { mergeState: 'CLEAN' }),
    ]) {
      const { io, actions } = fakeGitHub([[scenario]], false, {}, [[slo]]);
      const gh: Gh = (args) => {
        const read = io.gh(args);
        if (!args.includes('number=1')) return read;
        return {
          ok: true,
          text: JSON.stringify({
            pauseCount: 0,
            pulls: [
              {
                ...checked(
                  objectOf({ pulls: arrayOf(isObjectValue) }),
                  JSON.parse(read.text),
                  'fixture pulls'
                ).pulls[0],
                ...change,
              },
            ],
          }),
        };
      };
      const report = await runLane('owner/repo', { ...io, gh });
      expect(report.errors.length).toBeGreaterThan(0);
      expect(actions).toEqual([]);
    }
  }
});

test('only a definitive update refusal yields the next turn', async () => {
  for (const refusal of ['rejected (HTTP 422)', 'connection lost']) {
    const { io, actions } = fakeGitHub([[pull(1), pull(2), pull(3)]]);
    const gh: Gh = (args) =>
      args.includes('expected_head_sha=head-1') ||
      args.includes('expected_head_sha=head-2')
        ? { ok: false, text: refusal }
        : io.gh(args);
    const result = await runLane('owner/repo', { ...io, gh });
    expect(result.updated).toBe(refusal.includes('422') ? 3 : null);
    expect(actions.length).toBe(refusal.includes('422') ? 1 : 0);
  }
});

test('pause evidence is required on discovery and every pre-write refresh', async () => {
  for (const atRefresh of [false, true]) {
    for (const pauseCount of [1, null, undefined, '0']) {
      const { io, actions } = fakeGitHub([[pull(1), pull(2)]]);
      const gh: Gh = (args) => {
        const read = io.gh(args);
        if (!args.some((arg) => arg.startsWith('query=query'))) return read;
        expect(args.join(' ')).toContain(
          'issues(states:OPEN,labels:["factory-paused"],first:1)'
        );
        if (args.includes('number=1') !== atRefresh) return read;
        return {
          ok: true,
          text: JSON.stringify({
            ...checked(
              isObjectValue,
              JSON.parse(read.text),
              'fixture response'
            ),
            pauseCount,
          }),
        };
      };
      await expect(runLane('owner/repo', { ...io, gh })).rejects.toThrow(
        'factory-paused'
      );
      expect(actions).toEqual([]);
    }
  }
});

test('open pull requests are read page by page, so no single query outlasts GitHub', async () => {
  const { io } = fakeGitHub([[pull(1)], [pull(2)], [pull(3)]]);
  const cursors: (string | undefined)[] = [];
  const paged =
    (last: number): Gh =>
    (args) => {
      cursors.push(args.find((arg) => arg.startsWith('after=')));
      const page = checked(
        isObjectValue,
        JSON.parse(io.gh(args).text),
        'merge page'
      );
      const next = cursors.length < last ? `c${cursors.length}` : null;
      return { ok: true, text: JSON.stringify({ ...page, next }) };
    };
  const { pulls } = readPulls('owner/repo', paged(3));
  expect(pulls.map(({ number }) => number)).toEqual([1, 2, 3]);
  expect(cursors).toEqual([undefined, 'after=c1', 'after=c2']);
  expect(() => readPulls('owner/repo', paged(99))).toThrow('Too many open');
});

test('a pause or a GitHub outage waits for the next sweep, and bad credentials fail', () => {
  for (const text of [
    'gh: HTTP 502',
    'spawnSync gh ETIMEDOUT',
    'HTTP 429',
    "Cannot read pull requests: invalid character '<' looking for beginning of value",
    'unexpected end of JSON input',
  ])
    expect(waitsForGitHub(new Error(text))).toBeTrue();
  expect(waitsForGitHub(new FactoryPauseError('paused'))).toBeTrue();
  for (const text of ['gh: Bad credentials (HTTP 401)', 'unknown shape'])
    expect(waitsForGitHub(new Error(text))).toBeFalse();
});

test('the run summary names each PR and why it needs attention, without its title', async () => {
  const { io } = fakeGitHub([
    [pull(1, { title: '<img src=x>', mergeState: 'DIRTY' })],
  ]);
  const summary = laneSummary(await runLane('owner/repo', io));
  expect(summary).toContain('- #1 needs attention: conflict');
  expect(summary).toContain('- Merged: none');
  expect(summary).not.toContain('img');
});
