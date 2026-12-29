import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  FOREGROUND_RECONCILE_FRESH_MS,
  SubscriptionRuntime,
} from '@platform/sync-engine-client/subscription-runtime';
import type {
  AppLifecycle,
  AppLifecycleEvent,
} from '@platform/sync-engine-shared/app-lifecycle';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { emptySql, mergeDepsDouble, openLink } from './engine-doubles';

const emptyDb = emptySql();

const mergeDeps = mergeDepsDouble(emptyDb);

// regression: subscription-reset-loses-first-sync-waiter
test('reset preserves a pending first-sync waiter', async () => {
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) =>
      batch.map(() => ({ status: 'not_modified' as const })),
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const subscription = runtime.subscribe({ name: 'rows', params: {} });
  let ready = false;
  void subscription.waitForFirstSync().then(() => {
    ready = true;
  });
  runtime.reset();
  expect(ready).toBe(false);
  runtime.start();
  try {
    await subscription.waitForFirstSync();
    await Promise.resolve();
    expect(ready).toBe(true);
  } finally {
    await runtime.stopAndDrain();
  }
});

async function uploadAcknowledgementReplacesPushRefetch(): Promise<void> {
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<readonly QueryResponse[]>();
  let requests = 0;
  let confirmed = 0;
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) => {
      requests += 1;
      if (requests === 2) {
        started.resolve();
        return response.promise;
      }
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => {
      confirmed += 1;
    },
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  runtime.start();
  const subscription = runtime.subscribe({ name: 'rows', params: {} });
  await subscription.waitForFirstSync();
  runtime.wakeScopes([
    present(runtime.listActive()[0], 'active subscription').scope,
  ]);
  await started.promise;
  runtime.fenceAcknowledged({ tables: null, untouched: new Set() });
  response.resolve([{ status: 'not_modified' }]);
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
  runtime.fenceAcknowledged({ tables: null, untouched: new Set() });
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
  await runtime.stopAndDrain();
  expect(requests).toBe(3);
  expect(confirmed).toBe(2);
}

async function resolvesOnceItsSweepIsDone(): Promise<void> {
  let sweeps = 0;
  let rewake = (): void => undefined;
  let starved = (): void => undefined;
  const tenSweeps = new Promise<'starved'>((resolve) => {
    starved = () => resolve('starved');
  });
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (requests) => {
      sweeps += 1;
      if (sweeps < 10) rewake();
      else starved();
      return requests.map((): QueryResponse => ({ status: 'not_modified' }));
    },
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
    reconcileIntervalMs: 0,
  });
  runtime.start();
  runtime.subscribe({ name: 'rows', params: {} });
  const scope = present(runtime.listActive()[0], 'active subscription');
  rewake = () => runtime.wakeScopes([scope.scope]);

  const outcome = await Promise.race([
    runtime.wakeAllAndDrain().then(() => 'drained' as const),
    tenSweeps,
  ]);
  runtime.stop();

  expect(outcome).toBe('drained');
  expect(sweeps).toBeLessThan(10);
}

describe('SubscriptionRuntime.wakeAllAndDrain', () => {
  // regression: sync-ack-discards-push-refetch
  test(
    'an upload acknowledgement replaces an invalidated push refetch',
    uploadAcknowledgementReplacesPushRefetch
  );

  // regression: sync-refresh-starved-by-later-sweeps
  test(
    'resolves once its sweep is done, while later wakes keep sweeping',
    resolvesOnceItsSweepIsDone
  );
});

function readOnDemandLifecycle(initiallyVisible: boolean) {
  const state = { visible: initiallyVisible };
  let reported = initiallyVisible;
  const listeners = new Set<(event: AppLifecycleEvent) => void>();
  const lifecycle: AppLifecycle = {
    isForeground: () => {
      if (state.visible !== reported) {
        reported = state.visible;
        for (const listener of [...listeners])
          listener(reported ? 'foreground' : 'background');
      }
      return reported;
    },
    isOnline: () => true,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return { state, lifecycle };
}

// regression: sync-gate-latched-on-missed-event
test('a return to the app whose event was lost is noticed by the next reconcile tick', async () => {
  const { clock, timers } = createHarnessClock();
  const { state, lifecycle } = readOnDemandLifecycle(false);
  let requests = 0;
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) => {
      requests += 1;
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers,
    lifecycle,
    coalesceMs: 0,
    reconcileIntervalMs: 30_000,
  });
  runtime.subscribe({ name: 'rows', params: {} });
  runtime.start();
  try {
    clock.advance(30_000);
    await Promise.resolve();
    expect(requests).toBe(0);

    state.visible = true;
    clock.advance(30_000);
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    expect(requests).toBeGreaterThan(0);
  } finally {
    await runtime.stopAndDrain();
  }
});

