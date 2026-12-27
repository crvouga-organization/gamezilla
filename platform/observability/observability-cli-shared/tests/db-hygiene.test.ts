import { expect, test } from 'bun:test';
import {
  type DbHygieneSnapshot,
  evaluateDbHygiene,
  formatDbHygieneReport,
  indexHygieneQuery,
  PERFORMANCE_DB_HYGIENE_THRESHOLDS,
  resolvePgStatStatementsRelation,
  statementHygieneQuery,
} from '@platform/observability-cli-shared/db-hygiene';

const HEALTHY_STATEMENTS: DbHygieneSnapshot['statements'] = [
  {
    query_id: '100',
    query: 'SELECT id FROM spaces WHERE host_account_id = $1',
    calls: 50_000,
    total_exec_ms: 80_000,
    mean_exec_ms: 1.6,
    rows: 50_000,
  },
  {
    query_id: '101',
    query: 'SELECT id FROM profile WHERE id = $1',
    calls: 40_000,
    total_exec_ms: 40_000,
    mean_exec_ms: 1.0,
    rows: 40_000,
  },
  {
    query_id: '102',
    query: 'SELECT tablename FROM pg_indexes WHERE schemaname = $1',
    calls: 5,
    total_exec_ms: 50,
    mean_exec_ms: 10,
    rows: 50,
  },
];

function indexKey(column: string) {
  return { column, options: 0, opclass: '3126', collation: '100' };
}

const HEALTHY_INDEXES: DbHygieneSnapshot['indexes'] = [
  {
    table_name: 'spaces',
    index_name: 'spaces_pkey',
    is_primary: true,
    is_unique: true,
    is_valid: true,
    predicate: null,
    access_method: 'btree',
    included_columns: [],
    keys: [indexKey('id')],
  },
  {
    table_name: 'spaces',
    index_name: 'ix_spaces_active',
    is_primary: false,
    is_unique: false,
    is_valid: true,
    predicate: '((deleted_at IS NULL) AND (ended_at IS NULL))',
    access_method: 'btree',
    included_columns: [],
    keys: [indexKey('updated_at')],
  },
];

function healthySnapshot(): DbHygieneSnapshot {
  return {
    statementsAvailable: true,
    statements: HEALTHY_STATEMENTS,
    indexes: HEALTHY_INDEXES,
    indexUsage: [
      {
        table_name: 'spaces',
        index_name: 'ix_spaces_active',
        idx_scan: 10_000,
        index_bytes: 2 * 1024 * 1024,
      },
    ],
    tableScans: [
      {
        table_name: 'spaces',
        seq_scan: 10,
        seq_tup_read: 500,
        idx_scan: 10_000,
        n_live_tup: 5_000,
      },
    ],
    storage: [
      {
        table_name: 'spaces',
        table_bytes: '40000000',
        database_bytes: '900000000',
      },
    ],
  };
}

test('healthy database snapshot passes with zero findings', () => {
  const report = evaluateDbHygiene(healthySnapshot());
  expect(report.ok).toBe(true);
  expect(report.findings).toEqual([]);
  expect(formatDbHygieneReport(report)).toContain('Status: PASS');
});

test('performance thresholds catch a 15ms query eating 1.25% of DB time that daily hygiene tolerates', () => {
  const snapshot: DbHygieneSnapshot = {
    ...healthySnapshot(),
    statements: [
      {
        query_id: '200',
        query: 'SELECT * FROM puzzle_content_attempts WHERE owner_id = $1',
        calls: 1_000,
        total_exec_ms: 15_000,
        mean_exec_ms: 15,
        rows: 1_000,
      },
      {
        query_id: '201',
        query: 'SELECT id FROM spaces WHERE id = $1',
        calls: 1_000_000,
        total_exec_ms: 1_200_000,
        mean_exec_ms: 1.2,
        rows: 1_000_000,
      },
    ],
  };
  expect(evaluateDbHygiene(snapshot).ok).toBe(true);
  const report = evaluateDbHygiene(snapshot, PERFORMANCE_DB_HYGIENE_THRESHOLDS);
  expect(report.ok).toBe(false);
  expect(report.findings.map((finding) => finding.kind)).toContain(
    'dominant_slow_query'
  );
});

