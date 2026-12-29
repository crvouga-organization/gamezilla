import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachPushIfConfigured,
  detachPush,
  type PushAttachState,
} from '@platform/sync-engine-client/attach-configured-push';
import { attachPush } from '@platform/sync-engine-client/attach-push';
import type { MergeApplierDeps } from '@platform/sync-engine-client/merge';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { emptySql, mergeDepsDouble } from './engine-doubles';

const LOST_DOWNLOAD = new TypeError(
  'Failed to fetch dynamically imported module: /assets/attach-push.js'
);

const connection: PubSub = {
  publish: async () => undefined,
  subscribe: () => () => undefined,
  status: () => 'connected',
  onStatus: () => () => undefined,
  close: () => undefined,
};

async function settle(): Promise<void> {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
}

type Tab = {
  readonly db: SqlClient;
  readonly timers: Timers;
  readonly mergeDeps: MergeApplierDeps;
};

function pushState({ db, timers, mergeDeps }: Tab): PushAttachState {
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries: async (batch) =>
      batch.map(() => ({ status: 'not_modified' as const })),
    getMergeDeps: () => mergeDeps,
    onError: () => undefined,
    onSynced: () => undefined,
    timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  return {
    connected: true,
    options: {
      db,
      timers,
      now: () => 0,
      push: {
        queryRegistry: {},
        createPubSub: () => connection,
        getChannelsCtx: () => ({ actorId: 'actor' }),
      },
    },
    runtime,
    bus: { subscribe: () => () => undefined },
    disposePush: null,
    refreshTopics: null,
    settleEchoes: null,
    pushPubSub: null,
  };
}

function openTab(failures: readonly Error[]) {
  const { clock, timers } = createHarnessClock();
  const db = emptySql();
  const mergeDeps = mergeDepsDouble(db);
  const left = [...failures];
  const state = pushState({ db, timers, mergeDeps });
  state.runtime.start();
  return {
    leave: () => Object.assign(state, { connected: false }),
    isLive: () => state.disposePush !== null,
    attach: () =>
      attachPushIfConfigured(
        state,
        () => mergeDeps,
        () => {
          const failure = left.shift();
          return failure === undefined
            ? Promise.resolve({ attachPush })
            : Promise.reject(failure);
        }
      ),
    async pass(ms: number) {
      clock.advance(ms);
      await settle();
    },
    async [Symbol.asyncDispose]() {
      detachPush(state);
      await state.runtime.stopAndDrain();
    },
  };
}

test('live updates whose code could not be downloaded come up by themselves later', async () => {
  await using tab = openTab([LOST_DOWNLOAD, LOST_DOWNLOAD]);
  await tab.attach();
  await tab.pass(30_000);
  expect(tab.isLive()).toBe(false);
  await tab.pass(29_999);
  expect(tab.isLive()).toBe(false);
  await tab.pass(1);
  expect(tab.isLive()).toBe(true);
});

test('live updates that failed for another reason, or after leaving, are not tried again', async () => {
  await using broken = openTab([new Error('live updates are broken')]);
  await broken.attach();
  await broken.pass(120_000);
  expect(broken.isLive()).toBe(false);

  await using left = openTab([LOST_DOWNLOAD]);
  await left.attach();
  left.leave();
  await left.pass(120_000);
  expect(left.isLive()).toBe(false);
});
