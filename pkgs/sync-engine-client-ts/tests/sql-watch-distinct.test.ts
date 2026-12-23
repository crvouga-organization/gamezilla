import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createSharedWatchRegistry,
  isRowRecords,
} from '@pkgs/sync-engine-client-ts/shared-watch-registry';
import {
  createSqlWatch,
  WATCH_RETRY_FIRST_MS,
  WATCH_RETRY_MAX_MS,
} from '@pkgs/sync-engine-client-ts/sql-watch';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';

type Row = { id: string; value: number };

function answered<T extends Record<string, unknown>>(
  rows: readonly Record<string, unknown>[]
): T[] {
  const copy = [...rows];
  if (!isRowRecords<T>(copy)) throw new TypeError('query answered a non-row');
  return copy;
}

// regression: sql-watch-unchanged-rows-repaint
test('a table change with the same Alice row keeps its snapshot and notification count', async () => {
  const bus = createTableChangeBus();
  let rows: Row[] = [{ id: 'alice', value: 7 }];
  const db: Pick<SqlClient, 'query'> = {
    query: <T extends Record<string, unknown>>() => {
      const result: Record<string, unknown>[] = structuredClone(rows);
      return Promise.resolve(answered<T>(result));
    },
  };
  const watch = createSqlWatch({
    db,
    bus,
    query: sql<Row>`SELECT id, value FROM people`,
    timers: createHarnessClock().timers,
  });
  let notifications = 0;
  watch.subscribe(() => notifications++);
  try {
    await Promise.resolve();
    const first = watch.getSnapshot();
    expect(first).toEqual([{ id: 'alice', value: 7 }]);
    expect(watch.getHydrated()).toBe(true);
    expect(notifications).toBe(1);
    bus.emit(['people']);
    await Promise.resolve();
    expect(watch.getSnapshot()).toBe(first);
    expect(notifications).toBe(1);
    rows = [
      { id: 'alice', value: 8 },
      { id: 'bob', value: 9 },
    ];
    bus.emit(['people']);
    await Promise.resolve();
    expect(watch.getSnapshot()).toEqual(rows);
    expect(notifications).toBe(2);
    // regression: sql-watch-unchanged-neighbor-repaints
    const bob = watch.getSnapshot()[1];
    rows = [
      { id: 'alice', value: 10 },
      { id: 'bob', value: 9 },
    ];
    bus.emit(['people']);
    await Promise.resolve();
    expect(watch.getSnapshot()[1]).toBe(bob);
    expect(notifications).toBe(3);
    rows.reverse();
    bus.emit(['people']);
    await Promise.resolve();
    expect(watch.getSnapshot()).toEqual(rows);
    expect(notifications).toBe(4);
  } finally {
    watch.close();
  }
});

