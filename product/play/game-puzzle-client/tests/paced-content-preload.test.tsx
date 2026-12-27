import { afterEach, expect, test } from 'bun:test';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngineQuerySubscriptionSpec } from '@platform/sync-engine-client/sync-engine-port';
import {
  CONTENT_PRELOAD_OPTIONS,
  useContentSubscriptions,
} from '@product/game-puzzle-client/use-content-subscriptions';
import { useBuiltInPacksReady } from '@product/game-puzzle-client/use-puzzle-packs-library';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { markWritten } from '@product/moderation-shared/user-written';
import { cleanup, render } from '@solidjs/testing-library';
import { createEffect, createMemo, createSignal, flush } from 'solid-js';
import { slowLocalEngine } from './slow-local-engine';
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

test('useContentSubscriptions does not churn when an unrelated update returns the same plan array', async () => {
  const recorder = createRecordingSyncEngine();
  const specs = [
    { name: 'puzzleContentPlatformPacks', params: { gameId: 'garden' } },
  ] as const;
  const [unrelated, setUnrelated] = createSignal(0);
  let readyAccessor: () => boolean = () => false;

  function Probe() {
    readyAccessor = useContentSubscriptions(() => {
      unrelated();
      return specs;
    });
    return null;
  }

  render(() => (
    <SyncEngineProvider value={recorder.engine}>
      <Probe />
    </SyncEngineProvider>
  ));

  await flushMicrotasks();
  expect(recorder.subscribed).toHaveLength(1);
  for (const entry of recorder.pending.splice(0)) entry.resolve(true);
  await flushMicrotasks();
  expect(readyAccessor()).toBe(true);

  setUnrelated(1);
  await flushMicrotasks();
  expect(recorder.subscribed).toHaveLength(1);
  expect(recorder.unsubscribed).toHaveLength(0);
  expect(readyAccessor()).toBe(true);
});

test('useContentSubscriptions clears ready synchronously when a newly planned spec such as the daily edition is added', async () => {
  const recorder = createRecordingSyncEngine();
  const baseSpec: SyncEngineQuerySubscriptionSpec = {
    name: 'puzzleContentPlatformPacks',
    params: { gameId: 'garden' },
  };
  const dailySpec: SyncEngineQuerySubscriptionSpec = {
    name: 'puzzleContentEditions',
    params: { ids: ['bundled:garden:daily-1:aaaaaaaa'] },
  };
  const [hasDaily, setHasDaily] = createSignal(false);
  let readyAccessor: () => boolean = () => false;
  let knownAccessor: () => boolean = () => false;

  function Probe() {
    readyAccessor = useContentSubscriptions(() =>
      hasDaily() ? [baseSpec, dailySpec] : [baseSpec]
    );
    knownAccessor = createMemo(
      (was: boolean | undefined) =>
        was === true || (hasDaily() && readyAccessor())
    );
    createEffect(knownAccessor, () => undefined);
    return null;
  }

  render(() => (
    <SyncEngineProvider value={recorder.engine}>
      <Probe />
    </SyncEngineProvider>
  ));

  await flushMicrotasks();
  expect(readyAccessor()).toBe(false);

  for (const entry of recorder.pending.splice(0)) entry.resolve(true);
  await flushMicrotasks();
  expect(readyAccessor()).toBe(true);

  setHasDaily(true);
  flush();
  expect(readyAccessor()).toBe(false);
  expect(knownAccessor()).toBe(false);

  await flushMicrotasks();
  expect(recorder.pending).toHaveLength(1);
  expect(readyAccessor()).toBe(false);
  expect(knownAccessor()).toBe(false);

  for (const entry of recorder.pending.splice(0)) entry.resolve(true);
  await flushMicrotasks();
  expect(readyAccessor()).toBe(true);
  expect(knownAccessor()).toBe(true);
});

function makePackLibraryFixtures(packRevId: string, dailyRevId: string) {
  const packDoc = {
    id: 'bundled:garden:pack-1',
    owner_id: 'bundled',
    game_id: 'garden',
    kind: 'pack' as const,
    working_draft_id: null,
    published_revision_id: packRevId,
    publication_count: 1,
    status: 'published' as const,
    published_at: null,
    deleted_at: null,
  };
  const makeRevision = (id: string, kind: 'pack' | 'puzzle') => ({
    id,
    document_id: id,
    owner_id: 'bundled',
    game_id: 'garden',
    kind,
    edition: 1,
    title: markWritten('puzzleTitle', id),
    description: markWritten('puzzleDescription', ''),
    difficulty: '',
    definition: '{}',
    rules_version: 1,
    deleted_at: null,
  });
  return {
    packDoc,
    packRev: makeRevision(packRevId, 'pack'),
    dailyRev: makeRevision(dailyRevId, 'puzzle'),
  };
}

