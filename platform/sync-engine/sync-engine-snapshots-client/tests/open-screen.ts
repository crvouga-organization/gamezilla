import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Sql } from '@platform/sql-shared/sql';
import type { ResultQueryDef } from '@platform/sync-engine-shared/result-query';
import {
  createEngineObservers,
  type ObserverDeps,
  type ScopeSubscriptionSpec,
} from '@platform/sync-engine-snapshots-client/query-observer';
import type { SnapshotRow } from '@platform/sync-engine-snapshots-client/query-snapshots';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';

type PolledQuery = ResultQueryDef<string, Record<string, never>, number>;
type Row = Record<string, unknown>;

export const ANSWERED_IN_MS = 90;
const MOST_TIMERS = 100_000;
const NO_CHANGES: readonly Row[] = [{ c: 0 }];

function storedAnswer(name: string, at: string): SnapshotRow {
  return {
    scope_hash: name,
    query_name: name,
    kind: 'result',
    state: 'present',
    value: '7',
    hash: 'seven',
    checkpoint: '1',
    sources: '[]',
    period: null,
    bytes: 1,
    retention: 'opportunistic',
    validated_at: at,
    source_as_of: at,
    last_read_at: at,
  };
}

function asksForSnapshots(query: Sql<Row>): boolean {
  return query.sql.includes('sync_engine_query_snapshots');
}

function answers<T extends Row>(
  query: Sql<T>,
  rows: readonly Row[]
): rows is readonly T[] {
  const column = asksForSnapshots(query) ? 'scope_hash' : 'c';
  return rows.every((row) => column in row);
}

function storedAnswers() {
  const heard = new Set<() => void>();
  let stored: readonly SnapshotRow[] = [];
  const watch: ObserverDeps['watch'] = (query) => ({
    getSnapshot: () => {
      const rows = asksForSnapshots(query) ? stored : NO_CHANGES;
      if (!answers(query, rows)) throw new Error(`no rows for ${query.sql}`);
      return rows;
    },
    getHydrated: () => true,
    subscribe: (listener) => {
      if (!asksForSnapshots(query)) return () => undefined;
      heard.add(listener);
      return () => heard.delete(listener);
    },
  });
  return {
    watch,
    store: (answer: SnapshotRow): void => {
      stored = [answer];
      for (const listener of [...heard]) listener();
    },
  };
}

export function openScreen(definition: PolledQuery, startMs = 0) {
  const { clock, timers } = createHarnessClock({ startMs });
  const { watch, store } = storedAnswers();
  const asks: number[] = [];
  const subscriptions: ScopeSubscriptionSpec[] = [];
  const periods: (string | undefined)[] = [];
  let clockIsOffByMs = 0;
  const now = (): number => clock.now() + clockIsOffByMs;

  function ask(): void {
    asks.push(clock.now() - startMs);
    timers.setTimeout(
      () => store(storedAnswer(definition.name, new Date(now()).toISOString())),
      ANSWERED_IN_MS
    );
  }

  const screen = createEngineObservers({
    db: { run: async () => ({ changes: 0, lastInsertRowid: 0 }) },
    runtime: {
      subscribe: (spec) => {
        subscriptions.push(spec);
        periods.push(spec.period);
        ask();
        return { unsubscribe: () => undefined };
      },
      refreshStale: ask,
      activity: createScopeActivity(),
    },
    watch,
    status: {
      getSnapshot: () => ({ online: true }),
      subscribe: () => () => undefined,
    },
    now,
    timers,
    actorId: () => 'alice',
    onError: (error) => {
      throw error;
    },
  }).open(definition, {});

  return {
    asks,
    subscriptions,
    periods,
    ask,
    screen,
    wait: (ms: number): void => {
      const until = clock.now() + ms;
      for (let timer = 0; timer < MOST_TIMERS; timer += 1) {
        const next = clock.nextDueAt();
        if (next === null || next > until) break;
        clock.set(next);
      }
      clock.set(until);
    },
    moveClock: (ms: number): void => {
      clockIsOffByMs += ms;
    },
  };
}
