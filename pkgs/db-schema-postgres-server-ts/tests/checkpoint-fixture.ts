import { expect } from 'bun:test';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import type { Schema } from '@pkgs/db-schema-root-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';

export type MigrationFixture = {
  dialect: 'postgres' | 'sqlite';
  client: SqlClient;
  reconcile(schema: Schema): Promise<void>;
};
const table = {
  domain: 'rounds',
  name: 'rounds',
  uniqueIndexes: ['receipt'],
} as const;
const columns = { receipt: 'text', verdict: 'text', score: 'integer' } as const;
const original = registerTables([defineTable({ ...table, columns })]);
export const upgradedSchema = registerTables([
  defineTable({
    ...table,
    columns: {
      ...columns,
      summary: { type: 'text', backfill: { from: 'verdict' } },
    },
    indexes: ['score'],
  }),
]);

const data = Array.from({ length: 1025 }, (_, i) => {
  const id = String(i).padStart(4, '0');
  const verdict =
    i % 13 === 0
      ? null
      : `♟️ Match ${id} — O'Connor\n勝利 ${i % 17 === 0 ? 'Ω'.repeat(2048) : ''}`;
  return { id, receipt: 'r-' + id, verdict, score: 2 ** 32 + i };
});

type LegacyRow = (typeof data)[number];
type CurrentRow = LegacyRow & { summary: string | null };
export async function seed(replica: MigrationFixture) {
  await replica.reconcile(original);
  const batch = 200;
  for (let page = 0; page < Math.ceil(data.length / batch); page++) {
    const i = page * batch;
    const rows = data
      .slice(i, i + batch)
      .map((row) => [row.id, row.receipt, row.verdict, row.score]);
    await replica.client.run(
      sql`INSERT INTO rounds (id,receipt,verdict,score) VALUES ${bulk(rows)}`
    );
  }
  expect(
    await replica.client.query(
      sql<LegacyRow>`SELECT id,receipt,verdict,score FROM rounds ORDER BY id`
    )
  ).toEqual(data);
}

export async function rolledUpgrade(replica: MigrationFixture) {
  await replica.reconcile(upgradedSchema);
  if (replica.dialect === 'postgres')
    await expect(replica.reconcile(original)).rejects.toThrow(
      'rounds.summary: column not declared'
    );
  else await replica.reconcile(original);
  const { client } = replica;
  await client.run(
    sql`INSERT INTO rounds(id, receipt, verdict, score) VALUES ('old','r1','draw',0)`
  );
  await client.run(
    sql`INSERT INTO rounds(id, receipt, verdict, score, summary) VALUES ('new','r2','draw',1,'edited')`
  );
  await replica.reconcile(upgradedSchema);
  const before = await client.query(
    sql<CurrentRow>`SELECT id,receipt,verdict,score,summary FROM rounds ORDER BY id`
  );
  expect(before.slice(0, data.length)).toEqual(
    data.map((row) => ({ ...row, summary: row.verdict }))
  );
  expect(before.slice(data.length)).toEqual([
    { id: 'new', receipt: 'r2', verdict: 'draw', score: 1, summary: 'edited' },
    { id: 'old', receipt: 'r1', verdict: 'draw', score: 0, summary: null },
  ]);
  return before;
}

export async function verifyRestored(
  replica: MigrationFixture,
  expected: CurrentRow[]
) {
  const { client } = replica;
  await expect(
    client.transaction(async (tx) => {
      await tx.run(sql`UPDATE rounds SET score=0 WHERE id='0001'`);
      await tx.run(
        sql`INSERT INTO rounds(id,receipt) VALUES ('conflict','r1')`
      );
    })
  ).rejects.toThrow(/unique|duplicate/i);
  expect(
    await client.query(
      sql<CurrentRow>`SELECT id,receipt,verdict,score,summary FROM rounds ORDER BY id`
    )
  ).toEqual(expected);
}
