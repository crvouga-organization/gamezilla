import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { NO_BOOKMARK_YET } from '@platform/sync-engine-shared/bookmark';
import type {
  QueryContract,
  QueryDef,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { QueryRequestItem } from '@platform/sync-engine-shared/v2';
import { computeLocalScopeHash } from '@platform/sync-engine-snapshots-client/local-scope-hash';
import {
  ensureEntitySnapshot,
  parseStoredSources,
  presentSnapshotScopes,
  readSnapshotRow,
  SNAPSHOT_COLUMNS,
  type SnapshotRow,
  storedResultIsIntact,
} from '@platform/sync-engine-snapshots-client/query-snapshots';
import { bookmarkInUse, bookmarkToSend } from './held-bookmarks';
import type { MergeApplierDeps } from './merge';
import type { PendingEntry } from './subscription-pending';

export type ScopeCacheEntry = {
  readonly scope: string;
  readonly spec: {
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  };
};

type ScopeBasis = {
  readonly last_checkpoint: string | null;
  readonly last_hash: string | null;
  readonly last_stamp: string | null;
  readonly last_bookmark: string | null;
};

async function loadScopeBasis(
  db: SqlClient,
  scope: string
): Promise<ScopeBasis> {
  const rows = await db.query(sql<ScopeBasis>`
    SELECT last_checkpoint, last_hash, last_stamp, last_bookmark
    FROM sync_engine_scope_meta
    WHERE scope_hash = ${scope}
      AND deleted_at IS NULL
    LIMIT 1
  `);
  const meta = rows[0];
  return {
    last_checkpoint: meta?.last_checkpoint ?? null,
    last_hash: meta?.last_hash ?? null,
    last_stamp: meta?.last_stamp ?? null,
    last_bookmark: meta?.last_bookmark ?? null,
  };
}

type ResultRequestBasis = {
  readonly lastHash?: string;
  readonly checkpoint?: string;
  readonly sources: readonly string[];
};

async function resultRequestBasis(
  db: SqlClient,
  scope: string
): Promise<ResultRequestBasis> {
  return resultBasis(await readSnapshotRow(db, scope));
}

function resultBasis(row: SnapshotRow | null): ResultRequestBasis {
  if (row === null || row.kind !== 'result' || !storedResultIsIntact(row))
    return { sources: [] };
  return {
    sources: parseStoredSources(row.sources),
    ...(row.hash === null ? {} : { lastHash: row.hash }),
    ...(row.checkpoint === null ? {} : { checkpoint: row.checkpoint }),
  };
}

type SweepBases = {
  readonly entities: ReadonlyMap<string, ScopeBasis>;
  readonly results: ReadonlyMap<string, ResultRequestBasis>;
};

const SCOPE_METADATA_PER_READ = 900;
const RESULT_SNAPSHOTS_PER_READ = 8;

export async function loadSweepBases(
  db: SqlClient,
  active: readonly ScopeCacheEntry[],
  registry: QueryRegistry | undefined
): Promise<SweepBases> {
  const entityScopes: string[] = [];
  const resultScopes: string[] = [];
  for (const entry of active) {
    const query = registry?.[entry.spec.name];
    if (query !== undefined && isResultQuery(query))
      resultScopes.push(entry.scope);
    else entityScopes.push(entry.scope);
  }
  const entities = new Map<string, ScopeBasis>();
  const results = new Map<string, ResultRequestBasis>();
  await runSqlChunks(entityScopes, SCOPE_METADATA_PER_READ, async (chunk) => {
    const rows = await db.query(sql<ScopeBasis & { scope_hash: string }>`
      SELECT scope_hash, last_checkpoint, last_hash, last_stamp, last_bookmark
      FROM sync_engine_scope_meta
      WHERE scope_hash IN (${join(chunk)}) AND deleted_at IS NULL
    `);
    for (const row of rows) entities.set(row.scope_hash, row);
  });
  await runSqlChunks(resultScopes, RESULT_SNAPSHOTS_PER_READ, async (chunk) => {
    const rows = await db.query(sql<SnapshotRow>`
      SELECT ${SNAPSHOT_COLUMNS} FROM sync_engine_query_snapshots
      WHERE scope_hash IN (${join(chunk)}) AND deleted_at IS NULL
    `);
    for (const row of rows) results.set(row.scope_hash, resultBasis(row));
  });
  return { entities, results };
}

async function scopeHashStillHolds(args: {
  readonly db: SqlClient;
  readonly entry: ScopeCacheEntry;
  readonly declared: QueryContract | undefined;
  readonly getMergeDeps: () => MergeApplierDeps;
  readonly scopeClean: boolean;
  readonly lastHash: string;
  readonly bookmark: string | undefined;
}): Promise<boolean> {
  if (args.scopeClean) return true;
  const query = args.declared;
  if (query === undefined || isResultQuery(query)) return true;
  const localHash = await computeLocalScopeHash({
    db: args.db,
    query,
    params: args.entry.spec.params,
    env: args.getMergeDeps().env,
    bookmark: args.bookmark,
  });
  return localHash === args.lastHash;
}

type CacheKeyOptions = {
  readonly db: SqlClient;
  readonly entry: ScopeCacheEntry;
  readonly queryRegistry: QueryRegistry | undefined;
  readonly getMergeDeps: () => MergeApplierDeps;
  readonly scopeClean: boolean;
  readonly bases?: SweepBases | undefined;
  readonly recordSources?: (scope: string, sources: readonly string[]) => void;
  readonly onHashVerified?: (scope: string) => void;
};

type CacheKeys = {
  readonly lastHash?: string;
  readonly stamp?: string;
  readonly checkpoint?: string;
  readonly bookmark?: string;
};

function resultCacheKeys(
  args: CacheKeyOptions,
  basis: ResultRequestBasis | undefined
): CacheKeys {
  if (basis === undefined) return {};
  const { sources, ...keys } = basis;
  if (sources.length > 0) args.recordSources?.(args.entry.scope, sources);
  return keys;
}

function heldKeys(
  { last_checkpoint: checkpoint, last_stamp: stamp }: ScopeBasis,
  declared: QueryDef<unknown> | undefined,
  bookmark: string | undefined
): CacheKeys {
  return {
    ...(checkpoint === null ? {} : { checkpoint }),
    ...(declared?.changesWith === 'owner' ? { stamp: stamp ?? '' } : {}),
    ...(declared?.bookmark === undefined
      ? {}
      : { bookmark: bookmark ?? NO_BOOKMARK_YET }),
  };
}

function bookmarkedList(
  args: Pick<CacheKeyOptions, 'db' | 'entry' | 'getMergeDeps'>,
  query: QueryContract | undefined
) {
  const { db, entry, getMergeDeps } = args;
  return { db, query, params: entry.spec.params, env: getMergeDeps().env };
}

export async function requestCacheKeys(
  args: CacheKeyOptions
): Promise<CacheKeys> {
  const { bases, db, entry } = args;
  const declared = args.queryRegistry?.[entry.spec.name];
  if (declared !== undefined && isResultQuery(declared)) {
    const basis =
      bases === undefined
        ? await resultRequestBasis(db, entry.scope)
        : bases.results.get(entry.scope);
    return resultCacheKeys(args, basis);
  }
  const basis =
    bases === undefined
      ? await loadScopeBasis(db, entry.scope)
      : bases.entities.get(entry.scope);
  if (basis !== undefined) return entityCacheKeys(args, declared, basis);
  return declared?.bookmark === undefined ? {} : { bookmark: NO_BOOKMARK_YET };
}

async function entityCacheKeys(
  args: CacheKeyOptions,
  declared: QueryDef<unknown> | undefined,
  basis: ScopeBasis
): Promise<CacheKeys> {
  const { last_bookmark: stored, last_hash: lastHash } = basis;
  const bookmark =
    stored === null
      ? undefined
      : await bookmarkToSend(bookmarkedList(args, declared), stored);
  const held = heldKeys(basis, declared, bookmark);
  if (lastHash === null || (stored !== null && bookmark === undefined))
    return held;
  const holds = await scopeHashStillHolds({
    db: args.db,
    entry: args.entry,
    declared,
    getMergeDeps: args.getMergeDeps,
    scopeClean: args.scopeClean,
    lastHash,
    bookmark,
  });
  if (holds) args.onHashVerified?.(args.entry.scope);
  return holds ? { lastHash, ...held } : held;
}

const SYNC_METADATA_TABLES: ReadonlySet<string> = new Set([
  'sync_engine_query_snapshots',
  'sync_engine_scope_meta',
]);

export function resolveScopeTables(
  contract: QueryContract | undefined,
  recordedSources: readonly string[] | undefined
): readonly string[] | null {
  if (contract === undefined) return null;
  if (isResultQuery(contract)) {
    const sources = recordedSources ?? contract.sources;
    return sources.length > 0 ? sources : null;
  }
  return contract.hydrates.length > 0 ? contract.hydrates : null;
}

export function applyBusTableVersions(args: {
  readonly tables: ReadonlySet<string>;
  readonly tableVersions: Map<string, number>;
  readonly cleanScopes: Set<string>;
  readonly scopeTables: (scope: string) => readonly string[] | null;
}): boolean {
  let dataChanged = false;
  for (const table of args.tables) {
    if (SYNC_METADATA_TABLES.has(table)) continue;
    dataChanged = true;
    args.tableVersions.set(table, (args.tableVersions.get(table) ?? 0) + 1);
  }
  if (!dataChanged) return false;
  for (const scope of [...args.cleanScopes]) {
    const deps = args.scopeTables(scope);
    if (deps === null || deps.some((t) => args.tables.has(t))) {
      args.cleanScopes.delete(scope);
    }
  }
  return true;
}

export async function ensureMissingEntitySnapshots(
  db: SqlClient,
  items: readonly {
    readonly entry: ScopeCacheEntry;
    readonly contract: QueryContract | undefined;
  }[],
  nowIso: string
): Promise<void> {
  const entityItems = items.filter(
    (item) => item.contract !== undefined && !isResultQuery(item.contract)
  );
  if (entityItems.length === 0) return;
  const present = await presentSnapshotScopes(
    db,
    entityItems.map((item) => item.entry.scope)
  );
  for (const item of entityItems) {
    if (present.has(item.entry.scope)) continue;
    await ensureEntitySnapshot(db, {
      scope: item.entry.scope,
      queryName: item.entry.spec.name,
      nowIso,
    });
  }
}

export async function isScopeDrifted(args: {
  readonly db: SqlClient;
  readonly entry: ScopeCacheEntry;
  readonly contract: QueryContract | undefined;
  readonly getMergeDeps: () => MergeApplierDeps;
}): Promise<boolean> {
  if (args.contract !== undefined && isResultQuery(args.contract)) {
    const basis = await resultRequestBasis(args.db, args.entry.scope);
    return basis.lastHash === undefined;
  }
  const basis = await loadScopeBasis(args.db, args.entry.scope);
  if (basis.last_hash === null || args.contract === undefined) return false;
  const localHash = await computeLocalScopeHash({
    db: args.db,
    query: args.contract,
    params: args.entry.spec.params,
    env: args.getMergeDeps().env,
    bookmark: await bookmarkInUse(
      bookmarkedList(args, args.contract),
      basis.last_bookmark
    ),
  });
  return localHash !== basis.last_hash;
}

type SweepRequestContext = {
  readonly db: SqlClient;
  readonly getMergeDeps: () => MergeApplierDeps;
  readonly queryRegistry?: QueryRegistry;
  readonly ensureBusWatch: () => void;
  readonly cleanScopes: ReadonlySet<string>;
  readonly recordSources: (scope: string, sources: readonly string[]) => void;
};

export function baseQueryItem(spec: PendingEntry['spec']): QueryRequestItem {
  return {
    name: spec.name,
    params: spec.params,
    ...(spec.version === undefined ? {} : { version: spec.version }),
    ...(spec.period === undefined ? {} : { period: spec.period }),
  };
}

export async function buildSweepRequests(
  ctx: SweepRequestContext,
  active: readonly PendingEntry[],
  verifiedCleanScopes?: Set<string>
): Promise<QueryRequestItem[]> {
  ctx.ensureBusWatch();
  const requests: QueryRequestItem[] = [];
  const bases =
    active.length > 1
      ? await loadSweepBases(ctx.db, active, ctx.queryRegistry)
      : undefined;
  for (const entry of active) {
    const cache = await requestCacheKeys({
      db: ctx.db,
      bases,
      entry,
      queryRegistry: ctx.queryRegistry,
      getMergeDeps: ctx.getMergeDeps,
      scopeClean: ctx.cleanScopes.has(entry.scope),
      recordSources: ctx.recordSources,
      ...(verifiedCleanScopes === undefined
        ? {}
        : { onHashVerified: (scope) => verifiedCleanScopes.add(scope) }),
    });
    requests.push({
      ...baseQueryItem(entry.spec),
      supportsRetryableErrors: true,
      ...cache,
    });
  }
  return requests;
}
