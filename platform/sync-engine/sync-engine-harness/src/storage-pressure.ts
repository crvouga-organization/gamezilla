import { interceptSql } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqliteStorageFullError } from '@platform/sync-engine-shared/storage-full-error';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';

export type StoragePressureKind = 'sqliteFull' | 'tornTxnAfterStatement';

type ArmState = {
  readonly kind: StoragePressureKind;
  readonly at: number;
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

export function createStoragePressureController(
  recorder?: FaultRecorder
): StoragePressureController {
  const arms = new Map<string, ArmState>();
  function beforeWrite(clientId: string): void {
    const state = arms.get(clientId);
    const at = recorder?.count(clientId);
    if (at !== undefined) {
      if (at === 1)
        recorder?.visit('armStoragePressure', [clientId, 'sqliteFull'], false);
      recorder?.visit(
        'armStoragePressure',
        [clientId, 'tornTxnAfterStatement', at],
        false
      );
    }
    if (state === undefined || --state.remaining > 0) return;
    arms.delete(clientId);
    const full = state.kind === 'sqliteFull';
    recorder?.visit(
      'armStoragePressure',
      full ? [clientId, state.kind] : [clientId, state.kind, state.at],
      true
    );
    throw new SqliteStorageFullError(
      full ? 'harness: storage quota' : 'harness: torn transaction'
    );
  }

  return {
    arm(clientId, kind, afterStatements = 1) {
      const at = kind === 'sqliteFull' ? 1 : Math.max(1, afterStatements);
      arms.set(clientId, { kind, at, remaining: at });
    },
    clear(clientId) {
      if (clientId === undefined) arms.clear();
      else arms.delete(clientId);
    },
    wrap(clientId, inner) {
      return interceptSql(inner, async (statements, run, operation) => {
        if (operation === 'run')
          for (const _statement of statements) beforeWrite(clientId);
        return run();
      });
    },
  };
}
