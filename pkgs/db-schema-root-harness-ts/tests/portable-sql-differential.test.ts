import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { raw } from '@pkgs/sql-root-shared-ts/sql';

function sqliteValue(sqlText: string): unknown {
  const db = new Database(':memory:');
  const row = db.query<{ v: unknown }, []>(sqlText).get();
  return row?.v ?? null;
}

async function postgresValue(sqlText: string): Promise<unknown> {
  const harness = await createMockingbirdPostgresTestClient('portable-sql');
  try {
    const rows = await harness.sqlClient.query(raw<{ v: unknown }>(sqlText));
    return rows[0]?.v ?? null;
  } finally {
    await harness.close();
  }
}

describe('engine behavior the static SQL rules rely on', () => {
  test('integer division truncates on both engines', async () => {
    const sqlite = sqliteValue('SELECT (5 / 2) AS v');
    const postgres = await postgresValue('SELECT (5 / 2) AS v');
    expect(sqlite).toBe(2);
    expect(Number(postgres)).toBe(2);
  });

  test('equality with NULL is unknown on both engines', async () => {
    expect(sqliteValue('SELECT (1 = NULL) AS v')).toBeNull();
    expect(await postgresValue('SELECT (1 = NULL) AS v')).toBeNull();
  });

  test('boolean true is 1 on SQLite and true on Postgres', async () => {
    expect(sqliteValue('SELECT (1 = 1) AS v')).toBe(1);
    expect(await postgresValue('SELECT (1 = 1) AS v')).toBe(true);
  });
});
