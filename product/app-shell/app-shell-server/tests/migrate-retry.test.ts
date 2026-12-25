import { expect, test } from 'bun:test';
import { IndexTimeoutResetError } from '@platform/db-indexes-postgres-shared/index-timeout';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  disconnectAfterFailure,
  formatMigrateErrorDetail,
  runWithMigrateRetries,
} from '@product/app-shell-server/migrate-retry';
import {
  isPostgresTransientMigrateError,
  transientMigrateRetryReason,
} from '@product/infra-database-server/migrate-transient-errors';

function createRecordingTimers(clock: { current: number }) {
  const delays: number[] = [];
  return {
    delays,
    timers: {
      setTimeout(fn: () => void, ms: number) {
        delays.push(ms);
        clock.current += ms;
        fn();
      },
    },
  };
}

function makeResetError() {
  return Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
}

function makeUnqueryableError() {
  return new Error(
    'Client has encountered a connection error and is not queryable'
  );
}

test('isPostgresTransientMigrateError classifies connection resets and transient aggregates as retryable', () => {
  const reset = makeResetError();
  const unqueryable = makeUnqueryableError();
  const terminated = new Error('Connection terminated unexpectedly');
  const deadlock = Object.assign(new Error('deadlock detected'), {
    code: '40P01',
  });
  const lockTimeout = Object.assign(
    new Error('canceling statement due to lock timeout'),
    { code: '55P03' }
  );
  const tooManyClients = Object.assign(
    new Error('sorry, too many clients already'),
    { code: '53300' }
  );

  expect(isPostgresTransientMigrateError(reset)).toBe(true);
  expect(isPostgresTransientMigrateError(unqueryable)).toBe(true);
  expect(isPostgresTransientMigrateError(terminated)).toBe(true);
  expect(isPostgresTransientMigrateError(deadlock)).toBe(true);
  expect(isPostgresTransientMigrateError(lockTimeout)).toBe(true);
  expect(isPostgresTransientMigrateError(tooManyClients)).toBe(true);
  expect(
    isPostgresTransientMigrateError(
      new AggregateError([reset, unqueryable], 'query and disconnect failed')
    )
  ).toBe(true);
  expect(
    isPostgresTransientMigrateError(
      new AggregateError(
        [deadlock, unqueryable],
        'deadlock and rollback failed'
      )
    )
  ).toBe(true);
});

test('isPostgresTransientMigrateError rejects permanent errors, empty aggregates and non-Error values', () => {
  const unqueryable = makeUnqueryableError();
  const permissionDenied = Object.assign(new Error('permission denied'), {
    code: '42501',
  });

  expect(isPostgresTransientMigrateError(permissionDenied)).toBe(false);
  expect(
    isPostgresTransientMigrateError(
      new AggregateError(
        [permissionDenied, unqueryable],
        'permission denied and disconnect failed'
      )
    )
  ).toBe(false);
  expect(isPostgresTransientMigrateError(new AggregateError([], 'empty'))).toBe(
    false
  );
  expect(isPostgresTransientMigrateError('raw string error')).toBe(false);
  expect(
    isPostgresTransientMigrateError(new AggregateError(['raw'], 'bad entry'))
  ).toBe(false);
});

test('transientMigrateRetryReason reports the specific Postgres cause', () => {
  const reset = makeResetError();
  const unqueryable = makeUnqueryableError();
  const deadlock = Object.assign(new Error('deadlock detected'), {
    code: '40P01',
  });
  const lockTimeout = Object.assign(
    new Error('canceling statement due to lock timeout'),
    { code: '55P03' }
  );
  const tooManyClients = Object.assign(
    new Error('sorry, too many clients already'),
    { code: '53300' }
  );

  expect(transientMigrateRetryReason(reset)).toBe('connection error');
  expect(transientMigrateRetryReason(deadlock)).toBe('deadlock');
  expect(transientMigrateRetryReason(lockTimeout)).toBe('lock timeout');
  expect(transientMigrateRetryReason(tooManyClients)).toBe('connection limit');
  expect(
    transientMigrateRetryReason(
      new AggregateError(
        [deadlock, unqueryable],
        'deadlock and rollback failed'
      )
    )
  ).toBe('deadlock');
});

test('runWithMigrateRetries retries after a transient ECONNRESET and succeeds on the next attempt', async () => {
  const clockState = { current: 1_000 };
  const clock = { now: () => clockState.current };
  const { delays, timers } = createRecordingTimers(clockState);
  const reset = makeResetError();

  let attempts = 0;
  const result = await runWithMigrateRetries(
    {
      log: createNoopLogger(),
      clock,
      timers,
      deadline: clockState.current + 300_000,
      operation: 'api:db:migrate',
    },
    async () => {
      attempts += 1;
      if (attempts === 1) throw reset;
      return 'seeded';
    }
  );
  expect(result).toBe('seeded');
  expect(attempts).toBe(2);
  expect(delays).toEqual([500]);
});

