// @sql-vendor-ok

import { catalogHazardTables } from '@platform/db-schema-shared/catalog-hazards';
import { uniqueIndexDriftTables } from '@platform/db-schema-shared/compatibility';
import { asPhysicalIdent } from '@platform/db-schema-shared/index-fingerprint';
import { planClient } from '@platform/db-schema-shared/plan-client';
import type {
  IntrospectedCatalog,
  Schema,
} from '@platform/db-schema-shared/types';
import {
  readSqliteCatalog,
  readSqliteTableNames,
  sliceSqliteCatalog,
} from '@platform/db-schema-sqlite-shared/catalog';
import {
  installEmptySqliteSchemas,
  restoreSqliteUniqueIndexes,
} from '@platform/db-schema-sqlite-shared/driver';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { outboxSchema } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import { raw, unsafe } from '@platform/sql-shared/sql';
import {
  FRAMEWORK_CACHE_TABLE_NAMES,
  FRAMEWORK_DURABLE_TABLE_NAMES,
} from '@platform/sync-engine-shared/framework-server-ddl';
import {
  SYNC_ENGINE_OPTIMISTIC_PEER_ROWS,
  syncEngineLocalSchema,
} from '@platform/sync-engine-shared/tables';
import {
  ensureFrameworkSchema,
  markPendingForCacheReplay,
  needsCacheReplay,
  RETIRED_LOCAL_TABLES,
  stoppedRetrySchema,
} from '@platform/sync-engine-snapshots-client/local-schema';
import {
  getLocalSchemaTargetVersion,
  SCHEMA_EPOCH,
  VERSION_STRIDE,
} from '@platform/sync-engine-snapshots-client/local-schema-version';
import { transactionView } from './merge-batch';
import { bindTxToDb, invalidateTableColumnsCache } from './merge-upsert';
import { invalidateOptimisticPeerCache } from './optimistic-peer-rows';
import { forgetBookmarks } from './scope-progress';

export { getLocalSchemaTargetVersion } from '@platform/sync-engine-snapshots-client/local-schema-version';

function physicalTableNames(
  existing: ReadonlySet<string>
): Map<string, string> {
  return new Map(Array.from(existing, (name) => [name.toLowerCase(), name]));
}

function hasAnyRetiredTable(existing: ReadonlySet<string>): boolean {
  const physical = physicalTableNames(existing);
  for (const name of RETIRED_LOCAL_TABLES) {
    const key = name.toLowerCase();
    if (physical.has(key) || physical.has(`_old_${key}`)) return true;
  }
  return false;
}

async function dropSqliteTables(
  client: SqlClient,
  names: readonly string[],
  existing: ReadonlySet<string>
): Promise<void> {
  const physical = physicalTableNames(existing);
  const statements = names.flatMap((name) => {
    const key = name.toLowerCase();
    return [key, `_old_${key}`]
      .map((candidate) => physical.get(candidate))
      .filter((table): table is string => table !== undefined)
      .map((table) => raw(`DROP TABLE IF EXISTS "${asPhysicalIdent(table)}"`));
  });
  await runSqlStatements(client, statements);
  invalidateTableColumnsCache(client);
  invalidateOptimisticPeerCache(client);
}

const DURABLE_TABLES = new Set<string>(FRAMEWORK_DURABLE_TABLE_NAMES);

export type LocalDomainSchema = {
  readonly domainSchema: Schema;
  readonly ownerProgram?: boolean;
  readonly cacheTableNames: readonly string[];
};

function allCacheTableNames(schema: LocalDomainSchema): readonly string[] {
  return [
    ...schema.cacheTableNames.filter((name) => !DURABLE_TABLES.has(name)),
    ...FRAMEWORK_CACHE_TABLE_NAMES,
  ];
}

function rebuildableTableNames(schema: LocalDomainSchema): ReadonlySet<string> {
  return new Set([
    ...allCacheTableNames(schema),
    SYNC_ENGINE_OPTIMISTIC_PEER_ROWS,
  ]);
}

function unsoundCacheTablesFromCatalog(
  catalog: IntrospectedCatalog,
  schema: LocalDomainSchema
): readonly string[] {
  const rebuildable = rebuildableTableNames(schema);
  const unsound = new Set<string>();
  for (const declared of [
    syncEngineLocalSchema._declared,
    schema.domainSchema._declared,
  ]) {
    const slice = sliceSqliteCatalog(
      catalog,
      new Set(Object.keys(declared.tables))
    );
    for (const name of [
      ...uniqueIndexDriftTables(declared, slice),
      ...catalogHazardTables(declared, slice),
    ]) {
      if (rebuildable.has(name)) unsound.add(name);
    }
  }
  return [...unsound];
}

function schemaUpToDate(
  catalog: IntrospectedCatalog,
  declared: Schema['_declared']
): boolean {
  const slice = sliceSqliteCatalog(
    catalog,
    new Set(Object.keys(declared.tables))
  );
  const planned = planClient(declared, slice);
  return planned.ok && planned.plan.operations.length === 0;
}

function localSchemasCurrent(
  catalog: IntrospectedCatalog,
  schema: LocalDomainSchema
): boolean {
  return (
    schemaUpToDate(catalog, syncEngineLocalSchema._declared) &&
    schemaUpToDate(catalog, stoppedRetrySchema._declared) &&
    schemaUpToDate(catalog, outboxSchema._declared) &&
    schemaUpToDate(catalog, schema.domainSchema._declared)
  );
}

