import { expect, test } from 'bun:test';
import {
  describeStatus,
  pauseFactory,
  readStatus,
  resumeFactory,
} from '@platform/factory-shared/control';
import type { PullRequests } from '@platform/factory-shared/operations-ports';
import {
  type PeriodicPipeline,
  type PipelineRun,
  periodicWake,
  shouldTick,
} from '@platform/factory-shared/schedule';
import { tick } from '@platform/factory-shared/scheduler';
import { Unavailable } from '@platform/factory-shared/unavailable';
import { emptyState, memoryProvider } from '../src/memory-provider';
import { request } from './merge-queue-fixture';

const NOW = Date.parse('2026-12-29T18:07:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const MONITORS: PeriodicPipeline = {
  pipeline: 'monitors',
  intervalMs: 15 * 60_000,
  recovery: {
    after: 'release',
    withinMs: 30 * 60_000,
    inputs: { recover_promotion: 'true' },
  },
};
const monitorWake = (
  monitors: readonly PipelineRun[],
  release: PipelineRun | undefined,
  now: number
) => periodicWake(MONITORS, monitors, release, now);

function run(id: number, change: Partial<PipelineRun> = {}): PipelineRun {
  return {
    id,
    attempt: 1,
    trigger: 'manual',
    title: 'Monitors · manual',
    recovery: false,
    phase: 'done',
    outcome: 'success',
    createdAt: ago(6),
    updatedAt: ago(5),
    url: '',
    ...change,
  };
}

function world(given: {
  readonly factoryRuns?: readonly PipelineRun[];
  readonly monitors?: readonly PipelineRun[];
  readonly releases?: readonly PipelineRun[];
  readonly paused?: boolean;
  readonly outages?: number;
}) {
  const state = emptyState();
  state.runs = {
    factory: [...(given.factoryRuns ?? [])],
    monitors: [...(given.monitors ?? [run(5)])],
    release: [...(given.releases ?? [])],
  };
  if (given.paused)
    state.pauses.push({ id: '1', title: 'Paused', url: 'u', reason: 'x' });
  const memory = memoryProvider(state);
  const pipelines = memory.pipelines();
  let outages = given.outages ?? 0;
  const flaky =
    <A extends readonly unknown[], T>(call: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      outages -= 1;
      if (outages >= 0) throw new Unavailable('HTTP 502');
      return call(...args);
    };
  const ports = {
    pause: memory.pause(),
    clock: { now: () => NOW, sleep: async () => undefined },
    schedule: { pipeline: 'factory', periodic: [MONITORS] },
    pipelines: {
      ...pipelines,
      current: flaky(async () =>
        run(10, { phase: 'running', outcome: 'none' })
      ),
      runs: flaky(pipelines.runs),
      start: flaky(pipelines.start),
    },
  };
  return { ports, started: state.started };
}

test('each run starts the next one and leaves monitors that are on time alone', async () => {
  const { ports, started } = world({ factoryRuns: [run(10), run(9)] });
  expect(await tick(ports)).toEqual([
    'Started the next run.',
    'monitors is on time.',
  ]);
  expect(started).toEqual([{ pipeline: 'factory', inputs: {} }]);
});

test('only the newest active run keeps the clock, so extra triggers never add a second chain', async () => {
  const waiting = world({
    factoryRuns: [run(11, { phase: 'waiting' }), run(10)],
  });
  expect(await tick(waiting.ports)).toEqual([
    'A newer run keeps the schedule.',
  ]);
  expect(waiting.started).toEqual([]);
  const finished = world({ factoryRuns: [run(11), run(10)] });
  await tick(finished.ports);
  expect(finished.started).toHaveLength(1);
});

test('a missing wait timer stops the chain instead of restarting runs without a pause', () => {
  expect(() => shouldTick(run(10, { createdAt: ago(1) }), [], NOW)).toThrow(
    'no wait timer'
  );
  expect(shouldTick(run(10, { createdAt: ago(5) }), [], NOW)).toBeTrue();
});

test('a new work item that starts no clock cannot take the clock from the running run', () => {
  const labeled = run(11, { trigger: 'item', phase: 'waiting' });
  expect(shouldTick(run(10), [labeled], NOW)).toBeTrue();
  expect(shouldTick(run(10), [run(12, { phase: 'waiting' })], NOW)).toBeFalse();
});

test('the clock survives a short outage and fails when it lasts', async () => {
  const short = world({ outages: 3 });
  await tick(short.ports);
  expect(short.started).toHaveLength(1);
  const long = world({ outages: 50 });
  await expect(tick(long.ports)).rejects.toThrow('HTTP 502');
});

test('overdue monitors start, and a pause stops them but not the clock', async () => {
  const monitors = [run(5, { createdAt: ago(31) })];
  const due = world({ monitors });
  await tick(due.ports);
  expect(due.started[1]).toEqual({ pipeline: 'monitors', inputs: {} });
  const paused = world({ monitors, paused: true });
  expect(await tick(paused.ports)).toContain('The factory is paused.');
  expect(paused.started).toHaveLength(1);
});

