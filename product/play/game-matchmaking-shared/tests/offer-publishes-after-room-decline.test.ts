import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGameSchema,
} from '@product/game-matchmaking-shared/match-room';
import { offerMultiplayerDrawMutation } from '@product/game-matchmaking-shared/multiplayer-draw-mutations';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const billingSubscriptions = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const stubRules: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);

function roomGame(
  actorId: string,
  overrides: Partial<MatchRoomGame> = {}
): MatchRoomGame {
  return {
    id: 'game-1',
    white_id: actorId,
    black_id: 'bob',
    fen: 'stub:1',
    pgn: '1. e4',
    revision: 1,
    turn: 'bob',
    outcome: 'ongoing',
    reason: null,
    time_control: '5+0',
    white_ms: 299_000,
    black_ms: 300_000,
    clock_at_ms: CASE_NOW_MS,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    stakes: 'casual',
    ...overrides,
  };
}

function makeRooms(
  overrides: Partial<Pick<RoomServicePort, 'read' | 'send'>>
): RoomServicePort {
  return {
    read: overrides.read ?? (async () => ({})),
    hasAuthority: async () => false,
    send: overrides.send ?? (async () => ({ ok: true, state: {} })),
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

async function openOfferFixture() {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('account without a subscription', CASE_NOW_MS),
    turnGames: GAMES,
  };
  const iso = env.now().toISOString();
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at, ended_at)
    VALUES (${'space-1'}, ${env.actorId}, ${env.actorId}, ${env.accountId}, ${iso}, ${iso}, ${null}, ${null})
  `);
  await seedMultiplayerGame(db, {
    id: 'game-1',
    white_id: env.actorId,
    black_id: 'bob',
    fen: 'stub:1',
    pgn: '1. e4',
    revision: 1,
    turn: 'bob',
    outcome: 'ongoing',
    time_control: '5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    clock_at_ms: CASE_NOW_MS,
    stakes: 'casual',
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, game_id, owner_id, created_at, updated_at, deleted_at)
    VALUES (${'player-1'}, ${'game-1'}, ${env.actorId}, ${iso}, ${iso}, ${null})
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

function roomsThatMovedOn(
  actorId: string,
  since: Partial<MatchRoomGame>
): RoomServicePort {
  const offered = roomGame(actorId, { draw_offer_by: actorId });
  const now = roomGame(actorId, { draw_offer_by: '', ...since });
  return makeRooms({
    send: async (_topic, _id, payload) => ({
      ok: true,
      state: {
        [MATCH_GAME_KEY]: MultiplayerGameChanged.is(payload) ? now : offered,
      },
    }),
    read: async () => ({ [MATCH_GAME_KEY]: now }),
  });
}

async function publishedGames(
  db: SqlClient
): Promise<readonly MatchRoomGame[]> {
  const published = await db.query(
    sql<{
      payload: string;
    }>`SELECT payload FROM outbox_events WHERE type = ${MultiplayerGameChanged.type}`
  );
  return published.map(({ payload }) =>
    matchRoomGameSchema.parse(JSON.parse(payload))
  );
}

type SavedGame = Pick<
  MultiplayerGame,
  | 'draw_offer_by'
  | 'outcome'
  | 'rematch_offer_by'
  | 'revision'
  | 'white_rating_diff'
  | 'black_rating_diff'
>;

async function refusalOf(saving: Promise<void>): Promise<string | null> {
  try {
    await saving;
    return null;
  } catch (error) {
    if (error instanceof MutationError) return error.code;
    throw error;
  }
}

async function savedOffer(
  since: Partial<MatchRoomGame>,
  meanwhile: (db: SqlClient) => Promise<unknown> = async () => undefined
) {
  const { db, env } = await openOfferFixture();
  try {
    const liveEnv = { ...env, rooms: roomsThatMovedOn(env.actorId, since) };
    const args = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'r-offer-then-moved-on',
    };
    const prepared = await offerMultiplayerDrawMutation.prepare?.(
      { tx: db, env: liveEnv },
      args
    );
    await meanwhile(db);
    const refusal = await refusalOf(
      offerMultiplayerDrawMutation.run({ tx: db, env: liveEnv, prepared }, args)
    );
    const [row] = await db.query(
      sql<SavedGame>`SELECT draw_offer_by, outcome, rematch_offer_by, revision, white_rating_diff, black_rating_diff
        FROM chess_multiplayer_games WHERE id = ${'game-1'}`
    );
    return {
      row,
      published: await publishedGames(db),
      actorId: env.actorId,
      refusal,
    };
  } finally {
    await db.disconnect();
  }
}

test('a prepared offer still publishes the offer after the room has already declined it', async () => {
  const { row, published, actorId } = await savedOffer({});
  expect(row?.draw_offer_by ?? '').toBe('');
  expect(published.map((game) => game.draw_offer_by)).toEqual([actorId]);
});

test.each([
  { ended: 'by its answer', revision: 1, outcome: 'draw', reason: 'agreement' },
  { ended: 'by a move', revision: 2, outcome: 'black', reason: 'checkmate' },
] as const)(
  'a prepared offer publishes the offer and the rated result after the room has already ended the game $ended',
  async ({ revision, outcome, reason }) => {
    const { row, published, actorId } = await savedOffer({
      revision,
      outcome,
      reason,
    });
    expect(row).toMatchObject({ outcome, revision });
    expect(row?.white_rating_diff).toBeNumber();
    expect(published).toHaveLength(2);
    expect(published).toContainEqual(
      expect.objectContaining({
        outcome: 'ongoing',
        revision: 1,
        draw_offer_by: actorId,
      })
    );
    expect(published).toContainEqual(
      expect.objectContaining({
        outcome,
        revision,
        white_rating_diff: row?.white_rating_diff,
        black_rating_diff: row?.black_rating_diff,
      })
    );
  }
);

test('a prepared offer that is saved after the game has ended is refused and leaves the result and the rematch offer standing', async () => {
  const { row, published, refusal } = await savedOffer({}, (db) =>
    db.run(sql`UPDATE chess_multiplayer_games
      SET outcome = ${'black'}, reason = ${'resignation'}, rematch_offer_by = ${'bob'}
      WHERE id = ${'game-1'}`)
  );
  expect(refusal).toBe('CHESS_GAME_OVER');
  expect(row).toMatchObject({ outcome: 'black', rematch_offer_by: 'bob' });
  expect(published).toEqual([]);
});
