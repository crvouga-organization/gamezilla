import { expect, test } from 'bun:test';
import { Declined } from '../adapters/github/api';
import { fetchApi } from '../adapters/github/api-fetch';
import { ghApi } from '../adapters/github/api-gh';
import { branches } from '../adapters/github/branches';
import { pause } from '../adapters/github/pause';
import { pipelines } from '../adapters/github/pipelines';
import { covers, readPulls, reviews } from '../adapters/github/reviews';
import { toItem, tracker } from '../adapters/github/tracker';
import { inference } from '../adapters/inference/model';
import { allowed } from '../domain/edit-policy';
import { InvalidProposal } from '../domain/invalid-proposal';
import { Paused } from '../domain/paused';
import { Unavailable } from '../domain/unavailable';
import { jobFor } from '../domain/work';
import { fakeApi } from './github-fake';

const issue = {
  number: 12,
  title: 'Fix',
  body: 'Example',
  state: 'open',
  labels: [{ name: 'agent-ready' }],
};
const settings = {
  protocol: 'ollama',
  endpoint: 'https://example.test/chat',
  model: 'local',
  token: undefined,
};
function offline(): never {
  throw new Error('unexpected effect');
}
const eligible = (found: object, pulls: readonly object[]) =>
  toItem(found).ready && !covers(readPulls(pulls), toItem(found));

test('invalid model providers fail closed without a fallback', () => {
  expect(() =>
    inference({ ...settings, protocol: 'unknown' }, offline)
  ).toThrow('protocol');
  expect(() =>
    inference({ ...settings, endpoint: undefined }, offline)
  ).toThrow('Missing');
  for (const target of [
    'http://example.test/chat',
    'https://user:secret@example.test/chat',
    'https://example.test/chat?key=secret',
  ])
    expect(() => inference({ ...settings, endpoint: target }, offline)).toThrow(
      'HTTPS'
    );
});

test('a model outage keeps the work queued, a refusal sends it to triage and a strange reply fails the run', async () => {
  const ask = (reply: () => Response) =>
    inference(settings, async () => reply())([]);
  for (const status of [408, 429, 500, 503])
    await expect(
      ask(() => new Response(null, { status }))
    ).rejects.toBeInstanceOf(Unavailable);
  for (const status of [400, 413])
    await expect(
      ask(() => new Response(null, { status }))
    ).rejects.toBeInstanceOf(InvalidProposal);
  for (const content of ['', null])
    expect(await ask(() => Response.json({ message: { content } }))).toBe('');
  for (const reply of [{}, { message: null }, { message: { content: 1 } }])
    await expect(ask(() => Response.json(reply))).rejects.toThrow('shape');
  await expect(ask(() => new Response(null, { status: 401 }))).rejects.toThrow(
    'HTTP 401'
  );
});

for (const protocol of ['chat-completions', 'ollama']) {
  test(`the ${protocol} protocol sends one bounded request`, async () => {
    const ask = inference({ ...settings, protocol }, async (url, request) => {
      expect(url.href).toBe(settings.endpoint);
      expect(request.redirect).toBe('error');
      expect(new Headers(request.headers).has('Authorization')).toBeFalse();
      const body = JSON.parse(String(request.body));
      expect(body.stream).toBeFalse();
      expect(
        protocol === 'ollama' ? body.options.num_predict : body.max_tokens
      ).toBe(8192);
      const message = { content: 'answer' };
      return Response.json(
        protocol === 'ollama' ? { message } : { choices: [{ message }] }
      );
    });
    expect(await ask([{ role: 'system', content: 'rules' }])).toBe('answer');
  });
}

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
  const listed = await tracker(api, 'owner/repo').queue.list();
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

test('work item ids that are not issue numbers never reach a GitHub path', async () => {
  const { api, calls } = fakeApi({});
  const github = tracker(api, 'owner/repo');
  for (const id of ['../../user', '0', '1/labels', 'ENG-12'])
    await expect(github.queue.done(id)).rejects.toThrow('not a GitHub issue');
  expect(calls).toEqual([]);
});

test('the pause cannot be ruled out from a strange answer', async () => {
  const strange = fakeApi({ pages: () => [{ unexpected: true }] });
  await expect(pause(strange.api, 'o/r').active()).rejects.toBeInstanceOf(
    Paused
  );
  const open = { number: 7, title: 'Paused', html_url: 'u' };
  const paused = fakeApi({
    pages: () => [open, { ...open, pull_request: {} }],
  });
  expect(await pause(paused.api, 'o/r').records()).toEqual([
    { id: '7', title: 'Paused', url: 'u' },
  ]);
  expect(await pause(fakeApi({}).api, 'o/r').active()).toBeFalse();
});

test('a saved branch is reused only when it holds exactly the factory commit', async () => {
  const job = jobFor(toItem(issue), 'a'.repeat(40));
  const branch = `factory/issue-12-${job.key}`;
  const commit = (change: object) => ({
    parents: [{ sha: job.base }],
    commit: { message: 'Factory change for #12' },
    files: [{ filename: 'docs/a.md', status: 'modified' }],
    ...change,
  });
  const store = (found: object) =>
    branches(
      fakeApi({
        pages: () => [{ ref: `refs/heads/${branch}`, object: { sha: 's' } }],
        rest: () => found,
      }).api,
      'owner/repo',
      allowed,
      async () => false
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
  const job = jobFor(toItem(issue), 'a'.repeat(40));
  const { api, calls } = fakeApi({
    rest: (_, path) =>
      path.includes('git/commits/') ? { tree: { sha: 't' } } : { sha: 's' },
  });
  const saved = await branches(
    api,
    'owner/repo',
    allowed,
    async () => true
  ).save(job, [{ path: 'docs/a.md', content: 'x' }]);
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
  const github = reviews(api, 'owner/repo');
  const job = jobFor({ ...toItem(issue), closes: false }, 'a'.repeat(40));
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
  const github = pipelines(api, 'owner/repo', '7');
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
    pipelines(api, 'owner/repo', undefined).current()
  ).rejects.toThrow('own run');
});
