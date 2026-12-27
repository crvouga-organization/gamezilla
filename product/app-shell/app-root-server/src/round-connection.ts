import { createLogger } from '@platform/logger-shared/logger';
import type {
  SqlClient,
  SqlTransactionMode,
} from '@platform/sql-client-shared/interface';
import type { PostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import type { Sql, Value } from '@platform/sql-shared/sql';

type OpenConnection = {
  readonly sqlClient: SqlClient;
  readonly ping: () => Promise<void>;
  readonly close: () => Promise<void>;
};

type RoundConnectionArgs = {
  readonly open: (onStatement: () => void) => Promise<OpenConnection>;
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
const CONNECTION_STATEMENT_BUDGET = 40;

type RunWithClient = <R>(work: (client: SqlClient) => Promise<R>) => Promise<R>;

function roundClient(
  dbScope: PostgresDbScope,
  withClient: RunWithClient,
  close: () => Promise<void>
): SqlClient & { readonly dbScope: PostgresDbScope } {
  return {
    dbScope,
    connect: () => withClient((client) => client.connect()),
    disconnect: close,
    query: <T extends Record<string, unknown>>(query: Sql<T>) =>
      withClient((client) => client.query(query)),
    run: (query: Sql<unknown>) => withClient((client) => client.run(query)),
    transaction: <T>(
      fn: (tx: SqlClient) => Promise<T>,
      mode?: SqlTransactionMode
    ) => withClient((client) => client.transaction(fn, mode)),
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => ({
      query: (params?: Value[]) =>
        withClient((client) => client.prepare(query).query(params)),
      run: (params?: Value[]) =>
        withClient((client) => client.prepare(query).run(params)),
    }),
  };
}

async function closeConnectionSafely(
  held: Promise<OpenConnection>,
  now: () => number
): Promise<void> {
  try {
    await (await held).close();
  } catch (error: unknown) {
    createLogger({ name: 'outbox-round-connection', now }).warn(
      'scheduled round connection did not close',
      { error }
    );
  }
}

async function pingOrClose(
  held: Promise<OpenConnection> | undefined,
  close: () => Promise<void>
): Promise<void> {
  if (held === undefined) return;
  try {
    await (await held).ping();
  } catch {
    await close();
  }
}

async function openPinged(
  args: RoundConnectionArgs,
  onStatement: () => void
): Promise<OpenConnection> {
  const connection = await args.open(onStatement);
  await connection.ping().catch(() => undefined);
  return connection;
}

export async function withRoundConnection<T>(
  args: RoundConnectionArgs,
  round: Round<T>
): Promise<T> {
  let deliveries = 0;
  let statements = 0;
  let inFlight = 0;
  let current: Promise<OpenConnection> | undefined;
  let closing: Promise<void> | undefined;
  const onStatement = (): void => {
    statements += 1;
  };
  const close = async (): Promise<void> => {
    const held = current;
    if (held === undefined) return;
    current = undefined;
    deliveries = 0;
    statements = 0;
    const finishing = closeConnectionSafely(held, args.now);
    closing = finishing;
    try {
      await finishing;
    } finally {
      if (closing === finishing) closing = undefined;
    }
  };
  const withClient: RunWithClient = async (work) => {
    if (inFlight === 0 && statements >= CONNECTION_STATEMENT_BUDGET)
      await close();
    if (closing !== undefined) await closing;
    inFlight += 1;
    try {
      const attempt = (current ??= openPinged(args, onStatement));
      let client: SqlClient;
      try {
        client = (await attempt).sqlClient;
      } catch (error) {
        if (current === attempt) current = undefined;
        throw error;
      }
      return await work(client);
    } finally {
      inFlight -= 1;
    }
  };
  const db = roundClient(args.dbScope, withClient, close);
  const pause = async (ms: number): Promise<void> => {
    await args.wait(ms);
    if (statements >= CONNECTION_STATEMENT_BUDGET) await close();
    else await pingOrClose(current, close);
  };
  try {
    return await round(db, pause, async (processed) => {
      deliveries += processed;
      if (
        deliveries >= ROUND_DELIVERY_BATCH_SIZE ||
        statements >= CONNECTION_STATEMENT_BUDGET
      )
        await close();
    });
  } finally {
    await close();
  }
}