test('an empty first read still hydrates once; irrelevant and identical changes stay quiet', async () => {
  const bus = createTableChangeBus();
  const watch = createSqlWatch({
    db: { query: () => Promise.resolve([]) },
    bus,
    query: sql<Row>`SELECT id, value FROM people`,
    timers: createHarnessClock().timers,
  });
  let notifications = 0;
  watch.subscribe(() => notifications++);
  try {
    expect(watch.getHydrated()).toBe(false);
    await Promise.resolve();
    expect(watch.getHydrated()).toBe(true);
    expect(notifications).toBe(1);
    bus.emit(['other_table']);
    bus.emit(['people']);
    await Promise.resolve();
    expect(watch.getSnapshot()).toEqual([]);
    expect(notifications).toBe(1);
  } finally {
    watch.close();
  }
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
}

function failingDatabase(failures: number) {
  let reads = 0;
  const db: Pick<SqlClient, 'query'> = {
    query: <T extends Record<string, unknown>>() => {
      reads += 1;
      if (reads <= failures)
        return Promise.reject(new Error('database is locked'));
      const result: Record<string, unknown>[] = [{ id: 'alice', value: 7 }];
      return Promise.resolve(answered<T>(result));
    },
  };
  return { db, reads: () => reads };
}

// regression: sql-watch-never-hydrates-after-failed-read
test('a first read that fails is retried until it answers, so the reader stops loading', async () => {
  const warn = console.warn;
  console.warn = () => undefined;
  const { clock, timers } = createHarnessClock();
  const { db, reads } = failingDatabase(2);
  const watch = createSqlWatch({
    db,
    bus: createTableChangeBus(),
    query: sql<Row>`SELECT id, value FROM people`,
    timers,
  });
  try {
    await settle();
    expect(watch.getHydrated()).toBe(false);
    expect(reads()).toBe(1);
    clock.advance(WATCH_RETRY_FIRST_MS);
    await settle();
    expect(watch.getHydrated()).toBe(false);
    expect(reads()).toBe(2);
    clock.advance(WATCH_RETRY_FIRST_MS * 2);
    await settle();
    expect(watch.getHydrated()).toBe(true);
    expect(watch.getSnapshot()).toEqual([{ id: 'alice', value: 7 }]);
    expect(reads()).toBe(3);
    clock.advance(WATCH_RETRY_MAX_MS * 4);
    await settle();
    expect(reads()).toBe(3);
  } finally {
    watch.close();
    console.warn = warn;
  }
});

test('a closed watch stops retrying', async () => {
  const warn = console.warn;
  console.warn = () => undefined;
  const { clock, timers } = createHarnessClock();
  const { db, reads } = failingDatabase(Number.POSITIVE_INFINITY);
  const watch = createSqlWatch({
    db,
    bus: createTableChangeBus(),
    query: sql<Row>`SELECT id, value FROM people`,
    timers,
  });
  try {
    await settle();
    expect(reads()).toBe(1);
    watch.close();
    clock.advance(WATCH_RETRY_MAX_MS * 4);
    await settle();
    expect(reads()).toBe(1);
  } finally {
    console.warn = warn;
  }
});

test('retries back off to a ceiling while the database keeps failing', async () => {
  const warn = console.warn;
  console.warn = () => undefined;
  const { clock, timers } = createHarnessClock();
  const { db, reads } = failingDatabase(Number.POSITIVE_INFINITY);
  const watch = createSqlWatch({
    db,
    bus: createTableChangeBus(),
    query: sql<Row>`SELECT id, value FROM people`,
    timers,
  });
  try {
    await settle();
    let delay = WATCH_RETRY_FIRST_MS;
    for (let attempt = 1; attempt <= 8; attempt++) {
      expect(reads()).toBe(attempt);
      clock.advance(delay - 1);
      await settle();
      expect(reads()).toBe(attempt);
      clock.advance(1);
      await settle();
      delay = Math.min(delay * 2, WATCH_RETRY_MAX_MS);
    }
    expect(delay).toBe(WATCH_RETRY_MAX_MS);
  } finally {
    watch.close();
    console.warn = warn;
  }
});

test('SQLite handoff retries canceled reads and still reports query failures', async () => {
  const { clock, timers } = createHarnessClock();
  const warn = console.warn;
  const reports: string[] = [];
  console.warn = (message) => {
    reports.push(String(message));
  };
  const failures = [
    'SQLite page released',
    'SQLite worker terminated',
    'query failed',
  ];
  const watch = createSqlWatch({
    db: {
      query: () => {
        const failure = failures.shift();
        if (failure) return Promise.reject(new Error(failure));
        return Promise.resolve([]);
      },
    },
    bus: createTableChangeBus(),
    query: sql<Row>`SELECT id, value FROM people`,
    timers,
  });
  try {
    await settle();
    for (const multiplier of [1, 2, 4]) {
      clock.advance(WATCH_RETRY_FIRST_MS * multiplier);
      await settle();
    }
    expect(watch.getHydrated()).toBe(true);
    expect(reports).toEqual(['SQL watch refresh failed: query failed']);
  } finally {
    watch.close();
    console.warn = warn;
  }
});

test('SQL watches preserve deep equality for nested columns and reordered keys, and detect scalar changes', async () => {
  const bus = createTableChangeBus();
  let row: Record<string, unknown> = { id: 'a', value: { count: 1 }, score: 0 };
  const watch = createSqlWatch({
    db: {
      query: <T extends Record<string, unknown>>() =>
        Promise.resolve(answered<T>([row])),
    },
    bus,
    query: sql<Record<string, unknown>>`SELECT id, value, score FROM people`,
    timers: createHarnessClock().timers,
  });
  try {
    await settle();
    const first = watch.getSnapshot();
    row = { score: 0, value: { count: 1 }, id: 'a' };
    bus.emit(['people']);
    await settle();
    expect(watch.getSnapshot()).toBe(first);
    row = { id: 'a', value: { count: 1 }, score: 0 };
    bus.emit(['people']);
    await settle();
    expect(watch.getSnapshot()).toBe(first);
    row = { id: 'a', value: { count: 2 }, score: 0 };
    bus.emit(['people']);
    await settle();
    expect(watch.getSnapshot()[0]).toBe(row);
    row = { ...row, score: -0 };
    bus.emit(['people']);
    await settle();
    expect(watch.getSnapshot()[0]).toBe(row);
  } finally {
    watch.close();
  }
});

test('snapshot and hydration reads validate each published row array only once', () => {
  let visits = 0;
  const snapshot = Array.from({ length: 2000 }, (_, i) => ({ id: String(i) }));
  function countedRows() {
    return new Proxy(snapshot, {
      get(target, key, receiver) {
        if (key === '0') visits++;
        const value: unknown = Reflect.get(target, key, receiver);
        return value;
      },
    });
  }
  let rows = countedRows();
  let hydrated = false;
  const registry = createSharedWatchRegistry(() => ({
    getSnapshot: () => rows,
    getHydrated: () => hydrated,
    subscribe: () => () => {},
    close: () => {},
  }));
  const sub = registry.watch(sql<{ id: string }>`SELECT id FROM notes`);
  const stop = sub.subscribe(() => {});
  expect(sub.getHydrated()).toBe(false);
  hydrated = true;
  for (let i = 0; i < 100; i++) {
    expect(sub.getHydrated()).toBe(true);
    expect(sub.getSnapshot()).toBe(rows);
  }
  expect(visits).toBe(1);
  rows = countedRows();
  expect(sub.getSnapshot()).toBe(rows);
  expect(visits).toBe(2);
  stop();
});
