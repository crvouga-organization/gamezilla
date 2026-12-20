import type { SqlClient, SqlTransactionMode } from './interface';
import {
  propagateRequestMeta,
  RETRIES_CONFLICTS_SYMBOL,
} from './statement-cache';
import { isTransientConflict } from './transient-conflict';

export const CONFLICT_RETRY_ATTEMPTS = 6;
const BASE_BACKOFF_MS = 25;
const MAX_BACKOFF_MS = 400;

export type ConflictBackoff = {
  readonly wait: (ms: number) => Promise<void>;
  readonly random: () => number;
  readonly now?: () => number;
};

export function backoffWindowMs(attempt: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (attempt - 1));
}

const RETRYING = RETRIES_CONFLICTS_SYMBOL;

function retriesConflicts(client: SqlClient): boolean {
  return Reflect.get(client, RETRYING) === true;
}

export async function withConflictRetry<T>(
  work: () => Promise<T>,
  backoff?: ConflictBackoff
): Promise<T> {
  for (let attempt = 1; attempt < CONFLICT_RETRY_ATTEMPTS; attempt += 1) {
    const started = backoff?.now?.();
    try {
      return await work();
    } catch (error) {
      if (!isTransientConflict(error)) throw error;
      if (backoff !== undefined) {
        const elapsed =
          started === undefined
            ? 0
            : Math.max(0, (backoff.now?.() ?? started) - started);
        const jitter = Math.floor(backoff.random() * backoffWindowMs(attempt));
        await backoff.wait(Math.min(MAX_BACKOFF_MS, elapsed + jitter));
      }
    }
  }
  return work();
}

export async function retryConflictingTransaction<T>(
  db: SqlClient,
  body: (tx: SqlClient) => Promise<T>,
  mode?: SqlTransactionMode
): Promise<T> {
  if (retriesConflicts(db)) return db.transaction(body, mode);
  return withConflictRetry(() => db.transaction(body, mode));
}

export function retryingConflicts(
  client: SqlClient,
  backoff: ConflictBackoff
): SqlClient {
  const retrying: SqlClient = {
    ...('dbScope' in client && client.dbScope !== undefined
      ? { dbScope: client.dbScope }
      : {}),
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    query: (query) => client.query(query),
    run: (query) => client.run(query),
    prepare: (query) => client.prepare(query),
    transaction: (fn, mode) =>
      withConflictRetry(
        () =>
          client.transaction(
            (tx) => fn(propagateRequestMeta(client, tx)),
            mode
          ),
        backoff
      ),
  };
  return propagateRequestMeta(
    client,
    Object.assign(retrying, { [RETRYING]: true as const })
  );
}

export function timerBackoff(input: {
  readonly setTimeout: (fn: () => void, ms: number) => unknown;
  readonly random: () => number;
  readonly now?: () => number;
}): ConflictBackoff {
  return {
    wait: (ms) =>
      new Promise<void>((resolve) => {
        input.setTimeout(resolve, ms);
      }),
    random: input.random,
    ...(input.now && { now: input.now }),
  };
}