// regression: outside-probes-skip-every-other-slice
test('monitors run once in every quarter-hour slice the outside probes report on', () => {
  const at = (iso: string) => run(5, { createdAt: iso });
  const now = Date.parse('2026-12-29T12:16:00Z');
  expect(monitorWake([at('2026-12-29T12:14:00Z')], undefined, now)).toBe('due');
  expect(monitorWake([at('2026-12-29T12:15:30Z')], undefined, now)).toBeNull();
  expect(
    monitorWake(
      [at('2026-12-29T12:44:59Z')],
      undefined,
      Date.parse('2026-12-29T12:45:00Z')
    )
  ).toBe('due');
  expect(monitorWake([], undefined, now)).toBe('due');
});

test('a fresh failed release gets one promotion recovery', async () => {
  const release = run(7, {
    trigger: 'push',
    outcome: 'failure',
    createdAt: ago(12),
    updatedAt: ago(8),
  });
  const recovery = { recovery: true };
  expect(monitorWake([run(5)], release, NOW)).toBe('recover');
  expect(
    monitorWake([run(8, { ...recovery, createdAt: ago(7) })], release, NOW)
  ).toBeNull();
  expect(
    monitorWake([run(8, { ...recovery, createdAt: ago(9) })], release, NOW)
  ).toBe('recover');
  for (const change of [
    { attempt: 2 },
    { outcome: 'success' as const },
    { trigger: 'manual' as const },
    { createdAt: ago(31) },
  ])
    expect(
      monitorWake(
        [run(5, { createdAt: ago(0) })],
        { ...release, ...change },
        NOW
      )
    ).toBeNull();
  const failed = world({ releases: [release] });
  await tick(failed.ports);
  expect(failed.started[1]).toEqual({
    pipeline: 'monitors',
    inputs: { recover_promotion: 'true' },
  });
});

const OPTIONS = {
  reason: 'monorepo restructure',
  disableAutoMerge: true,
  except: [],
  at: '2026-12-24T00:00:00Z',
};

function control(autoMerge: readonly number[], failing?: string) {
  const state = emptyState();
  state.requests = [1, 2, 3].map((id) => ({
    ...request(id, { autoMerge: autoMerge.includes(id) }),
    item: String(id),
    reference: `ref-${id}`,
    createdAt: '',
    open: true,
    merged: false,
  }));
  const memory = memoryProvider(state);
  const host = memory.host();
  const requests: PullRequests = {
    ...host.requests,
    disableAutoMerge: async (id) => {
      if (id === failing) throw new Error('boom');
      await host.requests.disableAutoMerge(id);
    },
  };
  return { state, ports: { pause: memory.pause(), requests } };
}

test('pause opens before auto-merge is disabled, and is idempotent', async () => {
  const { state, ports } = control([1, 3]);
  const first = await pauseFactory(ports, OPTIONS);
  expect(first.alreadyPaused).toBeFalse();
  expect(first.disabled).toEqual(['1', '3']);
  expect(state.pauses[0]?.reason).toBe('monorepo restructure');
  expect(state.notes[0]?.text).toContain('Auto-merge disabled on #1, #3');
  await ports.requests.enableAutoMerge('2');
  const second = await pauseFactory(ports, OPTIONS);
  expect(second.alreadyPaused).toBeTrue();
  expect(second.pause.id).toBe(first.pause.id);
  expect(second.disabled).toEqual(['2']);
  expect(state.pauses).toHaveLength(1);
});

test('--except and --keep-auto-merge leave auto-merge alone', async () => {
  const excepted = control([1, 2]);
  const result = await pauseFactory(excepted.ports, {
    ...OPTIONS,
    except: ['2'],
  });
  expect(result.disabled).toEqual(['1']);
  const kept = control([1, 2]);
  const keep = await pauseFactory(kept.ports, {
    ...OPTIONS,
    disableAutoMerge: false,
  });
  expect(keep.disabled).toEqual([]);
  expect((await readStatus(kept.ports)).autoMerge.map(({ id }) => id)).toEqual([
    '1',
    '2',
  ]);
});

test('a request that cannot be disabled is reported, not hidden', async () => {
  const { ports } = control([1, 2], '1');
  const result = await pauseFactory(ports, OPTIONS);
  expect(result.disabled).toEqual(['2']);
  expect(result.failed).toEqual(['#1: boom']);
});

test('resume lifts every pause and is a no-op when running', async () => {
  const { state, ports } = control([]);
  state.pauses.push(
    { id: '7', title: 't', url: 'u', reason: 'a' },
    { id: '8', title: 't', url: 'u', reason: 'b' }
  );
  expect(await resumeFactory(ports, 'now')).toEqual({
    lifted: ['7', '8'],
    wasPaused: true,
  });
  expect(await resumeFactory(ports, 'now')).toEqual({
    lifted: [],
    wasPaused: false,
  });
});

test('status text warns when auto-merge stays enabled while paused', async () => {
  const { state, ports } = control([2]);
  state.pauses.push({ id: '7', title: 't', url: 'u', reason: 'a' });
  const text = describeStatus(await readStatus(ports));
  expect(text).toContain('PAUSED');
  expect(text).toContain('#2');
  expect(text).toContain('can still merge');
  const broken = {
    ...ports,
    pause: {
      ...ports.pause,
      records: () => Promise.reject(new Error('rate limited')),
    },
  };
  await expect(readStatus(broken)).rejects.toThrow('rate limited');
});