test('performance thresholds catch a 60ms-average query the daily severe bar misses', () => {
  const snapshot: DbHygieneSnapshot = {
    ...healthySnapshot(),
    statements: [
      {
        query_id: '202',
        query: 'SELECT * FROM outbox_events WHERE created_at > $1',
        calls: 500,
        total_exec_ms: 30_000,
        mean_exec_ms: 60,
        rows: 500,
      },
      {
        query_id: '203',
        query: 'SELECT id FROM spaces WHERE id = $1',
        calls: 2_500_000,
        total_exec_ms: 3_000_000,
        mean_exec_ms: 1.2,
        rows: 2_500_000,
      },
    ],
  };
  expect(evaluateDbHygiene(snapshot).ok).toBe(true);
  const report = evaluateDbHygiene(snapshot, PERFORMANCE_DB_HYGIENE_THRESHOLDS);
  expect(report.ok).toBe(false);
  expect(report.findings.map((finding) => finding.kind)).toContain(
    'severe_mean_latency'
  );
});

test('performance thresholds still pass a healthy database', () => {
  expect(
    evaluateDbHygiene(healthySnapshot(), PERFORMANCE_DB_HYGIENE_THRESHOLDS).ok
  ).toBe(true);
});

test('growth is reported at half the plan, and an unreadable size is not a pass', () => {
  const kinds = (database_bytes: number | string) =>
    evaluateDbHygiene({
      ...healthySnapshot(),
      storage: [{ table_name: 'spaces', table_bytes: 1, database_bytes }],
    }).findings.map((finding) => finding.kind);
  expect(kinds('5000000000')).toEqual([]);
  expect(kinds('5000000001')).toEqual(['storage_near_plan_limit']);
  expect(kinds(0)).toEqual(['storage_near_plan_limit']);
  expect(kinds('unknown')).toEqual(['storage_near_plan_limit']);
  expect(formatDbHygieneReport(evaluateDbHygiene(healthySnapshot()))).toContain(
    '0.90 GB stored. Largest: spaces 40 MB'
  );
});

test('flags catalog introspection storm and dominant slow app queries', () => {
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    statements: [
      {
        query_id: '0',
        query: 'SELECT id FROM profile WHERE id = $1',
        calls: 100_000,
        total_exec_ms: 100_000,
        mean_exec_ms: 1.0,
        rows: 100_000,
      },
      {
        query_id: '1',
        query: 'SELECT indexname FROM pg_indexes WHERE tablename = $1',
        calls: 20_000,
        total_exec_ms: 40_000,
        mean_exec_ms: 2.0,
        rows: 100_000,
      },
      {
        query_id: '2',
        query: 'SELECT * FROM spaces WHERE ended_at IS NULL',
        calls: 1_000,
        total_exec_ms: 70_000,
        mean_exec_ms: 70.0,
        rows: 50_000,
      },
      {
        query_id: '3',
        query: 'SELECT * FROM chess_puzzles WHERE themes LIKE $1',
        calls: 150,
        total_exec_ms: 37_500,
        mean_exec_ms: 250.0,
        rows: 1_500,
      },
    ],
  });
  expect(report.ok).toBe(false);
  expect(report.findings.map((f) => f.kind)).toEqual([
    'catalog_query_share',
    'dominant_slow_query',
    'severe_mean_latency',
  ]);
  expect(formatDbHygieneReport(report)).toContain('Status: FAIL (3 findings)');
});

const FRIENDS_INDEX = {
  table_name: 'friends_requests',
  is_primary: false,
  is_unique: false,
  is_valid: true,
  predicate: null,
  access_method: 'btree',
  included_columns: [],
  keys: [indexKey('from_user_id')],
};

test('flags invalid indexes, prefix-duplicate indexes, unused large indexes, and hot seq scans', () => {
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    indexes: [
      ...HEALTHY_INDEXES,
      { ...FRIENDS_INDEX, index_name: 'ix_fr_broken', is_valid: false },
      { ...FRIENDS_INDEX, index_name: 'ix_fr_narrow' },
      {
        ...FRIENDS_INDEX,
        index_name: 'ix_fr_wide',
        keys: [...FRIENDS_INDEX.keys, indexKey('to_user_id')],
      },
    ],
    indexUsage: [
      ...healthySnapshot().indexUsage,
      {
        table_name: 'chess_puzzles',
        index_name: 'ix_dead_huge',
        idx_scan: 0,
        index_bytes: 12 * 1024 * 1024,
      },
    ],
    tableScans: [
      {
        table_name: 'spaces',
        seq_scan: 500,
        seq_tup_read: 1_500_000,
        idx_scan: 100,
        n_live_tup: 3_000,
      },
    ],
  });
  expect(report.ok).toBe(false);
  expect(report.findings.map((f) => f.kind)).toEqual([
    'invalid_index',
    'redundant_index',
    'unused_large_index',
    'excessive_seq_scan',
  ]);
});

