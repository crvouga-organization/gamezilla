import type { OwnerRequest } from '@platform/matchmaking-shared/identity';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { isRecord } from './wire-values';

export async function isRequestIdReused(
  tx: SqlTx,
  input: OwnerRequest,
  kind: string
): Promise<boolean> {
  const rows: readonly unknown[] = await tx.query(sql<{ kind: string }>`
    SELECT kind FROM matchmaking_requests
    WHERE owner_id = ${input.ownerId} AND request_id = ${input.requestId}`);
  return rows.some((row) => isRecord(row) && row['kind'] !== kind);
}
