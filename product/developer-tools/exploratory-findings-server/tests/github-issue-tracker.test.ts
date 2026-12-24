import { describe, expect, test } from 'bun:test';
import { EXPLORATORY_LABELS, LABELS } from '../src/finding-labels';
import type { GhResult } from '../src/gh-command';
import { GitHubRateLimited } from '../src/gh-command';
import { ensureLabels, githubIssueTracker } from '../src/github-issue-tracker';
import { readTrackedFile, trackedFile } from '../src/issue-tracker';

const NOW = '2026-12-01T10:00:00Z';

type Call = { readonly args: readonly string[]; readonly body: unknown };

function issueJson(change: Readonly<Record<string, unknown>> = {}) {
  return {
    number: 4,
    title: 'a finding',
    body: 'text',
    state: 'open',
    labels: [{ name: LABELS.source }, { name: 'finding:unconfirmed' }],
    created_at: NOW,
    updated_at: NOW,
    closed_at: null,
    ...change,
  };
}

const ok = (value: unknown): GhResult => ({
  ok: true,
  stdout: JSON.stringify(value),
  stderr: '',
});
const failed = (stderr: string): GhResult => ({
  ok: false,
  stdout: '',
  stderr,
});

function github(answers: readonly GhResult[]) {
  const calls: Call[] = [];
  const pauses: number[] = [];
  const queue = [...answers];
  const access = {
    repository: 'example/repo',
    gh: async (args: readonly string[], input?: string) => {
      calls.push({
        args,
        body: input === undefined ? null : JSON.parse(input),
      });
      return queue.shift() ?? failed('no answer was prepared');
    },
    pause: async (ms: number) => {
      pauses.push(ms);
    },
  };
  return { access, calls, pauses, tracker: githubIssueTracker(access) };
}

test('listing reads every page of open and closed findings and skips pull requests', async () => {
  const { tracker, calls } = github([
    ok([[issueJson()], [issueJson({ number: 5, pull_request: {} })]]),
  ]);
  const issues = await tracker.list();
  expect(issues.map(({ number }) => number)).toEqual([4]);
  expect(calls[0]?.args.join(' ')).toContain('state=all');
  expect(calls[0]?.args).toContain('--paginate');
});

test('a new issue counts as filed when the list shows it, after a bounded wait', async () => {
  const before = ok([[issueJson()]]);
  const after = ok([[issueJson(), issueJson({ number: 5 })]]);
  const late = github([before, before, after]);
  expect(await late.tracker.untilListed([4, 5])).toBe(true);
  expect(late.pauses).toHaveLength(2);
  const never = github(Array.from({ length: 9 }, () => before));
  expect(await never.tracker.untilListed([5])).toBe(false);
  expect(never.calls.length).toBeLessThan(9);
});

test('what was read from GitHub is handed on in a file without a loss', async () => {
  const { tracker } = github([ok([[issueJson()]])]);
  const file = trackedFile(await tracker.list());
  const received: unknown = JSON.parse(JSON.stringify(file));
  expect(readTrackedFile(received)).toEqual(file.issues);
  expect(readTrackedFile(received)).toHaveLength(1);
  expect(() => readTrackedFile({ ...file, version: 2 })).toThrow();
});

test('a change is one request that keeps labels it does not own', async () => {
  const claimed = [
    { name: LABELS.source },
    { name: 'claimed' },
    { name: 'bug' },
  ];
  const { tracker, calls } = github([
    ok(issueJson({ labels: claimed })),
    ok(issueJson({ state: 'closed' })),
  ]);
  const [issue] = [
    {
      number: 4,
      title: 'a finding',
      body: 'text',
      labels: [],
      state: 'open',
      createdAt: NOW,
      updatedAt: NOW,
      closedAt: null,
    } as const,
  ];
  await tracker.change(issue, {
    number: 4,
    why: 'test',
    state: 'closed',
    addLabels: ['resolution:duplicate'],
    removeLabels: ['bug'],
  });
  expect(calls).toHaveLength(2);
  expect(calls[1]?.body).toEqual({
    labels: [LABELS.source, 'claimed', 'resolution:duplicate'],
    state: 'closed',
    state_reason: 'not_planned',
  });
});

test('an issue that changed since it was listed is not touched', async () => {
  const { tracker, calls } = github([
    ok([[issueJson()]]),
    ok(issueJson({ updated_at: '2026-12-01T10:05:00Z' })),
  ]);
  const [issue] = await tracker.list();
  if (issue === undefined) throw new Error('nothing listed');
  expect(await tracker.change(issue, { number: 4, why: 'x', body: 'y' })).toBe(
    null
  );
  expect(calls).toHaveLength(2);
});

describe('GitHub failures', () => {
  test('a read is tried again a bounded number of times', async () => {
    const { tracker, pauses } = github([
      failed('HTTP 502'),
      failed('HTTP 502'),
      ok([[issueJson()]]),
    ]);
    expect(await tracker.list()).toHaveLength(1);
    expect(pauses).toHaveLength(2);
    expect(github([]).tracker.list()).rejects.toThrow('request failed');
  });

  test('a rate limit stops at once', async () => {
    const { tracker, calls, pauses } = github([
      failed('HTTP 403: You have exceeded a secondary rate limit'),
    ]);
    expect(tracker.list()).rejects.toThrow(GitHubRateLimited);
    expect(calls).toHaveLength(1);
    expect(pauses).toHaveLength(0);
  });

  test('a write is never repeated blindly', async () => {
    const { tracker, calls } = github([failed('HTTP 502')]);
    const issue = { title: 't', body: 'b', labels: [] };
    expect(tracker.create(issue)).rejects.toThrow('HTTP 502');
    expect(calls).toHaveLength(1);
  });
});

test('only labels GitHub does not have are created', async () => {
  const [first, ...rest] = EXPLORATORY_LABELS;
  if (first === undefined) throw new Error('the taxonomy is empty');
  const existing = ['area:room', ...rest.map(({ name }) => name)];
  const { access, calls } = github([
    ok([existing.map((name) => ({ name }))]),
    ok({}),
  ]);
  expect(await ensureLabels(access, EXPLORATORY_LABELS)).toEqual([
    ...existing,
    first.name,
  ]);
  expect(calls).toHaveLength(2);
  expect(calls[1]?.body).toEqual(first);
});
