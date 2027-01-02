import { expect, test } from 'bun:test';
import {
  type DbHygieneSnapshot,
  evaluateDbHygiene,
  PERFORMANCE_DB_HYGIENE_THRESHOLDS,
} from '@platform/observability-cli-shared/db-hygiene';
import { snapshotWithRecentStatements } from '@platform/observability-cli-shared/db-physical-hygiene';

const BACKGROUND = {
  query_id: '201',
  query: 'SELECT id FROM spaces WHERE id = $1',
  calls: 1_000_000,
  total_exec_ms: 1_200_000,
  mean_exec_ms: 1.2,
  rows: 1_000_000,
};

const RETIRED_SLOW = {
  query_id: '329',
  query:
    'DELETE FROM outbox_events WHERE id IN (SELECT e.id FROM outbox_events AS e WHERE COALESCE(e.available_at, e.created_at) <= $1)',
  calls: 2_923,
  total_exec_ms: 30_984,
  mean_exec_ms: 10.6,
  rows: 2_923,
};

function snapshot(
  statements: DbHygieneSnapshot['statements']
): DbHygieneSnapshot {
  return {
    statementsAvailable: true,
    statements,
    indexes: [],
    indexUsage: [],
    tableScans: [],
    storage: [{ table_name: 'spaces', table_bytes: 1, database_bytes: 1 }],
  };
}

test('hourly performance ignores a retired slow query whose call count did not move', () => {
  const previous = snapshot([RETIRED_SLOW, BACKGROUND]);
  const current = snapshot([
    RETIRED_SLOW,
    {
      ...BACKGROUND,
      calls: 1_000_100,
      total_exec_ms: 1_200_120,
      rows: 1_000_100,
    },
  ]);
  expect(evaluateDbHygiene(current, PERFORMANCE_DB_HYGIENE_THRESHOLDS).ok).toBe(
    false
  );
  const recent = snapshotWithRecentStatements(current, previous.statements);
  const report = evaluateDbHygiene(recent, PERFORMANCE_DB_HYGIENE_THRESHOLDS);
  expect(report.ok).toBe(true);
  expect(report.findings).toEqual([]);
});

test('hourly performance still fails a live query that stayed slow in the last interval', () => {
  const live = {
    query_id: '217',
    query: 'WITH _w0 AS (INSERT INTO spaces (id) VALUES ($1)) SELECT 1',
    calls: 901,
    total_exec_ms: 12_704,
    mean_exec_ms: 14.1,
    rows: 901,
  };
  const previous = snapshot([live, BACKGROUND]);
  const current = snapshot([
    {
      ...live,
      calls: 981,
      total_exec_ms: 13_832,
      rows: 981,
    },
    {
      ...BACKGROUND,
      calls: 1_010_000,
      total_exec_ms: 1_320_000,
      rows: 1_010_000,
    },
  ]);
  const recent = snapshotWithRecentStatements(current, previous.statements);
  const report = evaluateDbHygiene(recent, PERFORMANCE_DB_HYGIENE_THRESHOLDS);
  expect(report.ok).toBe(false);
  expect(report.findings.map((finding) => finding.kind)).toContain(
    'dominant_slow_query'
  );
});

test('a retired query stays quiet when another role still runs it a little', () => {
  const query = {
    query_id: '423',
    query: 'SELECT id FROM chess_puzzles',
    mean_exec_ms: 12.7,
  };
  const retired = {
    ...query,
    calls: 20_448,
    total_exec_ms: 258_881,
    rows: 20_448,
  };
  const live = { ...query, calls: 288, total_exec_ms: 3_700, rows: 288 };
  const more = { ...query, calls: 432, total_exec_ms: 5_550, rows: 432 };
  const recent = snapshotWithRecentStatements(
    snapshot([retired, more, BACKGROUND]),
    [retired, live, BACKGROUND]
  );
  expect(recent.statements).toHaveLength(1);
  expect(recent.statements[0]).toMatchObject({
    query_id: '423',
    calls: 144,
    total_exec_ms: 1_850,
  });
  expect(evaluateDbHygiene(recent, PERFORMANCE_DB_HYGIENE_THRESHOLDS).ok).toBe(
    true
  );
});

test('a retired query stays quiet when Postgres forgets a role that seldom ran it', () => {
  const query = {
    query_id: '423',
    query: 'SELECT id FROM chess_puzzles',
    mean_exec_ms: 12.7,
  };
  const retired = {
    ...query,
    role_id: '16498',
    calls: 20_448,
    total_exec_ms: 258_881,
    rows: 20_448,
  };
  const live = {
    ...query,
    role_id: '32522',
    calls: 1_008,
    total_exec_ms: 12_800,
    rows: 1_008,
  };
  const forgotten = {
    ...query,
    role_id: '16495',
    calls: 3,
    total_exec_ms: 40,
    rows: 3,
  };
  const recent = snapshotWithRecentStatements(snapshot([retired, live]), [
    retired,
    live,
    forgotten,
  ]);
  expect(recent.statements).toEqual([]);
});

test('a slow query is still found when several roles share its work', () => {
  const query = {
    query_id: '217',
    query: 'SELECT id FROM spaces',
    mean_exec_ms: 14.1,
  };
  const ran = (role_id: string, calls: number) => ({
    ...query,
    role_id,
    calls,
    total_exec_ms: calls * 14.1,
    rows: calls,
  });
  const recent = snapshotWithRecentStatements(
    snapshot([ran('1', 6_000), ran('2', 5_000)]),
    [ran('1', 1_000)]
  );
  expect(recent.statements).toHaveLength(1);
  expect(Number(recent.statements[0]?.calls)).toBe(10_000);
  expect(
    evaluateDbHygiene(recent, PERFORMANCE_DB_HYGIENE_THRESHOLDS).findings.map(
      ({ kind }) => kind
    )
  ).toContain('dominant_slow_query');
});

test('a query whose counters started over is judged by what it did since', () => {
  const reset = {
    query_id: '217',
    query: 'SELECT id FROM spaces',
    calls: 80,
    total_exec_ms: 1_128,
    mean_exec_ms: 14.1,
    rows: 80,
  };
  const recent = snapshotWithRecentStatements(snapshot([reset]), [
    { ...reset, calls: 901, total_exec_ms: 12_704, rows: 901 },
  ]);
  expect(recent.statements).toEqual([reset]);
});
