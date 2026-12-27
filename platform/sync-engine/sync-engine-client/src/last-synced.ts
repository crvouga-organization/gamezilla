import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { confirmSnapshots } from '@platform/sync-engine-snapshots-client/query-snapshots';

export async function stampScopesConfirmed(
  db: SqlTx,
  scopeHashes: readonly string[],
  now: Date
): Promise<void> {
  if (scopeHashes.length === 0) return;
  const nowIso = now.toISOString();
  await runSqlChunks(scopeHashes, 900, async (chunk) => {
    await db.run(sql`
      UPDATE sync_engine_scope_meta
      SET last_active_at = ${nowIso}
      WHERE scope_hash IN (${join(chunk)})
        AND deleted_at IS NULL
    `);
  });
  await confirmSnapshots(db, scopeHashes, nowIso);
}

export async function saveStamps(
  db: SqlTx,
  stamps: readonly { readonly scope: string; readonly stamp: string }[]
): Promise<void> {
  await runSqlChunks(stamps, 300, async (chunk) => {
    const cases = chunk.map(
      (item) => sql`WHEN ${item.scope} THEN ${item.stamp}`
    );
    await db.run(sql`
      UPDATE sync_engine_scope_meta
      SET last_stamp = CASE scope_hash ${join(cases, ' ')} END
      WHERE scope_hash IN (${join(chunk.map((item) => item.scope))})
        AND deleted_at IS NULL
    `);
  });
}

export async function readLastSyncedAtMs(
  db: Pick<SqlClient, 'query'>
): Promise<number | null> {
  const rows = await db.query(sql<{ readonly at: string | null }>`
    SELECT MAX(last_active_at) AS "at"
    FROM sync_engine_scope_meta
    WHERE deleted_at IS NULL
  `);
  const at = rows[0]?.at ?? null;
  if (at === null) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
}

export async function seedLastSyncedAt(args: {
  readonly db: Pick<SqlClient, 'query'>;
  readonly known: () => number | null;
  readonly apply: (lastSyncedAtMs: number) => void;
}): Promise<void> {
  const stored = await readLastSyncedAtMs(args.db).catch(() => null);
  if (stored === null) return;
  const known = args.known();
  if (known !== null && known >= stored) return;
  args.apply(stored);
}
