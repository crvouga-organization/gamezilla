import { expect, test } from 'bun:test';
import { mergeState } from '@platform/factory-shared/merge-plan';
import { Declined } from '../src/api';
import { mergeQueue as githubMergeQueue } from '../src/merge-queue';
import {
  config,
  fakeApi,
  pullNode,
  pullRequestPages,
  rollup,
  run,
} from './github-fake';

const NOW = Date.parse('2026-12-21T21:00:00Z');
const slo = { name: 'SLO-Failure' };
const labels = (...names: unknown[]) => ({
  totalCount: names.length,
  nodes: names.map((name) => ({ name })),
});
function links(
  found: unknown[],
  totalCount = found.length,
  nameWithOwner = 'owner/repo'
) {
  return {
    totalCount: 1,
    nodes: [
      {
        number: 7,
        repository: { nameWithOwner },
        labels: { totalCount, nodes: found },
      },
    ],
  };
}
function queueOf(
  nodes: readonly unknown[],
  issueLabels: readonly unknown[] = []
) {
  const fake = fakeApi({
    graphql: pullRequestPages([nodes]),
    pages: () => issueLabels,
  });
  return {
    ...fake,
    mergeQueue: githubMergeQueue(fake.api, 'owner/repo', config),
  };
}
async function stateOf(change: Record<string, unknown>) {
  const [found] = (await queueOf([pullNode(1, change)]).mergeQueue.open())
    .requests;
  if (!found) throw new Error('missing');
  return mergeState(found, NOW);
}

test('GitHub pull request states become provider-neutral merge queue states', async () => {
  expect(await stateOf({ labels: labels('Do-Not-Merge'), isDraft: true })).toBe(
    'held'
  );
  expect(await stateOf({ isDraft: true })).toBe('draft');
  expect(await stateOf({ mergeStateStatus: 'DIRTY' })).toBe('conflict');
  expect(await stateOf({ mergeable: 'CONFLICTING' })).toBe('conflict');
  expect(await stateOf({ mergeable: 'UNKNOWN' })).toBe('unknown');
  expect(await stateOf({ mergeStateStatus: 'CLEAN' })).toBe('ready');
  expect(await stateOf({ mergeStateStatus: 'UNSTABLE' })).toBe('ready');
  expect(
    await stateOf({ mergeStateStatus: 'CLEAN', autoMergeRequest: null })
  ).toBe('auto-merge-off');
  expect(await stateOf({ mergeStateStatus: 'BLOCKED' })).toBe('blocked');
  const failed = {
    tip: {
      nodes: [{ commit: { statusCheckRollup: rollup(1, [run('TIMED_OUT')]) } }],
    },
  };
  expect(await stateOf(failed)).toBe('failed');
  const pending = rollup(1, [
    {
      context: 'ci',
      state: 'PENDING',
      createdAt: new Date(NOW - 60_000).toISOString(),
    },
  ]);
  expect(
    await stateOf({
      mergeStateStatus: 'BLOCKED',
      tip: { nodes: [{ commit: { statusCheckRollup: pending } }] },
    })
  ).toBe('running');
});

test('a merge from the trunk counts as a turn and a factory branch names its author', async () => {
  const history = {
    nodes: [
      {
        commit: {
          committedDate: 'x',
          messageHeadline: "Merge branch 'main' into a",
        },
      },
      { commit: { committedDate: 'y', messageHeadline: 'fix: main things' } },
    ],
  };
  const { requests } = await queueOf([
    pullNode(1, { history, headRefName: 'factory/issue-12-abc' }),
  ]).mergeQueue.open();
  expect(requests[0]?.commits.map((commit) => commit.fromTrunk)).toEqual([
    true,
    false,
  ]);
  expect(requests[0]?.author).toBe('factory');
  expect(requests[0]?.item).toBe('12');
  const other = await queueOf([
    pullNode(1, { headRefName: 'factory/issue-x' }),
    pullNode(2),
  ]).mergeQueue.open();
  expect(other.requests.map(({ item }) => item)).toEqual([
    undefined,
    undefined,
  ]);
});

