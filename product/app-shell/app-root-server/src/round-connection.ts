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

type RoundConnectionState = {
  readonly args: RoundConnectionArgs;
  current: Promise<OpenConnection> | undefined;
  closing: Promise<void> | undefined;
  deliveries: number;
  statements: number;
  inFlight: number;
};

async function closeConnection(state: RoundConnectionState): Promise<void> {
  const held = state.current;
  if (held === undefined) return;
  state.current = undefined;
  state.deliveries = 0;
  state.statements = 0;
  const finishing = closeConnectionSafely(held, state.args.now);
  state.closing = finishing;
  try {
    await finishing;
  } finally {
    if (state.closing === finishing) state.closing = undefined;
  }
}

async function withRoundClient<R>(
  state: RoundConnectionState,
  work: (client: SqlClient) => Promise<R>
): Promise<R> {
  if (state.inFlight === 0 && state.statements >= CONNECTION_STATEMENT_BUDGET)
    await closeConnection(state);
  if (state.closing !== undefined) await state.closing;
  state.inFlight += 1;
  try {
    const onStatement = (): void => {
      state.statements += 1;
    };
    const attempt = (state.current ??= openPinged(state.args, onStatement));
    let client: SqlClient;
    try {
      client = (await attempt).sqlClient;
    } catch (error) {
      if (state.current === attempt) state.current = undefined;
      throw error;
    }
    return await work(client);
  } finally {
    state.inFlight -= 1;
  }
}

async function pauseAfterWait(
  state: RoundConnectionState,
  ms: number
): Promise<void> {
  await state.args.wait(ms);
  if (state.statements >= CONNECTION_STATEMENT_BUDGET)
    await closeConnection(state);
  else await pingOrClose(state.current, () => closeConnection(state));
}

async function afterBatch(
  state: RoundConnectionState,
  processed: number
): Promise<void> {
  state.deliveries += processed;
  if (
    state.deliveries >= ROUND_DELIVERY_BATCH_SIZE ||
    state.statements >= CONNECTION_STATEMENT_BUDGET
  )
    await closeConnection(state);
}

export async function withRoundConnection<T>(
  args: RoundConnectionArgs,
  round: Round<T>
): Promise<T> {
  const state: RoundConnectionState = {
    args,
    current: undefined,
    closing: undefined,
    deliveries: 0,
    statements: 0,
    inFlight: 0,
  };
  const close = (): Promise<void> => closeConnection(state);
  const db = roundClient(
    args.dbScope,
    (work) => withRoundClient(state, work),
    close
  );
  try {
    return await round(
      db,
      (ms) => pauseAfterWait(state, ms),
      (processed) => afterBatch(state, processed)
    );
  } finally {
    await close();
  }
}
