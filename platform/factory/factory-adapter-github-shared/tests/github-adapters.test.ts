import { expect, test } from 'bun:test';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import { Paused } from '@platform/factory-shared/paused';
import { Unavailable } from '@platform/factory-shared/unavailable';
import { jobFor } from '@platform/factory-shared/work';
import { Declined } from '../src/api';
import { fetchApi } from '../src/api-fetch';
import { ghApi } from '../src/api-gh';
import { branches } from '../src/branches';
import { pause } from '../src/pause';
import { pipelines } from '../src/pipelines';
import { covers, readPulls, reviews } from '../src/reviews';
import { toItem, tracker } from '../src/tracker';
import { allow, config, fakeApi } from './github-fake';

const issue = {
  number: 12,
  title: 'Fix',
  body: 'Example',
  state: 'open',
  labels: [{ name: 'agent-ready' }],
};
const item = (found: unknown) => toItem(found, config.labels);
const eligible = (found: object, pulls: readonly object[]) =>
  item(found).ready && !covers(readPulls(pulls), item(found));

test('both GitHub transports tell an outage from a rejected request', async () => {
  const gh = (stderr: string, status: number | null = 1) =>
    ghApi(() => ({ status, stdout: '', stderr })).rest('GET', 'user');
  for (const text of [
    'HTTP 502',
    'HTTP 403 rate limit',
    'HTTP 429',
    'spawnSync gh ETIMEDOUT',
    "invalid character '<' looking for beginning of value",
  ])
    await expect(gh(text)).rejects.toBeInstanceOf(Unavailable);
  await expect(gh('', null)).rejects.toBeInstanceOf(Unavailable);
  await expect(gh('gh: Bad credentials (HTTP 401)')).rejects.toThrow(
    'credentials'
  );
  await expect(gh('gh: Validation Failed (HTTP 422)')).rejects.toMatchObject({
    status: 422,
  });
  const web = (status: number, body = '{}') =>
    fetchApi('token', async () => new Response(body, { status })).rest(
      'GET',
      'user'
    );
  for (const status of [408, 429, 500, 503])
    await expect(web(status)).rejects.toBeInstanceOf(Unavailable);
  await expect(web(403, 'secondary rate limit')).rejects.toBeInstanceOf(
    Unavailable
  );
  await expect(web(404)).rejects.toBeInstanceOf(Declined);
  await expect(web(200, '<html>')).rejects.toBeInstanceOf(Unavailable);
});

test('the gh transport sends bodies on stdin and the fetch transport follows pages on GitHub only', async () => {
  const seen: (readonly [readonly string[], string | undefined])[] = [];
  const cli = ghApi((_, args, input) => {
    seen.push([args, input]);
    return {
      status: 0,
      stdout: args.includes('--paginate') ? '[[1],[2]]' : '{"data":{"ok":1}}',
      stderr: '',
    };
  });
  expect(await cli.pages('repos/o/r/issues?state=open')).toEqual([1, 2]);
  expect(await cli.graphql('query{a}', { id: 'x' })).toEqual({ ok: 1 });
  expect(seen[0]?.[0]).toEqual([
    'api',
    '--paginate',
    '--slurp',
    'repos/o/r/issues?state=open&per_page=100',
  ]);
  expect(seen[1]).toEqual([
    ['api', 'graphql', '--input', '-'],
    '{"query":"query{a}","variables":{"id":"x"}}',
  ]);
  const empty = ghApi(() => ({ status: 0, stdout: '[]', stderr: '' }));
  await expect(empty.pages('x')).rejects.toBeInstanceOf(Unavailable);
  const urls: string[] = [];
  const web = fetchApi('secret', async (url, init) => {
    urls.push(url);
    expect(new Headers(init.headers).get('Authorization')).toBe(
      'Bearer secret'
    );
    const next =
      urls.length === 1
        ? '<https://api.github.com/next>; rel="next"'
        : '<https://evil.test/next>; rel="next"';
    return new Response(`[${urls.length}]`, { headers: { link: next } });
  });
  expect(await web.pages('repos/o/r/pulls')).toEqual([1, 2]);
  expect(urls).toEqual([
    'https://api.github.com/repos/o/r/pulls?per_page=100',
    'https://api.github.com/next',
  ]);
});

test('the queue takes broken CI first and leaves failing objectives for last', async () => {
  const labels = (...names: string[]) =>
    ['agent-ready', ...names].map((name) => ({ name }));
  const issues = [
    { ...issue, number: 1, labels: labels('slo-failure') },
    { ...issue, number: 2, labels: labels('security-alert') },
    { ...issue, number: 3, labels: labels('bug-report') },
    { ...issue, number: 4, labels: labels('ci-failure') },
    { ...issue, number: 5, labels: labels('ci-failure') },
  ];
  const { api } = fakeApi({ pages: () => issues });
  const listed = await tracker(api, 'owner/repo', config.labels).queue.list();
  expect(listed).toMatchObject(
    ['4', '5', '3', '2', '1'].map((id) => ({ id, ready: true }))
  );
  expect(listed.at(-1)?.closes).toBeFalse();
  expect(listed[0]?.closes).toBeTrue();
});

