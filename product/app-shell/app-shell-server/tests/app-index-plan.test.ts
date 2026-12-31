import { expect, test } from 'bun:test';
import {
  MIGRATE_RECONCILE_CONFIG,
  resolveConfig,
} from '@platform/db-indexes-shared/config';
import { parseWithNodeSqlParser } from '@platform/db-indexes-shared/parse-node-sql';
import { planIndexes } from '@platform/db-indexes-shared/plan';
import type {
  Candidate,
  DbPort,
  IndexInfo,
} from '@platform/db-indexes-shared/types';
import { entityStoreSchema } from '@platform/entity-store-shared/tables';
import { matchmakingSchema } from '@platform/matchmaking-sql-shared/tables';
import { outboxSchema } from '@platform/outbox-shared/tables';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { extractAppWorkload } from '@product/app-shell-server/app-workload';
import { appSchema } from '@product/app-shell-shared/app-schema';

const SCHEMAS = [
  appSchema,
  syncEngineServerSchema,
  outboxSchema,
  matchmakingSchema,
  entityStoreSchema,
];

function declared(
  name: string,
  table: string,
  columns: readonly string[],
  options: { readonly unique?: boolean; readonly predicate?: string } = {}
): IndexInfo {
  return {
    name,
    table,
    columns,
    include: [],
    predicate: options.predicate ?? null,
    isUnique: options.unique === true,
    isPrimary: name.endsWith('_pkey'),
    isValid: true,
    isOwned: false,
  };
}

function declaredIndexes(): IndexInfo[] {
  return SCHEMAS.flatMap((schema) => {
    const snap = schema.snapshot();
    return [
      ...Object.keys(snap.tables).map((table) =>
        declared(`${table}_pkey`, table, ['id'], { unique: true })
      ),
      ...snap.indexes.map(([table, ...columns]) =>
        declared(`ix_${table}_${columns.join('_')}`, table, columns)
      ),
      ...snap.uniqueIndexes.map(([table, ...columns]) =>
        declared(`ux_${table}_${columns.join('_')}`, table, columns, {
          unique: true,
        })
      ),
      ...(snap.partialIndexes ?? []).map((ix) =>
        declared(
          `px_${ix.table}_${ix.columns.join('_')}`,
          ix.table,
          ix.columns,
          {
            predicate: ix.whereNull.map((c) => `${c} IS NULL`).join(' AND '),
          }
        )
      ),
    ];
  });
}

function unavailable(): never {
  throw new Error('static index plan must not touch a database');
}

function staticPort(indexes: readonly IndexInfo[]): DbPort {
  const tables = [...new Set(indexes.map((ix) => ix.table))];
  return {
    introspectIndexes: async () => [...indexes],
    introspectTables: async () =>
      tables.map((name) => ({ name, estimatedRows: 1_000_000 })),
    readIndexUsage: async () => [],
    readOwnedMeta: async () => [],
    writeOwnedMeta: unavailable,
    evaluateCandidates: async () => [],
    execute: unavailable,
    parseStatement: (sql) => parseWithNodeSqlParser(sql, 'PostgreSQL'),
    holdReconcileLease: unavailable,
    releaseReconcileLease: unavailable,
  };
}

type Shape = {
  readonly name: string;
  readonly table: string;
  readonly columns: readonly string[];
  readonly predicate: string | null;
  readonly declared: boolean;
};

function shapeOf(candidate: Candidate): Shape {
  return {
    name: candidate.name,
    table: candidate.definition.table,
    columns: candidate.definition.columns.map((c) => c.name),
    predicate: candidate.definition.predicate,
    declared: false,
  };
}

function prefixCovers(covering: Shape, index: Shape): boolean {
  return (
    covering.name !== index.name &&
    covering.table === index.table &&
    (covering.predicate === null || covering.predicate === index.predicate) &&
    index.columns.length <= covering.columns.length &&
    index.columns.every((column, i) => covering.columns[i] === column)
  );
}

