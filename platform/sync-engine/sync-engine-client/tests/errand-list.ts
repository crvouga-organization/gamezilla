import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { join } from '@platform/sql-shared/sql';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import {
  applyFullMerge,
  denyScope,
  type MergeApplierDeps,
} from '@platform/sync-engine-client/merge';
import { markOptimisticPeerRowsPresent } from '@platform/sync-engine-client/optimistic-peer-rows';
import { buildSweepRequests } from '@platform/sync-engine-client/subscription-cache-keys';
import { createSweepEntry } from '@platform/sync-engine-client/subscription-pending';
import { applySweepResponses } from '@platform/sync-engine-client/subscription-runtime-sweep';
import {
  bookmarkToken,
  markBefore,
} from '@platform/sync-engine-shared/bookmark';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type {
  QueryRequestItem,
  QueryResponse,
  QueryRow,
} from '@platform/sync-engine-shared/v2';
import { DEFAULT_RETENTION_LIMITS } from '@platform/sync-engine-snapshots-client/result-retention';
import { createScopeActivity } from '@platform/sync-engine-snapshots-client/scope-activity';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

const LIST = 'errands';

export const localSchema = {
  domainSchema: registerTables([
    defineTable({
      domain: 'errands',
      name: 'errands',
      columns: { state: 'text' },
    }),
  ]),
  cacheTableNames: ['errands'],
};

const errands = defineQuery({
  hydrates: ['errands'],
  name: LIST,
  bookmark: {
    next: ({ errands: rows = [] }, isWhole) =>
      isWhole ? markBefore({ settled: rows, keep: 1 }) : null,
    async open({ db }) {
      const rows = await db.query(
        sql`SELECT id FROM errands WHERE state = ${'open'} ORDER BY id`
      );
      return rows.map((row) => String(row['id']));
    },
  },
  async run({ db, bookmark }) {
    if (bookmark === undefined)
      return {
        errands: await db.query(
          sql`SELECT * FROM errands WHERE deleted_at IS NULL ORDER BY id`
        ),
      };
    const { mark, open } = bookmark;
    const named: readonly string[] = open.length === 0 ? [''] : open;
    return {
      errands: await db.query(sql`
        SELECT * FROM errands
        WHERE deleted_at IS NULL
          AND (created_at >= ${mark} OR state = ${'open'} OR id IN (${join(named)}))
        ORDER BY id`),
    };
  },
});

export const day = (n: number): string =>
  `2026-01-${String(n).padStart(2, '0')}T00:00:00.000Z`;

export const errand = (
  id: string,
  created: string,
  state: 'open' | 'done' = 'done'
): QueryRow => ({
  id,
  state,
  created_at: created,
  updated_at: created,
  deleted_at: null,
});

export const token = (mark: string): string =>
  bookmarkToken({ mark, changesBehind: '0' });

export type Phone = Awaited<ReturnType<typeof openPhone>>;

type Db = SqlClientImplEmulatesSqlite;

function mergeDeps(db: Db, actorId: string): MergeApplierDeps {
  return {
    db,
    registry: {},
    bus: createTableChangeBus(),
    clientId: 'phone',
    env: {
      actorId,
      deviceId: 'phone',
      accountId: actorId,
      isAnon: false,
      now: () => new Date(day(20)),
      createId: () => 'id',
    },
  };
}

function sweepContext(
  db: Db,
  actorId: string,
  askAgain: (scope: string) => void
) {
  return {
    db,
    queryRegistry: { errands },
    postQueries: async () => {
      throw new Error('nothing is asked twice here');
    },
    getMergeDeps: () => mergeDeps(db, actorId),
    onError: (error: unknown) => {
      throw error;
    },
    onSynced: () => undefined,
    ensureBusWatch: () => undefined,
    cleanScopes: new Set<string>(),
    isRunning: () => true,
    activity: createScopeActivity(),
    recordSources: () => undefined,
    pinnedScopes: () => new Set<string>(),
    retention: DEFAULT_RETENTION_LIMITS,
    askAgain,
  };
}

async function writeErrand(
  db: Db,
  { created_at: at, id, state }: QueryRow,
  change: 'waiting' | 'settled'
): Promise<void> {
  await db.run(sql`
    INSERT INTO errands (id, state, created_at, updated_at)
    VALUES (${String(id)}, ${String(state)}, ${String(at)}, ${String(at)})
  `);
  await db.run(sql`
    INSERT INTO sync_engine_optimistic_peer_rows (
      id, table_name, row_id, mutation_id, created_at, updated_at
    )
    VALUES (${`errands:${String(id)}`}, ${'errands'}, ${String(id)},
      ${'change'}, ${day(1)}, ${day(1)})
  `);
  if (change === 'waiting')
    await db.run(sql`
      INSERT INTO sync_engine_mutations (id, client_id, seq, name, args)
      VALUES (${'change'}, ${'phone'}, ${1}, ${'write'}, ${'{}'})
    `);
  markOptimisticPeerRowsPresent(db);
}

async function heldIds(db: Db): Promise<readonly string[]> {
  const rows = await db.query(
    sql<{
      id: string;
    }>`SELECT id FROM errands WHERE deleted_at IS NULL ORDER BY id`
  );
  return rows.map(({ id }) => id);
}

export async function openPhone(actorId = 'alice') {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await migrateLocalSchema(db, localSchema);
  const entry = createSweepEntry({ name: LIST, params: {} }, LIST);
  const askedAgain: string[] = [];
  const checkpoints = [0];
  const nextAnswer = (rows: readonly QueryRow[]) => {
    const tables = { errands: rows };
    const checkpoint = String(checkpoints.push(checkpoints.length) - 1);
    return { checkpoint, hash: hashQueryTables(tables), tables };
  };
  return {
    db,
    askedAgain,
    async asks(actor = actorId): Promise<QueryRequestItem | undefined> {
      const ctx = sweepContext(db, actor, () => undefined);
      const [request] = await buildSweepRequests(ctx, [entry]);
      return request;
    },
    answered: (
      asked: QueryRequestItem | undefined,
      rows: readonly QueryRow[],
      bookmark?: string
    ): Promise<void> => {
      const response: QueryResponse = {
        status: 'ok',
        ...nextAnswer(rows),
        ...(bookmark === undefined ? {} : { bookmark }),
      };
      return applySweepResponses({
        ctx: sweepContext(db, actorId, (scope) => askedAgain.push(scope)),
        active: [entry],
        gens: new Map([[LIST, entry.generation]]),
        responses: [response],
        ...(asked === undefined ? {} : { requests: [asked] }),
      });
    },
    async otherListAnswered(rows: readonly QueryRow[]): Promise<void> {
      await applyFullMerge(mergeDeps(db, actorId), {
        scopeHash: 'every-errand',
        ...nextAnswer(rows),
      });
    },
    refused: () =>
      denyScope(mergeDeps(db, actorId), {
        scopeHash: LIST,
        queryName: LIST,
        kind: 'entities',
      }),
    wrote: (row: QueryRow, change: 'waiting' | 'settled') =>
      writeErrand(db, row, change),
    holds: () => heldIds(db),
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}
