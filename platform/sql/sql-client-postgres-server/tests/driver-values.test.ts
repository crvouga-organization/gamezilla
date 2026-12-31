import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePostgresPort } from '@platform/postgres-emulates-server/free-port';
import { startEmulatesPostgres } from '@platform/postgres-emulates-server/start';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { raw } from '@platform/sql-shared/sql';

const dbScope = createPostgresDbScope('public');
const server = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'driver-values-')),
});
const { sqlClient: overTheWire } = await openPgClient({
  connectionString: server.url,
  dbScope,
});
const inMemory = SqlClientImplEmulatesPostgres.open({ dbScope });

afterAll(async () => {
  await overTheWire.disconnect();
  await inMemory.disconnect();
  await server.stop();
});

const LITERALS: Readonly<Record<string, readonly string[]>> = {
  bool: ['true', 'false'],
  bytea: [String.raw`'\x00ff41'`],
  bpchar: ["'padded  '"],
  date: ["'2024-02-29'"],
  float4: ['2.5', "'NaN'"],
  float8: ['0.1', "'Infinity'"],
  int2: ['-7'],
  int4: ['2147483647'],
  int8: ['12', '9007199254740993'],
  interval: ["'1 day 02:03:04'"],
  json: [`'{"b": [1, null], "a": "x"}'`, `'"12"'`, "'null'", "'false'"],
  jsonb: [`'{"b": [1, null], "a": "x"}'`, `'"12"'`, "'null'", "'false'"],
  numeric: ['1.50'],
  text: ["'2024-02-29 10:00:00+00'", "'{1,2}'", "''"],
  time: ["'10:20:30.5'"],
  timestamp: ["'2024-02-29 10:20:30.123'"],
  timestamptz: ["'2024-02-29 10:20:30.123+00'", "'infinity'"],
  uuid: ["'00000000-0000-1000-8000-0000000000ff'"],
  varchar: ["'short'"],
};

const HAS_NO_ARRAY_SYNTAX: ReadonlySet<string> = new Set(['interval']);

const TYPES = Object.entries(LITERALS).flatMap(([type, literals]) => {
  const values = [...literals, 'NULL'].map((literal) => `${literal}::${type}`);
  const array = `ARRAY[${values.join(', ')}]::${type}[]`;
  return HAS_NO_ARRAY_SYNTAX.has(type) ? values : [...values, array];
});

type Row = Record<string, unknown>;

async function changeWithin(client: SqlClient) {
  await client.run(
    raw('CREATE TABLE moments (id int8, at timestamptz, note jsonb)')
  );
  return client.transaction((tx) =>
    tx.query(
      raw<Row>(
        `INSERT INTO moments (id, at, note) VALUES (1, '2024-02-29 10:20:30+00', '{"a":1}') RETURNING *`
      )
    )
  );
}

describe('the test database answers with the values of the production driver', () => {
  // regression: the-test-database-hid-what-the-driver-answers
  test.each(TYPES)('%s', async (expression) => {
    const statement = raw<{ value: unknown }>(`SELECT ${expression} AS value`);
    const [expected] = await overTheWire.query(statement);
    const [answer] = await inMemory.query(statement);
    expect(answer).toStrictEqual(expected);
    expect(Buffer.isBuffer(answer?.['value'])).toBe(
      Buffer.isBuffer(expected?.['value'])
    );
  });

  test('a JSON value has the key order of PostgreSQL alone and in combined reads', async () => {
    const stored = `SELECT '{"version": 1, "id": {"bb": 1, "a": 2}}'::jsonb AS value`;
    const [alone] = await inMemory.query(raw<Row>(stored));
    const [combined] = await inMemory.query(
      raw<Row>(
        `WITH _b0 AS (${stored}) SELECT (SELECT json_agg(_r) FROM _b0 AS _r) AS rows`
      )
    );
    const inOrder = '{"value":{"id":{"a":2,"bb":1},"version":1}}';
    expect(JSON.stringify(alone)).toBe(inOrder);
    expect(JSON.stringify(combined)).toBe(`{"rows":[${inOrder}]}`);
  });

  test('also inside a transaction and in the rows that a change returns', async () => {
    const answers = [
      await changeWithin(overTheWire),
      await changeWithin(inMemory),
    ];
    expect(answers[1]).toStrictEqual(answers[0]);
    expect(answers[1]).toEqual([
      { id: 1, at: '2024-02-29T10:20:30.000Z', note: { a: 1 } },
    ]);
  });
});
