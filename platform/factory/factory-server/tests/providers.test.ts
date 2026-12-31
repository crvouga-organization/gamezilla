import { expect, test } from 'bun:test';
import {
  emptyState,
  type MemoryState,
} from '@platform/factory-adapter-memory-shared/memory-provider';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import { runMergeQueue } from '@platform/factory-shared/merge-queue-run';
import type { QueueWorker } from '@platform/factory-shared/work-ports';
import { runOnce } from '@platform/factory-shared/work-run';
import { assemble, type HostCapabilities } from '../src/assembly';
import { parseSelection } from '../src/provider-selection';
import { workPorts } from '../src/wiring';
import { config } from './config-fixture';

const base = 'a'.repeat(40);
const item = {
  id: '12',
  title: 'Fix',
  body: 'Example',
  ready: true,
  closes: true,
};
const change = { path: 'docs/example.md', content: 'fixed' };

function host(
  providers: string,
  state: Partial<MemoryState>,
  gh: (args: readonly string[], input?: string) => unknown = () => {
    throw new Error('unexpected GitHub call');
  }
) {
  const files = new Map([['state.json', JSON.stringify(state)]]);
  const calls: string[] = [];
  const capabilities: HostCapabilities = {
    env: {
      FACTORY_PROVIDERS: providers,
      FACTORY_STATE: 'state.json',
      GITHUB_REPOSITORY: 'owner/repo',
    },
    spawn: (_, args, input) => {
      calls.push(args.slice(1).join(' '));
      return { status: 0, stdout: JSON.stringify(gh(args, input)), stderr: '' };
    },
    send: () => Promise.reject(new Error('unexpected request')),
    clock: { now: () => 0, sleep: async () => undefined },
    state: (path) => ({
      read: () => files.get(path),
      write: (text) => files.set(path, text),
    }),
  };
  const saved = (): MemoryState => {
    const parsed: unknown = JSON.parse(files.get('state.json') ?? '{}');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('Expected saved factory state object');
    return Object.assign(emptyState(), parsed);
  };
  return { capabilities, calls, saved };
}
const wire = (capabilities: HostCapabilities) => assemble(capabilities, config);
const select = (text: string | undefined) =>
  parseSelection(text, ['github', 'local'], 'github');
const work = (
  capabilities: HostCapabilities,
  worker: QueueWorker = async () => [change]
) =>
  runOnce(
    workPorts(wire(capabilities), {
      source: { revision: async () => base },
      worker,
      started: () => undefined,
      report: () => undefined,
      allow: config.allow,
    })
  );

test('provider selection defaults to GitHub and rejects anything it does not know', () => {
  expect(select(undefined)).toEqual({
    tracker: 'github',
    pause: 'github',
    host: 'github',
    pipelines: 'github',
    settings: 'github',
  });
  expect(select('tracker=local, pause=local')).toMatchObject({
    tracker: 'local',
    pause: 'local',
    host: 'github',
  });
  expect(new Set(Object.values(select('all=local')))).toEqual(
    new Set(['local'])
  );
  for (const bad of ['tracker=jira', 'queue=local', 'tracker'])
    expect(() => select(bad)).toThrow(
      `FACTORY_PROVIDERS takes tracker|pause|host|pipelines|settings|all=github|local, not "${bad}"`
    );
});

test('the whole factory runs without GitHub and without a person: work, pull request and merge on the local provider', async () => {
  const { capabilities, calls, saved } = host('all=local', { items: [item] });
  await work(capabilities);
  const opened = saved();
  expect(opened.items[0]?.ready).toBeFalse();
  expect(opened.requests).toMatchObject([
    { item: '12', author: 'factory', autoMerge: false, open: true },
  ]);
  expect(Object.values(opened.saved)).toEqual([[change]]);
  expect((await runMergeQueue(wire(capabilities))).merged).toBe('1');
  expect(saved().requests[0]).toMatchObject({ open: false, merged: true });
  expect(calls).toEqual([]);
});

test('a factory pull request that fails is closed and tried again, and the third failure goes to triage (regression: factory-failed-pr-waits-forever)', async () => {
  const { capabilities, saved } = host('all=local', { items: [item] });
  const fail = () => {
    const state = saved();
    const requests = state.requests.map((request) =>
      request.open
        ? {
            ...request,
            checks: [{ name: 'local', state: 'failed', startedAt: '' }],
          }
        : request
    );
    capabilities
      .state('state.json')
      .write(JSON.stringify({ ...state, requests }));
  };
  for (const attempt of [1, 2]) {
    await work(capabilities);
    fail();
    const report = await runMergeQueue(wire(capabilities));
    expect(report.retried).toEqual([String(attempt)]);
    expect(saved().items[0]).toMatchObject({ ready: true, attempt });
  }
  expect(new Set(saved().requests.map(({ branch }) => branch)).size).toBe(2);
  await work(capabilities);
  fail();
  await runMergeQueue(wire(capabilities));
  expect(saved().items[0]).toMatchObject({ ready: false, attempt: 3 });
  expect(saved().triaged).toEqual([
    { id: '12', reason: '3 pull requests failed' },
  ]);
  expect(saved().requests.filter((request) => request.open)).toEqual([]);
});

test('work that fails before a pull request is tried again with the reason, and succeeds without a person (regression: factory-one-failure-needs-a-person)', async () => {
  const { capabilities, saved } = host('all=local', { items: [item] });
  const told: (readonly string[])[] = [];
  const learning: QueueWorker = async (_, notes) => {
    told.push(notes);
    if (!notes.length) throw new InvalidProposal('Checks failed 4 times');
    return [change];
  };
  await work(capabilities, learning);
  expect(saved().items[0]).toMatchObject({ ready: true, attempt: 1 });
  expect(saved().triaged).toEqual([]);
  expect(saved().requests).toEqual([]);
  await work(capabilities, learning);
  expect(told).toEqual([[], ['Checks failed 4 times']]);
  expect(saved().items[0]?.ready).toBeFalse();
  expect(saved().requests).toMatchObject([{ item: '12', open: true }]);
});

test('ports mix: GitHub issues feed a local code host, and the local pause stops both', async () => {
  const issue = {
    number: 12,
    title: 'Fix',
    body: 'Example',
    state: 'open',
    labels: [{ name: 'agent-ready' }],
  };
  const github = (args: readonly string[]) =>
    args.includes('--paginate') ? [[issue]] : issue;
  const mixed = host('host=local,pause=local,pipelines=local', {}, github);
  await work(mixed.capabilities);
  expect(mixed.saved().requests).toMatchObject([{ item: '12', open: true }]);
  expect(mixed.calls.at(-1)).toBe(
    'repos/owner/repo/issues/12/labels/agent-ready --method DELETE'
  );
  expect(mixed.calls.some((call) => call.includes('pulls'))).toBeFalse();
  const held = host(
    'host=local,pause=local',
    { pauses: [{ id: '1', title: 't', url: 'u', reason: 'stop' }] },
    github
  );
  await work(held.capabilities);
  expect(held.calls.some((call) => call.includes('--method'))).toBeFalse();
  expect(held.saved().requests ?? []).toEqual([]);
});
