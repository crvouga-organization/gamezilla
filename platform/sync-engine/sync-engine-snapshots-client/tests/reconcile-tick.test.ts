import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createReconcileTick,
  FOREGROUND_RECONCILE_FRESH_MS,
  isForegroundSyncFresh,
  RECONCILE_MAX_TICKS_PUSHED,
  RECONCILE_MAX_TICKS_UNPUSHED,
} from '@platform/sync-engine-snapshots-client/reconcile-tick';

test('reconcile-tick caps pushed backoff at 120 ticks (60m), unpushed at 8 ticks (4m), and foreground freshness at 15m', () => {
  expect(RECONCILE_MAX_TICKS_PUSHED).toBe(120);
  expect(RECONCILE_MAX_TICKS_UNPUSHED).toBe(8);
  expect(FOREGROUND_RECONCILE_FRESH_MS).toBe(900_000);
});

test('push-covered quiet scopes back off to 120 ticks and unpushed scopes cap at 8 ticks', () => {
  const { clock, timers } = createHarnessClock();
  const pushedAsks: number[] = [];
  const unpushedAsks: number[] = [];
  let pushed = true;
  let currentTick = 0;

  const tick = createReconcileTick({
    timers,
    intervalMs: 30_000,
    canAsk: () => true,
    scopes: () => ['pushed', 'unpushed'],
    ask: (scopes) => {
      const list = scopes === 'all' ? ['pushed', 'unpushed'] : scopes;
      for (const scope of list) {
        if (scope === 'pushed') pushedAsks.push(currentTick);
        if (scope === 'unpushed') unpushedAsks.push(currentTick);
        tick.answered(scope, { status: 'not_modified' });
      }
    },
  });
  tick.setPushCovers((scope) => scope === 'pushed' && pushed);
  tick.start();

  for (let i = 1; i <= 370; i += 1) {
    currentTick = i;
    clock.advance(30_000);
  }
  expect(pushedAsks).toEqual([1, 3, 7, 15, 31, 63, 127, 247, 367]);
  expect(unpushedAsks.slice(0, 6)).toEqual([1, 3, 7, 15, 23, 31]);

  pushedAsks.length = 0;
  pushed = false;
  for (let i = 1; i <= 16; i += 1) {
    currentTick = i;
    clock.advance(30_000);
  }
  expect(pushedAsks).toEqual([1, 3, 7, 15]);
  tick.stop();
});

test('isForegroundSyncFresh honors 15-minute window only when push covers every active scope', () => {
  const nowMs = 1_000_000;
  const coverAll = () => true;
  expect(
    isForegroundSyncFresh({
      pushCovers: coverAll,
      lastSyncedAtMs: nowMs - (FOREGROUND_RECONCILE_FRESH_MS - 1),
      now: () => nowMs,
      activeScopes: ['a', 'b'],
    })
  ).toBe(true);
  expect(
    isForegroundSyncFresh({
      pushCovers: coverAll,
      lastSyncedAtMs: nowMs - FOREGROUND_RECONCILE_FRESH_MS,
      now: () => nowMs,
      activeScopes: ['a'],
    })
  ).toBe(false);
  expect(
    isForegroundSyncFresh({
      pushCovers: (scope) => scope === 'a',
      lastSyncedAtMs: nowMs - 1_000,
      now: () => nowMs,
      activeScopes: ['a', 'b'],
    })
  ).toBe(false);
  expect(
    isForegroundSyncFresh({
      pushCovers: coverAll,
      lastSyncedAtMs: nowMs + 1,
      now: () => nowMs,
      activeScopes: ['a'],
    })
  ).toBe(false);
  expect(
    isForegroundSyncFresh({
      pushCovers: coverAll,
      lastSyncedAtMs: nowMs - 1_000,
      now: () => nowMs,
      activeScopes: [],
    })
  ).toBe(true);
  expect(
    isForegroundSyncFresh({
      pushCovers: null,
      lastSyncedAtMs: nowMs - 1_000,
      now: () => nowMs,
      activeScopes: ['a'],
    })
  ).toBe(false);
});
