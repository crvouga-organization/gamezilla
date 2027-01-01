import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createReconcileTick,
  FOREGROUND_RECONCILE_FRESH_MS,
  isForegroundSyncFresh,
  RECONCILE_FIRST_TICKS_PUSHED,
  RECONCILE_MAX_TICKS_PUSHED,
  RECONCILE_MAX_TICKS_UNPUSHED,
} from '@platform/sync-engine-snapshots-client/reconcile-tick';

const TICK_MS = 30_000;

type Ask = readonly [scope: string, tick: number];

function openTicks(options: {
  readonly scopes: readonly string[];
  readonly covers?: (scope: string) => boolean;
  readonly keepsCurrent?: (scope: string) => boolean;
  readonly expectsLink?: () => boolean;
  readonly late?: () => readonly string[];
  readonly hashOf?: (scope: string) => string;
}) {
  const { scopes } = options;
  const { clock, timers } = createHarnessClock();
  const asks: Ask[] = [];
  let ticks = 0;
  const answer = (scope: string): void => {
    const hash = options.hashOf?.(scope);
    reconcile.answered(
      scope,
      hash === undefined ? { status: 'not_modified' } : { status: 'ok', hash }
    );
  };
  const reconcile = createReconcileTick({
    timers,
    intervalMs: TICK_MS,
    canAsk: () => true,
    lists: () => scopes.map((scope) => ({ scope, name: scope })),
    checks: {
      covers: options.covers ?? (() => false),
      keepsCurrent: ({ scope }) => options.keepsCurrent?.(scope) ?? false,
      dueAtTick: options.late ?? (() => []),
      ...(options.expectsLink === undefined
        ? {}
        : { expectsLink: options.expectsLink }),
    },
    ask: (asked) => {
      for (const scope of asked === 'all' ? scopes : asked) {
        asks.push([scope, ticks]);
        answer(scope);
      }
    },
  });
  reconcile.start();
  return {
    reconcile,
    answer,
    ticksPassed: () => ticks,
    asksOf: (scope: string) =>
      asks.flatMap(([asked, tick]) => (asked === scope ? [tick] : [])),
    forgetAsks: () => {
      asks.length = 0;
    },
    pass: (count: number) => {
      for (let i = 1; i <= count; i += 1) {
        ticks += 1;
        clock.advance(TICK_MS);
      }
    },
  };
}

test('a pushed scope is checked after 20 ticks (10m) and at least every 120 ticks (60m), an unpushed one at least every 8 ticks (4m), and foreground freshness lasts 15m', () => {
  expect(RECONCILE_FIRST_TICKS_PUSHED).toBe(20);
  expect(RECONCILE_MAX_TICKS_PUSHED).toBe(120);
  expect(RECONCILE_MAX_TICKS_UNPUSHED).toBe(8);
  expect(FOREGROUND_RECONCILE_FRESH_MS).toBe(900_000);
});

test('push-covered quiet scopes wait 20 ticks and back off to 120 while unpushed scopes start at once and cap at 8 ticks', () => {
  let isPushed = true;
  const world = openTicks({
    scopes: ['pushed', 'unpushed'],
    covers: (scope) => scope === 'pushed' && isPushed,
  });
  world.pass(390);
  expect(world.asksOf('pushed')).toEqual([20, 60, 140, 260, 380]);
  expect(world.asksOf('unpushed').slice(0, 6)).toEqual([1, 3, 7, 15, 23, 31]);

  world.forgetAsks();
  isPushed = false;
  world.pass(16);
  expect(world.asksOf('pushed')).toEqual([391, 393, 397, 405]);
  world.reconcile.stop();
});

// regression: every-save-speeds-up-every-check
test('a save brings back only the scopes that no live update covers', () => {
  const world = openTicks({
    scopes: ['pushed', 'unpushed'],
    covers: (scope) => scope === 'pushed',
  });
  world.pass(16);
  world.forgetAsks();
  world.reconcile.saved();
  world.pass(4);
  expect(world.asksOf('unpushed')).toEqual([17, 19]);
  expect(world.asksOf('pushed')).toEqual([20]);
  world.reconcile.stop();
});