test('runWithMigrateRetries fails immediately on permanent errors and IndexTimeoutResetError', async () => {
  const clockState = { current: 1_000 };
  const clock = { now: () => clockState.current };
  const { delays, timers } = createRecordingTimers(clockState);
  const denied = Object.assign(new Error('permission denied'), {
    code: '42501',
  });

  let deniedAttempts = 0;
  await expect(
    runWithMigrateRetries(
      {
        log: createNoopLogger(),
        clock,
        timers,
        deadline: clockState.current + 300_000,
        operation: 'api:db:migrate',
      },
      async () => {
        deniedAttempts += 1;
        throw denied;
      }
    )
  ).rejects.toBe(denied);
  expect(deniedAttempts).toBe(1);
  expect(delays).toEqual([]);

  const resetIndex = new IndexTimeoutResetError(['lock_timeout']);
  await expect(
    runWithMigrateRetries(
      {
        log: createNoopLogger(),
        clock,
        timers,
        deadline: clockState.current + 300_000,
        operation: 'api:db:migrate',
      },
      async () => {
        throw resetIndex;
      }
    )
  ).rejects.toBe(resetIndex);
  expect(delays).toEqual([]);
});

test('runWithMigrateRetries attaches flat error detail context when retries are exhausted', async () => {
  const clockState = { current: 1_000 };
  const clock = { now: () => clockState.current };
  const { delays, timers } = createRecordingTimers(clockState);
  const reset = makeResetError();

  let caught: unknown;
  try {
    await runWithMigrateRetries(
      {
        log: createNoopLogger(),
        clock,
        timers,
        deadline: clockState.current + 300_000,
        operation: 'api:db:migrate',
      },
      async () => {
        throw reset;
      }
    );
  } catch (error: unknown) {
    caught = error;
  }
  if (!(caught instanceof Error)) throw new Error('expected Error');
  expect(caught.message).toBe(
    'api:db:migrate failed after transient-error retries'
  );
  expect(Reflect.get(caught, 'context')).toEqual({
    summary: 'Error [ECONNRESET]: read ECONNRESET',
    errorName: 'Error',
    errorMessage: 'read ECONNRESET',
    errorCode: 'ECONNRESET',
  });
  expect(delays).toEqual([500, 1500, 3000, 8000, 15000, 30000, 60000]);
});

test('disconnectAfterFailure preserves the original error and wraps distinct close failures', async () => {
  const reset = makeResetError();
  const unqueryable = makeUnqueryableError();

  await expect(
    disconnectAfterFailure(async () => undefined, reset, 'api:db:migrate')
  ).rejects.toBe(reset);

  await expect(
    disconnectAfterFailure(
      async () => {
        throw reset;
      },
      reset,
      'api:db:migrate'
    )
  ).rejects.toBe(reset);

  let caught: unknown;
  try {
    await disconnectAfterFailure(
      async () => {
        throw unqueryable;
      },
      reset,
      'api:db:migrate'
    );
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AggregateError);
  expect(isPostgresTransientMigrateError(caught)).toBe(true);
});

test('formatMigrateErrorDetail flattens error code, message, cause and aggregate entries', () => {
  const reset = makeResetError();
  expect(formatMigrateErrorDetail(reset)).toEqual({
    summary: 'Error [ECONNRESET]: read ECONNRESET',
    context: {
      errorName: 'Error',
      errorMessage: 'read ECONNRESET',
      errorCode: 'ECONNRESET',
    },
  });

  const unqueryable = makeUnqueryableError();
  const aggregate = new AggregateError(
    [reset, unqueryable],
    'api:db:migrate failed and closing its Postgres connection also failed'
  );
  expect(formatMigrateErrorDetail(aggregate)).toEqual({
    summary:
      'AggregateError: api:db:migrate failed and closing its Postgres connection also failed (Error [ECONNRESET]: read ECONNRESET; Error: Client has encountered a connection error and is not queryable)',
    context: {
      errorName: 'AggregateError',
      errorMessage:
        'api:db:migrate failed and closing its Postgres connection also failed',
      nestedErrors:
        'Error [ECONNRESET]: read ECONNRESET; Error: Client has encountered a connection error and is not queryable',
    },
  });

  const caused = new Error('outer failure', { cause: reset });
  expect(formatMigrateErrorDetail(caused)).toEqual({
    summary:
      'Error: outer failure (cause: Error [ECONNRESET]: read ECONNRESET)',
    context: {
      errorName: 'Error',
      errorMessage: 'outer failure',
      errorCause: 'Error [ECONNRESET]: read ECONNRESET',
    },
  });
});
