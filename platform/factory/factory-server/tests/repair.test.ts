import { expect, test } from 'bun:test';
import { assign, assignCI, expired, pending, priority } from '../src/assign';
import { evidence } from '../src/evidence';
import { type Api, eligible, history, type Issue } from '../src/github';
import { lease, RepairReleased, whileClaimed } from '../src/lease';
import { publish } from '../src/publish';

const now = Date.parse('2025-08-05T00:00:00Z');
const base = 'a'.repeat(40);
const sha = 'b'.repeat(40);
const run = '33';
const comment = (body: string, age = 0) => ({
  body,
  user: { login: 'github-actions[bot]' },
  created_at: new Date(now - age).toISOString(),
});
function issue(number: number, ...labels: string[]): Issue {
  return {
    number,
    assignees: [],
    labels: labels.map((name) => ({ name })),
    state: 'open',
    body: `<!-- ci-failure:sha=${base} -->`,
    title: '[CI] verify-lint.yml · lint',
    created_at: new Date(now).toISOString(),
  };
}
test('each run leases one repair and counts other runs against capacity', async () => {
  const taken = issue(1, 'ci-failure', 'claimed');
  const ready = [issue(2, 'ci-failure'), issue(3, 'ci-failure')];
  const writes: string[] = [];
  const api: Api = async (path, body) => {
    if (body) writes.push(path);
    if (path.includes('labels=claimed')) return [taken];
    if (path.startsWith('issues/1/comments')) return [comment(lease('other'))];
    if (path.includes('labels=ci-failure')) return [taken, ...ready];
    if (path === 'issues/2') return ready[0];
    if (path === 'issues/3') return ready[1];
    return [];
  };
  const busy = await assign(api, run, now, 1);
  expect(busy.selected).toEqual([]);
  expect(busy.summary).toContain(
    'No free workers. Active leases before assignment 1'
  );
  expect((await assign(api, run, now, 4)).selected).toEqual([2]);
  expect(writes).toEqual(['issues/2/comments', 'issues/2/labels']);
});

test('a cancelled deployment gets time to recover before spending inference', async () => {
  const cancelled = {
    ...issue(7, 'ci-failure'),
    title: '[CI] deploy-web.yml · workflow execution',
    body: '`workflow execution` · cancelled',
  };
  const api: Api = async (path) => {
    if (path.includes('labels=ci-failure')) return [cancelled];
    if (path === 'issues/7') return cancelled;
    return [];
  };
  expect((await assign(api, run, now, 4)).selected).toEqual([]);
  expect((await assign(api, run, now + 1_800_000, 4)).selected).toEqual([7]);
});

test('a new cancellation on an old CI report restarts recovery, including during claim', async () => {
  const old = {
    ...issue(8, 'ci-failure'),
    created_at: new Date(now - 86_400_000).toISOString(),
    title: '[CI] verify-source.yml · workflow execution',
    body: '`workflow execution` · cancelled',
  };
  const fresh = { ...old, updated_at: new Date(now).toISOString() };
  for (const listed of [fresh, old]) {
    const api: Api = async (path, body) => {
      if (body) throw new Error('no lease should be written');
      if (path.includes('labels=ci-failure')) return [listed, issue(9, 'bug')];
      if (path === 'issues/8') return fresh;
      if (path === 'issues/9') return { ...issue(9, 'bug'), state: 'closed' };
      return [];
    };
    expect((await assign(api, run, now, 4)).selected).toEqual([]);
  }
});

test('assignment is bounded and accepts CI failures without triage (regression: factory-dispatches-owner-only-planetscale-issues)', async () => {
  const ci = issue(3, 'ci-failure');
  const release = {
    ...issue(4, 'ci-failure'),
    title: '[CI] deploy-web.yml · Release',
  };
  const other = issue(8, 'agent-ready');
  const writes: string[] = [];
  const api: Api = async (path, body) => {
    if (body) {
      writes.push(path);
      return [];
    }
    if (path.includes('labels=ci-failure'))
      return [ci, release, issue(6, 'ci-failure', 'triage')];
    if (path.includes('labels=agent-ready')) return [other];
    if (path === 'issues/4') return release;
    return [];
  };
  expect((await assign(api, run, now, 1)).selected).toEqual([4]);
  expect(writes).toEqual(['issues/4/comments', 'issues/4/labels']);
  expect(priority(ci, now)).toBeLessThan(priority(other, now));
  for (const workflow of [
    'verify-production-smoke',
    'verify-release-integrity',
    'verify-recovery',
    'repair-production',
    'repair-rollback',
  ]) {
    expect(
      priority({ ...ci, title: '[CI] ' + workflow + '.yml · job' }, now)
    ).toEqual(priority(release, now));
  }
  expect(eligible(issue(7, 'planetscale-insight'))).toBeFalse();
  expect(eligible(issue(3, 'agent-ready', 'needs-human'))).toBeFalse();
  expect(eligible({ ...other, pull_request: {} })).toBeFalse();
});