test('ignore pull requests, blocked issues and work covered by open pull requests', () => {
  expect(eligible({ ...issue, pull_request: {} }, [])).toBeFalse();
  expect(
    eligible({ ...issue, labels: [...issue.labels, { name: 'claimed' }] }, [])
  ).toBeFalse();
  expect(
    eligible(issue, [{ body: 'Refs #12', head: { ref: 'other' } }])
  ).toBeFalse();
  expect(
    eligible(issue, [{ body: 'Refs #123', head: { ref: 'other' } }])
  ).toBeTrue();
  const on = (ref: string) => eligible(issue, [{ body: '', head: { ref } }]);
  for (const ref of [
    'fix-issue-12',
    't3/fix-issue-12-tabs',
    'factory/issue-12',
  ])
    expect(on(ref)).toBeFalse();
  expect(on('t3/fix-issue-123-tabs')).toBeTrue();
});

test('an issue without the ready label is never taken (regression: factory-dispatches-owner-only-planetscale-issues)', () => {
  const insight = { ...issue, labels: [{ name: 'planetscale-insight' }] };
  expect(eligible(insight, [])).toBeFalse();
  expect(
    eligible(
      { ...insight, labels: [...insight.labels, { name: 'agent-ready' }] },
      []
    )
  ).toBeTrue();
});

test('a failed attempt is counted on the issue and changes the next job', async () => {
  expect(item(issue).attempt).toBeUndefined();
  const second = {
    ...issue,
    labels: [...issue.labels, { name: 'attempt-1' }, { name: 'attempt-x' }],
  };
  expect(item(second).attempt).toBe(1);
  const base = 'a'.repeat(40);
  expect((await jobFor(item(second), base)).key).not.toBe(
    (await jobFor(item(issue), base)).key
  );
  const bodies: unknown[] = [];
  const fake = fakeApi({
    rest: (method, _, body) => {
      if (method === 'GET') return second;
      bodies.push(body);
      return null;
    },
  });
  const { queue } = tracker(fake.api, 'owner/repo', config.labels);
  expect(await queue.failed('12', 'Pull request #9 failed: @verify')).toBe(2);
  expect(fake.calls).toEqual([
    'GET repos/owner/repo/issues/12',
    'POST repos/owner/repo/issues/12/labels',
    'POST repos/owner/repo/issues/12/comments',
  ]);
  expect(bodies).toEqual([
    { labels: ['attempt-2'] },
    {
      body: 'A software factory attempt failed.\n\n> Pull request #9 failed: verify',
    },
  ]);
});

test('the reasons of earlier attempts come back from the issue, newest three, in full', async () => {
  const long = `Checks failed 4 times. Last failure: ${'x'.repeat(1400)}`;
  const bodies: string[] = [];
  const written = fakeApi({
    rest: (method, _, body) => {
      if (method === 'GET') return issue;
      bodies.push(String(Reflect.get(Object(body), 'body')));
      return null;
    },
  });
  await tracker(written.api, 'owner/repo', config.labels).queue.failed(
    '12',
    long
  );
  expect(bodies.at(-1)).toEndWith(long);
  const comments = [
    { body: 'A software factory attempt failed.\n\n> first' },
    { body: 'Please fix this soon' },
    { body: 'A software factory attempt failed.\n\n> second' },
    { body: null },
    { body: bodies.at(-1) },
    { body: 'A software factory attempt failed.\n\n> fourth ::error:: x' },
  ];
  const read = fakeApi({ pages: () => comments });
  const { queue } = tracker(read.api, 'owner/repo', config.labels);
  expect(await queue.notes('12')).toEqual(['second', long, 'fourth error x']);
  expect(read.calls).toEqual(['PAGES repos/owner/repo/issues/12/comments']);
});

test('an issue that keeps failing waits behind untried issues of the same priority (regression: factory-failing-item-starves-the-queue)', async () => {
  const numbered = (number: number, ...names: string[]) => ({
    ...issue,
    number,
    labels: [...issue.labels, ...names.map((name) => ({ name }))],
  });
  const open = [
    numbered(1, 'attempt-2'),
    numbered(2),
    numbered(3, 'attempt-1'),
    numbered(4, 'ci-failure', 'attempt-2'),
  ];
  const { api } = fakeApi({ pages: () => open });
  const { queue } = tracker(api, 'owner/repo', config.labels);
  expect((await queue.list()).map(({ id }) => id)).toEqual([
    '4',
    '2',
    '3',
    '1',
  ]);
});

test('work item ids that are not issue numbers never reach a GitHub path', async () => {
  const { api, calls } = fakeApi({});
  const github = tracker(api, 'owner/repo', config.labels);
  for (const id of ['../../user', '0', '1/labels', 'ENG-12'])
    await expect(github.queue.done(id)).rejects.toThrow('not a GitHub issue');
  expect(calls).toEqual([]);
});

