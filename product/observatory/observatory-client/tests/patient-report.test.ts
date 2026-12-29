import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { createPatientReport } from '@product/observatory-client/live-report-client';
import {
  LIVE_FULL_RETRY_MS,
  LIVE_LONGEST_RETRY_MS,
  type LiveHeartbeat,
} from '@product/observatory-shared/live-session';

const BROWSING: LiveHeartbeat = {
  place: 'spaces',
  activity: 'browsing',
  game: null,
};

function device() {
  const kv = new KvImplInMemory();
  let nowMs = 1_000_000;
  let full = true;
  let asked = 0;
  const open = () =>
    createPatientReport({
      report: {
        heartbeat: async (_value: LiveHeartbeat) => {
          asked += 1;
          return full
            ? { watched: false as const, full: true as const }
            : { watched: false as const };
        },
      },
      kv,
      now: () => nowMs,
    });
  return {
    open,
    pass: (ms: number): void => {
      nowMs += ms;
    },
    makeRoom: (): void => {
      full = false;
    },
    asked: () => asked,
  };
}

async function waitsBeforeAsking(
  app: ReturnType<typeof device>
): Promise<number> {
  const before = app.asked();
  for (let waits = 0; waits < 1_000; waits += 1) {
    expect(await app.open().heartbeat(BROWSING)).toEqual({
      watched: false,
      full: true,
    });
    if (app.asked() > before) return waits;
    app.pass(LIVE_FULL_RETRY_MS);
  }
  throw new Error('this device never asks again');
}

test('a device turned away by a full list waits longer each time, also after reopening the app', async () => {
  const app = device();
  const waits: number[] = [];
  for (let turn = 0; turn < 12; turn += 1)
    waits.push(await waitsBeforeAsking(app));
  expect(waits).toEqual([0, 1, 2, 4, 8, 16, 32, 64, 128, 256, 384, 384]);
  expect(LIVE_LONGEST_RETRY_MS / LIVE_FULL_RETRY_MS).toBe(384);
});

test('a device that finds room starts with short waits again', async () => {
  const app = device();
  await app.open().heartbeat(BROWSING);
  app.pass(LIVE_FULL_RETRY_MS);
  app.makeRoom();
  expect(await app.open().heartbeat(BROWSING)).toEqual({ watched: false });
  expect(await app.open().heartbeat(BROWSING)).toEqual({ watched: false });
  expect(app.asked()).toBe(3);
});

test('a clock that was turned back does not silence a device', async () => {
  const app = device();
  await app.open().heartbeat(BROWSING);
  app.pass(-LIVE_LONGEST_RETRY_MS);
  await app.open().heartbeat(BROWSING);
  expect(app.asked()).toBe(2);
});
