import type { OnlineNowEntry } from '@libs/observatory-shared-ts/online-now-query';
import { readOnlineSessions, type SessionReader } from './live-session-reads';
import { onlineNowEntries } from './online-now-entries';
import { fitIntoResult } from './result-bounds';

export async function listOnlineNow(
  db: SessionReader,
  nowMs: number
): Promise<OnlineNowEntry[]> {
  const rows = await readOnlineSessions(db, nowMs);
  return fitIntoResult(await onlineNowEntries(db, rows));
}