test('flags unavailable pg_stat_statements and avoids unused-index false alarms on idle DBs', () => {
  const unavailable = evaluateDbHygiene({
    ...healthySnapshot(),
    statementsAvailable: false,
    statementsNote: 'permission denied',
  });
  expect(unavailable.findings.map((f) => f.kind)).toEqual([
    'pg_stat_statements_unavailable',
  ]);

  const idle = evaluateDbHygiene({
    ...healthySnapshot(),
    statements: [],
    indexes: [],
    indexUsage: [
      {
        table_name: 'chess_puzzles',
        index_name: 'ix_fresh',
        idx_scan: 0,
        index_bytes: 20 * 1024 * 1024,
      },
    ],
    tableScans: [
      {
        table_name: 'chess_puzzles',
        seq_scan: 2,
        seq_tup_read: 20,
        idx_scan: 0,
        n_live_tup: 5_000,
      },
    ],
  });
  expect(idle.ok).toBe(true);
});

test('does not flag indexes with different ordering or without covering included columns', () => {
  const index = {
    table_name: 'spaces',
    is_primary: false,
    is_unique: false,
    is_valid: true,
    predicate: null,
    access_method: 'btree',
    included_columns: [],
  };
  const host = indexKey('host_account_id');
  const id = indexKey('id');
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    indexes: [
      { ...index, index_name: 'autoidx_spaces_a', keys: [host, id] },
      {
        ...index,
        index_name: 'autoidx_spaces_b',
        keys: [host, { ...id, options: 3 }],
      },
      {
        ...index,
        index_name: 'autoidx_spaces_c',
        keys: [host],
        included_columns: ['updated_at'],
      },
      {
        ...index,
        index_name: 'autoidx_spaces_d',
        keys: [host],
        included_columns: ['id'],
      },
    ],
  });
  expect(report.findings.map((finding) => finding.summary)).toEqual([
    'Redundant index autoidx_spaces_d on spaces (host_account_id, id) is prefix-covered by autoidx_spaces_a (host_account_id, id)',
  ]);
  expect(report.findings[0]?.remediation).toContain('workload index plan');
});

test('resolves schema-qualified pg_stat_statements when installed outside search_path', async () => {
  const relation = await resolvePgStatStatementsRelation({
    query: () => Promise.resolve([{ schema_name: 'extensions' }]),
  });
  expect(relation).toBe('"extensions".pg_stat_statements');
  expect(statementHygieneQuery(relation).sql).toContain(
    'FROM "extensions".pg_stat_statements s'
  );

  const fallback = await resolvePgStatStatementsRelation({
    query: () => Promise.resolve([]),
  });
  expect(fallback).toBe('pg_stat_statements');
  expect(statementHygieneQuery(fallback).sql).toContain(
    'FROM pg_stat_statements s'
  );

  const onError = await resolvePgStatStatementsRelation({
    query: () => Promise.reject(new Error('permission denied')),
  });
  expect(onError).toBe('pg_stat_statements');
});

test('statements run by the database provider own role are not counted as app time', () => {
  const query = statementHygieneQuery('pg_stat_statements');
  expect(query.sql).toContain('s.userid NOT IN');
  expect(query.sql).toContain('FROM pg_roles WHERE rolname =');
  expect(query.values).toContain('pscale_admin');
});

