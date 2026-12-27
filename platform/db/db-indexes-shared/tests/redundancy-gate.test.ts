import { expect, test } from 'bun:test';
import { fingerprintSql } from '@platform/db-indexes-shared/fingerprint';
import { planIndexes } from '@platform/db-indexes-shared/plan';
import { applyRedundancyGate } from '@platform/db-indexes-shared/redundancy-gate';
import type {
  Candidate,
  IndexInfo,
  SkippedItem,
  WorkloadManifest,
} from '@platform/db-indexes-shared/types';
import { asOwnedIndexName } from '@platform/db-indexes-shared/types';
import { fixedClock, RecordingPort } from './recording-port';

const CONFIG = { minTableRows: 0, requireEvalImprovement: false };

function index(
  name: string,
  table: string,
  columns: readonly string[],
  overrides: Partial<IndexInfo> = {}
): IndexInfo {
  return {
    name,
    table,
    columns,
    include: [],
    predicate: null,
    isUnique: false,
    isPrimary: false,
    isValid: true,
    isOwned: name.startsWith('autoidx_'),
    ...overrides,
  };
}

function manifestFor(sqls: readonly string[]): WorkloadManifest {
  return {
    version: 1,
    queries: sqls.map((sql, i) => ({
      name: `q${String(i)}`,
      hydrates: [],
      statements: [
        { index: 0, sql, fingerprint: fingerprintSql(sql), weight: 1 },
      ],
    })),
  };
}

async function plan(
  sqls: readonly string[],
  indexes: readonly IndexInfo[],
  tables: readonly string[] = ['spaces_users']
) {
  const db = new RecordingPort({
    indexes,
    tables: tables.map((name) => ({ name, estimatedRows: 50_000 })),
    usage: [],
    metas: [],
  });
  return planIndexes({
    manifest: manifestFor(sqls),
    db,
    clock: fixedClock(0),
    config: CONFIG,
  });
}

const PK = index('spaces_users_pkey', 'spaces_users', ['id'], {
  isUnique: true,
  isPrimary: true,
});

test('a single-column lookup never builds a prefix copy of a declared unique index', async () => {
  const plan1 = await plan(
    ['SELECT id FROM spaces_users WHERE space_id = ?'],
    [
      PK,
      index('ux_spaces_users', 'spaces_users', ['space_id', 'user_id'], {
        isUnique: true,
      }),
      index('ix_spaces_users', 'spaces_users', ['user_id', 'space_id']),
    ]
  );
  expect(plan1.desired).toEqual([]);
  expect(plan1.actions.filter((a) => a.kind === 'create')).toEqual([]);
});

test('a pre-existing redundant owned index is dropped and not rebuilt', async () => {
  const plan1 = await plan(
    ['SELECT id FROM spaces_users WHERE space_id = ?'],
    [
      PK,
      index('ux_spaces_users', 'spaces_users', ['space_id', 'user_id'], {
        isUnique: true,
      }),
      index('autoidx_spaces_users_e9f56e00', 'spaces_users', ['space_id']),
    ]
  );
  expect(plan1.desired).toEqual([]);
  expect(plan1.actions).toEqual([
    expect.objectContaining({
      kind: 'drop',
      name: 'autoidx_spaces_users_e9f56e00',
    }),
  ]);
});

test('INCLUDE payloads cannot replace equality search keys', async () => {
  const plan1 = await plan(
    ['SELECT id, payload FROM notes WHERE user_id = ? AND source_id = ?'],
    [
      index('notes_pkey', 'notes', ['id'], {
        isUnique: true,
        isPrimary: true,
      }),
      index('ix_notes_user', 'notes', ['user_id'], {
        include: ['source_id', 'payload'],
      }),
    ],
    ['notes']
  );
  expect(
    plan1.desired.map((c) => c.definition.columns.map((x) => x.name))
  ).toEqual([['user_id', 'source_id']]);
});

test('an owned twin due for retirement cannot displace the chosen workload index', async () => {
  const sql = ['SELECT id FROM spaces_users WHERE space_id = ?'];
  const indexes = [
    index('autoidx_spaces_users_00000001', 'spaces_users', ['space_id'], {
      include: ['id'],
    }),
    index('autoidx_spaces_users_00000002', 'spaces_users', ['space_id'], {
      include: ['id'],
    }),
  ];
  const result = await plan(sql, indexes);
  expect(result.kept).toHaveLength(1);
  expect(result.actions.map((a) => a.kind)).toEqual(['drop']);
});

test('an INCLUDE payload does not serve a range lookup', async () => {
  const plan1 = await plan(
    ['SELECT id FROM notes WHERE user_id = ? AND created_at > ?'],
    [
      index('notes_pkey', 'notes', ['id'], {
        isUnique: true,
        isPrimary: true,
      }),
      index('ix_notes_user', 'notes', ['user_id'], {
        include: ['created_at'],
      }),
    ],
    ['notes']
  );
  expect(
    plan1.desired.map((c) => c.definition.columns.map((x) => x.name))
  ).toEqual([['user_id', 'created_at']]);
});

function candidate(
  columns: string[],
  name: string,
  predicate: string | null = null
): Candidate {
  return {
    name: asOwnedIndexName(name),
    definition: {
      table: 'notes',
      columns: columns.map((n) => ({ name: n, order: 'asc' })),
      include: [],
      predicate,
    },
    sourceQuery: 'q',
    sourceStatementIndex: 0,
    weight: 1,
  };
}

const narrow = candidate(['user_id'], 'autoidx_notes_0000000a');
const wide = candidate(['user_id', 'created_at'], 'autoidx_notes_0000000b');

test('a valid declared key covers both planned prefixes', () => {
  const skipped: SkippedItem[] = [];
  const schema = index('ix_notes_user', 'notes', [
    'user_id',
    'created_at',
    'id',
  ]);
  expect(applyRedundancyGate([narrow, wide], [schema], skipped)).toEqual([]);
  expect(skipped.map((s) => s.reason)).toEqual([
    'covered_by_schema',
    'covered_by_schema',
  ]);
});

test('a prefix chain keeps its widest key in either order', () => {
  const widest = candidate(
    ['user_id', 'created_at', 'id'],
    'autoidx_notes_0000000c'
  );
  for (const order of [
    [narrow, wide, widest],
    [widest, wide, narrow],
  ]) {
    const skipped: SkippedItem[] = [];
    expect(applyRedundancyGate(order, [], skipped)).toEqual([widest]);
    expect(skipped.map((s) => s.reason)).toEqual([
      'redundant_with_planned',
      'redundant_with_planned',
    ]);
  }
});

test('equal keys keep one deterministic survivor and prefer full over partial', () => {
  const twin = candidate(['user_id'], 'autoidx_notes_0000000b');
  const partial = candidate(
    ['user_id'],
    'autoidx_notes_00000001',
    'deleted_at IS NULL'
  );
  expect(applyRedundancyGate([partial, twin, narrow], [], [])).toEqual([
    narrow,
  ]);
});

test('invalid, unrelated and partial indexes cannot displace a full lookup', () => {
  const schema = index('ix_notes_user', 'notes', ['user_id', 'created_at']);
  expect(
    applyRedundancyGate(
      [narrow],
      [
        { ...schema, isValid: false },
        { ...schema, table: 'users' },
        { ...schema, predicate: 'deleted_at IS NULL' },
      ],
      []
    )
  ).toEqual([narrow]);
});
