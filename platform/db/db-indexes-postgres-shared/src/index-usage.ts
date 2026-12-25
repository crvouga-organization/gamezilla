import { sortByName } from '@pkgs/db-indexes-root-shared-ts/compare';
import type { UsageInfo } from '@pkgs/db-indexes-root-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { sql, unsafe } from '@pkgs/sql-root-shared-ts/sql';

const MIN_TRACKED_SERVER_VERSION = 150_000;

export async function readIndexUsage(client: SqlClient): Promise<UsageInfo[]> {
  const rows = await client.query(
    unsafe<{
      indexrelname: string;
      idx_scan: number | string;
      epoch: string | null;
    }>(`
      WITH stats_epoch AS (
        SELECT CASE
          WHEN current_setting('server_version_num')::int >= ${String(MIN_TRACKED_SERVER_VERSION)}
          THEN COALESCE(MAX(stats_reset)::text, '') || '@' ||
            pg_postmaster_start_time()::text
          END AS epoch
        FROM pg_stat_database
        WHERE datname = current_database()
      )
      SELECT s.indexrelname, COALESCE(s.idx_scan, 0)::bigint AS idx_scan,
        e.epoch
      FROM pg_stat_user_indexes s
      CROSS JOIN stats_epoch e
      WHERE s.schemaname = current_schema()
      ORDER BY s.indexrelname
    `)
  );
  return sortByName(
    rows.map((r) => {
      const raw = r.idx_scan;
      const scans =
        typeof raw === 'number' ||
        (typeof raw === 'string' && /^\d+$/.test(raw))
          ? Number(raw)
          : Number.NaN;
      const tracked =
        Number.isSafeInteger(scans) &&
        scans >= 0 &&
        typeof r.epoch === 'string' &&
        r.epoch.length > 0;
      return {
        name: r.indexrelname,
        scans: Number.isSafeInteger(scans) && scans >= 0 ? scans : 0,
        epoch: tracked ? r.epoch : null,
      };
    })
  );
}

async function readIndexState(client: SqlClient, name: string) {
  const rows = await client.query<{
    tablename: string;
    indisvalid: boolean;
    indisunique: boolean;
    indisprimary: boolean;
    building: boolean;
  }>(sql`
    SELECT t.relname AS tablename, ix.indisvalid, ix.indisunique, ix.indisprimary,
      p.index_relid IS NOT NULL AS building
    FROM pg_index ix
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = i.relnamespace
    LEFT JOIN pg_stat_progress_create_index p
      ON p.index_relid = i.oid AND p.datname = current_database()
    WHERE n.nspname = current_schema() AND i.relname = ${name} AND t.relkind = 'r'
  `);
  return rows.length === 1 ? rows[0] : undefined;
}

export async function indexBuildInProgress(
  client: SqlClient,
  name: string
): Promise<boolean> {
  return (await readIndexState(client, name))?.building === true;
}

export async function repairBlockReason(
  client: SqlClient,
  name: string,
  table: string
): Promise<string | null> {
  const state = await readIndexState(client, name);
  if (!state || state.tablename !== table) return 'index target changed';
  if (state.building !== false) return 'index build still in progress';
  if (
    state.indisvalid !== false ||
    state.indisunique !== false ||
    state.indisprimary !== false
  )
    return 'index no longer eligible for repair';
  return null;
}
