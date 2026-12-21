import { createLogger } from '@pkgs/logger-shared-ts/logger';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { PostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import type { Sql, Value } from '@pkgs/sql-root-shared-ts/sql';

type OpenConnection = {
  readonly sqlClient: SqlClient;
  readonly ping: () => Promise<void>;
  readonly close: () => Promise<void>;
};

type RoundConnectionArgs = {
  readonly open: () => Promise<OpenConnection>;
  readonly dbScope: PostgresDbScope;
  readonly wait: (ms: number) => Promise<void>;
  readonly now: () => number;
};

type Round<T> = (
  db: SqlClient,
  pause: (ms: number) => Promise<void>,
  afterBatch: (processed: number) => Promise<void>
) => Promise<T>;

export const ROUND_DELIVERY_BATCH_SIZE = 4;

function roundClient(
  dbScope: PostgresDbScope,
  connected: () => Promise<SqlClient>,
  close: () => Promise<void>
): SqlClient & { readonly dbScope: PostgresDbScope } {
  return {
    dbScope,
    connect: async () => (await connected()).connect(),
    disconnect: close,
    query: async <T extends Record<string, unknown>>(query: Sql<T>) =>
      (await connected()).query(query),
    run: async (query: Sql<unknown>) => (await connected()).run(query),
    transaction: async <T>(
      fn: (tx: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ) => (await connected()).transaction(fn, mode),
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => ({
      query: async (params?: Value[]) =>
        (await connected()).prepare(query).query(params),
      run: async (params?: Value[]) =>
        (await connected()).prepare(query).run(params),
    }),
  };
}

export async function withRoundConnection<T>(
  args: RoundConnectionArgs,
  round: Round<T>
): Promise<T> {
  let deliveries = 0;
  let current: Promise<OpenConnection> | undefined;
  const connected = async (): Promise<SqlClient> => {
    current ??= args.open();
    return (await current).sqlClient;
  };
  const close = async (): Promise<void> => {
    const closing = current;
    if (closing === undefined) return;
    current = undefined;
    deliveries = 0;
    try {
      await (await closing).close();
    } catch (error: unknown) {
      createLogger({ name: 'outbox-round-connection', now: args.now }).warn(
        'scheduled round connection did not close',
        { error }
      );
    }
  };
  const db = roundClient(args.dbScope, connected, close);
  const closeIfDead = async (): Promise<void> => {
    const held = current;
    if (held === undefined) return;
    try {
      await (await held).ping();
    } catch {
      await close();
    }
  };
  const pause = async (ms: number): Promise<void> => {
    await args.wait(ms);
    await closeIfDead();
  };
  try {
    return await round(db, pause, async (processed) => {
      deliveries += processed;
      if (deliveries >= ROUND_DELIVERY_BATCH_SIZE) await close();
    });
  } finally {
    await close();
  }
}
