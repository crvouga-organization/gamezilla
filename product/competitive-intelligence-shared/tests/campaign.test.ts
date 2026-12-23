import { expect, test } from 'bun:test';
import {
  type CampaignPorts,
  type Checkpoint,
  capturesOf,
  checkpointSchema,
  planUnits,
  runCampaign,
} from '../src/campaign';
import { manifest, staged } from './fixtures';

const MANIFESTS = [
  manifest('alpha', ['one', 'two']),
  manifest('beta', ['one']),
  manifest('gamma', ['one']),
];

function start(): Checkpoint {
  return {
    id: 'run',
    startedAt: '2026-01-01T00:00:00Z',
    scope: 'all',
    units: planUnits(MANIFESTS, {}),
  };
}

function ports(over: Partial<CampaignPorts>): CampaignPorts {
  return {
    explore: () => Promise.resolve({ status: 'done', captures: [staged()] }),
    checkpoint: () => undefined,
    report: () => undefined,
    concurrency: 2,
    attempts: 2,
    ...over,
  };
}

test('a scope selects only the journeys it names', () => {
  const ids = (scope: Parameters<typeof planUnits>[1]): string[] =>
    planUnits(MANIFESTS, scope).map((unit) => unit.id);
  expect(ids({ competitor: 'alpha' })).toEqual(['alpha.one', 'alpha.two']);
  expect(ids({ game: 'gomoku', journey: 'two' })).toEqual(['alpha.two']);
  expect(ids({ feature: 'unknown' })).toEqual([]);
  expect(
    planUnits(MANIFESTS, {}, (id) => id === 'beta.one.board')
  ).toHaveLength(1);
});

test('an interrupted run resumes from its checkpoint without repeating work', async () => {
  const saved: string[] = [];
  let explored = 0;
  const interrupted = runCampaign(
    start(),
    ports({
      concurrency: 1,
      explore: () => {
        explored += 1;
        return Promise.resolve({ status: 'done', captures: [staged()] });
      },
      checkpoint: (state) => {
        saved.push(JSON.stringify(state));
        if (saved.length === 2) throw new Error('the machine stopped');
      },
    })
  );
  await expect(interrupted).rejects.toThrow('the machine stopped');
  expect(explored).toBe(2);
  const checkpoint = checkpointSchema.parse(JSON.parse(saved.at(-1) ?? ''));
  const repeated: string[] = [];
  const finished = await runCampaign(
    checkpoint,
    ports({
      explore: (unit) => {
        repeated.push(unit.id);
        return Promise.resolve({ status: 'done', captures: [staged()] });
      },
    })
  );
  expect(repeated.sort()).toEqual(['beta.one', 'gamma.one']);
  expect(finished.units.every((unit) => unit.status === 'done')).toBe(true);
});

test('failures are retried a bounded number of times and stay isolated', async () => {
  const attempts: string[] = [];
  const finished = await runCampaign(
    start(),
    ports({
      explore: (unit) => {
        attempts.push(unit.id);
        return unit.id === 'alpha.one'
          ? Promise.reject(new Error('timed out'))
          : Promise.resolve({ status: 'done', captures: [staged()] });
      },
    })
  );
  expect(attempts.filter((id) => id === 'alpha.one')).toHaveLength(2);
  expect(finished.units.map((unit) => [unit.id, unit.status])).toEqual([
    ['alpha.one', 'failed'],
    ['alpha.two', 'done'],
    ['beta.one', 'done'],
    ['gamma.one', 'done'],
  ]);
  expect(finished.units[0]?.detail).toBe('timed out');
});

test('partial captures of a failed journey are never offered for acceptance', async () => {
  const finished = await runCampaign(
    start(),
    ports({
      explore: () =>
        Promise.resolve({
          status: 'failed',
          captures: [staged()],
          detail: 'the button moved',
        }),
    })
  );
  expect(capturesOf(finished, 'alpha')).toEqual([]);
});

test('a site that refuses automation is asked once and skipped', async () => {
  let asked = 0;
  const finished = await runCampaign(
    { ...start(), units: planUnits(MANIFESTS, { competitor: 'beta' }) },
    ports({
      explore: () => {
        asked += 1;
        return Promise.resolve({
          status: 'refused',
          captures: [],
          detail: 'robots.txt disallows /play',
        });
      },
    })
  );
  expect(asked).toBe(1);
  expect(finished.units[0]?.status).toBe('skipped');
});

test('rivals run side by side while one rival is visited one journey at a time', async () => {
  const active = new Map<string, number>();
  let together = 0;
  let sameRival = 0;
  await runCampaign(
    start(),
    ports({
      concurrency: 3,
      explore: async (unit) => {
        active.set(unit.competitor, (active.get(unit.competitor) ?? 0) + 1);
        together = Math.max(
          together,
          [...active.values()].reduce((sum, count) => sum + count, 0)
        );
        sameRival = Math.max(sameRival, active.get(unit.competitor) ?? 0);
        await Promise.resolve();
        active.set(unit.competitor, (active.get(unit.competitor) ?? 1) - 1);
        return { status: 'done', captures: [] };
      },
    })
  );
  expect(together).toBe(3);
  expect(sameRival).toBe(1);
});
