import { describe, expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/emulates-postgres-test-client';
import { postgres } from '@pkgs/db-schema-postgres-shared-ts/driver';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import {
  createRecordingPostgresClient,
  type RecordingSqlClient,
} from '@pkgs/db-schema-root-shared-ts/fake-sql-client';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import type { PostgresSqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';

const ROWS = 2500;
const CHUNK = 500;

async function insertEntryRows(sqlClient: PostgresSqlClient): Promise<void> {
  const chunkCount = Math.ceil(ROWS / CHUNK);
  for (let chunk = 0; chunk < chunkCount; chunk++) {
    const start = chunk * CHUNK;
    const end = Math.min(start + CHUNK, ROWS);
    const rows = Array.from({ length: end - start }, (_, offset) => {
      const i = start + offset;
      return [`r${String(i).padStart(4, '0')}`, `label-${i}`];
    });
    await sqlClient.run(
      sql`INSERT INTO entries (id, label) VALUES ${bulk(rows.map((row) => [row[0], row[1]]))}`
    );
  }
}

function countUpdateRuns(recording: RecordingSqlClient): number {
  return recording.calls.filter(
    (c) => c.kind === 'run' && /^UPDATE\b/i.test(c.sql)
  ).length;
}

async function backfillsEveryMatchingRow(): Promise<void> {
  const harness = await createEmulatesPostgresTestClient('backfill_batch');
  try {
    const v1 = registerTables([
      defineTable({
        domain: 'entries',
        name: 'entries',
        columns: { label: 'text' },
      }),
    ]);
    await postgres(v1, harness.sqlClient, {
      skipAdvisoryLock: true,
    }).reconcile();
    await insertEntryRows(harness.sqlClient);

    const recording = createRecordingPostgresClient(
      harness.sqlClient.dbScope,
      harness.sqlClient
    );
    const v2 = registerTables([
      defineTable({
        domain: 'entries',
        name: 'entries',
        columns: {
          label: 'text',
          label_copy: { type: 'text', backfill: { from: 'label' } },
        },
      }),
    ]);
    await postgres(v2, recording, {
      skipAdvisoryLock: true,
      alreadyInTransaction: true,
    }).reconcile();

    expect(countUpdateRuns(recording)).toBeGreaterThan(1);

    const rows = await harness.sqlClient.query<{
      id: string;
      label: string;
      label_copy: string | null;
    }>(sql`SELECT id, label, label_copy FROM entries ORDER BY id`);
    expect(rows.length).toBe(ROWS);
    expect(rows.filter((r) => r.label_copy !== r.label)).toEqual([]);
  } finally {
    await harness.close();
  }
}

async function nullYieldingBackfillTerminates(): Promise<void> {
  const harness = await createEmulatesPostgresTestClient('backfill_null');
  try {
    const v1 = registerTables([
      defineTable({
        domain: 'entries',
        name: 'entries',
        columns: { other_nullable: 'text' },
      }),
    ]);
    await postgres(v1, harness.sqlClient, {
      skipAdvisoryLock: true,
    }).reconcile();
    await harness.sqlClient.run(
      sql`INSERT INTO entries (id, other_nullable) VALUES (${'a'}, ${null}), (${'b'}, ${null})`
    );

    const recording = createRecordingPostgresClient(
      harness.sqlClient.dbScope,
      harness.sqlClient
    );
    const v2 = registerTables([
      defineTable({
        domain: 'entries',
        name: 'entries',
        columns: {
          other_nullable: 'text',
          copied: { type: 'text', backfill: { from: 'other_nullable' } },
        },
      }),
    ]);
    await postgres(v2, recording, {
      skipAdvisoryLock: true,
      alreadyInTransaction: true,
    }).reconcile();

    const rows = await harness.sqlClient.query<{ copied: string | null }>(
      sql`SELECT copied FROM entries ORDER BY id`
    );
    expect(rows).toEqual([{ copied: null }, { copied: null }]);
    expect(countUpdateRuns(recording)).toBe(1);
  } finally {
    await harness.close();
  }
}

describe('postgres batched backfill', () => {
  test(
    'backfills every matching row in more than one UPDATE',
    backfillsEveryMatchingRow,
    60_000
  );

  test(
    'NULL-yielding backfill terminates and leaves the target NULL',
    nullYieldingBackfillTerminates
  );
});

const recoveryEntries = (expand: boolean) =>
  registerTables([
    defineTable({
      domain: 'entries',
      name: 'entries',
      columns: {
        label: 'text',
        ...(expand
          ? { label_copy: { type: 'text', backfill: { from: 'label' } } }
          : {}),
      },
    }),
  ]);

async function interruptSecondBatch(sqlClient: PostgresSqlClient) {
  let attempts = 0;
  await expect(
    sqlClient.transaction(async (tx) => {
      const fault = createRecordingPostgresClient(sqlClient.dbScope, {
        query: (q) => tx.query(q),
        run: (q) =>
          new Promise((resolve) => {
            if (/^UPDATE\b/i.test(q.sql)) {
              attempts += 1;
              if (attempts === 2)
                throw new Error('lost storage after one batch');
            }
            resolve(tx.run(q));
          }),
      });
      await postgres(recoveryEntries(true), fault, {
        alreadyInTransaction: true,
        skipAdvisoryLock: true,
        indexPhase: 'skip',
      }).reconcile();
    })
  ).rejects.toThrow('lost storage after one batch');
  expect(attempts).toBe(2);
  expect(
    await sqlClient.query(
      sql<{
        column_name: string;
      }>`SELECT column_name FROM information_schema.columns WHERE table_name = 'entries' AND column_name = 'label_copy'`
    )
  ).toEqual([]);
}

test('an interrupted second batch rolls back the expansion before a clean rolling upgrade', async () => {
  const harness = await createEmulatesPostgresTestClient('backfill_recovery');
  const { sqlClient } = harness;
  try {
    await postgres(recoveryEntries(false), sqlClient).reconcile();
    await insertEntryRows(sqlClient);
    await interruptSecondBatch(sqlClient);
    await sqlClient.run(
      sql`INSERT INTO entries (id, label) VALUES ('old-client', 'still writable')`
    );
    await postgres(recoveryEntries(true), sqlClient).reconcile();
    const restored = await sqlClient.query(
      sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM entries WHERE label_copy = label`
    );
    expect(restored).toEqual([{ n: ROWS + 1 }]);
    await sqlClient.run(
      sql`INSERT INTO entries (id, label) VALUES ('rolling', 'old writer')`
    );
    await sqlClient.run(
      sql`INSERT INTO entries (id, label, label_copy) VALUES ('new-writer', 'old reader', 'new reader')`
    );
    expect(
      await sqlClient.query(
        sql<{
          label: string;
        }>`SELECT label FROM entries WHERE id = 'new-writer'`
      )
    ).toEqual([{ label: 'old reader' }]);
    expect(
      await sqlClient.query(
        sql<{
          label_copy: string | null;
        }>`SELECT label_copy FROM entries WHERE id = 'rolling'`
      )
    ).toEqual([{ label_copy: null }]);
  } finally {
    await harness.close();
  }
}, 60_000);
