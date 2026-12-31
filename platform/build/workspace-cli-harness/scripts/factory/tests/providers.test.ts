import { expect, test } from 'bun:test';
import type { MemoryState } from '../adapters/memory/provider';
import { runMergeQueue } from '../app/merge-queue';
import { runOnce } from '../app/work';
import { parseSelection } from '../composition/selection';
import { type HostCapabilities, wire, workPorts } from '../composition/wiring';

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
  const saved = (): MemoryState => JSON.parse(files.get('state.json') ?? '{}');
  return { capabilities, calls, saved };
}
const work = (capabilities: HostCapabilities) =>
  runOnce(
    workPorts(
      wire(capabilities),
      { revision: async () => base },
      async () => [change],
      () => undefined
    )
  );

test('provider selection defaults to GitHub and rejects anything it does not know', () => {
  expect(parseSelection(undefined)).toEqual({
    tracker: 'github',
    pause: 'github',
    host: 'github',
    pipelines: 'github',
    settings: 'github',
  });
  expect(parseSelection('tracker=local, pause=local')).toMatchObject({
    tracker: 'local',
    pause: 'local',
    host: 'github',
  });
  expect(new Set(Object.values(parseSelection('all=local')))).toEqual(
    new Set(['local'])
  );
  for (const bad of ['tracker=jira', 'queue=local', 'tracker'])
    expect(() => parseSelection(bad)).toThrow('FACTORY_PROVIDERS');
});

test('the whole factory runs without GitHub: work, review, auto-merge and merge on the local provider', async () => {
  const { capabilities, calls, saved } = host('all=local', { items: [item] });
  await work(capabilities);
  const opened = saved();
  expect(opened.items[0]?.ready).toBeFalse();
  expect(opened.requests).toMatchObject([
    { item: '12', author: 'factory', autoMerge: false, open: true },
  ]);
  expect(Object.values(opened.saved)).toEqual([[change]]);
  const wiring = wire(capabilities);
  expect((await runMergeQueue(wiring)).needsAttention).toMatchObject([
    { state: 'auto-merge-off' },
  ]);
  await wiring.requests.enableAutoMerge(opened.requests[0]?.id ?? '');
  expect((await runMergeQueue(wire(capabilities))).merged).toBe('1');
  expect(saved().requests[0]).toMatchObject({ open: false, merged: true });
  expect(calls).toEqual([]);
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
