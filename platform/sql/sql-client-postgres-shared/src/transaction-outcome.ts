import type { PoolClient } from './pg-types';

type Session = { query(text: string): Promise<unknown> };

export function assertCommitted(result: unknown): void {
  if (
    result !== null &&
    typeof result === 'object' &&
    'command' in result &&
    result.command === 'ROLLBACK'
  ) {
    throw new Error(
      'Postgres rolled back an aborted transaction instead of committing'
    );
  }
}

export async function commitPgSession(session: Session): Promise<void> {
  assertCommitted(await session.query('COMMIT'));
}

export class PgRollbackError extends AggregateError {
  constructor(original: unknown, rollback: unknown) {
    super(
      [original, rollback],
      'Postgres query failed and transaction rollback also failed'
    );
  }
}

export async function rollbackPgSession(
  session: Session,
  error: unknown
): Promise<never> {
  try {
    await session.query('ROLLBACK');
  } catch (rollbackError) {
    throw new PgRollbackError(error, rollbackError);
  }
  throw error;
}

export async function withPgSession<T>(
  client: PoolClient,
  fn: () => Promise<T>
): Promise<T> {
  let discard = false;
  try {
    return await fn();
  } catch (error) {
    discard = error instanceof PgRollbackError;
    throw error;
  } finally {
    client.release(discard || undefined);
  }
}
