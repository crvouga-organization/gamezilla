import type { Logger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { HarnessOpfsStore } from '@platform/sql-client-sqlite-web-shared/harness-opfs-sql-owner';
import { createHarnessOpfsSqlOwner } from '@platform/sql-client-sqlite-web-shared/harness-opfs-sql-owner';
import { createMemorySqlOwner } from '@platform/sql-client-sqlite-web-shared/memory-sql-owner';
import type { SqlOwner } from '@platform/sql-client-sqlite-web-shared/sql-owner';
import {
  isSqlOwnerCapacityError,
  isSqlOwnerWipeWorthyError,
} from '@platform/sql-client-sqlite-web-shared/sql-owner';
import type { SqlClientWebState } from './types';
import { HARNESS_DB_NAME, requireStore } from './types';

type SnapshotExporter = SqlClient & {
  exportDatabaseBytes: () => Uint8Array;
};

type SnapshotImporter = SqlClient & {
  importDatabaseBytes: (bytes: Uint8Array) => void;
};

function isSnapshotExporter(client: SqlClient): client is SnapshotExporter {
  return (
    'exportDatabaseBytes' in client &&
    typeof client.exportDatabaseBytes === 'function'
  );
}

function isSnapshotImporter(client: SqlClient): client is SnapshotImporter {
  return (
    'importDatabaseBytes' in client &&
    typeof client.importDatabaseBytes === 'function'
  );
}

export function persistImage(
  state: SqlClientWebState,
  client: SqlClient
): void {
  if (!isSnapshotExporter(client)) return;
  requireStore(state).image = client.exportDatabaseBytes();
}

function memoryBackedOwner(store: HarnessOpfsStore, logger: Logger): SqlOwner {
  const inner = createMemorySqlOwner({ dbName: HARNESS_DB_NAME, logger });
  return {
    open: async () => {
      const client = await inner.open();
      const image = store.image;
      if (image !== null && isSnapshotImporter(client)) {
        client.importDatabaseBytes(image);
      }
      return client;
    },
    close: () => inner.close(),
    release: () => inner.release(),
    resetStore: async () => {
      store.image = null;
      store.corrupt = false;
      await inner.resetStore();
    },
  };
}

function needsAnotherHandle({ paths, capacity }: HarnessOpfsStore): boolean {
  return !paths.has(HARNESS_DB_NAME) && paths.size >= capacity;
}

function recordOpfsFault(
  state: SqlClientWebState,
  fault: 'corruptStore' | 'fillPool',
  fired: boolean
): void {
  state.faults.visit(fault, [], fired, {
    phase: state.appliedEpoch > 0 ? 'recovery' : undefined,
  });
}

async function openOpfs(
  state: SqlClientWebState,
  owner: SqlOwner
): Promise<SqlClient> {
  const store = requireStore(state);
  const full = needsAnotherHandle(store);
  if (state.faults.count('openOpfs') === 1 && !store.corrupt) {
    recordOpfsFault(state, 'corruptStore', false);
    if (!full) recordOpfsFault(state, 'fillPool', false);
  }
  try {
    return await owner.open();
  } catch (error: unknown) {
    if (store.corrupt && isSqlOwnerWipeWorthyError(error))
      recordOpfsFault(state, 'corruptStore', true);
    else if (full && store.capacity > 0 && isSqlOwnerCapacityError(error))
      recordOpfsFault(state, 'fillPool', true);
    throw error;
  }
}

export function createTabOwner(
  state: SqlClientWebState,
  logger: Logger
): SqlOwner {
  const store = requireStore(state);
  const inner =
    state.backend === 'emulates-sqlite'
      ? memoryBackedOwner(store, logger)
      : createHarnessOpfsSqlOwner({ dbName: HARNESS_DB_NAME, store, logger });
  return {
    open: () =>
      state.backend === 'emulates-sqlite'
        ? inner.open()
        : openOpfs(state, inner),
    close: () => inner.close(),
    release: () => inner.release(),
    resetStore: async () => {
      state.wipes += 1;
      if (state.backend !== 'web-harness-opfs' || !store.corrupt)
        state.readableWipes += 1;
      await inner.resetStore();
    },
  };
}
