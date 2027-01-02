import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
} from '@product/game-matchmaking-shared/match-room';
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
  play: (position, uci) =>
    position === 'stub:0' && uci === 'e2e4'
      ? {
          position: 'stub:1',
          history: '1. e4',
          turn: 'black',
          label: 'e4',
          winner: null,
          reason: null,
        }
      : null,
  replay: () => 'stub:0',
  legal: () => ['e2e4'],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);

export async function openFixture(stakes: 'casual' | 'rated' = 'casual') {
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
  const nowIso = env.now().toISOString();
  await db.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id,
      created_at, updated_at, deleted_at, ended_at
    ) VALUES (
      ${'space-1'}, ${env.actorId}, ${env.actorId}, ${env.accountId},
      ${nowIso}, ${nowIso}, ${null}, ${null}
    )
  `);
  await seedMultiplayerGame(db, {
    id: 'game-1',
    white_id: env.actorId,
    black_id: 'bob',
    fen: 'stub:0',
    revision: 0,
    turn: env.actorId,
    outcome: 'ongoing',
    time_control: '5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    clock_at_ms: CASE_NOW_MS,
    stakes,
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (
      id, game_id, owner_id, created_at, updated_at, deleted_at
    ) VALUES (
      ${'player-1'}, ${'game-1'}, ${env.actorId},
      ${nowIso}, ${nowIso}, ${null}
    )
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

export function roomGame(
  actorId: string,
  overrides: Partial<MatchRoomGame> = {}
): MatchRoomGame {
  return {
    id: 'game-1',
    white_id: actorId,
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'stub:1',
    pgn: '1. e4',
    revision: 1,
    turn: 'bob',
    outcome: 'ongoing',
    reason: null,
    time_control: '5+0',
    white_ms: 299_000,
    black_ms: 300_000,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: CASE_NOW_MS,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    rematch_of: null,
    setup_ready: null,
    draw_votes: null,
    rematch_votes: null,
    stakes: 'casual',
    ...overrides,
  };
}

export function createEndedRoomStub(actorId: string, isInTx: () => boolean) {
  const roomCallsInTx: string[] = [];
  const endedState = roomGame(actorId, {
    outcome: 'white',
    reason: 'checkmate',
    turn: '',
  });
  const rooms: RoomServicePort = {
    read: async (topic) => {
      if (isInTx()) roomCallsInTx.push(`read:${topic}`);
      return {};
    },
    hasAuthority: async () => false,
    send: async (topic, _id, payload) => {
      if (isInTx()) roomCallsInTx.push(`send:${topic}`);
      const stateGame = MultiplayerGameChanged.is(payload)
        ? endedState
        : endedState;
      return { ok: true, state: { [MATCH_GAME_KEY]: stateGame } };
    },
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
  return { rooms, roomCallsInTx };
}
