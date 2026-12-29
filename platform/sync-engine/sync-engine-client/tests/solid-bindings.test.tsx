import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import {
  createMappedQuery,
  createQuery,
} from '@platform/sync-engine-client/create-query';
// regression: sync-engine-self-export-skips-tsx
import {
  SyncEnginePaintGateProvider,
  SyncEngineProvider,
  useSyncEngine,
} from '@platform/sync-engine-client/sync-engine-context';
import type { WatchSubscription } from '@platform/sync-engine-client/sync-engine-port';
import {
  LiveQueryScope,
  ScreenQueryOpening,
} from '@platform/sync-engine-snapshots-client/screen-query-opening';
import type {
  SyncEngineStatus,
  SyncStatusListener,
} from '@platform/sync-engine-snapshots-client/sync-status';
import {
  Observation,
  ObservedRecords,
} from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';
import { createSignal, flush, Loading, Show } from 'solid-js';
import { unusedSyncEngine } from './unused-sync-engine';

type Row = { id: string };

type FakeWatch = WatchSubscription<readonly Row[]> & {
  emit: (rows: readonly Row[]) => void;
  listenerCount: () => number;
};

function createFakeWatch(): FakeWatch {
  let snapshot: readonly Row[] = [];
  let hydrated = false;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    getHydrated: () => hydrated,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (rows) => {
      snapshot = rows;
      hydrated = true;
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
}

function createFakeEngine() {
  const watches = new Map<string, FakeWatch>();
  let online = true;
  const statusListeners = new Set<SyncStatusListener>();
  const status = (): SyncEngineStatus => ({
    connection: 'connected' as const,
    online,
    hasSynced: true,
    hasEverSynced: true,
    lastSyncedAtMs: null,
    lastError: null,
    upgradeRequired: false,
    serverAheadMs: 0,
  });
  const watch = (query: Sql<Row>): WatchSubscription<readonly Row[]> => {
    const key = `${query.sql}|${JSON.stringify(query.values)}`;
    let subscription = watches.get(key);
    if (subscription === undefined) {
      subscription = createFakeWatch();
      watches.set(key, subscription);
    }
    return subscription;
  };
  const engine = Object.assign(
    unusedSyncEngine({
      status: {
        getSnapshot: status,
        subscribe: (listener: SyncStatusListener) => {
          statusListeners.add(listener);
          return () => {
            statusListeners.delete(listener);
          };
        },
      },
    }),
    { watch }
  );
  return {
    engine,
    watches,
    statusListeners,
    setOnline(next: boolean) {
      online = next;
      for (const listener of statusListeners) listener(status());
    },
  };
}

function Rows(props: { readonly owner: () => string }) {
  const result = createQuery(
    () => sql<Row>`SELECT id FROM notes WHERE notes.id = ${props.owner()}`
  );
  return (
    <Observation>
      <Observation testId="loading">
        {result.isLoading() ? 'loading' : 'ready'}
      </Observation>
      <ObservedRecords values={result.rows()} identify={(row) => row.id} />
    </Observation>
  );
}

function Status() {
  const api = useSyncEngine();
  return (
    <Observation testId="status">
      {api.status().online ? 'online' : 'offline'}/
      {api.paintReady() ? 'paint' : 'hold'}
    </Observation>
  );
}

function PaintOnly() {
  const { paintReady } = useSyncEngine();
  return <Observation>{paintReady() ? 'ready' : 'waiting'}</Observation>;
}

function renderStatusWithoutProvider(): void {
  render(() => <Status />);
}

describe('@platform/sync-engine/solid', () => {
  test('createQuery tracks the watch, re-subscribes when params change', () => {
    const fake = createFakeEngine();
    const [owner, setOwner] = createSignal('alice');
    render(() => (
      <SyncEngineProvider value={fake.engine}>
        <Rows owner={owner} />
      </SyncEngineProvider>
    ));

    expect(screen.getByTestId('loading')).toHaveTextContent('loading');
    expect(fake.watches.size).toBe(1);
    const [aliceWatch] = [...fake.watches.values()];
    if (aliceWatch === undefined) throw new Error('expected a watch');
    expect(aliceWatch.listenerCount()).toBe(1);

    aliceWatch.emit([{ id: 'n1' }, { id: 'n2' }]);
    flush();
    expect(screen.getByTestId('loading')).toHaveTextContent('ready');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      ['n1', 'n2']
    );

    setOwner('bob');
    flush();
    expect(fake.watches.size).toBe(2);
    expect(aliceWatch.listenerCount()).toBe(0);
    expect(screen.getByTestId('loading')).toHaveTextContent('loading');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  test('useSyncEngine exposes reactive status and paint gate', () => {
    const fake = createFakeEngine();
    const [ready, setReady] = createSignal(false);
    render(() => (
      <SyncEngineProvider value={fake.engine}>
        <SyncEnginePaintGateProvider ready={ready}>
          <Status />
        </SyncEnginePaintGateProvider>
      </SyncEngineProvider>
    ));
    const status = screen.getByTestId('status');
    expect(status).toHaveTextContent('online/hold');
    fake.setOnline(false);
    setReady(true);
    flush();
    expect(status).toHaveTextContent('offline/paint');
  });

  test('hooks fail loudly outside the provider', () => {
    expect(renderStatusWithoutProvider).toThrow(
      'useSyncEngine: provider missing'
    );
  });
});

test('status readers share one listener across nested paint gates', () => {
  const fake = createFakeEngine();
  const [shown, setShown] = createSignal(false);
  const view = render(() => (
    <SyncEngineProvider value={fake.engine}>
      <PaintOnly />
      <Show when={shown()}>
        <Status />
        <SyncEnginePaintGateProvider ready={() => false}>
          <Status />
        </SyncEnginePaintGateProvider>
      </Show>
    </SyncEngineProvider>
  ));
  expect(fake.statusListeners.size).toBe(0);
  setShown(true);
  flush();
  expect(fake.statusListeners.size).toBe(1);
  fake.setOnline(false);
  flush();
  expect(view.container.textContent).toContain('offline/paint');
  expect(view.container.textContent).toContain('offline/hold');
  setShown(false);
  flush();
  expect(fake.statusListeners.size).toBe(0);
  fake.setOnline(true);
  setShown(true);
  flush();
  expect(view.container.textContent).toContain('online/paint');
  expect(fake.statusListeners.size).toBe(1);
  view.unmount();
  expect(fake.statusListeners.size).toBe(0);
});

// regression: profile-reopen-local-read-shift
test('opening a screen presents the first local answer together', async () => {
  const fake = createFakeEngine();
  const { timers } = createHarnessClock();
  const view = render(() => (
    <Loading fallback="Opening">
      <ScreenQueryOpening value={timers}>
        <SyncEngineProvider value={fake.engine}>
          <Rows owner={() => 'profile'} />
        </SyncEngineProvider>
      </ScreenQueryOpening>
    </Loading>
  ));
  expect(view.container.textContent).toBe('Opening');
  for (const watch of fake.watches.values()) watch.emit([{ id: 'saved' }]);
  await Promise.resolve();
  flush();
  expect(view.container.textContent).toBe('readysaved');
});

test('mapped SQL watches project each new row once across sparse updates and moves', () => {
  const fake = createFakeEngine();
  let projections = 0;
  type Item = { label: string };
  let items: () => readonly Item[] = () => [];
  let has: (label: string) => boolean = () => false;
  function Read() {
    const result = createMappedQuery(
      () => sql<Row>`SELECT id FROM notes`,
      (row) => {
        projections++;
        return { label: row.id };
      }
    );
    items = result.rows;
    has = (label) => result.some((item) => item.label === label);
    return null;
  }
  const view = render(() => (
    <SyncEngineProvider value={fake.engine}>
      <Read />
    </SyncEngineProvider>
  ));
  const watch = fake.watches.values().next().value;
  if (!watch) throw new Error('expected a watch');
  const initial = Array.from({ length: 5000 }, (_, i) => ({ id: String(i) }));
  watch.emit(initial);
  flush();
  const before = items();
  expect(before).toHaveLength(5000);
  expect(projections).toBe(5000);

  const unchanged = initial.slice(0, 4999);
  let pages = [unchanged, [{ id: 'changed' }]];
  Object.assign(watch, {
    getRowPages: () => pages,
    getSnapshot: () => {
      throw new Error('mapped reads should use pages');
    },
  });
  watch.emit([]);
  flush();
  expect(has('changed')).toBe(true);
  const changed = items();
  expect(changed[0]).toBe(before[0]);
  expect(changed.at(-1)?.label).toBe('changed');
  expect(before.at(-1)?.label).toBe('4999');
  expect(projections).toBe(5001);
  watch.emit([]);
  flush();
  expect(items()).toBe(changed);
  pages = pages.toReversed();
  watch.emit([]);
  flush();
  expect(items()[0]).toBe(changed.at(-1));
  expect(items()[1]).toBe(before[0]);
  expect(projections).toBe(5001);
  view.unmount();
  expect(watch.listenerCount()).toBe(0);
});

test('retained screens release watches, fold visible bursts and reveal only the current query', () => {
  const fake = createFakeEngine();
  const [active, show] = createSignal(true);
  const [owner, select] = createSignal('alice');
  const waiting = new Set<() => void>();
  const refresh = (run: () => void) => {
    waiting.add(run);
    return () => waiting.delete(run);
  };
  const view = render(() => (
    <SyncEngineProvider value={fake.engine}>
      <ScreenActivityContext value={{ active, refresh }}>
        <Rows owner={owner} />
      </ScreenActivityContext>
    </SyncEngineProvider>
  ));
  const [alice] = fake.watches.values();
  if (!alice) throw new Error('missing alice watch');
  alice.emit([{ id: 'initial' }]);
  flush();
  expect(screen.getByRole('listitem')).toHaveTextContent('initial');
  for (let i = 0; i < 50; i++) alice.emit([{ id: 'row' + String(i) }]);
  flush();
  expect(waiting.size).toBe(1);
  expect(screen.getByRole('listitem')).toHaveTextContent('initial');
  for (const run of waiting) run();
  waiting.clear();
  flush();
  expect(screen.getByRole('listitem')).toHaveTextContent('row49');
  alice.emit([{ id: 'queued' }]);
  show(false);
  flush();
  expect(waiting.size).toBe(0);
  expect(alice.listenerCount()).toBe(0);
  alice.emit([{ id: 'fresh' }]);
  flush();
  expect(screen.queryByText('fresh')).toBeNull();
  show(true);
  flush();
  expect(alice.listenerCount()).toBe(1);
  expect(screen.getByRole('listitem')).toHaveTextContent('fresh');
  show(false);
  flush();
  select('bob');
  flush();
  const bob = [...fake.watches.values()][1];
  if (!bob) throw new Error('missing bob watch');
  expect(bob.listenerCount()).toBe(0);
  bob.emit([{ id: 'other' }]);
  show(true);
  flush();
  expect(alice.listenerCount()).toBe(0);
  expect(bob.listenerCount()).toBe(1);
  expect(screen.getByRole('listitem')).toHaveTextContent('other');
  view.unmount();
  expect(bob.listenerCount()).toBe(0);
});

test('a hidden navigation controller follows the match immediately while its screen stops reading', () => {
  const fake = createFakeEngine();
  const [active, show] = createSignal(true);
  const waiting = new Set<() => void>();
  const refresh = (run: () => void) => {
    waiting.add(run);
    return () => waiting.delete(run);
  };
  const view = render(() => (
    <SyncEngineProvider value={fake.engine}>
      <ScreenActivityContext value={{ active, refresh }}>
        <Rows owner={() => 'alice'} />
        <LiveQueryScope value={true}>
          <Rows owner={() => 'alice'} />
        </LiveQueryScope>
      </ScreenActivityContext>
    </SyncEngineProvider>
  ));
  const [match] = fake.watches.values();
  if (!match) throw new Error('missing match watch');
  match.emit([{ id: 'playing' }]);
  flush();
  expect(match.listenerCount()).toBe(2);
  show(false);
  flush();
  expect(match.listenerCount()).toBe(1);
  match.emit([{ id: 'finished' }]);
  flush();
  expect(waiting.size).toBe(0);
  expect(screen.getAllByText('finished')).toHaveLength(1);
  show(true);
  flush();
  expect(screen.getAllByText('finished')).toHaveLength(2);
  view.unmount();
  expect(match.listenerCount()).toBe(0);
});

test('hydration keeps only the latest row and releases queued reads on hide', () => {
  const fake = createFakeEngine();
  const [active, show] = createSignal(true);
  const waiting = new Set<() => void>();
  const queue = (read: () => void) => {
    waiting.add(read);
    return () => waiting.delete(read);
  };
  const refresh = Object.assign(queue, { initial: queue });
  const view = render(() => (
    <SyncEngineProvider value={fake.engine}>
      <ScreenActivityContext value={{ active, refresh }}>
        <Rows owner={() => 'a'} />
        <Rows owner={() => 'b'} />
      </ScreenActivityContext>
    </SyncEngineProvider>
  ));
  for (const watch of fake.watches.values()) {
    watch.emit([{ id: 'stale' }]);
    watch.emit([{ id: 'current' }]);
  }
  flush();
  expect(waiting.size).toBe(2);
  expect(screen.queryByText('current')).toBeNull();
  const first = waiting.values().next().value;
  if (!first) throw new Error('missing scheduled hydration');
  waiting.delete(first);
  first();
  flush();
  expect(screen.getAllByText('current')).toHaveLength(1);
  show(false);
  flush();
  expect(waiting.size).toBe(0);
  show(true);
  flush();
  expect(screen.getAllByText('current')).toHaveLength(2);
  view.unmount();
});
