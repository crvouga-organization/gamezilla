import { describe, expect, test } from 'bun:test';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type {
  ObservableQuery,
  QueryParams,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import type {
  QueryState,
  QueryWatch,
  SyncState,
} from '@platform/sync-engine-snapshots-client/query-state';
import { Observation } from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';
import { createSignal, flush, Match, Switch } from 'solid-js';
import { syncEngineDouble } from './engine-doubles';

type Params = { readonly userId: string };

function isParams(value: unknown): value is Params {
  return (
    typeof value === 'object' &&
    value !== null &&
    'userId' in value &&
    typeof value.userId === 'string'
  );
}

const params = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: (value: unknown) =>
      isParams(value)
        ? { value }
        : { issues: [{ message: 'userId required' }] },
  },
};

const result = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate: (value: unknown) =>
      typeof value === 'number'
        ? { value }
        : { issues: [{ message: 'number required' }] },
  },
};

const stat = defineQuery({ name: 'stat', params, result });

type FakeWatch = {
  state: QueryState<unknown>;
  listeners: Set<() => void>;
};

function fakeEngine() {
  const opened: string[] = [];
  const watches = new Map<string, FakeWatch>();
  function openQuery<D extends ObservableQuery>(
    def: D,
    requested: QueryParams<D>
  ): QueryWatch<QueryValue<D>>;
  function openQuery(
    _def: ObservableQuery,
    requested: unknown
  ): QueryWatch<unknown> {
    if (!isParams(requested)) throw new Error('unexpected query params');
    opened.push(requested.userId);
    let watch = watches.get(requested.userId);
    if (watch === undefined) {
      watch = {
        state: { availability: 'reading' },
        listeners: new Set<() => void>(),
      };
      watches.set(requested.userId, watch);
    }
    const shared = watch;
    return {
      getSnapshot: () => shared.state,
      subscribe: (listener: () => void) => {
        shared.listeners.add(listener);
        return () => shared.listeners.delete(listener);
      },
    };
  }
  const engine = { ...syncEngineDouble({}), openQuery };
  const publish = (userId: string, state: QueryState<number>) => {
    const watch = watches.get(userId);
    if (watch === undefined) throw new Error('not opened');
    watch.state = state;
    for (const listener of watch.listeners) listener();
    flush();
  };
  return { engine, opened, watches, publish };
}

const available = (
  value: number,
  sync: SyncState = { kind: 'synced' }
): QueryState<number> => ({
  availability: 'available',
  value,
  freshness: {
    validatedAtMs: 0,
    ageMs: 0,
    sourceAsOfMs: null,
    status: 'fresh',
  },
  sync,
  pendingWrites: 0,
});

function Probe(props: { readonly userId: () => string }) {
  const state = createQuery(stat, () => ({ userId: props.userId() }));
  return (
    <Observation testId="out">
      <Switch>
        <Match when={state().availability === 'reading'}>reading</Match>
        <Match when={state().availability === 'not_downloaded'}>
          not-downloaded
        </Match>
        <Match when={state().availability === 'denied'}>denied</Match>
        <Match when={state().availability === 'available'}>
          value:
          {(() => {
            const current = state();
            return current.availability === 'available' ? current.value : '';
          })()}
        </Match>
      </Switch>
    </Observation>
  );
}

describe('createQuery(definition, params)', () => {
  test('renders reading, then available zero, and keeps showing it through a refresh', () => {
    const fake = fakeEngine();
    render(() => (
      <SyncEngineProvider value={fake.engine}>
        <Probe userId={() => 'u1'} />
      </SyncEngineProvider>
    ));
    expect(screen.getByTestId('out')).toHaveTextContent('reading');
    fake.publish('u1', available(0));
    expect(screen.getByTestId('out')).toHaveTextContent('value:0');
    fake.publish('u1', available(0, { kind: 'refreshing' }));
    expect(screen.getByTestId('out')).toHaveTextContent('value:0');
  });

  test('a changed parameter opens the new scope and releases the old one', () => {
    const fake = fakeEngine();
    const [userId, setUserId] = createSignal('u1');
    render(() => (
      <SyncEngineProvider value={fake.engine}>
        <Probe userId={userId} />
      </SyncEngineProvider>
    ));
    fake.publish('u1', available(5));
    setUserId('u2');
    flush();
    expect(fake.opened).toEqual(['u1', 'u2']);
    expect(fake.watches.get('u1')?.listeners.size).toBe(0);
    expect(fake.watches.get('u2')?.listeners.size).toBe(1);
    expect(screen.getByTestId('out')).toHaveTextContent('reading');
    fake.publish('u2', {
      availability: 'not_downloaded',
      sync: { kind: 'synced' },
    });
    expect(screen.getByTestId('out')).toHaveTextContent('not-downloaded');
    fake.publish('u2', { availability: 'denied' });
    expect(screen.getByTestId('out')).toHaveTextContent('denied');
  });

  test('re-reading with an equal parameter value does not reopen the scope', () => {
    const fake = fakeEngine();
    const [tick, setTick] = createSignal(0);
    render(() => (
      <SyncEngineProvider value={fake.engine}>
        <Probe userId={() => (tick() >= 0 ? 'u1' : 'never')} />
      </SyncEngineProvider>
    ));
    setTick(1);
    flush();
    expect(fake.opened).toEqual(['u1']);
  });
});

test('screen query bursts share a slot and access loss cancels a deferred answer', () => {
  const fake = fakeEngine();
  const waiting = new Set<() => void>();
  const enqueue = (run: () => void) => {
    waiting.add(run);
    return () => waiting.delete(run);
  };
  const refresh = Object.assign(enqueue, { initial: enqueue });
  const view = render(() => (
    <SyncEngineProvider value={fake.engine}>
      <ScreenActivityContext value={{ active: () => true, refresh }}>
        <Probe userId={() => 'u1'} />
      </ScreenActivityContext>
    </SyncEngineProvider>
  ));
  fake.publish('u1', available(1));
  fake.publish('u1', available(2));
  expect(waiting.size).toBe(1);
  expect(screen.getByTestId('out')).toHaveTextContent('reading');
  for (const run of waiting) run();
  waiting.clear();
  flush();
  expect(screen.getByTestId('out')).toHaveTextContent('value:2');
  fake.publish('u1', available(3));
  expect(waiting.size).toBe(1);
  fake.publish('u1', { availability: 'denied' });
  expect(waiting.size).toBe(0);
  expect(screen.getByTestId('out')).toHaveTextContent('denied');
  view.unmount();
});
