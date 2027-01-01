import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import sql, { ident, join } from '@platform/sql-shared/sql';
import { isServerMutation } from '@platform/sync-engine-shared/mutations-types';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import {
  isResultQuery,
  type QueryContract,
  type QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { SYNC_ENGINE_OPTIMISTIC_PEER_ROWS } from '@platform/sync-engine-shared/tables';
import type {
  OwnSave,
  RowsByTable,
} from '@platform/sync-engine-snapshots-client/list-positions';
import {
  describeQueries,
  mayRead,
} from '@platform/sync-engine-snapshots-client/query-statements';
import {
  type ResolvedLocalSyncEngineOptions,
  resolveMutationRegistry,
} from './framework-options';
import {
  type AcknowledgedChange,
  outdateEarlierAnswers,
} from './scope-progress';
import type { SubscriptionRuntime } from './subscription-runtime';

export type AckFence = {
  readonly statements: readonly Sql<unknown>[];
  readonly read?: (tx: SqlClient) => Promise<void>;
  readonly committed: (
    numbers: Readonly<Record<string, string>> | undefined
  ) => void;
  readonly failed: () => void;
};

export type FencedEngine = {
  readonly options: Pick<
    ResolvedLocalSyncEngineOptions,
    'db' | 'mutationRegistry' | 'queryRegistry' | 'push'
  >;
  readonly runtime: Pick<SubscriptionRuntime, 'checks' | 'fenceAcknowledged'>;
  readonly refreshTopics: (() => void) | null;
  readonly settleEchoes: ((saved: OwnSave) => Promise<void>) | null;
  readonly reportError: (error: unknown) => void;
};

function isHeldBy(
  query: QueryContract | undefined,
  tables: readonly string[] | null
): boolean {
  if (query === undefined) return true;
  if (isResultQuery(query)) return false;
  return tables === null || mayRead(query, new Set(tables), null);
}

function forgetPositions(
  registry: QueryRegistry,
  rows: RowsByTable<string> | null
): readonly Sql<unknown>[] {
  const tables = rows === null ? null : Object.keys(rows);
  if (tables?.length === 0) return [];
  const names = Object.values(registry)
    .filter((query) => isHeldBy(query, tables))
    .map(({ name }) => name);
  if (names.length === 0) return [];
  return [
    sql`
      UPDATE sync_engine_scope_meta
      SET last_positions = ${null}
      WHERE last_positions IS NOT NULL
        AND scope_hash IN (
          SELECT scope_hash FROM sync_engine_query_snapshots
          WHERE query_name IN (${join(names.map((name) => sql`${name}`))})
        )
    `,
  ];
}

type Acknowledged = {
  readonly name: string;
  readonly optimistic_writes: number | string | null;
};

type AtRisk = {
  readonly tables: ReadonlySet<string> | null;
  readonly rows: RowsByTable<string> | null;
};

const NOTHING_AT_RISK: AtRisk = { tables: new Set(), rows: {} };

async function readRowsWritten(
  db: SqlClient,
  mutationIds: readonly string[]
): Promise<RowsByTable<string>> {
  const written = await db.query(sql<{ table_name: string; row_id: string }>`
    SELECT table_name, row_id FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE mutation_id IN (${join([...mutationIds])})
  `);
  const rows: Record<string, string[]> = {};
  for (const { table_name: table, row_id: id } of written)
    rows[table] = [...(rows[table] ?? []), id];
  return rows;
}

async function readTablesTouched(
  db: SqlClient,
  mutationIds: readonly string[]
): Promise<ReadonlySet<string> | null> {
  const rows = await db.query(sql<{ table_name: string }>`
    SELECT DISTINCT table_name FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
      OR mutation_id IN (${join([...mutationIds])})
      OR mutation_id IN (
        SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
      )
  `);
  return rows.length === 0 ? null : new Set(rows.map((row) => row.table_name));
}

export async function readAtRisk(
  db: SqlClient,
  mutationIds: readonly string[],
  savesNothingToRead: (name: string) => boolean
): Promise<AtRisk> {
  const acknowledged = await db.query(sql<Acknowledged>`
    SELECT name, optimistic_writes FROM sync_engine_mutations
    WHERE id IN (${join([...mutationIds])})
  `);
  const isUnknown =
    acknowledged.length !== mutationIds.length ||
    acknowledged.some((mutation) => mutation.optimistic_writes === null);
  if (isUnknown) return { tables: null, rows: null };
  const writers = acknowledged.filter(
    (mutation) => Number(mutation.optimistic_writes) === 1
  );
  const isServerOnly = acknowledged.some(
    (mutation) =>
      !writers.includes(mutation) && !savesNothingToRead(mutation.name)
  );
  if (writers.length === 0)
    return isServerOnly ? { tables: null, rows: {} } : NOTHING_AT_RISK;
  const [touched, rows] = await Promise.all([
    readTablesTouched(db, mutationIds),
    readRowsWritten(db, mutationIds),
  ]);
  return {
    tables: isServerOnly ? null : touched,
    rows: touched === null ? null : rows,
  };
}

export async function fenceSave(
  engine: FencedEngine,
  mutationIds: readonly string[],
  change: AcknowledgedChange | null
): Promise<AckFence> {
  const { options, runtime } = engine;
  const registry = options.queryRegistry ?? options.push?.queryRegistry ?? {};
  const mutations = await resolveMutationRegistry(options.mutationRegistry);
  const [{ tables, rows }] = await Promise.all([
    readAtRisk(options.db, mutationIds, (name) => {
      const mutation = mutations[name];
      if (mutation === undefined) return false;
      return mutation.startedByApp === true || isServerMutation(mutation);
    }),
    describeQueries(registry),
  ]);
  const untouched = runtime.checks.untouchedBy(change?.topics ?? null);
  if (change !== null) {
    runtime.fenceAcknowledged({ tables, untouched });
    engine.refreshTopics?.();
  }
  const saved = runtime.checks.positions.saving();
  let rowsWritten = rows;
  return {
    statements: [
      ...(change === null
        ? []
        : outdateEarlierAnswers(registry, { tables, untouched }, change)),
      ...forgetPositions(registry, rows),
    ],
    read: async (tx) => {
      if (rows !== null) rowsWritten = await readRowsWritten(tx, mutationIds);
    },
    committed: (numbers) => {
      const save: OwnSave = {
        numbers: numbers ?? {},
        rows: rowsWritten,
        holds: ({ name }, table) =>
          isHeldBy(registry[name], table === null ? null : [table]),
        heldIds: ({ name, topics }, table, ids) => {
          const query = registry[name];
          if (
            !query ||
            isResultQuery(query) ||
            query.changesWith !== 'owner' ||
            topics.size !== 1
          )
            return ids;
          const ownerOf = query.optimisticRowOwner;
          if (ownerOf === undefined) return ids;
          return ids.filter((id) => {
            const owner = ownerOf(table, id);
            return !owner || topics.has(ownerTopic(owner));
          });
        },
      };
      if (saved(save).isAlreadyTold)
        void engine.settleEchoes?.(save).catch(engine.reportError);
    },
    failed: () => void saved(null),
  };
}