test('closing a pull request says why first, and a refusal is reported', async () => {
  const bodies: unknown[] = [];
  const fake = fakeApi({
    graphql: pullRequestPages([[pullNode(4)]]),
    rest: (_, __, body) => {
      bodies.push(body);
      return null;
    },
  });
  const github = githubMergeQueue(fake.api, 'owner/repo', config);
  const [found] = (await github.open()).requests;
  if (!found) throw new Error('missing');
  expect(await github.close(found, 'Failed: @verify')).toEqual({ ok: true });
  expect(fake.calls.slice(-2)).toEqual([
    'POST repos/owner/repo/issues/4/comments',
    'PATCH repos/owner/repo/pulls/4',
  ]);
  expect(bodies).toEqual([
    {
      body: 'Failed: verify\n\nThe software factory closed this pull request.',
    },
    { state: 'closed' },
  ]);
  const refusing = fakeApi({
    rest: () => {
      throw new Declined('refused', 403);
    },
  });
  expect(
    await githubMergeQueue(refusing.api, 'owner/repo', config).close(found, 'x')
  ).toEqual({ ok: false, reason: 'refused', final: false });
});

test('incomplete metadata and unsafe closures exclude only the affected pull request', async () => {
  const auto = (commitHeadline: unknown, commitBody: unknown) => ({
    autoMergeRequest: { commitHeadline, commitBody },
  });
  for (const change of [
    { labels: { totalCount: 1, nodes: [] } },
    { tip: { nodes: [{ commit: { statusCheckRollup: rollup(2) } }] } },
    { tip: { nodes: [{ commit: { statusCheckRollup: null } }] } },
    { labels: { totalCount: 1, nodes: [null] } },
    { closingIssuesReferences: { totalCount: 1, nodes: [] } },
    { closingIssuesReferences: links([], 1) },
    { closingIssuesReferences: links([slo], 1, 'other/repo') },
    { closingIssuesReferences: links([{ name: '' }]) },
    { title: 'fixes #7' },
    { body: 'RESOLVED: https://github.com/OWNER/Repo/issues/7' },
    auto('Close owner/repo#7', null),
    auto(null, 'Fixed #7'),
    { autoMergeRequest: {} },
    { body: 'fix #0' },
    { body: null },
  ]) {
    const read = await queueOf(
      [pullNode(1, { mergeStateStatus: 'CLEAN', ...change }), pullNode(2)],
      [slo]
    ).mergeQueue.open();
    expect(read.errors).toHaveLength(1);
    expect(read.errors[0]).toStartWith('#1: ');
    expect(read.requests.map((found) => found.excluded ?? false)).toEqual([
      true,
      false,
    ]);
    expect(read.requests[0]?.checks).toEqual([]);
  }
});

test('local linked issues are checked once and foreign text and Refs are ignored', async () => {
  const { mergeQueue: read, calls } = queueOf([
    pullNode(1, {
      body: 'Refs #9. Fixes #7. Close foreign/project#8',
      closingIssuesReferences: links([], 0, 'OWNER/Repo'),
    }),
  ]);
  expect((await read.open()).errors).toEqual([]);
  expect(calls.filter((call) => call.startsWith('PAGES'))).toEqual([]);
});

test('a failed lookup and a foreign link with the same number cannot authorize local closures', async () => {
  const node = pullNode(1, {
    body: 'Closes #7',
    closingIssuesReferences: links([], 0, 'foreign/repo'),
  });
  const failing = fakeApi({
    graphql: pullRequestPages([[node]]),
    pages: () => {
      throw new Declined('nope', 404);
    },
  });
  const unknown = await githubMergeQueue(
    failing.api,
    'owner/repo',
    config
  ).open();
  expect(unknown.requests[0]?.excluded).toBeTrue();
  const incident = await queueOf([node], [slo]).mergeQueue.open();
  expect(incident.errors[0]).toContain('Closing an issue labeled slo-failure');
  expect((await queueOf([node], []).mergeQueue.open()).errors).toEqual([]);
});

