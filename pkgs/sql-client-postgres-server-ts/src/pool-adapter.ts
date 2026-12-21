import type {
  Pool,
  PoolClient,
  PoolConnectCallback,
  QueryResult,
} from '@pkgs/sql-client-postgres-shared-ts/pg-types';

export type PinnedQuery = (
  text: string,
  values?: unknown[]
) => Promise<QueryResult>;

export type { PoolConnectCallback };

export function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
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
