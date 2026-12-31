import { expect, test } from 'bun:test';
import {
  type ClockIo,
  type FactoryRun,
  monitorWake,
  shouldTick,
  tick,
} from './factory-clock';

const NOW = Date.parse('2026-12-29T18:07:00Z');
const REPO = 'owner/repo';
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function run(id: number, change: Partial<FactoryRun> = {}): FactoryRun {
  return {
    id,
    attempt: 1,
    event: 'workflow_dispatch',
    title: 'Monitors · manual',
    status: 'completed',
    conclusion: 'success',
    createdAt: ago(6),
    updatedAt: ago(5),
    ...change,
  };
}

function world(replies: {
  readonly sweeps?: readonly FactoryRun[];
  readonly monitors?: readonly FactoryRun[];
  readonly releases?: readonly FactoryRun[];
  readonly paused?: number;
  readonly outages?: number;
}) {
  const started: string[] = [];
  let outages = replies.outages ?? 0;
  const answers: readonly (readonly [string, unknown])[] = [
    ['actions/runs/', run(10, { status: 'in_progress', conclusion: '' })],
    ['factory.yml', replies.sweeps ?? []],
    ['monitors.yml', replies.monitors ?? [run(5)]],
    ['deploy.yml', replies.releases ?? []],
    ['factory-paused', replies.paused ?? 0],
  ];
  const io: ClockIo = {
    now: () => NOW,
    sleep: async () => {},
    gh: (args) => {
      if (outages-- > 0) return { ok: false, text: 'HTTP 502' };
      if (args[0] === 'workflow') started.push(args.slice(2).join(' '));
      const answer = answers.find(([path]) => args[1]?.includes(path));
      return { ok: true, text: JSON.stringify(answer?.[1] ?? null) };
    },
  };
  return { io, started };
}

test('each sweep starts the next one and leaves monitors that are on time alone', async () => {
  const { io, started } = world({ sweeps: [run(10), run(9)] });
  expect(await tick(io, REPO, 10)).toEqual([
    'Started the next sweep.',
    'Monitors are on time.',
  ]);
  expect(started).toEqual(['factory.yml --repo owner/repo --ref main']);
});

test('only the newest active sweep keeps the clock, so extra triggers never add a second chain', async () => {
  const waiting = world({ sweeps: [run(11, { status: 'waiting' }), run(10)] });
  expect(await tick(waiting.io, REPO, 10)).toEqual([
    'A newer sweep keeps the clock.',
  ]);
  expect(waiting.started).toEqual([]);
  const finished = world({ sweeps: [run(11), run(10)] });
  await tick(finished.io, REPO, 10);
  expect(finished.started).toHaveLength(1);
});

test('a missing wait timer stops the chain instead of restarting sweeps without a pause', () => {
  expect(() => shouldTick(run(10, { createdAt: ago(1) }), [], NOW)).toThrow(
    'no wait timer'
  );
  expect(shouldTick(run(10, { createdAt: ago(5) }), [], NOW)).toBeTrue();
});

test('a label that starts no clock cannot take the clock from the running sweep', () => {
  const labeled = run(11, { event: 'issues', status: 'queued' });
  expect(shouldTick(run(10), [labeled], NOW)).toBeTrue();
  expect(shouldTick(run(10), [run(12, { status: 'queued' })], NOW)).toBeFalse();
});

test('the clock survives a short GitHub outage and fails when it lasts', async () => {
  const short = world({ outages: 3 });
  await tick(short.io, REPO, 10);
  expect(short.started).toHaveLength(1);
  const long = world({ outages: 50 });
  await expect(tick(long.io, REPO, 10)).rejects.toThrow('HTTP 502');
});

test('overdue monitors start, and a pause stops them but not the clock', async () => {
  const monitors = [run(5, { createdAt: ago(31) })];
  const due = world({ monitors });
  await tick(due.io, REPO, 10);
  expect(due.started[1]).toBe('monitors.yml --repo owner/repo --ref main');
  const paused = world({ monitors, paused: 1 });
  expect(await tick(paused.io, REPO, 10)).toContain('The factory is paused.');
  expect(paused.started).toHaveLength(1);
});

test('a fresh failed release gets one promotion recovery', () => {
  const release = run(7, {
    event: 'push',
    conclusion: 'failure',
    createdAt: ago(12),
    updatedAt: ago(8),
  });
  const recovery = { title: 'Monitors · promotion recovery' };
  expect(monitorWake([run(5)], release, NOW)).toBe('recover');
  expect(
    monitorWake([run(8, { ...recovery, createdAt: ago(7) })], release, NOW)
  ).toBeNull();
  expect(
    monitorWake([run(8, { ...recovery, createdAt: ago(9) })], release, NOW)
  ).toBe('recover');
  for (const change of [
    { attempt: 2 },
    { conclusion: 'success' },
    { event: 'workflow_dispatch' },
    { createdAt: ago(31) },
  ])
    expect(
      monitorWake(
        [run(5, { createdAt: ago(0) })],
        { ...release, ...change },
        NOW
      )
    ).toBeNull();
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
