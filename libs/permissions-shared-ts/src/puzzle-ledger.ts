import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { runSqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';
import type { CaseInput } from './people';
import { countInput, DMN_INPUT } from './people';
import { ACTION } from './permission-catalog';

const DAY_MS = 86_400_000;
const MAX_STARTED_ENTRIES = 10_000;

export type LedgerEntry = {
  readonly amount: number;
  readonly consumed_at: string;
};

export function utcMidnightOf(nowMs: number): number {
  return Math.floor(nowMs / DAY_MS) * DAY_MS;
}

export function startedEntries(
  input: CaseInput,
  nowMs: number
): readonly LedgerEntry[] {
  const midnight = utcMidnightOf(nowMs);
  const entry = (atMs: number): LedgerEntry => ({
    amount: 1,
    consumed_at: new Date(atMs).toISOString(),
  });
  const todayCount = countInput(input, DMN_INPUT.today);
  const earlierCount = countInput(input, DMN_INPUT.earlier);
  assert.nonNegativeInteger(
    todayCount,
    'today started entry count must be a non-negative integer'
  );
  assert.inRange(
    todayCount,
    0,
    MAX_STARTED_ENTRIES,
    'today started entry count must be bounded'
  );
  assert.nonNegativeInteger(
    earlierCount,
    'earlier started entry count must be a non-negative integer'
  );
  assert.inRange(
    earlierCount,
    0,
    MAX_STARTED_ENTRIES,
    'earlier started entry count must be bounded'
  );
  return [
    ...Array.from({ length: todayCount }, () => entry(midnight)),
    ...Array.from({ length: earlierCount }, () => entry(midnight - 1)),
  ];
}

export async function insertStarted(
  db: SqlClient,
  args: {
    readonly ownerId: string;
    readonly entries: readonly LedgerEntry[];
  }
): Promise<void> {
  const rows = args.entries.map((entry, index) => {
    const id = `started-${String(index)}`;
    return [
      id,
      args.ownerId,
      ACTION.puzzleRatedSolve,
      id,
      entry.amount,
      entry.consumed_at,
      'seeded',
      entry.consumed_at,
      entry.consumed_at,
      null,
    ] as const;
  });
  await runSqlChunks(rows, 50, async (chunk) => {
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at,
        policy_version, created_at, updated_at, deleted_at
      ) VALUES ${bulk(
        chunk.map((row) => [
          row[0],
          row[1],
          row[2],
          row[3],
          row[4],
          row[5],
          row[6],
          row[7],
          row[8],
          row[9],
        ])
      )}
    `);
  });
}
