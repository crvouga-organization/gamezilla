import type {
  PgTextQuery,
  Pool,
  PoolClient,
  PoolConnectCallback,
  QueryResult,
} from './pg-types';
import { PgRollbackError } from './transaction-outcome';

type QueryConfig = { readonly text: string; readonly values?: unknown[] };
type Callback = (
  error: Error | undefined,
  result: QueryResult | undefined
) => void;

function statement(input: unknown, values: unknown): QueryConfig | undefined {
  if (typeof input === 'string') return withValues(input, values);
  if (
    values !== undefined ||
    input === null ||
    typeof input !== 'object' ||
    !('text' in input) ||
    typeof input.text !== 'string'
  )
    return undefined;
  if (Object.keys(input).some((key) => key !== 'text' && key !== 'values'))
    return undefined;
  return withValues(input.text, 'values' in input ? input.values : undefined);
}

function withValues(text: string, values: unknown): QueryConfig | undefined {
  if (values === undefined) return { text };
  return Array.isArray(values) ? { text, values } : undefined;
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

export function adaptPgQuery(run: PgTextQuery) {
  function query(input: string | QueryConfig, callback: Callback): void;
  function query(
    text: string,
    values: unknown[] | undefined,
    callback: Callback
  ): void;
  function query(input: QueryConfig): Promise<QueryResult>;
  function query(text: string, values?: unknown[]): Promise<QueryResult>;
  function query(...args: unknown[]): Promise<QueryResult> | undefined {
    const callback = args.at(-1);
    const notify = typeof callback === 'function';
    if (notify) args.pop();
    const request = args.length <= 2 ? statement(args[0], args[1]) : undefined;
    const result = request
      ? dispatch(run, request)
      : Promise.reject<QueryResult>(new TypeError('Unsupported pinned query'));
    if (!notify) return result;
    void result.then(
      (value) => callback(undefined, value),
      (error: unknown) => callback(toError(error), undefined)
    );
    return undefined;
  }
  return query;
}

function dispatch(
  run: PgTextQuery,
  { text, values }: QueryConfig
): Promise<QueryResult> {
  try {
    return values === undefined ? run(text) : run(text, values);
  } catch (error) {
    return Promise.reject(error);
  }
}

export function serialPgQuery(query: PgTextQuery): PgTextQuery {
  let tail = Promise.resolve();
  let failed: PgRollbackError | undefined;
  return (text, values) => {
    const result = tail.then(() => {
      if (failed) throw failed;
      return query(text, values);
    });
    tail = result.then(
      () => undefined,
      (error: unknown) => {
        if (error instanceof PgRollbackError) failed = error;
      }
    );
    return result;
  };
}

export function leasePgQuery(run: PgTextQuery, release: PoolClient['release']) {
  let released = false;
  let pending = 0;
  let discard: Error | boolean | undefined;
  async function execute(text: string, values?: unknown[]) {
    if (released) throw new Error('Postgres session released');
    pending += 1;
    try {
      return await run(text, values);
    } catch (error) {
      if (error instanceof PgRollbackError) discard ||= true;
      throw error;
    } finally {
      pending -= 1;
      if (released && pending === 0) release(discard);
    }
  }
  return {
    query: adaptPgQuery(execute),
    release(reason?: Error | boolean) {
      if (released) return;
      released = true;
      discard ||= reason;
      if (pending === 0) release(discard);
    },
  };
}

export function connectPoolAsync(
  checkout: () => Promise<PoolClient>
): Pool['connect'] {
  function connect(): Promise<PoolClient>;
  function connect(callback: PoolConnectCallback): void;
  function connect(
    callback?: PoolConnectCallback
  ): Promise<PoolClient> | undefined {
    if (typeof callback === 'function') {
      void checkout().then(
        (client) =>
          callback(undefined, client, (reason) => client.release(reason)),
        (error: unknown) => callback(toError(error), undefined, () => undefined)
      );
      return undefined;
    }
    return checkout();
  }
  return connect;
}