test('the pause cannot be ruled out from a strange answer', async () => {
  const strange = fakeApi({ pages: () => [{ unexpected: true }] });
  await expect(
    pause(strange.api, 'o/r', config).active()
  ).rejects.toBeInstanceOf(Paused);
  const open = { number: 7, title: 'Paused', html_url: 'u' };
  const paused = fakeApi({
    pages: () => [open, { ...open, pull_request: {} }],
  });
  expect(await pause(paused.api, 'o/r', config).records()).toEqual([
    { id: '7', title: 'Paused', url: 'u' },
  ]);
  expect(await pause(fakeApi({}).api, 'o/r', config).active()).toBeFalse();
});

test('a saved branch is reused only when it holds exactly the factory commit', async () => {
  const job = await jobFor(item(issue), 'a'.repeat(40));
  const branch = `factory/issue-12-${job.key}`;
  const commit = (change: object) => ({
    parents: [{ sha: job.base }],
    commit: { message: 'Factory change for #12' },
    files: [{ filename: 'docs/a.md', status: 'modified' }],
    ...change,
  });
  const stop = async () => false;
  const store = (found: object) =>
    branches(
      fakeApi({
        pages: () => [{ ref: `refs/heads/${branch}`, object: { sha: 's' } }],
        rest: () => found,
      }).api,
      { repository: 'owner/repo', prefix: 'factory/issue-', allow, stop }
    ).existing(job);
  expect(await store(commit({}))).toBe(branch);
  for (const change of [
    { parents: [{ sha: 'other' }] },
    { commit: { message: 'Something else' } },
    { files: [{ filename: '.github/workflows/a.yml', status: 'added' }] },
    { files: [{ filename: 'docs/a.md', status: 'removed' }] },
  ])
    await expect(store(commit(change))).rejects.toBeInstanceOf(InvalidProposal);
});

test('a pause between the commit and the branch leaves no branch behind', async () => {
  const job = await jobFor(item(issue), 'a'.repeat(40));
  const { api, calls } = fakeApi({
    rest: (_, path) =>
      path.includes('git/commits/') ? { tree: { sha: 't' } } : { sha: 's' },
  });
  const saved = await branches(api, {
    repository: 'owner/repo',
    prefix: 'factory/issue-',
    allow,
    stop: async () => true,
  }).save(job, [{ path: 'docs/a.md', content: 'x' }]);
  expect(saved).toBeUndefined();
  expect(calls.some((call) => call.includes('git/refs'))).toBeFalse();
});

test('a pull request cites its work item, and only the factory account owns it', async () => {
  const bodies: unknown[] = [];
  const pull = {
    number: 42,
    body: '',
    head: { ref: 'factory/issue-12-abc', repo: { full_name: 'owner/repo' } },
    base: { ref: 'main' },
    user: { id: 9 },
  };
  const { api } = fakeApi({
    pages: () => [pull],
    rest: (method, path, body) => {
      if (method === 'POST') bodies.push(body);
      return path === 'user' ? { id: 9 } : { number: 42 };
    },
  });
  const github = reviews(api, 'owner/repo', config);
  const job = await jobFor({ ...item(issue), closes: false }, 'a'.repeat(40));
  expect(await github.open(job, 'factory/issue-12-abc')).toBe('42');
  expect(bodies[0]).toMatchObject({
    base: 'main',
    head: 'factory/issue-12-abc',
  });
  expect(JSON.stringify(bodies[0])).toContain('Refs #12');
  expect((await github.snapshot(true))(job.item)).toEqual({
    covered: true,
    owned: '42',
  });
  expect((await github.snapshot())(job.item)).toEqual({ covered: true });
});

test('workflow runs become provider-neutral pipeline runs', async () => {
  const raw = {
    id: 7,
    run_attempt: 1,
    event: 'issues',
    display_title: 'Monitors · promotion recovery',
    status: 'waiting',
    conclusion: null,
    created_at: 'a',
    updated_at: 'b',
    html_url: 'u',
  };
  const { api, calls } = fakeApi({
    rest: (_, path) =>
      path.endsWith('/runs/7')
        ? {
            ...raw,
            event: 'push',
            status: 'completed',
            conclusion: 'timed_out',
          }
        : { workflow_runs: [raw] },
  });
  const github = pipelines(api, 'owner/repo', config, '7');
  expect(await github.runs('monitors')).toEqual([
    {
      id: 7,
      attempt: 1,
      trigger: 'item',
      title: raw.display_title,
      recovery: true,
      phase: 'waiting',
      outcome: 'none',
      createdAt: 'a',
      updatedAt: 'b',
      url: 'u',
    },
  ]);
  expect(await github.current()).toMatchObject({
    trigger: 'push',
    phase: 'done',
    outcome: 'other',
  });
  await github.start('monitors', { recover_promotion: 'true' });
  expect(calls).toEqual([
    'GET repos/owner/repo/actions/workflows/monitors.yml/runs?branch=main&per_page=30',
    'GET repos/owner/repo/actions/runs/7',
    'POST repos/owner/repo/actions/workflows/monitors.yml/dispatches',
  ]);
  await expect(
    pipelines(api, 'owner/repo', config, undefined).current()
  ).rejects.toThrow('own run');
});
