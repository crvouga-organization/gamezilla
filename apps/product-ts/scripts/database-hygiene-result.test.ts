import { describe, expect, test } from 'bun:test';
import {
  databaseHygieneRequest,
  parseDatabaseHygieneArgs,
} from './database-hygiene-result';
import { isJsonRecord } from './json-shape';

describe('parseDatabaseHygieneArgs', () => {
  test('parses --passed and --failed flags cleanly', () => {
    expect(parseDatabaseHygieneArgs(['--env', 'prd', '--passed'])).toEqual({
      environment: 'prd',
      passed: true,
    });
    expect(parseDatabaseHygieneArgs(['--env', 'prd', '--failed'])).toEqual({
      environment: 'prd',
      passed: false,
    });
    expect(
      parseDatabaseHygieneArgs(['--env', 'prd', '--passed', 'false'])
    ).toEqual({
      environment: 'prd',
      passed: false,
    });
  });

  test('requires --passed or --failed', () => {
    expect(() => parseDatabaseHygieneArgs(['--env', 'prd'])).toThrow(
      'database-hygiene-result: pass --passed or --failed'
    );
  });
});

test('a hygiene check is one synthetic check sample named runtime.database-hygiene', () => {
  const body = databaseHygieneRequest({
    passed: true,
    environment: 'prd',
    atMs: 1_700_000_000_000,
    version: 'abc123',
  });
  expect(isJsonRecord(body)).toBe(true);
  const text = JSON.stringify(body);
  expect(text).toContain('runtime.database-hygiene');
  expect(text).toContain('deployment.environment.name');
  expect(text).toContain('"prd"');
});