test('useBuiltInPacksReady waits until synced daily edition rows are reflected in library revisions', () => {
  const packRevId = 'bundled:garden:pack-1:aaaaaaaa';
  const dailyRevId = 'bundled:garden:daily-1:bbbbbbbb';
  const { packDoc, packRev, dailyRev } = makePackLibraryFixtures(
    packRevId,
    dailyRevId
  );
  const local = slowLocalEngine({
    puzzle_content_publications: [
      {
        id: packDoc.id,
        game_id: 'garden',
        owner_id: 'bundled',
        kind: 'pack',
        status: 'published',
        published_revision_id: packRevId,
        deleted_at: null,
      },
    ],
    puzzle_content_revisions: [
      { id: packRevId, deleted_at: null },
      { id: dailyRevId, deleted_at: null },
    ],
  });
  const [library, setLibrary] = createSignal<PuzzlePacksLibrary>({
    documents: [packDoc],
    drafts: [],
    revisions: [packRev],
  });
  let packsReady: () => boolean = () => false;

  function Probe() {
    packsReady = useBuiltInPacksReady(
      () => 'garden',
      () => true,
      library,
      () => [dailyRevId]
    );
    return null;
  }

  render(() => (
    <local.Provider>
      <Probe />
    </local.Provider>
  ));
  local.answer();
  expect(packsReady()).toBe(false);

  setLibrary({
    documents: [packDoc],
    drafts: [],
    revisions: [packRev, dailyRev],
  });
  flush();
  expect(packsReady()).toBe(true);
});

// regression: health-starter-pack-list-grows-when-catalog-arrives
test('useBuiltInPacksReady stays false while starter packs are in the library and the catalog query is still empty', () => {
  const packRevId = 'bundled:garden:pack-1:aaaaaaaa';
  const { packDoc, packRev } = makePackLibraryFixtures(
    packRevId,
    'bundled:garden:daily-1:bbbbbbbb'
  );
  const local = slowLocalEngine({
    puzzle_content_publications: [
      {
        id: 'bundled:garden:gone',
        game_id: 'garden',
        owner_id: 'bundled',
        kind: 'pack',
        status: 'published',
        published_revision_id: 'bundled:garden:gone:aaaaaaaa',
        deleted_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    puzzle_content_revisions: [
      {
        id: 'bundled:garden:gone:aaaaaaaa',
        deleted_at: '2026-01-01T00:00:00.000Z',
      },
    ],
  });
  const [library] = createSignal<PuzzlePacksLibrary>({
    documents: [packDoc],
    drafts: [],
    revisions: [packRev],
  });
  let packsReady: () => boolean = () => false;

  function Probe() {
    packsReady = useBuiltInPacksReady(
      () => 'garden',
      () => true,
      library
    );
    return null;
  }

  render(() => (
    <local.Provider>
      <Probe />
    </local.Provider>
  ));
  local.answer();
  expect(packsReady()).toBe(false);
});

test('useBuiltInPacksReady becomes true when the settled catalog has no built-in packs', () => {
  const local = slowLocalEngine({
    puzzle_content_publications: [
      {
        id: 'alice:garden:river',
        game_id: 'garden',
        owner_id: 'alice',
        kind: 'puzzle',
        status: 'published',
        published_revision_id: 'alice:garden:river:aaaaaaaa',
        deleted_at: null,
      },
    ],
    puzzle_content_revisions: [
      { id: 'alice:garden:river:aaaaaaaa', deleted_at: null },
    ],
  });
  const [library] = createSignal<PuzzlePacksLibrary>({
    documents: [],
    drafts: [],
    revisions: [],
  });
  let packsReady: () => boolean = () => false;

  function Probe() {
    packsReady = useBuiltInPacksReady(
      () => 'garden',
      () => true,
      library
    );
    return null;
  }

  render(() => (
    <local.Provider>
      <Probe />
    </local.Provider>
  ));
  local.answer();
  expect(packsReady()).toBe(true);
});

test('useBuiltInPacksReady becomes true once the built-in pack row is in the library', () => {
  const packRevId = 'bundled:garden:pack-1:aaaaaaaa';
  const { packDoc, packRev } = makePackLibraryFixtures(
    packRevId,
    'bundled:garden:daily-1:bbbbbbbb'
  );
  const local = slowLocalEngine({
    puzzle_content_publications: [
      {
        id: packDoc.id,
        game_id: 'garden',
        owner_id: 'bundled',
        kind: 'pack',
        status: 'published',
        published_revision_id: packRevId,
        deleted_at: null,
      },
    ],
    puzzle_content_revisions: [{ id: packRevId, deleted_at: null }],
  });
  const [library] = createSignal<PuzzlePacksLibrary>({
    documents: [packDoc],
    drafts: [],
    revisions: [packRev],
  });
  let packsReady: () => boolean = () => false;

  function Probe() {
    packsReady = useBuiltInPacksReady(
      () => 'garden',
      () => true,
      library
    );
    return null;
  }

  render(() => (
    <local.Provider>
      <Probe />
    </local.Provider>
  ));
  local.answer();
  expect(packsReady()).toBe(true);
});
