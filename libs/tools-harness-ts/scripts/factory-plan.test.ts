import { expect, test } from 'bun:test';
import { readPlan } from './factory-plan';

const head = 'a'.repeat(40);
const repository = { nameWithOwner: 'owner/name' };
function connection(
  nodes: readonly unknown[],
  totalCount = nodes.length,
  endCursor: string | null = null
) {
  return {
    nodes,
    totalCount,
    pageInfo: { hasNextPage: endCursor !== null, endCursor },
  };
}
function issue(number: number, ...labels: string[]) {
  return {
    number,
    title: 'untrusted #99',
    labels: connection(labels.map((name) => ({ name }))),
  };
}
function pr(number: number, state = 'CLEAN', result = 'SUCCESS') {
  return {
    ...issue(number),
    headRefOid: head,
    headRefName: 't3/fix-issue-12-1',
    repository,
    headRef: { target: { oid: head, statusCheckRollup: { state: result } } },
    mergeStateStatus: state,
    mergeable: 'MERGEABLE',
    autoMergeRequest: { mergeMethod: 'SQUASH' },
    baseRefName: 'main',
    isDraft: false,
    isCrossRepository: false,
    closingIssuesReferences: connection([]),
  };
}
function snapshot(pulls: readonly unknown[], issues: readonly unknown[] = []) {
  return {
    pause: { totalCount: 0 },
    issues: connection(issues),
    pullRequests: connection(pulls),
  };
}
function plan(repo: unknown) {
  return readPlan(() => ({ data: { repository: repo } }));
}

test('only one verified head wins, ahead of updates, regardless of API order', () => {
  const pulls = [
    pr(10),
    pr(4, 'BEHIND'),
    pr(6),
    pr(1, 'CLEAN', 'PENDING'),
    pr(2, 'CLEAN', 'ERROR'),
  ];
  for (const items of [pulls, [...pulls].reverse()]) {
    expect(plan(snapshot(items))).toMatchObject({
      merge: { number: 6, head },
      update: undefined,
      repair: [{ number: 2 }],
    });
  }
});
test('stalled, stale and ineligible PRs cannot win or block the next update', () => {
  const pulls = [
    pr(1, 'BEHIND', 'PENDING'),
    { ...pr(2), headRefOid: 'f'.repeat(40) },
    { ...pr(3), isDraft: true },
    { ...pr(4), isCrossRepository: true },
    { ...pr(5), baseRefName: 'dev' },
    { ...pr(6), ...issue(6, 'DO-NOT-MERGE') },
    { ...pr(7), autoMergeRequest: null },
    pr(8, 'BEHIND'),
    pr(9, 'BEHIND'),
  ];
  expect(plan(snapshot(pulls))).toMatchObject({
    merge: undefined,
    update: { number: 8, head },
  });
});
test('coverage uses exact local closing references and branch IDs, preserving priority', () => {
  const linked = {
    ...pr(1),
    closingIssuesReferences: connection([
      { number: 20, repository },
      { number: 21, repository: { nameWithOwner: 'other/name' } },
    ]),
  };
  const items = [
    issue(120),
    issue(12),
    issue(21, 'has-visuals'),
    issue(20),
    issue(11, 'triage'),
    issue(40, 'ci-failure'),
  ];
  expect(plan(snapshot([linked], items))).toMatchObject({
    issues: [
      { number: 40, route: 'diagnosis' },
      { number: 21, route: 'visual' },
      { number: 120 },
    ],
  });
});
test('pause outranks all work including partially read queues', () => {
  expect(plan({ pause: { totalCount: 1 } })).toEqual({ paused: true });
  expect(() => readPlan(() => ({ errors: [{}] }))).toThrow('Partial');
  expect(() => plan({ ...snapshot([]), issues: connection([], 1) })).toThrow(
    'Truncated'
  );
  expect(() => plan(snapshot([pr(1), pr(1)]))).toThrow('Duplicate');
});
test('a second page rechecks pause and does not request completed connections', () => {
  const first = { ...snapshot([]), issues: connection([issue(1)], 2, 'next') };
  for (const totalCount of [0, 1]) {
    const result = readPlan((fields) => {
      if (!fields.includes('issueCursor=next'))
        return { data: { repository: first } };
      expect(fields).toContain('pulls=false');
      return {
        data: {
          repository: {
            pause: { totalCount },
            issues: connection([issue(2)], 2),
          },
        },
      };
    });
    if (totalCount) expect(result).toEqual({ paused: true });
    else
      expect(result).toMatchObject({ issues: [{ number: 1 }, { number: 2 }] });
  }
});

test('behind branches can refresh stale scope evidence without merging a failed head', () => {
  const blocked = { name: 'factory-scope', conclusion: 'FAILURE' };
  const behind = (contexts: unknown[]) => ({
    ...pr(4, 'BEHIND'),
    headRef: {
      target: {
        oid: head,
        statusCheckRollup: { state: 'FAILURE', contexts: connection(contexts) },
      },
    },
  });
  expect(plan(snapshot([behind([blocked])]))).toMatchObject({
    merge: undefined,
    update: { number: 4, head },
    repair: [],
  });
  expect(
    plan(
      snapshot([
        behind([blocked, { name: 'verify:end', conclusion: 'FAILURE' }]),
      ])
    )
  ).toMatchObject({
    merge: undefined,
    update: undefined,
    repair: [{ number: 4 }],
  });
});

function linked(number: number, issueNumber: number, state = 'CLEAN') {
  return {
    ...pr(number, state),
    headRefName: 'topic',
    closingIssuesReferences: connection([{ number: issueNumber, repository }]),
  };
}

test('in-app reports keep their priority through repair, update and exact-head merge', () => {
  const items = [
    issue(25, 'bug'),
    issue(35, 'bug-report'),
    issue(29, 'bug-report'),
    issue(40, 'ci-failure'),
  ];
  for (const state of ['CLEAN', 'BEHIND', 'DIRTY']) {
    const pulls = [
      linked(41, 25, state),
      linked(42, 35, state),
      linked(43, 29, state),
    ];
    const expected =
      state === 'DIRTY'
        ? { repair: [{ number: 43 }, { number: 42 }, { number: 41 }] }
        : { [state === 'CLEAN' ? 'merge' : 'update']: { number: 43, head } };
    expect(plan(snapshot(pulls, items))).toMatchObject(expected);
  }
  expect(plan(snapshot([linked(43, 29), linked(46, 40)], items))).toMatchObject(
    { merge: { number: 46 } }
  );
  expect(plan(snapshot([], items))).toMatchObject({
    issues: [{ number: 40 }, { number: 29 }, { number: 35 }, { number: 25 }],
  });
});
test('a fork cannot suppress a report by choosing an issue branch name', () => {
  expect(
    plan(
      snapshot(
        [{ ...pr(4), isCrossRepository: true }],
        [issue(12, 'bug-report')]
      )
    )
  ).toMatchObject({ issues: [{ number: 12 }] });
});

test('release recovery survives PR coverage and requires the incident label and title', () => {
  const title = 'Release is failing on main';
  const incident = { ...issue(12, 'ci-failure'), title };
  expect(plan(snapshot([pr(1)], [incident]))).toMatchObject({
    releaseIncident: true,
    issues: [],
  });
  for (const other of [
    { ...issue(12), title },
    { ...incident, title: title + ' extra' },
    { ...issue(12, 'ci-failure', 'do-not-merge'), title },
  ]) {
    expect(plan(snapshot([], [other]))).toMatchObject({
      releaseIncident: false,
    });
  }
});
