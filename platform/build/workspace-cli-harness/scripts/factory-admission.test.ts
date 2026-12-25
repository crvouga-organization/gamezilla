// @io-wall-ok clock
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { reserve } from './factory-admission';

const pressure = { memory: 'none', io: 'none', cpu: 'none', disk: 'none' };
const machine = {
  memoryAvailableGb: 64,
  diskFreeGb: 100,
  cpuUsedPercent: 10,
  pressure,
};
const worker = { environmentId: 'a', maxBusy: 2, machine, threads: [] };
const other = { ...worker, environmentId: 'b' };
const sample = {
  complete: true,
  sampledAt: 0,
  items: [11],
  factoryBusy: 0,
  advice: 'uninstalled',
  workers: [worker],
};
function fixture(prefix: string) {
  const path = mkdtempSync(prefix);
  return {
    path,
    [Symbol.dispose]() {
      removeTree(path, { whenLocked: 'leave' });
    },
  };
}

test('free RAM never overrides stalls or unknown telemetry and recovery is paced', () => {
  using scratch = fixture(join(tmpdir(), 'admission-'));
  const dir = scratch.path;
  const db = join(dir, 'test');
  for (const issue of [
    { memory: 'severe' },
    { io: 'elevated' },
    { io: undefined },
    { memory: null },
  ]) {
    expect(
      reserve(
        db,
        {
          ...sample,
          workers: [
            {
              ...worker,
              machine: { ...machine, pressure: { ...pressure, ...issue } },
            },
          ],
        },
        0
      )
    ).toBeNull();
  }
  expect(reserve(db, { ...sample, sampledAt: 59000 }, 59000)).toBeNull();
  expect(reserve(db, { ...sample, sampledAt: 60000 }, 60000)).toBe('a');
  const next = { ...sample, sampledAt: 100000, workers: [worker, other] };
  expect(reserve(db, next, 100000)).toBeNull();
  expect(
    reserve(db, { ...next, items: [12], factoryBusy: 9 }, 100000)
  ).toBeNull();
  expect(reserve(db, { ...next, items: [12] }, 100000)).toBe('b');
  expect(reserve(db, { ...sample, sampledAt: 360000 }, 360000)).toBe('a');
});
test('all projects, pending starts, incomplete pages and placement vetoes', () => {
  const admit = (change: object) =>
    reserve(':memory:', { ...sample, ...change }, 0);
  const waiting = { status: 'waiting', pendingBackgroundTasks: [] };
  const parked = {
    ...waiting,
    pendingBackgroundTasks: [{ taskId: 'pull-request-watch:1' }],
  };
  for (const status of [
    'queued',
    'starting',
    'preparing',
    'running',
    'unknown',
  ]) {
    expect(
      admit({ workers: [{ ...worker, threads: [waiting, { status }] }, other] })
    ).toBe('b');
  }
  expect(admit({ workers: [{ ...worker, threads: [parked, waiting] }] })).toBe(
    'a'
  );
  expect(admit({ complete: false })).toBeNull();
  expect(reserve(':memory:', sample, 31000)).toBeNull();
  const advice = {
    version: 1,
    decision: 'prefer',
    environmentId: 'b',
    candidates: [
      { environmentId: 'a', slots: 2 },
      { environmentId: 'b', slots: 1 },
    ],
  };
  expect(admit({ workers: [worker, other], advice })).toBe('b');
  expect(
    admit({ workers: [worker, { ...other, machine: null }], advice })
  ).toBe('a');
  expect(admit({ advice: { ...advice, decision: 'queue' } })).toBeNull();
  expect(admit({ advice: null })).toBeNull();
});
test('overlapping manager processes get a single launch', async () => {
  using scratch = fixture(join(tmpdir(), 'admission-'));
  const dir = scratch.path;
  const results = await Promise.all(
    [1, 2].map(async (item) => {
      const input = JSON.stringify({
        ...sample,
        sampledAt: Date.now(),
        items: [item],
        workers: [worker, other],
      });
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dirname, 'factory-admission.ts'),
          '--stdin',
        ],
        {
          env: { ...process.env, HOME: dir, USERPROFILE: dir },
          stdin: new Blob([input]),
          stdout: 'pipe',
        }
      );
      const result = await new Response(child.stdout).text();
      expect(await child.exited).toBe(0);
      return result.includes('"launch"');
    })
  );
  expect(results.filter(Boolean)).toHaveLength(1);
});