test('a fresh lease uses capacity, a dead one expires and forged comments are ignored (regression: factory-infra-failure-skips-item)', async () => {
  const claim = comment(lease(run));
  const api: Api = async (path) =>
    path.includes('comments')
      ? [claim, { ...claim, user: { login: 'stranger' } }]
      : [issue(2, 'ci-failure', 'claimed')];
  const notes = await history(api, 2);
  expect(notes).toEqual([claim]);
  expect(expired(notes, now)).toBeFalse();
  expect(expired(notes, now + 3_600_000)).toBeTrue();
  expect((await assign(api, run, now, 1)).selected).toEqual([]);
});
test('the worker waits for red evidence including the fix (regression: factory-slo-relaunch-loop)', async () => {
  const ci = issue(2, 'ci-failure');
  const notes = [comment(`<!-- agent-fix:${sha} -->`)];
  expect(
    await pending(async () => ({ status: 'behind' }), ci, notes, now)
  ).toBeTrue();
  expect(
    await pending(async () => ({ status: 'ahead' }), ci, notes, now)
  ).toBeFalse();
  expect(
    await pending(
      async () => null,
      { ...ci, body: `<!-- ci-failure:sha=${sha} -->` },
      notes,
      now
    )
  ).toBeFalse();
});
const options = {
  original: async () => '',
  now,
  id: 2,
  run,
  base,
  allow: (path: string) => path === 'app.ts',
};
const proposal = { changes: [{ path: 'app.ts', content: 'fix' }] };
const claimed = issue(2, 'ci-failure', 'claimed');
test('publish binds the merge to the proposed SHA and leaves the issue open (regression: factory-merge-order-thrash, regression: factory-merge-lane-livelock, regression: factory-clean-pr-never-merges)', async () => {
  const events: unknown[] = [];
  const api: Api = async (path, body, method) => {
    if (path.startsWith('pulls?')) return [];
    if (path === 'issues/2') return claimed;
    if (path.includes('comments?')) return [comment(lease(run))];
    events.push({ path, body, method });
    return {};
  };
  const writer: Api = async (path, body, method) => {
    events.push({ path, body, method });
    if (path === 'pulls') return { number: 55 };
    if (path.endsWith('/merge')) return { merged: true, sha };
    return { sha: base, tree: { sha: base } };
  };
  const released: number[] = [];
  const onMerged = () => {
    released.push(events.length);
    return Promise.resolve();
  };
  expect(await publish(api, writer, { ...options, onMerged }, proposal)).toBe(
    'Merged PR #55. Awaiting verification.'
  );
  expect(events).toContainEqual({
    path: 'pulls/55/merge',
    method: 'PUT',
    body: { sha: base, merge_method: 'squash' },
  });
  expect(events).toHaveLength(8);
  expect(released).toEqual([8]);
  expect(JSON.stringify(events)).toContain('Refs #2');
  expect(JSON.stringify(events)).not.toContain('closed');
  expect(JSON.stringify(events)).toContain(`<!-- agent-fix:${sha} -->`);
  expect(events.at(-1)).toMatchObject({
    method: 'DELETE',
    path: 'issues/2/labels/claimed',
  });
});
test('expired ownership and out-of-scope edits never reach the writer', async () => {
  const refuse = async () => {
    throw new Error('writer invoked');
  };
  const api: Api = async (path) =>
    path === 'issues/2' ? claimed : [comment(lease(run))];
  await publish(api, refuse, { ...options, run: '99' }, proposal);
  await publish(api, refuse, { ...options, now: now + 3_600_000 }, proposal);
  await expect(
    publish(api, refuse, { ...options, allow: () => false }, proposal)
  ).rejects.toThrow('Invalid changes');
});

test('repeated unsuccessful attempts escalate without consuming another worker (regression: factory-gave-up-relaunch-loop, regression: factory-item-churn)', async () => {
  const posts: unknown[] = [];
  const api: Api = async (path, body) => {
    if (body) {
      posts.push(body);
      return {};
    }
    if (path.includes('labels=ci-failure')) return [issue(2, 'ci-failure')];
    if (path.includes('comments?'))
      return ['1', '2', '3'].map((n) => comment(`<!-- agent-failed:${n} -->`));
    return [];
  };
  expect((await assign(api, run, now, 1)).selected).toEqual([]);
  expect(posts).toContainEqual({ labels: ['triage'] });
});