const indexes = declaredIndexes();
const plan = await planIndexes({
  manifest: await extractAppWorkload(),
  db: staticPort(indexes),
  clock: { now: () => 0 },
  config: resolveConfig(MIGRATE_RECONCILE_CONFIG),
});
const planned = plan.desired.map(shapeOf);
const nonUniqueDeclared: Shape[] = indexes
  .filter((ix) => !(ix.isUnique || ix.isPrimary))
  .map((ix) => ({ ...ix, declared: true }));
const everyIndex: Shape[] = [
  ...indexes.map((ix) => ({ ...ix, declared: true })),
  ...planned,
];

function describe(shape: Shape): string {
  const where = shape.predicate === null ? '' : ` WHERE ${shape.predicate}`;
  return `${shape.name} ${shape.table}(${shape.columns.join(', ')})${where}`;
}

test('no planned workload index is redundant with a declared or planned index', () => {
  const redundant = planned.flatMap((index) =>
    everyIndex
      .filter((other) => prefixCovers(other, index))
      .map((other) => `${describe(index)} is covered by ${describe(other)}`)
  );
  expect(redundant).toEqual([]);
});

test('no planned workload index makes a declared index redundant', () => {
  const shadowed = nonUniqueDeclared.flatMap((index) =>
    planned
      .filter((other) => prefixCovers(other, index))
      .map((other) => `${describe(index)} is covered by ${describe(other)}`)
  );
  expect(shadowed).toEqual([]);
});

test('no planned workload index duplicates the primary key', () => {
  expect(
    planned.filter((index) => index.columns[0] === 'id').map(describe)
  ).toEqual([]);
});

test('the spaces lobby reads open spaces newest first from an index', () => {
  const lobby = planned.filter(
    (index) =>
      index.table === 'spaces' &&
      new Set(index.columns.slice(0, 2)).size === 2 &&
      index.columns
        .slice(0, 2)
        .every((c) => c === 'stopped_at' || c === 'ended_at') &&
      index.columns[2] === 'updated_at'
  );
  expect(lobby.map(describe)).toHaveLength(1);
});

test('published puzzle browsing has a (game_id, published_at, id) workload index', () => {
  const pubIndex = planned.filter(
    (index) =>
      index.table === 'puzzle_content_publications' &&
      index.columns.join(',') === 'game_id,published_at,id'
  );
  expect(pubIndex.map(describe)).toHaveLength(1);
});

test('matchmaking_waiting declares a live-rows partial index on joined_at where deleted_at IS NULL', () => {
  const waitingIndex = indexes.filter(
    (index) =>
      index.table === 'matchmaking_waiting' &&
      index.columns.join(',') === 'joined_at' &&
      index.predicate === 'deleted_at IS NULL'
  );
  expect(waitingIndex).toHaveLength(1);
});

test('outbox_deliveries declares a live-rows partial index on (consumer_id, available_at) where processed_at and deleted_at are NULL', () => {
  const deliveryIndex = indexes.filter(
    (index) =>
      index.table === 'outbox_deliveries' &&
      index.columns.join(',') === 'consumer_id,available_at' &&
      index.predicate === 'deleted_at IS NULL AND processed_at IS NULL'
  );
  expect(deliveryIndex).toHaveLength(1);
});

test('recent activity has a date index for each seat and lesson owner', () => {
  const active = indexes.filter((ix) => ix.predicate === 'deleted_at IS NULL');
  for (const seat of ['white', 'black', 'red', 'blue']) {
    expect(active).toContainEqual(
      expect.objectContaining({
        table: 'game_finished_sessions',
        columns: [`${seat}_id`, 'ended_at'],
      })
    );
  }
  expect(active).toContainEqual(
    expect.objectContaining({
      table: 'game_lesson_completions',
      columns: ['owner_id', 'created_at'],
    })
  );
});
