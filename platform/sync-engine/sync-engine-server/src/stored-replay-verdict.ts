import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { mutationAppliedId } from '@platform/sync-engine-shared/tables';
import { isSettledMutation } from './known-mutations';
import type { MutationRow, ReplayOutcome } from './replay-mutation';

export type StoredVerdictRow = {
  status: string;
  code: string | null;
  message: string | null;
  meta: unknown;
};

export async function storedReplayVerdict(
  tx: SqlTx,
  mutation: Pick<MutationRow, 'id' | 'clientId'> & {
    readonly accountId: string | null;
  },
  nowMs: number
): Promise<ReplayOutcome> {
  const rows = await tx.query<StoredVerdictRow>(sql`
    SELECT a.status, r.code, r.message, r.meta
    FROM sync_engine_mutations_applied a
    LEFT JOIN sync_engine_write_rejections r ON r.mutation_id = a.mutation_id
    WHERE a.id = ${mutationAppliedId(mutation.id)}
    LIMIT 1
  `);
  const [stored] = rows;
  if (stored === undefined && (await isSettledMutation(tx, mutation, nowMs)))
    return { status: 'duplicate' };
  return replayOutcomeOfStoredRow(stored);
}

export function replayOutcomeOfStoredRow(
  row: StoredVerdictRow | undefined
): ReplayOutcome {
  assert.ok(row !== undefined, 'duplicate mutation must have a stored verdict');
  if (row.status !== 'rejected') return { status: 'duplicate' };
  assert.ok(
    row.code !== null && row.message !== null,
    'rejected mutation must retain its refusal'
  );
  const stored = row.meta ?? undefined;
  const meta: unknown =
    typeof stored === 'string' ? JSON.parse(stored) : stored;
  if (meta !== undefined)
    assert.record(meta, 'stored refusal details must be an object');
  return {
    status: 'rejected',
    code: row.code,
    message: row.message,
    ...(meta === undefined ? {} : { meta }),
  };
}
