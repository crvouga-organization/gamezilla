import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { MultiplayerNoticesDue } from '@product/game-matchmaking-shared/multiplayer-notices';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { createMultiplayerNoticesConsumer } from '@product/game-session-server/multiplayer-notices-consumer';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import { clientRowToInteraction } from '@product/notifications-shared/row-mapper';
import { NOTIFICATIONS_TABLES } from '@product/notifications-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const games = createTurnGames(
  ['first', 'other'].map((id) => ({
    rules: {
      id,
      recognizes: (position: string) => position.startsWith(`${id}:`),
      initial: () => `${id}:0`,
      play: () => null,
      replay: () => `${id}:0`,
      legal: () => [],
      canWin: () => true,
      moves: () => [],
    },
    capabilities: {},
  }))
);

test.each(['first', 'other'])(
  "a finished game's notice keeps its own match through a later %s game",
  async (next) => {
    const db = await openConformanceDb([
      ...AUTH_TABLES,
      ...MULTIPLAYER_TABLES,
      ...PROFILE_TABLES,
      ...NOTIFICATIONS_TABLES,
    ]);
    const at = '2026-12-28T00:00:00.000Z';
    const first = 'rematch:a/b?x&y';
    const consumer = createMultiplayerNoticesConsumer(games);
    const deliver = (gameId: string) =>
      db.transaction((tx) =>
        consumer.handler(
          { tx, clock: { now: () => Date.parse(at) }, createId: () => 'new' },
          MultiplayerNoticesDue({ gameId }).payload
        )
      );
    const inbox = () => db.query(inboxListSql('alice', 'all'));
    try {
      await db.run(sql`INSERT INTO profile (id, username, created_at, updated_at)
        VALUES ('alice', 'alice', ${at}, ${at}), ('bob', 'bob', ${at}, ${at})`);
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, created_at, updated_at)
        VALUES (${first}, 'alice', 'bob', 'first:final', 'moves', 2, 'bob', 'white', '1d', ${at}, ${at})`);
      await deliver(first);
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, created_at, updated_at)
        VALUES ('b', 'alice', 'bob', ${`${next}:live`}, 'moves', 2, 'alice', 'ongoing', '1d', ${at}, ${at})`);
      await deliver('b');
      const active = (await inbox()).map(clientRowToInteraction);
      expect(active.find((item) => item.sourceId === 'b')?.deepLink).toEqual({
        path: `/${next}/multiplayer`,
      });
      const path = '/first/multiplayer?result=rematch%3Aa%2Fb%3Fx%26y';
      expect(active.find((item) => item.sourceId === first)?.deepLink).toEqual({
        path,
      });
      await db.run(
        sql`UPDATE chess_multiplayer_games SET outcome = 'black' WHERE id = 'b'`
      );
      await deliver('b');
      const rows = await inbox();
      const old = present(
        rows.find((row) => row.source_id === first),
        'first result'
      );
      expect(old.deep_link_path).toBe(path);
      expect(
        clientRowToInteraction({ ...old, deep_link_path: '/first/multiplayer' })
          .deepLink
      ).toEqual({ path });
      expect(rows.find((row) => row.source_id === 'b')?.deep_link_path).toBe(
        `/${next}/multiplayer?result=b`
      );
    } finally {
      await db.disconnect();
    }
  }
);
