import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident } from '@platform/sql-shared/sql';
import type { QueryContract } from '@platform/sync-engine-shared/queries-types';
import { SYNC_ENGINE_OPTIMISTIC_PEER_ROWS } from '@platform/sync-engine-shared/tables';
import type { TableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { markOptimisticPeerRowsPresent } from './optimistic-peer-rows';
import {
  applyBusTableVersions,
  resolveScopeTables,
} from './subscription-cache-keys';
import { sumTableVersions } from './subscription-pending';

type TableVersionsOptions = {
  readonly db: SqlClient;
  readonly bus: () => Pick<TableChangeBus, 'subscribe'>;
  readonly queryOf: (scope: string) => QueryContract | undefined;
  readonly onError: (error: unknown) => void;
};

type UnprovenWrite = {
  readonly table: string;
  readonly mutationId: string;
};

async function readUnprovenWrites(
  db: SqlClient
): Promise<readonly UnprovenWrite[]> {
  const rows = await db.query(sql<{ table_name: string; mutation_id: string }>`
    SELECT DISTINCT table_name, mutation_id
    FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
      AND mutation_id IS NOT NULL
      AND mutation_id NOT IN (
        SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL
      )
  `);
  if (rows.length > 0) markOptimisticPeerRowsPresent(db);
  return rows.map((row) => ({
    table: row.table_name,
    mutationId: row.mutation_id,
  }));
}

function createLeftoverSearch(db: SqlClient) {
  let seen: ReadonlySet<string> = new Set();
  let handled: ReadonlySet<string> = new Set();
  return {
    async search(): Promise<ReadonlySet<string>> {
      const unproven = await readUnprovenWrites(db);
      const ids = new Set(unproven.map(({ mutationId }) => mutationId));
      const lasting = unproven.filter(
        ({ mutationId }) => seen.has(mutationId) && !handled.has(mutationId)
      );
      const isNew = new Set(lasting.map(({ mutationId }) => mutationId));
      handled = new Set(
        [...ids].filter((id) => handled.has(id) || isNew.has(id))
      );
      seen = ids;
      return new Set(lasting.map(({ table }) => table));
    },
  };
}

export function createTableVersions(options: TableVersionsOptions) {
  const cleanScopes = new Set<string>();
  const versions = new Map<string, number>();
  const sources = new Map<string, readonly string[]>();
  let dataVersion = 0;
  let stopWatching: (() => void) | null = null;
  const leftovers = createLeftoverSearch(options.db);
  const scopeTables = (scope: string): readonly string[] | null =>
    resolveScopeTables(options.queryOf(scope), sources.get(scope));
  const known = { tableVersions: versions, cleanScopes, scopeTables };
  const changed = (tables: ReadonlySet<string>): void => {
    if (applyBusTableVersions({ ...known, tables })) dataVersion += 1;
  };
  return {
    cleanScopes,
    scopeTables,
    dataVersion: (): number => dataVersion,
    sourcesOf: (scope: string): readonly string[] | null =>
      sources.get(scope) ?? null,
    recordSources: (scope: string, tables: readonly string[]): void => {
      sources.set(scope, tables);
    },
    scopeVersion: (scope: string): number => {
      const tables = scopeTables(scope);
      return tables === null ? dataVersion : sumTableVersions(tables, versions);
    },
    watch: (): void => {
      if (stopWatching !== null) return;
      try {
        stopWatching = options.bus().subscribe(changed);
      } catch (error) {
        options.onError(error);
      }
    },
    listsWithLeftovers: async (
      scopes: Iterable<string>
    ): Promise<readonly string[]> => {
      const tables = await leftovers.search();
      if (tables.size === 0) return [];
      changed(tables);
      return [...scopes].filter((scope) =>
        scopeTables(scope)?.some((table) => tables.has(table))
      );
    },
    stop: (): void => {
      cleanScopes.clear();
      stopWatching?.();
      stopWatching = null;
    },
  };
}

export type TableVersions = ReturnType<typeof createTableVersions>;
