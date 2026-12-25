import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { IndexTimeoutResetError } from '@platform/db-indexes-postgres-shared/index-timeout';
import type { Logger } from '@platform/logger-shared/logger';
import {
  isPostgresTransientMigrateError,
  transientMigrateRetryReason,
} from '@product/infra-database-server/migrate-transient-errors';
import { remainingMigrationMs } from './index-deadline';

const MIGRATE_RETRY_DELAYS_MS = [
  0, 500, 1_500, 3_000, 8_000, 15_000, 30_000, 60_000,
] as const;
const MAX_ERROR_DETAILS = 8;

function sleepWithTimers(
  ms: number,
  retryTimers: Pick<Timers, 'setTimeout'>
): Promise<void> {
  return new Promise((resolve) => {
    retryTimers.setTimeout(resolve, ms);
  });
}

function readErrorCode(error: Error): string | undefined {
  if (!('code' in error)) return undefined;
  return typeof error.code === 'string' && error.code.length > 0
    ? error.code
    : undefined;
}

function formatSingleErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = readErrorCode(error);
  const head = code === undefined ? error.name : `${error.name} [${code}]`;
  return error.message.length > 0 ? `${head}: ${error.message}` : head;
}

export type MigrateErrorDetail = {
  readonly summary: string;
  readonly context: Record<string, string>;
};

export function formatMigrateErrorDetail(error: unknown): MigrateErrorDetail {
  if (!(error instanceof Error)) {
    const message = String(error);
    return { summary: message, context: { errorMessage: message } };
  }
  const code = readErrorCode(error);
  const baseSummary = formatSingleErrorSummary(error);
  const context: Record<string, string> = {
    errorName: error.name,
    errorMessage: error.message,
    ...(code === undefined ? {} : { errorCode: code }),
  };
  if (error instanceof AggregateError && error.errors.length > 0) {
    const nested = error.errors
      .slice(0, MAX_ERROR_DETAILS)
      .map((entry) => formatSingleErrorSummary(entry))
      .join('; ');
    context['nestedErrors'] = nested;
    return { summary: `${baseSummary} (${nested})`, context };
  }
  if (error.cause !== undefined) {
    const cause = formatSingleErrorSummary(error.cause);
    context['errorCause'] = cause;
    return { summary: `${baseSummary} (cause: ${cause})`, context };
  }
  return { summary: baseSummary, context };
}

export async function disconnectAfterFailure(
  close: () => Promise<void>,
  error: unknown,
  operation: string
): Promise<never> {
  try {
    await close();
  } catch (closeError: unknown) {
    if (closeError === error) throw error;
    throw new AggregateError(
      [error, closeError],
      `${operation} failed and closing its Postgres connection also failed`
    );
  }
  throw error;
}

export type MigrateRetryDeps = {
  readonly log: Logger;
  readonly clock: Clock;
  readonly timers: Pick<Timers, 'setTimeout'>;
  readonly deadline: number;
  readonly operation: string;
  readonly onExhausted?: (lastError: unknown) => never;
};

export async function runWithMigrateRetries<T>(
  deps: MigrateRetryDeps,
  runAttempt: () => Promise<T>
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MIGRATE_RETRY_DELAYS_MS.length; attempt++) {
    const delayMs = MIGRATE_RETRY_DELAYS_MS[attempt] ?? 0;
    remainingMigrationMs(deps.clock, deps.deadline - delayMs);
    if (delayMs > 0) {
      const detail = formatMigrateErrorDetail(lastError);
      deps.log.warn(
        `Postgres ${transientMigrateRetryReason(lastError)} — retrying ${deps.operation}`,
        { attempt: attempt + 1, delayMs, ...detail.context }
      );
      await sleepWithTimers(delayMs, deps.timers);
    }
    try {
      remainingMigrationMs(deps.clock, deps.deadline);
      return await runAttempt();
    } catch (error: unknown) {
      lastError = error;
      if (
        error instanceof IndexTimeoutResetError ||
        !isPostgresTransientMigrateError(error)
      ) {
        throw error;
      }
    }
  }

  if (deps.onExhausted !== undefined) {
    return deps.onExhausted(lastError);
  }
  const detail = formatMigrateErrorDetail(lastError);
  assert.fail(`${deps.operation} failed after transient-error retries`, {
    summary: detail.summary,
    ...detail.context,
  });
}