test('an unreadable label list becomes an uncertain hold, and a missing rollup stays visible', async () => {
  const { requests } = await queueOf([
    pullNode(1, { labels: { totalCount: 101, nodes: [] } }),
    pullNode(2, { tip: { nodes: [{ commit: { statusCheckRollup: null } }] } }),
    pullNode(3, {
      labels: labels('DO-NOT-MERGE'),
      tip: { nodes: [{ commit: { statusCheckRollup: null } }] },
    }),
  ]).mergeQueue.open();
  expect(requests.map((found) => mergeState(found, NOW))).toEqual([
    'held',
    'blocked',
    'held',
  ]);
  expect(requests.map((found) => found.uncertainHold ?? false)).toEqual([
    true,
    false,
    false,
  ]);
});

test('open pull requests are read page by page, and other shapes stop the read', async () => {
  const pages = [[pullNode(1)], [pullNode(2)], [pullNode(3)]];
  const paged = fakeApi({ graphql: pullRequestPages(pages) });
  const read = await githubMergeQueue(paged.api, 'owner/repo', config).open();
  expect(read.requests.map((found) => found.id)).toEqual(['1', '2', '3']);
  expect(paged.calls).toHaveLength(3);
  const endless = fakeApi({
    graphql: pullRequestPages(Array.from({ length: 30 }, () => [])),
  });
  await expect(
    githubMergeQueue(endless.api, 'owner/repo', config).open()
  ).rejects.toThrow('Too many open');
  const strange = fakeApi({
    graphql: () => ({ repository: { unexpected: [] } }),
  });
  await expect(
    githubMergeQueue(strange.api, 'owner/repo', config).open()
  ).rejects.toThrow('unknown shape');
  const other = queueOf([pullNode(1, { baseRefName: 'release' }), pullNode(2)]);
  expect(
    (await other.mergeQueue.open()).requests.map((found) => found.id)
  ).toEqual(['2']);
  expect((await other.mergeQueue.refresh('9')).requests).toEqual([]);
});

test('merging follows the merge queue, and only a 422 on update is definitive', async () => {
  const sent: string[] = [];
  const nodes = [
    pullNode(1),
    pullNode(2, { isMergeQueueEnabled: false }),
    pullNode(3, { isInMergeQueue: true }),
  ];
  const fake = fakeApi({
    graphql: (query, variables) => {
      if (query.startsWith('mutation'))
        sent.push(
          `${/\w+PullRequest\w*/.exec(query)?.[0]} ${variables['id']} ${variables['head']}`
        );
      return pullRequestPages([nodes])(query, variables);
    },
    rest: (_, path) => {
      throw new Declined('refused', path.includes('/pulls/1/') ? 422 : 409);
    },
  });
  const github = githubMergeQueue(fake.api, 'owner/repo', config);
  const [queue, direct, queued] = (await github.open()).requests;
  if (!queue || !direct || !queued) throw new Error('missing');
  expect(await github.merge(queue)).toEqual({ ok: true });
  expect(await github.merge(direct)).toEqual({ ok: true });
  expect(await github.merge(queued)).toEqual({ ok: true });
  expect(await github.enableAutoMerge(queue)).toEqual({ ok: true });
  expect(sent).toEqual([
    'enablePullRequestAutoMerge node-1 head-1',
    'mergePullRequest node-2 head-2',
    'enablePullRequestAutoMerge node-1 head-1',
  ]);
  expect(await github.update(queue)).toMatchObject({ ok: false, final: true });
  expect(await github.update(direct)).toMatchObject({
    ok: false,
    final: false,
  });
});
