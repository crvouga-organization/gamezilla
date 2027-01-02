import { expect, test } from 'bun:test';
import {
  databasePerformanceRequest,
  encodeStatementStatsSnapshot,
  parseStatementStatsSnapshot,
} from './database-performance';
import { isJsonRecord } from './json-shape';

test('a database-performance check is one synthetic check sample named runtime.database-performance', () => {
  const body = databasePerformanceRequest({
    passed: true,
    environment: 'prd',
    atMs: 1_700_000_000_000,
    version: 'abc123',
  });
  expect(isJsonRecord(body)).toBe(true);
  const text = JSON.stringify(body);
  expect(text).toContain('runtime.database-performance');
  expect(text).toContain('deployment.environment.name');
  expect(text).toContain('"prd"');
});

test('statement stats snapshots round-trip query counters', () => {
  const statements = [
    {
      query_id: '329',
      role_id: '16498',
      query: 'DELETE FROM outbox_events WHERE id = $1',
      calls: 2923,
      total_exec_ms: 30984,
      mean_exec_ms: 10.6,
      rows: 2923,
    },
  ];
  expect(
    parseStatementStatsSnapshot(encodeStatementStatsSnapshot(statements))
  ).toEqual(statements);
});