test('a worker failure cannot recursively start another worker', async () => {
  const labels: unknown[] = [];
  const api: Api = async (path, body) => {
    if (path.includes('labels=ci-failure'))
      return [
        {
          ...issue(1, 'ci-failure'),
          title: '[CI] ops-agent-assignment.yml · repair (1) / propose',
        },
      ];
    if (path.endsWith('/labels')) labels.push(body);
    return [];
  };
  expect((await assign(api, run, now, 2)).selected).toEqual([]);
  expect(labels).toEqual([{ labels: ['triage'] }]);
});

test('manual CI mode targets only the selected eligible failure', async () => {
  const api: Api = async (path) =>
    path.startsWith('pulls?')
      ? []
      : path === 'issues/2'
        ? issue(2, 'ci-failure')
        : issue(3, 'agent-ready');
  expect(await assignCI(api, run, now, 2)).toEqual([2]);
  await expect(assignCI(api, run, now, 3)).rejects.toThrow(
    'unclaimed CI failure'
  );
});

test('only locations and diagnostic codes from the linked revision reach the worker', async () => {
  const item = {
    ...claimed,
    body: 'Run 12 · commit `' + base + '`\n<!-- ci-result:example 12 3 -->',
  };
  const api: Api = async (path) => {
    if (path === 'actions/runs/12/attempts/3/jobs?per_page=100')
      return {
        jobs: [
          {
            name: 'lint',
            head_sha: base,
            check_run_url: 'https://api.github.com/repos/a/b/check-runs/9',
          },
        ],
      };
    if (path === 'check-runs/9/annotations?per_page=50')
      return [
        {
          path: 'product/demo.ts',
          start_line: 42,
          annotation_level: 'failure',
          message: 'TS1234 private details',
        },
      ];
    throw new Error('unexpected request');
  };
  expect(
    await evidence(api, {
      ...item,
      body: `Edited · commit \`${sha}\`\n<!-- ci-result:example 12 3 ${base} 4.2 -->`,
    })
  ).toBe('Failure locations from the reported run:\nproduct/demo.ts:42 TS1234');
  expect(
    await evidence(api, {
      ...item,
      title: item.title + ' / Run the task graph',
    })
  ).toBe('Failure locations from the reported run:\nproduct/demo.ts:42 TS1234');
  expect(
    await evidence(api, { ...item, title: item.title + 'ing / Run' })
  ).toBe('');
  expect(await evidence(api, item)).toBe(
    'Failure locations from the reported run:\nproduct/demo.ts:42 TS1234'
  );
  expect(
    await evidence(api, { ...item, body: item.body.replace(base, sha) })
  ).toBe('');
});

test('a proposal cannot bypass published contract policy', async () => {
  const actions: unknown[] = [];
  const api: Api = async (path, body) => {
    if (path.startsWith('pulls?')) return [];
    if (path === 'issues/2') return claimed;
    if (path.includes('comments?')) return [comment(lease(run))];
    actions.push(body);
    return {};
  };
  await publish(
    api,
    async () => {
      throw new Error('unexpected merge');
    },
    { ...options, original: async () => 'assert.ok(valid);' },
    proposal
  );
  expect(actions).toContainEqual({ labels: ['triage'] });
});

test('skip human claims, missed schedules and issues with an open fix', async () => {
  const bug = issue(42, 'bug');
  expect(eligible(bug)).toBeTrue();
  expect(eligible({ ...bug, assignees: [{ login: 'owner' }] })).toBeFalse();
  expect(
    eligible({
      ...issue(10, 'ci-failure'),
      title: '[CI] deploy-web.yml · schedule',
    })
  ).toBeFalse();
  const api: Api = async (path) => {
    if (path.startsWith('pulls?')) return [{ title: 'Fix', body: 'Refs #42' }];
    if (path.includes('labels=bug')) return [bug];
    if (path.startsWith('issues?')) return [];
    throw new Error(path);
  };
  const covered = await assign(api, run, now, 2);
  expect(covered.selected).toEqual([]);
  expect(covered.summary).toContain('No repair ready');
});

