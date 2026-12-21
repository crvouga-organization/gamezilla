import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

export function dismissOwnNotification(
  tx: SqlTx,
  target: { readonly id: string; readonly userId: string },
  nowIso: string
): Promise<readonly Record<string, unknown>[]> {
  return new Promise<readonly Record<string, unknown>[]>((resolve) => {
    resolve(
      tx.query(
        sql<Record<string, unknown>>`
      UPDATE notifications
         SET dismissed_at = ${nowIso},
             read_at = COALESCE(read_at, ${nowIso}),
             updated_at = ${nowIso}
       WHERE id = ${target.id} AND user_id = ${target.userId}
       RETURNING *`
      )
    );
  });
}
