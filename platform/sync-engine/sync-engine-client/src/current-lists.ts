import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { presentSnapshotScopes } from '@platform/sync-engine-snapshots-client/query-snapshots';
import type { ListChecks } from './list-checks';
import { withMergeSingleFlight } from './merge';
import type {
  SubscriptionSweepContext,
  SweepEntry,
} from './subscription-runtime-sweep';
import { confirmUnchanged, contractOf } from './subscription-runtime-sweep';
import { markSweepFirst } from './sweep-answers';

const SCOPES_PER_STATEMENT = 900;

async function reopenPresent(
  db: SqlClient,
  scopes: readonly string[],
  nowIso: string
): Promise<ReadonlySet<string>> {
  return withMergeSingleFlight(db, async () => {
    const present = await presentSnapshotScopes(db, scopes);
    await runSqlChunks([...present], SCOPES_PER_STATEMENT, async (chunk) => {
      await db.run(sql`
        UPDATE sync_engine_scope_meta
        SET deleted_at = ${null}, updated_at = ${nowIso}
        WHERE scope_hash IN (${join(chunk.map((scope) => sql`${scope}`))})
          AND deleted_at IS NOT NULL
      `);
    });
    return present;
  });
}

export async function settleAsCurrent(
  ctx: SubscriptionSweepContext,
  entries: readonly SweepEntry[],
  checks?: ListChecks
): Promise<{ readonly missing: readonly string[] }> {
  const cachedPositions =
    checks?.expectsLink() === false ? checks.positions : undefined;
  const settled = entries.map((entry) => {
    const { generation } = entry;
    const isCurrent = (): boolean =>
      ctx.isRunning() && !entry.stopped && entry.generation === generation;
    return {
      entry,
      settlement: { isCurrent },
      cached: cachedPositions?.isAnswered(entry.scope) ?? false,
      contract: contractOf(ctx, entry),
    };
  });
  const scopes = entries.map(({ scope }) => scope);
  const present = await reopenPresent(
    ctx.db,
    scopes,
    ctx.getMergeDeps().env.now().toISOString()
  );
  await confirmUnchanged(
    ctx,
    settled.filter(({ entry }) => present.has(entry.scope))
  );
  return { missing: scopes.filter((scope) => !present.has(scope)) };
}

export function isUnasked(
  entry: Pick<SweepEntry, 'firstDone' | 'leftUnasked'>
): boolean {
  return !entry.firstDone || entry.leftUnasked;
}

export function leaveUnasked(
  ctx: Pick<SubscriptionSweepContext, 'onScopeSettled'>,
  entries: readonly SweepEntry[]
): void {
  for (const entry of entries) {
    entry.leftUnasked = true;
    markSweepFirst(entry);
    ctx.onScopeSettled?.(entry.scope);
  }
}