async function readUserVersion(db: SqlClient): Promise<number> {
  const rows = await db.query(
    unsafe<{ user_version: number }>('PRAGMA user_version')
  );
  return Number(rows[0]?.user_version ?? 0);
}

async function ensureDomainTables(
  db: SqlClient,
  schema: LocalDomainSchema
): Promise<void> {
  try {
    await reconcileSqliteSchema(db, schema.domainSchema);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`ensureDomainTables/reconcile: ${detail}`, {
      cause: error,
    });
  }
}

async function reconcileExistingSchema(
  db: SqlClient,
  schema: LocalDomainSchema,
  tables: ReadonlySet<string>
): Promise<void> {
  try {
    await dropSqliteTables(db, RETIRED_LOCAL_TABLES, tables);
    await restoreSqliteUniqueIndexes(db, [syncEngineLocalSchema, outboxSchema]);
    await ensureFrameworkSchema(db);
    await reconcileOutbox(db);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`ensureFrameworkSchema: ${detail}`, { cause: error });
  }
  await ensureDomainTables(db, schema);
}

async function createCurrentSchema(
  db: SqlClient,
  schema: LocalDomainSchema,
  tables: ReadonlySet<string>
): Promise<void> {
  const installed =
    tables.size === 0 &&
    (await installEmptySqliteSchemas(db, [
      syncEngineLocalSchema,
      stoppedRetrySchema,
      outboxSchema,
      schema.domainSchema,
    ]));
  if (!installed) await reconcileExistingSchema(db, schema, tables);
  invalidateTableColumnsCache(db);
  invalidateOptimisticPeerCache(db);
}

export type LocalMigratePhase =
  | 'before'
  | 'afterCacheWipe'
  | 'afterEnsure'
  | 'done';

export type MigrateLocalSchemaOptions = {
  readonly schemaEpoch?: number;
  readonly onLocalMigratePhase?: (
    phase: LocalMigratePhase
  ) => void | Promise<void>;
};

function keepsBookmarks(catalog: IntrospectedCatalog): boolean {
  const kept = catalog.tables.get('sync_engine_scope_meta')?.columns ?? [];
  return kept.some(({ name }) => name === 'last_bookmark');
}

async function repairLocalCaches(args: {
  readonly db: SqlClient;
  readonly schema: LocalDomainSchema;
  readonly catalog: IntrospectedCatalog;
  readonly wiped: boolean;
  readonly onPhase: MigrateLocalSchemaOptions['onLocalMigratePhase'];
}): Promise<boolean> {
  const { db, schema, catalog, wiped, onPhase } = args;
  const tables = catalog.allTableNames;
  if (tables.size === 0) {
    if (wiped) await onPhase?.('afterCacheWipe');
    return false;
  }
  const unindexed = wiped ? [] : unsoundCacheTablesFromCatalog(catalog, schema);
  const repair =
    wiped ||
    unindexed.length > 0 ||
    allCacheTableNames(schema).some((name) => !tables.has(name));
  if (repair) {
    await markPendingForCacheReplay(db);
  }
  if (wiped) {
    await dropSqliteTables(db, allCacheTableNames(schema), tables);
    await onPhase?.('afterCacheWipe');
  } else if (repair) {
    if (keepsBookmarks(catalog)) await db.run(forgetBookmarks());
    await dropSqliteTables(db, unindexed, tables);
  }
  return repair;
}

export async function migrateLocalSchema(
  db: SqlClient,
  schema: LocalDomainSchema,
  options?: MigrateLocalSchemaOptions
): Promise<boolean> {
  const epoch = options?.schemaEpoch ?? SCHEMA_EPOCH;
  const targetVersion = getLocalSchemaTargetVersion(epoch);
  const onPhase = options?.onLocalMigratePhase;
  const previous = await readUserVersion(db);
  const previousEpoch = Math.floor(previous / VERSION_STRIDE);

  try {
    await onPhase?.('before');
    const catalog = await readSqliteCatalog(db);
    const tables = catalog.allTableNames;
    const wiped = previousEpoch < epoch;
    const repair = await repairLocalCaches({
      db,
      schema,
      catalog,
      wiped,
      onPhase,
    });
    const cleanWarmBoot =
      !repair &&
      previous >= targetVersion &&
      !hasAnyRetiredTable(tables) &&
      localSchemasCurrent(catalog, schema);
    if (!cleanWarmBoot) {
      await createCurrentSchema(db, schema, tables);
    }
    await onPhase?.('afterEnsure');
    if (previous < targetVersion) {
      await db.run(unsafe(`PRAGMA user_version = ${targetVersion}`));
    }
    await onPhase?.('done');
    return repair || (await needsCacheReplay(db));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `migrateLocalSchema failed (previous=${previous}, epoch=${previousEpoch}): ${detail}`,
      { cause: error }
    );
  }
}

export async function clearLocalCache(
  db: SqlClient,
  schema: LocalDomainSchema
): Promise<void> {
  const tables = await readSqliteTableNames(db);
  await markPendingForCacheReplay(db);
  await dropSqliteTables(db, allCacheTableNames(schema), tables);
  await createCurrentSchema(db, schema, tables);
}

export async function clearLocalCacheAtOnce(
  db: SqlClient,
  schema: LocalDomainSchema
): Promise<void> {
  await db.transaction(async (tx) => {
    bindTxToDb(tx, db);
    await clearLocalCache(transactionView(tx), schema);
  });
}
