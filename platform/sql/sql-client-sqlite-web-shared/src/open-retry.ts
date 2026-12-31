import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { isSqlOwnerWipeWorthyError, type SqlOwner } from './sql-owner';

const OPEN_DATABASE_TIMEOUT_MS = 25_000;

export async function withOpenTimeout<T>(
  databaseName: string,
  promise: Promise<T>,
  timers: Timers
): Promise<T> {
  let timeoutId: unknown | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = timers.setTimeout(() => {
      reject(
        new Error(
          `Timed out opening SQLite database "${databaseName}" after ${OPEN_DATABASE_TIMEOUT_MS}ms`
        )
      );
    }, OPEN_DATABASE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutId !== undefined) timers.clearTimeout(timeoutId);
  }
}

const HANDOVER_DELAYS_MS = [50, 50, 150] as const;

export const WEB_OPEN_RETRY_DELAYS_MS = [
  ...HANDOVER_DELAYS_MS,
  500,
  1000,
  2000,
  4000,
  4000,
  3250,
] as const;

export function isLikelyOpfsLockError(error: unknown): boolean {
  const message =
    error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return (
    /NoModificationAllowedError/i.test(message) ||
    /InvalidStateError|object is in an invalid state/i.test(message) ||
    /Access Handles|createSyncAccessHandle|locking/i.test(message)
  );
}

export async function sleepMs(
  timers: Timers,
  ms: number,
  signal?: AbortSignal
): Promise<void> {
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const aborted = () => {
      timers.clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = timers.setTimeout(() => {
      signal?.removeEventListener('abort', aborted);
      resolve();
    }, ms);
    signal?.addEventListener('abort', aborted, { once: true });
  });
}

export async function openWithWaitRetry<T>(args: {
  readonly databaseName: string;
  readonly timers: Timers;
  readonly logger: Logger;
  readonly openOnce: () => Promise<T>;
  readonly signal?: AbortSignal;
}): Promise<T> {
  const delays = WEB_OPEN_RETRY_DELAYS_MS;
  let lastError: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    args.signal?.throwIfAborted();
    try {
      return await withOpenTimeout(
        args.databaseName,
        args.openOnce(),
        args.timers
      );
    } catch (error: unknown) {
      args.signal?.throwIfAborted();
      lastError = error;
      if (attempt >= delays.length || !isLikelyOpfsLockError(error)) {
        throw error;
      }
      const delay = delays[attempt] ?? 4000;
      const level = attempt < HANDOVER_DELAYS_MS.length ? 'info' : 'warn';
      args.logger[level]('open locked; retrying', {
        databaseName: args.databaseName,
        delayMs: delay,
        attempt: attempt + 1,
        attempts: delays.length,
        error: String(error),
      });
      await sleepMs(args.timers, delay, args.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function openSqlOwnerWithRecovery(args: {
  readonly dbName: string;
  readonly owner: SqlOwner;
  readonly timers: Timers;
  readonly logger: Logger;
  readonly migrate: (client: SqlClient) => Promise<void>;
  readonly signal?: AbortSignal;
}): Promise<SqlClient> {
  const open = () =>
    openWithWaitRetry({
      databaseName: args.dbName,
      timers: args.timers,
      logger: args.logger,
      ...(args.signal === undefined ? {} : { signal: args.signal }),
      openOnce: async () => {
        args.signal?.throwIfAborted();
        try {
          const client = await args.owner.open();
          await args.migrate(client);
          args.signal?.throwIfAborted();
          return client;
        } catch (error: unknown) {
          await args.owner.close();
          throw error;
        }
      },
    });
  try {
    return await open();
  } catch (error: unknown) {
    await args.owner.close();
    args.signal?.throwIfAborted();
    if (!isSqlOwnerWipeWorthyError(error)) throw error;
    await args.owner.resetStore();
    return open();
  }
}
