import sql from '@platform/sql-shared/sql';
import type { ProductHarness } from '@product/test-world-harness/harness';

export async function liveSessionReports({ harness }: ProductHarness) {
  const rows = await harness.serverSql.sqlClient.query(sql<{
    heartbeat_at: string;
  }>`
    SELECT heartbeat_at FROM population_live_sessions WHERE deleted_at IS NULL`);
  return rows.map((row) => row.heartbeat_at);
}
