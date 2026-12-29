import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';

export const STORY_ME = '0a000000-0000-4000-8000-00000000000a';
export const STORY_NOW = Date.UTC(2026, 11, 22, 12);
export const DAY_MS = 86_400_000;

type Row = Record<string, unknown>;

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

const FROM_TABLE = /\bFROM\s+(\w+)/i;

function withoutInnerQueries(statement: string): string {
  let depth = 0;
  let outer = '';
  for (const character of statement) {
    if (character === ')') depth -= 1;
    if (depth === 0) outer += character;
    if (character === '(') depth += 1;
  }
  return outer;
}

function tableOf(statement: string): string {
  const from =
    FROM_TABLE.exec(withoutInnerQueries(statement)) ??
    FROM_TABLE.exec(statement);
  return from?.[1] ?? '';
}

function foundRows<T extends Row>(
  tables: StoryTables,
  statement: Sql<T>
): readonly T[] | null {
  const read = tables[tableOf(statement.sql)];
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

export function storyAccount() {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  store.setValue(LAST_LOCAL_ACCOUNT_ID_KEY, STORY_ME);
  store.setValue(SESSION_TOKEN_KEY, 'story-session');
  return store;
}
