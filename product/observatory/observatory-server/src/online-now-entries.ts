import {
  type LiveActivity,
  type LivePlace,
  liveActivitySchema,
  livePlaceSchema,
} from '@libs/observatory-shared-ts/live-session';
import type { OnlineNowEntry } from '@libs/observatory-shared-ts/online-now-query';
import { ProfileReadRepository } from '@libs/profile-shared-ts/read-profile';
import type { LiveSessionRow, SessionReader } from './live-session-reads';

function placeOf(value: string): LivePlace {
  const parsed = livePlaceSchema.safeParse(value);
  return parsed.success ? parsed.data : 'other';
}

function activityOf(value: string): LiveActivity {
  const parsed = liveActivitySchema.safeParse(value);
  return parsed.success ? parsed.data : 'browsing';
}

export async function onlineNowEntries(
  db: SessionReader,
  rows: readonly LiveSessionRow[]
): Promise<OnlineNowEntry[]> {
  const accounts = [...new Set(rows.map((row) => row.account_id))];
  const cards = await new ProfileReadRepository(db).readCardsByIds(accounts);
  const byId = new Map(cards.map((card) => [card.userId, card]));
  return rows.map((row) => {
    return {
      sessionId: row.id,
      username: byId.get(row.account_id)?.username ?? '',
      avatarConfig: byId.get(row.account_id)?.avatarConfig ?? null,
      accountId: row.account_id,
      place: placeOf(row.place),
      activity: activityOf(row.activity),
      game: row.game,
      heartbeatAtMs: new Date(row.heartbeat_at).getTime(),
    };
  });
}