test('deferred work releases the lease without spending a repair attempt', async () => {
  const writes: string[] = [];
  const api: Api = async (path, _body, method) => {
    if (path === 'issues/2') return claimed;
    if (path.includes('comments?')) return [comment(lease(run))];
    writes.push(method + ' ' + path);
    return {};
  };
  expect(
    await publish(
      api,
      api,
      {
        ...options,
        onMerged: () => Promise.reject(new Error('busy worker refilled')),
      },
      { skip: true, busy: true }
    )
  ).toContain('homelab inference was busy');
  expect(writes).toEqual(['DELETE issues/2/labels/claimed']);
});

test('a verified issue holds its slot until the worker stops requesting inference', async () => {
  const closed = { ...claimed, state: 'closed' };
  let time = now;
  let calls = 0;
  const api: Api = async (path) => {
    if (path.startsWith('issues?state=all&labels=claimed')) return [closed];
    if (path.startsWith('issues/2/comments')) return [comment(lease(run))];
    if (path === 'issues/2') return closed;
    throw new Error(path);
  };
  expect((await assign(api, run, now, 1)).selected).toEqual([]);
  const guarded = whileClaimed(
    async () => String(++calls),
    api,
    2,
    () => time
  );
  expect(await guarded([])).toBe('1');
  time += 120_000;
  await expect(guarded([])).rejects.toBeInstanceOf(RepairReleased);
  expect(calls).toBe(1);
});

test('only the current behavior report gets a worker and both names respect ownership', async () => {
  const prefix = '[CI] verify-behavioral-tests.yml · Behavior (0) / ';
  const old = {
    ...issue(1, 'ci-failure'),
    title: prefix + 'Run export VERIFICATION_IMAGE ImageOS',
  };
  const latest = {
    ...issue(2, 'ci-failure'),
    title: prefix + 'Run the task graph',
  };
  const select = async (reports: Issue[]) => {
    const api: Api = async (path) => {
      if (path.includes('labels=ci-failure')) return reports;
      return reports.find((item) => path === 'issues/' + item.number) ?? [];
    };
    return (await assign(api, run, now, 4)).selected;
  };
  expect(await select([old, latest])).toEqual([2]);
  expect(await select([old])).toEqual([1]);
  expect(
    await select([{ ...old, assignees: [{ login: 'owner' }] }, latest])
  ).toEqual([]);
  expect(
    await select([
      old,
      { ...latest, labels: [...latest.labels, { name: 'claimed' }] },
    ])
  ).toEqual([]);
  expect(
    await select([
      { ...old, assignees: [{ login: 'owner' }] },
      { ...latest, title: latest.title.replace('(0)', '(10)') },
    ])
  ).toEqual([2]);
  expect(priority(issue(3, 'bug', 'env:prd'), now)).toBeLessThan(
    priority(latest, now)
  );
});

test('behavioral repair receives the failing scenario and step locations without annotation prose', async () => {
  const path = 'platform/spec-languages/gherkin-server/src/bun-test.ts';
  const annotation = {
    path,
    start_line: 179,
    annotation_level: 'failure',
    message: [
      '  feature:   product/play/specs/match.feature:51  private title',
      '  step:      private action  (product/play/specs/match.feature:54)',
      '  definition: /home/runner/work/example/example/product/play/tests/match.steps.ts:103',
    ].join('\n'),
  };
  const api: Api = async (url) =>
    url.startsWith('actions/')
      ? {
          jobs: [
            {
              name: 'Behavior (8)',
              head_sha: base,
              check_run_url: '/check-runs/9',
            },
          ],
        }
      : [
          annotation,
          annotation,
          { ...annotation, message: 'feature: product/../private.feature:1' },
        ];
  const text = await evidence(api, {
    ...claimed,
    title:
      '[CI] verify-behavioral-tests.yml · Behavior (8) / Run the task graph',
    body: '<!-- ci-result:example 12 3 ' + base + ' - -->',
  });
  expect(text.split('\n')).toEqual([
    'Failure locations from the reported run:',
    'product/play/specs/match.feature:51',
    'product/play/specs/match.feature:54',
    'product/play/tests/match.steps.ts:103',
    path + ':179',
  ]);
});

test('rejected proposals report a fixed category without echoing model output', async () => {
  const notices: string[] = [];
  const api: Api = async (path) =>
    path === 'issues/2' ? claimed : [comment(lease(run))];
  const request = {
    ...options,
    onRejected: (category: string) => void notices.push(category),
  };
  const refuse = async () => {
    throw new Error('unexpected publication');
  };
  await publish(api, refuse, request, { reason: 'untrusted text' });
  await publish(api, refuse, request, {
    reason: 'private path',
    restricted: true,
  });
  await publish(api, refuse, request, { skip: true, busy: true });
  expect(notices).toEqual(['invalid', 'review']);
});
