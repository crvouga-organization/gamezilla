import { expect, test } from 'bun:test';
import {
  type HealthDbHygieneSession,
  queryProductionDbHygiene,
} from '@pkgs/observability-cli-server-ts/health-db-hygiene';
import type { DbHygieneSnapshot } from '@pkgs/observability-cli-shared-ts/db-hygiene';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

const EMPTY_SNAPSHOT: DbHygieneSnapshot = {
  statementsAvailable: true,
  statements: [],
  indexes: [],
  indexUsage: [],
  tableScans: [],
  storage: [],
};

function createRecordingTimers() {
  const delays: number[] = [];
  return {
    delays,
    timers: {
      setTimeout(fn: () => void, ms: number) {
        delays.push(ms);
        fn();
      },
    },
  };
}

function createFakeSession(behavior?: { readonly closeError?: unknown }) {
  let closed = false;
  const sqlClient: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: () => Promise.resolve([]),
    run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
    transaction: (callback) => callback(sqlClient),
    prepare: () => ({
      query: () => Promise.resolve([]),
      run: () => Promise.resolve({ changes: 0, lastInsertRowid: 0 }),
    }),
  };
  const session: HealthDbHygieneSession = {
    sqlClient,
    close: async () => {
      closed = true;
      if (behavior?.closeError !== undefined) throw behavior.closeError;
    },
  };
  return {
    session,
    isClosed: () => closed,
  };
}

test('health-db-hygiene retries on a fresh session after a transient unexpected disconnect', async () => {
  const first = createFakeSession();
  const second = createFakeSession();
  const sessions = [first, second];
  let opened = 0;
  let attempts = 0;
  const { delays, timers } = createRecordingTimers();

  const snapshot = await queryProductionDbHygiene({
    openSession: async () => {
      const next = sessions[opened++];
      if (next === undefined) throw new Error('unexpected extra session');
      return next.session;
    },
    querySnapshot: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Connection terminated unexpectedly');
      return EMPTY_SNAPSHOT;
    },
    timers,
  });

  expect(snapshot).toBe(EMPTY_SNAPSHOT);
  expect(opened).toBe(2);
  expect(first.isClosed()).toBe(true);
  expect(second.isClosed()).toBe(true);
  expect(delays).toEqual([500]);
});

test('health-db-hygiene retries when both the query and session close fail with transient errors', async () => {
  const first = createFakeSession({
    closeError: new Error('Connection terminated unexpectedly'),
  });
  const second = createFakeSession();
  const sessions = [first, second];
  let opened = 0;
  let attempts = 0;
  const { delays, timers } = createRecordingTimers();

  const snapshot = await queryProductionDbHygiene({
    openSession: async () => {
      const next = sessions[opened++];
      if (next === undefined) throw new Error('unexpected extra session');
      return next.session;
    },
    querySnapshot: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Connection terminated unexpectedly');
      return EMPTY_SNAPSHOT;
    },
    timers,
  });

  expect(snapshot).toBe(EMPTY_SNAPSHOT);
  expect(opened).toBe(2);
  expect(first.isClosed()).toBe(true);
  expect(second.isClosed()).toBe(true);
  expect(delays).toEqual([500]);
});

test('health-db-hygiene does not retry permanent authentication errors', async () => {
  const only = createFakeSession();
  let opened = 0;
  const { delays, timers } = createRecordingTimers();

  await expect(
    queryProductionDbHygiene({
      openSession: async () => {
        opened += 1;
        return only.session;
      },
      querySnapshot: async () => {
        throw new Error('password authentication failed for user "readonly"');
      },
      timers,
    })
  ).rejects.toThrow('password authentication failed');

  expect(opened).toBe(1);
  expect(only.isClosed()).toBe(true);
  expect(delays).toEqual([]);
});