test('foreground skips waking all scopes when push is connected and sync happened within 30s', async () => {
  const { clock, timers } = createHarnessClock();
  const control = createControllableLifecycle({ foreground: true });
  let requests = 0;
  let pushConnected = true;
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) => {
      requests += 1;
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers,
    now: clock.now,
    lifecycle: control.lifecycle,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  runtime.checks.setLink(openLink({ covers: () => pushConnected }));
  const sub = runtime.subscribe({ name: 'rows', params: {} });
  runtime.start();
  try {
    await sub.waitForFirstSync();
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(requests).toBe(1);

    control.setForeground(false);
    clock.advance(FOREGROUND_RECONCILE_FRESH_MS - 1_000);
    control.setForeground(true);
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(requests).toBe(1);

    pushConnected = false;
    control.setForeground(false);
    control.setForeground(true);
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(requests).toBe(2);

    pushConnected = true;
    control.setForeground(false);
    clock.advance(FOREGROUND_RECONCILE_FRESH_MS);
    control.setForeground(true);
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(requests).toBe(3);
  } finally {
    await runtime.stopAndDrain();
  }
});

test('targeted wakes skip detached scopes and preserve registration order across coalesced wakes', async () => {
  const seen: string[][] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) =>
      batch.map(() => ({ status: 'not_modified' as const })),
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    onSweepStarted: (scopes) => seen.push([...scopes]),
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const subs = ['a', 'b', 'c'].map((name) =>
    runtime.subscribe({ name, params: {} })
  );
  const keys = runtime.listActive().map((entry) => entry.scope);
  const first = present(keys[0], 'first');
  const last = present(keys[2], 'last');
  runtime.start();
  try {
    await runtime.waitForScopes([first, first, last, 'missing']);
    runtime.wakeScopes([last]);
    for (let i = 0; i < 100 && seen.length < 2; i++) await Promise.resolve();
    runtime.wakeScopes([last, first, last, 'missing']);
    for (let i = 0; i < 100 && seen.length < 3; i++) await Promise.resolve();
    present(subs[2], 'last subscription').unsubscribe();
    runtime.wakeScopes([last]);
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(seen).toEqual([keys, [last], [first, last]]);
  } finally {
    await runtime.stopAndDrain();
  }
});

function openRuntime(onAsked: (names: readonly string[]) => void = () => {}) {
  const asked: string[][] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) => {
      const names = batch.map((request) => request.name);
      asked.push(names);
      onAsked(names);
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    getMergeDeps: () => mergeDeps,
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const settle = async () => {
    for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
  };
  return { asked, runtime, settle };
}

// regression: new-subscription-waits-for-known-ones
test('what a screen has just asked for is answered before known rows are checked again', async () => {
  const { asked, runtime, settle } = openRuntime();
  for (const name of ['friends', 'games'])
    runtime.subscribe({ name, params: {} });
  const known = runtime.listActive().map((entry) => entry.scope);
  runtime.start();
  try {
    await settle();
    runtime.wakeScopes(known);
    runtime.subscribe({ name: 'outcome', params: {} });
    await settle();
    expect(asked).toEqual([
      ['friends', 'games'],
      ['outcome'],
      ['friends', 'games'],
    ]);
  } finally {
    await runtime.stopAndDrain();
  }
});

test('rows whose screen closes while something new is asked for are not read again', async () => {
  const { asked, runtime, settle } = openRuntime((names) => {
    if (names.includes('outcome')) games.unsubscribe();
  });
  runtime.subscribe({ name: 'friends', params: {} });
  const games = runtime.subscribe({ name: 'games', params: {} });
  const known = runtime.listActive().map((entry) => entry.scope);
  runtime.start();
  try {
    await settle();
    runtime.wakeScopes(known);
    runtime.subscribe({ name: 'outcome', params: {} });
    await settle();
    expect(asked).toEqual([['friends', 'games'], ['outcome'], ['friends']]);
  } finally {
    await runtime.stopAndDrain();
  }
});
