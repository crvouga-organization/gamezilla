import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { ident } from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const AT = '2026-11-15T16:33:00.605Z';
const UPLOAD = {
  mutations: [
    {
      id: 'save-1',
      name: 'save',
      args: '{}',
      clientId: 'phone',
      seq: 1,
      createdAt: AT,
      originTraceparent: null,
    },
  ],
};

const SYNC_TABLE_NAMES = [
  'sync_engine_mutations_applied',
  'sync_engine_known_mutations',
  'sync_engine_write_rejections',
  'sync_engine_topic_seq',
  'sync_engine_observability_events',
  'sync_engine_receipt_checks',
  'sync_engine_operations',
  'sync_engine_operation_steps',
  'sync_engine_external_events',
  'sync_engine_blobs',
  'sync_engine_blob_chunks',
  'sync_engine_blob_refs',
] as const;

function syncTablesMatchSchema(): boolean {
  const declared = Object.keys(syncEngineServerSchema._declared.tables).sort();
  const listed = [...SYNC_TABLE_NAMES].sort();
  return (
    declared.length === listed.length &&
    declared.every((name, index) => name === listed[index])
  );
}

async function clearSyncTables(db: SqlClient): Promise<void> {
  if (!syncTablesMatchSchema()) {
    throw new Error('SYNC_TABLE_NAMES drifted from syncEngineServerSchema');
  }
  await db.transaction(async (tx) => {
    for (const table of SYNC_TABLE_NAMES) {
      await tx.run(sql`DELETE FROM ${ident(table)}`);
    }
  });
}

function wrapConflictingTransactions(
  db: SqlClient,
  nextFailure: () => unknown
): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    prepare: (q) => db.prepare(q),
    transaction: (fn) =>
      db.transaction(async (tx) => {
        const failure = nextFailure();
        const value = await fn(tx);
        if (failure !== undefined) throw failure;
        return value;
      }),
  };
}

const ALICE = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: 'alice',
  isAnon: false,
};

export async function conflictHost(
  failures: readonly unknown[],
  afterCommit?: () => Promise<void>,
  wrapClient = (client: SqlClient) => client,
  readAuth?: (db: SqlClient) => Promise<unknown>
) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  let currentFailures = failures;
  let attempts = 0;
  let committed = 0;
  let ids = 0;
  const wrapper = wrapConflictingTransactions(db, () => {
    const attempt = attempts++;
    return currentFailures[attempt];
  });
  const client = wrapClient(wrapper);
  const app = createSyncApp({
    resolveAuth: async (_request, authDb) => {
      if (authDb !== undefined) await readAuth?.(authDb);
      return ALICE;
    },
    getSql: () => client,
    queries: {},
    mutations: mutationRegistry([
      defineMutation({ name: 'save', args: z.object({}), async run() {} }),
    ]),
    now: () => Date.parse(AT),
    createId: () => `id-${++ids}`,
    onCommittedMutations: async () => {
      committed++;
      await afterCommit?.();
    },
  });
  app.onError((_error, c) => c.text('Internal Server Error', 500));
  return {
    db,
    attempts: () => attempts,
    committed: () => committed,
    reset: async (nextFailures: readonly unknown[]) => {
      currentFailures = nextFailures;
      attempts = 0;
      committed = 0;
      ids = 0;
      await clearSyncTables(db);
    },
    post: () =>
      app.request('http://example.test/mutations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        },
        body: JSON.stringify(UPLOAD),
      }),
  };
}
