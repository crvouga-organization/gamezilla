import { afterEach, expect, test } from 'bun:test';
import {
  CONTENT_PRELOAD_OPTIONS,
  useContentSubscriptions,
} from '@libs/game-puzzle-client-ts/use-content-subscriptions';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngineQuerySubscriptionSpec } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

type DeferredSubscription = {
  readonly spec: SyncEngineQuerySubscriptionSpec;
  readonly resolve: (ok: boolean) => void;
  unsubscribed: boolean;
};

async function flushMicrotasks(): Promise<void> {
  flush();
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
  flush();
}

function createDeferredReady(onResolve: () => void): {
  readonly ready: Promise<boolean>;
  readonly resolve: (ok: boolean) => void;
} {
  let resolveReady: (ok: boolean) => void = () => undefined;
  const ready = new Promise<boolean>((resolve) => {
    resolveReady = (ok) => {
      onResolve();
      resolve(ok);
    };
  });
  return { ready, resolve: resolveReady };
}

function createRecordingSyncEngine() {
  const pending: DeferredSubscription[] = [];
  const subscribed: SyncEngineQuerySubscriptionSpec[] = [];
  const unsubscribed: SyncEngineQuerySubscriptionSpec[] = [];
  let maxConcurrentPaced = 0;
  let currentPaced = 0;

  const engine = {
    ...syncEngineDouble(),
    subscribeQueries(specs: readonly SyncEngineQuerySubscriptionSpec[]) {
      const [spec] = specs;
      if (spec === undefined) {
        throw new Error('expected single spec');
      }
      subscribed.push(spec);
      const isPaced = spec.name !== 'puzzleContentPackProgress';
      if (isPaced) {
        currentPaced += 1;
        maxConcurrentPaced = Math.max(maxConcurrentPaced, currentPaced);
      }
      const { ready, resolve } = createDeferredReady(() => {
        if (isPaced) currentPaced = Math.max(0, currentPaced - 1);
      });
      const entry: DeferredSubscription = {
        spec,
        resolve,
        unsubscribed: false,
      };
      pending.push(entry);
      return {
        ready,
        unsubscribe: () => {
          entry.unsubscribed = true;
          unsubscribed.push(spec);
        },
      };
    },
  };

  return {
    engine,
    pending,
    subscribed,
    unsubscribed,
    maxConcurrentPaced: () => maxConcurrentPaced,
  };
}

function makePackPreloadSpecs(
  packCount: number
): SyncEngineQuerySubscriptionSpec[] {
  return [
    { name: 'puzzleContentPackProgress', params: { gameId: 'garden' } },
    ...Array.from({ length: packCount }, (_, pack) => [
      {
        name: 'puzzleContentEditions',
        params: { ids: [`bundled:garden:p-${pack}:a`] },
      },
      {
        name: 'puzzleContentEditions',
        params: { ids: [`bundled:garden:p-${pack}:b`] },
      },
      {
        name: 'puzzleContentPackItems',
        params: { revisionId: `bundled:garden:pack-${pack}` },
      },
    ]).flat(),
  ];
}

test('paced preload keeps puzzleContentPackProgress immediate, bounds in-flight static packs, and completes every pack without scope churn', async () => {
  const recorder = createRecordingSyncEngine();
  const preloadSpecs = makePackPreloadSpecs(20);
  const [specs] = createSignal(preloadSpecs);
  let readyAccessor: () => boolean = () => false;

  function Probe() {
    readyAccessor = useContentSubscriptions(specs, CONTENT_PRELOAD_OPTIONS);
    return null;
  }

  render(() => (
    <SyncEngineProvider value={recorder.engine}>
      <Probe />
    </SyncEngineProvider>
  ));

  await flushMicrotasks();
  expect(recorder.subscribed).toHaveLength(7);
  expect(recorder.subscribed[0]?.name).toBe('puzzleContentPackProgress');
  expect(recorder.maxConcurrentPaced()).toBe(6);
  expect(readyAccessor()).toBe(false);

  for (let wave = 0; wave < 20 && recorder.pending.length > 0; wave += 1) {
    for (const entry of recorder.pending.splice(0)) entry.resolve(true);
    await flushMicrotasks();
  }

  expect(recorder.subscribed).toHaveLength(preloadSpecs.length);
  expect(recorder.maxConcurrentPaced()).toBe(6);
  expect(recorder.unsubscribed).toHaveLength(0);
  expect(readyAccessor()).toBe(true);
});
