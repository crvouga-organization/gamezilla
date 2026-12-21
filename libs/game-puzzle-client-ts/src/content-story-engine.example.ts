import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';

export const STORY_ME = '0a000000-0000-4000-8000-00000000000a';
export const STORY_NOW = 1_700_000_000_000;
export const DAY_MS = 86_400_000;

type Row = Record<string, unknown>;

/** What a query finds on the device: its rows, or null while it is read. */
export type StoryTables = Readonly<
  Record<string, (values: readonly unknown[]) => readonly Row[] | null>
>;

export type StoryEngineOptions = {
  readonly tables?: StoryTables | undefined;
  readonly online?: boolean | undefined;
};

function isRowList<T extends Row>(rows: readonly Row[]): rows is readonly T[] {
  return rows.every((row) => typeof row === 'object' && row !== null);
}

function foundRows<T extends Row>(
  tables: StoryTables,
  statement: Sql<T>
): readonly T[] | null {
  const table = /\bFROM\s+(\w+)/i.exec(statement.sql)?.[1] ?? '';
  const read = tables[table];
  const rows = read === undefined ? [] : read(statement.values);
  if (rows === null) return null;
  if (!isRowList<T>(rows)) throw new Error('story rows must be records');
  return rows;
}

function unused(): never {
  throw new Error('This story never calls that part of the sync engine');
}

const nothing = {
  getSnapshot: () => [],
  getHydrated: () => true,
  subscribe: () => () => undefined,
};

/** A device that already holds `tables`, and answers every other read empty. */
export function storyEngine(options: StoryEngineOptions = {}): SyncEngine {
  const status = {
    ...INITIAL_SYNC_STATUS,
    online: options.online !== false,
  };
  const engine: SyncEngine = {
    db: {
      connect: async () => undefined,
      disconnect: async () => undefined,
      query: async (statement) => [
        ...(foundRows(options.tables ?? {}, statement) ?? []),
      ],
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
      transaction: (body) => body(engine.db),
      prepare: unused,
    },
    watch: (statement) => {
      const rows = foundRows(options.tables ?? {}, statement);
      return {
        getSnapshot: () => rows ?? [],
        getHydrated: () => rows !== null,
        subscribe: () => () => undefined,
      };
    },
    openQuery: unused,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unused,
    subscribeQueries: () => ({
      ready: Promise.resolve(true),
      unsubscribe: () => undefined,
    }),
    status: { getSnapshot: () => status, subscribe: () => () => undefined },
    mutationOutcome: unused,
    mutationFeedback: () => nothing,
    listRejections: async () => [],
    unheardRefusals: () => nothing,
    pendingMutationCount: async () => 0,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unused,
    blobs: { put: unused },
    cancelUnacceptedMutation: unused,
    registerMutationDrain: () => () => undefined,
  };
  return engine;
}

/** The device's own account, with the session that proves it. */
export function storyAccount() {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, STORY_ME);
  store.setValue(SESSION_TOKEN_KEY, 'story-session');
  return store;
}
