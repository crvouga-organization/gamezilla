import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { emptySql, mergeDepsDouble, openLink } from './engine-doubles';

type WhileHidden = (runtime: SubscriptionRuntime, scope: string) => void;

const MINUTE_MS = 60_000;

const emptyDb = emptySql();
const mergeDeps = mergeDepsDouble(emptyDb);

async function letWorkRun(): Promise<void> {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
}

function openApp() {
  const { clock, timers } = createHarnessClock();
  const control = createControllableLifecycle({ foreground: true });
  const batches: number[] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db: emptyDb,
    postQueries: async (batch) => {
      batches.push(batch.length);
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
  runtime.checks.setLink(openLink());
  return { clock, control, batches, runtime };
}

async function readsOnReturn(whileHidden: WhileHidden): Promise<number> {
  const { clock, control, batches, runtime } = openApp();
  const subscription = runtime.subscribe({ name: 'rows', params: {} });
  runtime.start();
  try {
    await subscription.waitForFirstSync();
    await letWorkRun();
    const before = batches.length;
    control.setForeground(false);
    clock.advance(MINUTE_MS);
    const [active] = runtime.listActive();
    whileHidden(runtime, present(active, 'an active query').scope);
    await letWorkRun();
    expect(batches.length).toBe(before);
    clock.advance(MINUTE_MS);
    control.setForeground(true);
    await letWorkRun();
    return batches.length - before;
  } finally {
    await runtime.stopAndDrain();
  }
}

test('returning reads nothing when nothing changed while the app was hidden', async () => {
  expect(await readsOnReturn(() => undefined)).toBe(0);
});

// regression: hidden-app-forgets-fresh-reads
test('returning reads what was announced while the app was hidden', async () => {
  const announce: WhileHidden = (runtime, scope) => runtime.wakeScopes([scope]);
  expect(await readsOnReturn(announce)).toBe(1);
});

test('returning reads once however often a change was announced', async () => {
  const announceTwice: WhileHidden = (runtime, scope) => {
    runtime.wakeScopes([scope]);
    runtime.wakeScopes([scope]);
  };
  expect(await readsOnReturn(announceTwice)).toBe(1);
});

test('returning reads everything when the live connection came back while the app was hidden', async () => {
  expect(await readsOnReturn((runtime) => runtime.wakeAll())).toBe(1);
});
