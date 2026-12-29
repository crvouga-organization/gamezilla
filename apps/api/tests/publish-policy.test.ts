import { expect, test } from 'bun:test';
import {
  type PublishPolicySession,
  runPublishPolicy,
} from '@apps/api/scripts/publish-policy';
import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';

const NUMBERED = JSON.stringify([{ topic: clientConfigTopic(), n: '1' }]);

const clock: Clock = {
  now: () => Date.UTC(2026, 11, 22, 12),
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

function createFakeSession(behavior?: {
  readonly queryError?: unknown;
  readonly transactionError?: unknown;
}) {
  const writes: Sql<unknown>[] = [];
  let closed = false;
  const sqlClient: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: (statement) => {
      if (behavior?.queryError !== undefined)
        return Promise.reject(behavior.queryError);
      const isNumbered = statement.sql.includes('sync_engine_topic_seq');
      return Promise.resolve(JSON.parse(isNumbered ? NUMBERED : '[]'));
    },
    run: (statement) => {
      writes.push(statement);
      return Promise.resolve({ changes: 1, lastInsertRowid: 0 });
    },
    transaction: (callback) =>
      behavior?.transactionError !== undefined
        ? Promise.reject(behavior.transactionError)
        : callback(sqlClient),
    prepare: () => ({
      query: () => Promise.resolve([]),
      run: () => Promise.resolve({ changes: 1, lastInsertRowid: 0 }),
    }),
  };
  const session: PublishPolicySession = {
    sqlClient,
    close: async () => {
      closed = true;
    },
  };
  return {
    session,
    writes,
    isClosed: () => closed,
  };
}

test('publish-policy retries on a fresh session when the first query resets with ECONNRESET', async () => {
  const reset = Object.assign(new Error('read ECONNRESET'), {
    code: 'ECONNRESET',
  });
  const first = createFakeSession({ queryError: reset });
  const second = createFakeSession();
  const sessions = [first, second];
  let opened = 0;
  const { delays, timers } = createRecordingTimers();

  await runPublishPolicy({
    openSession: () => {
      const next = sessions[opened++];
      if (next === undefined) throw new Error('unexpected extra session');
      return next.session;
    },
    clock,
    timers,
    config: { adminAccountIds: ['admin-1'] },
  });

  expect(opened).toBe(2);
  expect(first.isClosed()).toBe(true);
  expect(second.isClosed()).toBe(true);
  expect(delays).toEqual([500]);
  expect(
    second.writes.some((statement) =>
      statement.values.includes('permission_policy')
    )
  ).toBe(true);
});

test('publish-policy retries on a fresh session when a transaction rollback fails after ECONNRESET', async () => {
  const reset = Object.assign(new Error('read ECONNRESET'), {
    code: 'ECONNRESET',
  });
  const rollbackFailure = new AggregateError(
    [
      reset,
      new Error(
        'Client has encountered a connection error and is not queryable'
      ),
    ],
    'Postgres query failed and transaction rollback also failed'
  );
  const first = createFakeSession({ transactionError: rollbackFailure });
  const second = createFakeSession();
  const sessions = [first, second];
  let opened = 0;
  const { delays, timers } = createRecordingTimers();

  await runPublishPolicy({
    openSession: () => {
      const next = sessions[opened++];
      if (next === undefined) throw new Error('unexpected extra session');
      return next.session;
    },
    clock,
    timers,
    config: { adminAccountIds: ['admin-1'] },
  });

  expect(opened).toBe(2);
  expect(first.isClosed()).toBe(true);
  expect(second.isClosed()).toBe(true);
  expect(delays).toEqual([500]);
});

test('publish-policy fails immediately on a non-transient database error', async () => {
  const denied = Object.assign(new Error('permission denied'), {
    code: '42501',
  });
  const first = createFakeSession({ queryError: denied });
  let opened = 0;
  const { delays, timers } = createRecordingTimers();

  await expect(
    runPublishPolicy({
      openSession: () => {
        opened += 1;
        return first.session;
      },
      clock,
      timers,
      config: { adminAccountIds: ['admin-1'] },
    })
  ).rejects.toBe(denied);

  expect(opened).toBe(1);
  expect(first.isClosed()).toBe(true);
  expect(delays).toEqual([]);
});

test('publish-policy stops retrying after the bounded backoff and closes every session', async () => {
  const reset = Object.assign(new Error('read ECONNRESET'), {
    code: 'ECONNRESET',
  });
  const created: ReturnType<typeof createFakeSession>[] = [];
  const { delays, timers } = createRecordingTimers();

  await expect(
    runPublishPolicy({
      openSession: () => {
        const next = createFakeSession({ queryError: reset });
        created.push(next);
        return next.session;
      },
      clock,
      timers,
      config: { adminAccountIds: ['admin-1'] },
    })
  ).rejects.toBe(reset);

  expect(created).toHaveLength(5);
  expect(created.every((entry) => entry.isClosed())).toBe(true);
  expect(delays).toEqual([500, 1000, 2000, 4000]);
});

test('publish-policy retries on a fresh session after pool connection and query timeouts', async () => {
  const first = createFakeSession({
    queryError: new Error('Connection terminated due to connection timeout'),
  });
  const second = createFakeSession({
    queryError: new Error('Query read timeout'),
  });
  const third = createFakeSession();
  const sessions = [first, second, third];
  let opened = 0;
  const { delays, timers } = createRecordingTimers();

  await runPublishPolicy({
    openSession: () => {
      const next = sessions[opened++];
      if (next === undefined) throw new Error('unexpected extra session');
      return next.session;
    },
    clock,
    timers,
    config: { adminAccountIds: ['admin-1'] },
  });

  expect(opened).toBe(3);
  expect(first.isClosed()).toBe(true);
  expect(second.isClosed()).toBe(true);
  expect(third.isClosed()).toBe(true);
  expect(delays).toEqual([500, 1000]);
  expect(
    third.writes.some((statement) =>
      statement.values.includes('permission_policy')
    )
  ).toBe(true);
});
