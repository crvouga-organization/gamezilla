import { expect, test } from 'bun:test';
import { databasePerformanceRequest } from './database-performance';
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
