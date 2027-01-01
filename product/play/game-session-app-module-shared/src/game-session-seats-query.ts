import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMapEntry } from '@platform/sync-engine-shared/topic-map';

export const GAME_SESSION_SEATS_TOPIC_MAP = {
  chess_game_session_seats: {
    topics(row, ctx) {
      return [`user:${String(row['owner_id'] ?? ctx.actorId)}`];
    },
  } satisfies TopicMapEntry,
} as const;

export const gameSessionSeatsQuery = defineQuery({
  hydrates: ['chess_game_session_seats'],
  name: 'gameSessionSeats',
  changesWith: 'owner',
  optimisticRowOwner(table, id) {
    if (table !== 'chess_game_session_seats') return undefined;
    const [owner, space, extra] = id.split(':');
    return owner && space && extra === undefined ? owner : undefined;
  },
  async run(ctx) {
    return {
      chess_game_session_seats: await ctx.db.query(
        sql`SELECT * FROM chess_game_session_seats WHERE owner_id = ${ctx.env.actorId} ORDER BY id`
      ),
    };
  },
});
