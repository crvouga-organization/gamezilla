import { expect, test } from 'bun:test';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql, { raw } from '@platform/sql-shared/sql';

async function runSerializableNestedTx(
  client: SqlClientImplEmulatesPostgres
): Promise<{ readonly isolation: string | null; readonly count: number }> {
  return client.transaction(async (outer) => {
    const levelRows = await outer.query(
      raw<{ transaction_isolation: string }>(
        "SELECT current_setting('transaction_isolation') AS transaction_isolation"
      )
    );
    await outer.run(sql`INSERT INTO pg_parity_items (id) VALUES (${1})`);
    const count = await outer.transaction(async (inner) => {
      await inner.run(sql`INSERT INTO pg_parity_items (id) VALUES (${2})`);
      const rows = await inner.query(
        raw<{ n: number | string }>('SELECT COUNT(*) AS n FROM pg_parity_items')
      );
      return Number(rows[0]?.n ?? 0);
    });
    return {
      isolation: levelRows[0]?.transaction_isolation ?? null,
      count,
    };
  });
}

test('Emulates Postgres opens default transactions with SERIALIZABLE isolation and allows nested pass-through', async () => {
  const client = SqlClientImplEmulatesPostgres.open();
  await client.connect();
  try {
    await client.run(raw('CREATE TABLE pg_parity_items (id INT)'));
    const result = await runSerializableNestedTx(client);
    expect(result.isolation).toBe('serializable');
    expect(result.count).toBe(2);
  } finally {
    await client.disconnect();
  }
});

test('Emulates Postgres delivers times as dates, the way the production driver does', async () => {
  const client = SqlClientImplEmulatesPostgres.open();
  await client.connect();
  try {
    await client.run(
      raw('CREATE TABLE pg_parity_times (id INT, at TIMESTAMPTZ, note TEXT)')
    );
    for (const [id, at] of [
      [1, '2024-06-01T00:00:03.600Z'],
      [2, '2024-06-01T02:00:03+02:00'],
      [3, null],
    ] as const)
      await client.run(
        sql`INSERT INTO pg_parity_times (id, at, note) VALUES (${id}, ${at}, ${at})`
      );
    const rows = await client.query(
      raw<{ at: unknown; note: unknown }>(
        'SELECT at, note FROM pg_parity_times ORDER BY id'
      )
    );
    expect(rows).toEqual([
      {
        at: new Date('2024-06-01T00:00:03.600Z'),
        note: '2024-06-01T00:00:03.600Z',
      },
      {
        at: new Date('2024-06-01T00:00:03.000Z'),
        note: '2024-06-01T02:00:03+02:00',
      },
      { at: null, note: null },
    ]);
    const changed = await client.query(
      raw<{ at: unknown }>(
        "UPDATE pg_parity_times SET at = at + INTERVAL '1 day' WHERE id = 1 RETURNING at"
      )
    );
    expect(changed).toEqual([{ at: new Date('2024-06-02T00:00:03.600Z') }]);
  } finally {
    await client.disconnect();
  }
});
