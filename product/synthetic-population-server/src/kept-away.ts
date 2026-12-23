import { onSchedule } from '@product/synthetic-population-shared/daily-schedule';
import { parsePersona } from '@product/synthetic-population-shared/persona';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { isoAt, jsonValue } from './records';

export async function sweepKeptAway(tx: SqlTx, nowMs: number): Promise<void> {
  const now = isoAt(nowMs);
  const rows = await tx.query(
    sql<{
      id: string;
      personality: unknown;
      kept_away_since: string | Date | null;
    }>`SELECT id, personality, kept_away_since FROM population_users WHERE paused = ${false} AND deleted_at IS NULL AND (worker_id IS NULL OR lease_until <= ${now}) ORDER BY created_at, id LIMIT 1000`
  );
  const setIds: string[] = [];
  const clearIds: string[] = [];
  for (const row of rows) {
    const persona = parsePersona(jsonValue(row.personality));
    const waiting =
      persona !== null && onSchedule(persona.dailySchedule, nowMs);
    if (waiting && row.kept_away_since === null) setIds.push(row.id);
    if (!waiting && row.kept_away_since !== null) clearIds.push(row.id);
  }
  await runSqlChunks(setIds, 200, async (chunk) => {
    await tx.run(
      sql`UPDATE population_users SET kept_away_since = ${now} WHERE id IN (${join(chunk)})`
    );
  });
  await runSqlChunks(clearIds, 200, async (chunk) => {
    await tx.run(
      sql`UPDATE population_users SET kept_away_since = ${null} WHERE id IN (${join(chunk)})`
    );
  });
}

export async function admitted(tx: SqlTx, userId: string): Promise<void> {
  await tx.run(
    sql`UPDATE population_users SET kept_away_since = ${null} WHERE id = ${userId}`
  );
}