test('a change that live updates did not bring returns a covered scope to its first wait', () => {
  const world = openTicks({
    scopes: ['pushed'],
    covers: () => true,
    hashOf: () => (world.ticksPassed() < 40 ? 'one' : 'two'),
  });
  world.answer('pushed');
  world.pass(100);
  expect(world.asksOf('pushed')).toEqual([20, 60, 80]);
  world.reconcile.stop();
});

test('a scope whose every change is announced is never asked for the sake of time, only when it is late', () => {
  let late: readonly string[] = [];
  const world = openTicks({
    scopes: ['announced', 'pushed'],
    covers: () => true,
    keepsCurrent: (scope) => scope === 'announced',
    late: () => late,
  });
  world.pass(400);
  expect(world.asksOf('announced')).toEqual([]);
  expect(world.asksOf('pushed')).toEqual([20, 60, 140, 260, 380]);
  late = ['announced'];
  world.pass(1);
  expect(world.asksOf('announced')).toEqual([401]);
  world.reconcile.stop();
});

test('a late scope is asked at once even when its next check is far away', () => {
  let late: readonly string[] = [];
  const world = openTicks({
    scopes: ['late', 'other'],
    covers: () => true,
    late: () => late,
  });
  world.pass(4);
  late = ['late'];
  world.pass(1);
  late = [];
  world.pass(4);
  expect(world.asksOf('late')).toEqual([5]);
  expect(world.asksOf('other')).toEqual([]);
  world.reconcile.stop();
});

test('isForegroundSyncFresh honors 15-minute window only when push covers every active scope', () => {
  const nowMs = 1_000_000;
  const coverAll = () => true;
  const fresh = (
    lastSyncedAtMs: number | null,
    pushCovers: (scope: string) => boolean = coverAll,
    activeScopes: readonly string[] = ['a', 'b']
  ) =>
    isForegroundSyncFresh({
      pushCovers,
      lastSyncedAtMs,
      now: () => nowMs,
      activeScopes,
    });
  expect(fresh(nowMs - (FOREGROUND_RECONCILE_FRESH_MS - 1))).toBe(true);
  expect(fresh(nowMs - FOREGROUND_RECONCILE_FRESH_MS)).toBe(false);
  expect(fresh(nowMs - 1_000, (scope) => scope === 'a')).toBe(false);
  expect(fresh(nowMs + 1)).toBe(false);
  expect(fresh(null)).toBe(false);
  expect(fresh(nowMs - 1_000, () => false, [])).toBe(true);
  expect(fresh(nowMs - 1_000, () => false, ['a'])).toBe(false);
});

test('when a live socket is intentionally closed, fallback checks coalesce and back off from 15m to 60m', () => {
  const world = openTicks({
    scopes: ['a', 'b'],
    covers: () => false,
    expectsLink: () => false,
  });
  world.pass(29);
  expect(world.asksOf('a')).toEqual([]);
  expect(world.asksOf('b')).toEqual([]);

  world.pass(1 + 60 + 120 + 120);
  expect(world.asksOf('a')).toEqual([30, 90, 210, 330]);
  expect(world.asksOf('b')).toEqual([30, 90, 210, 330]);

  world.forgetAsks();
  world.reconcile.saved();
  world.pass(30);
  expect(world.asksOf('a')).toEqual([360]);
  world.reconcile.stop();
});

test('when a live socket is intentionally closed, unpaid self-echo debts do not trigger extra HTTP queries', () => {
  const world = openTicks({
    scopes: ['a'],
    covers: () => false,
    expectsLink: () => false,
    late: () => ['a'],
  });
  world.pass(29);
  expect(world.asksOf('a')).toEqual([]);
  world.pass(1);
  expect(world.asksOf('a')).toEqual([30]);
  world.reconcile.stop();
});
