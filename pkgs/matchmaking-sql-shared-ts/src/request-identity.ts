import type { OwnerRequest } from '@pkgs/matchmaking-root-shared-ts/identity';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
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
