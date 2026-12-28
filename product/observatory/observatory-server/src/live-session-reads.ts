import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { idents } from '@platform/sql-shared/sql';
import { LIVE_ONLINE_WINDOW_MS } from '@product/observatory-shared/live-reporting';
import { ONLINE_NOW_LIMIT } from '@product/observatory-shared/online-now-query';
import { isoAt } from './ports';

export type SessionReader = Pick<SqlTx, 'query'>;

export type LiveSessionRow = {
  id: string;
  account_id: string;
  place: string;
  activity: string;
  game: string | null;
  heartbeat_at: string;
};

const SESSION_COLUMNS = idents([
  'id',
  'account_id',
  'place',
  'activity',
  'game',
  'heartbeat_at',
]);

export function onlineCutoff(nowMs: number): string {
  return isoAt(nowMs - LIVE_ONLINE_WINDOW_MS);
}

export function readOnlineSessions(
  db: SessionReader,
  nowMs: number
): Promise<LiveSessionRow[]> {
  return db.query(sql<LiveSessionRow>`
    SELECT ${SESSION_COLUMNS} FROM population_live_sessions
    WHERE deleted_at IS NULL AND heartbeat_at > ${onlineCutoff(nowMs)}
    ORDER BY heartbeat_at DESC, id LIMIT ${ONLINE_NOW_LIMIT}`);
}

export async function readLiveSession(
  db: SessionReader,
  id: string,
  nowMs: number
): Promise<LiveSessionRow | null> {
  const rows = await db.query(sql<LiveSessionRow>`
    SELECT ${SESSION_COLUMNS} FROM population_live_sessions
    WHERE id = ${id} AND deleted_at IS NULL AND heartbeat_at > ${onlineCutoff(nowMs)}`);
  return rows[0] ?? null;
}