test('retiring indexes cannot justify removing active indexes', () => {
  const index = {
    table_name: 'profile',
    is_primary: false,
    is_unique: false,
    is_valid: true,
    predicate: null,
    access_method: 'btree',
    included_columns: [],
    keys: [indexKey('id'), indexKey('username_norm')],
  };
  const active = { ...index, index_name: 'autoidx_profile_ed38797d' };
  const retiring = {
    ...index,
    index_name: 'autoidx_profile_49f53ea1',
    index_comment: JSON.stringify({
      name: 'autoidx_profile_49f53ea1',
      deprecatedAt: 1796608648282,
      usageAtDeprecation: 34166,
    }),
    included_columns: ['avatar_config', 'username'],
  };
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    indexes: [active, retiring],
    indexUsage: [
      {
        table_name: 'profile',
        index_name: retiring.index_name,
        idx_scan: 0,
        index_bytes: 8 * 1024 * 1024,
      },
    ],
  });
  expect(report.findings.map((finding) => finding.kind)).toEqual([
    'unused_large_index',
  ]);
});

test('an equivalent active index covers a retiring index regardless of its name', () => {
  const index = {
    table_name: 'spaces',
    is_primary: false,
    is_unique: false,
    is_valid: true,
    predicate: null,
    access_method: 'btree',
    included_columns: [],
    keys: [indexKey('host_account_id'), indexKey('id')],
  };
  const retiring = {
    ...index,
    index_name: 'autoidx_spaces_00000001',
    index_comment: JSON.stringify({
      name: 'autoidx_spaces_00000001',
      deprecatedAt: 1796608648282,
      usageAtDeprecation: 17,
    }),
  };
  const active = { ...index, index_name: 'autoidx_spaces_00000002' };
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    indexes: [retiring, active],
  });
  expect(report.findings.map((finding) => finding.summary)).toEqual([
    'Redundant index autoidx_spaces_00000001 on spaces (host_account_id, id) is prefix-covered by autoidx_spaces_00000002 (host_account_id, id)',
  ]);
});

test('index hygiene query filters to current_schema inside index_cols, reads plain columns from pg_attribute, and is ignored as self-inspection', () => {
  const queryText = indexHygieneQuery().sql;
  const cteEnd = queryText.indexOf('GROUP BY ix.indexrelid');
  expect(cteEnd).toBeGreaterThan(-1);
  expect(queryText.slice(0, cteEnd)).toContain('n.nspname = current_schema()');
  expect(queryText).toContain('quote_ident(a.attname)');
  expect(queryText).toContain('LEFT JOIN pg_attribute');
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    statements: [
      {
        query_id: '100',
        query: 'SELECT id FROM profile WHERE id = $1',
        calls: 50_000,
        total_exec_ms: 80_000,
        mean_exec_ms: 1.6,
        rows: 50_000,
      },
      {
        query_id: '101',
        query: queryText,
        calls: 100,
        total_exec_ms: 12_000,
        mean_exec_ms: 120,
        rows: 32_800,
      },
    ],
  });
  expect(report.ok).toBe(true);
  expect(report.summary.catalogShare).toBe(0);
  expect(report.findings).toEqual([]);
});

test('ignores db-hygiene own index catalog inspection when computing catalog query share', () => {
  const report = evaluateDbHygiene({
    ...healthySnapshot(),
    statements: [
      {
        query_id: '100',
        query: 'SELECT id FROM profile WHERE id = $1',
        calls: 50_000,
        total_exec_ms: 80_000,
        mean_exec_ms: 1.6,
        rows: 50_000,
      },
      {
        query_id: '101',
        query: `WITH index_cols AS (
          SELECT ix.indexrelid,
            jsonb_agg(pg_get_indexdef(ix.indexrelid, k.ord::int, true) ORDER BY k.ord)
              FILTER (WHERE k.ord <= ix.indnkeyatts) AS keys
          FROM pg_index ix
          CROSS JOIN LATERAL unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
          GROUP BY ix.indexrelid
        )
        SELECT t.relname AS table_name, i.relname AS index_name,
          obj_description(i.oid, 'pg_class') AS index_comment
        FROM pg_index ix
        JOIN pg_class t ON t.oid = ix.indrelid
        JOIN pg_class i ON i.oid = ix.indexrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        LEFT JOIN index_cols ic ON ic.indexrelid = ix.indexrelid`,
        calls: 100,
        total_exec_ms: 12_000,
        mean_exec_ms: 120,
        rows: 32_800,
      },
    ],
  });
  expect(report.ok).toBe(true);
  expect(report.summary.catalogShare).toBe(0);
  expect(report.findings).toEqual([]);
});
