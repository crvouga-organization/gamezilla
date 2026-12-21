import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';

import { SqliteStorageFullError } from '@pkgs/sync-engine-shared-ts/storage-full-error';

export type StoragePressureKind = 'sqliteFull' | 'tornTxnAfterStatement';

type ArmState = {
  readonly kind: StoragePressureKind;
  remaining: number;
};

export type StoragePressureController = {
  readonly arm: (
    clientId: string,
    kind: StoragePressureKind,
    afterStatements?: number
  ) => void;
  readonly clear: (clientId?: string) => void;
  readonly wrap: (clientId: string, inner: SqlClient) => SqlClient;
};

function invokeAfterStatement<T>(
  onStatement: () => void,
  operation: () => Promise<T>
): Promise<T> {
  try {
    onStatement();
    return operation();
  } catch (error) {
    return Promise.reject(
      error instanceof Error ? error : new Error(String(error))
    );
  }
}

function wrapBaseMethods(
  client: SqlClient,
  onStatement: () => void
): Omit<SqlClient, 'transaction'> {
  return {
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    query: (q) => client.query(q),
    run: (q) => invokeAfterStatement(onStatement, () => client.run(q)),
    prepare: (query) => {
      const prepared = client.prepare(query);
      return {
        query: (params) => prepared.query(params),
        run: (params) =>
          invokeAfterStatement(onStatement, () => prepared.run(params)),
      };
    },
  };
}

function wrapTx(tx: SqlClient, onStatement: () => void): SqlClient {
  return {
    ...wrapBaseMethods(tx, onStatement),
    transaction: (fn) => tx.transaction(fn),
  };
}

function wrapRootClient(inner: SqlClient, onStatement: () => void): SqlClient {
  return {
    ...wrapBaseMethods(inner, onStatement),
    transaction: (fn) =>
      inner.transaction((tx) => {
        try {
          return fn(wrapTx(tx, onStatement));
        } catch (error) {
          return Promise.reject(
            error instanceof Error ? error : new Error(String(error))
          );
        }
      }),
  };
}

function applyStoragePressure(
  arms: Map<string, ArmState>,
  clientId: string
): void {
  const state = arms.get(clientId);
  if (state === undefined) return;
  if (state.kind === 'sqliteFull') {
    arms.delete(clientId);
    throw new SqliteStorageFullError('harness: storage quota');
  }
  if (state.kind === 'tornTxnAfterStatement') {
    state.remaining -= 1;
    if (state.remaining <= 0) {
      arms.delete(clientId);
      throw new SqliteStorageFullError('harness: torn transaction');
    }
  }
}

export function createStoragePressureController(): StoragePressureController {
  const arms = new Map<string, ArmState>();

  return {
    arm(clientId, kind, afterStatements = 1) {
      arms.set(clientId, {
        kind,
        remaining:
          kind === 'tornTxnAfterStatement' ? Math.max(1, afterStatements) : 0,
      });
    },
    clear(clientId) {
      if (clientId === undefined) {
        arms.clear();
        return;
      }
      arms.delete(clientId);
    },
    wrap(clientId, inner) {
      return wrapRootClient(inner, () => applyStoragePressure(arms, clientId));
    },
  };
}
