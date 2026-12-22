import { expect, test } from 'bun:test';
import { withdrawMultiplayer } from '@libs/game-matchmaking-shared-ts/account-privacy';
import {
  bothHaveMoved,
  type MultiplayerGame,
} from '@libs/game-matchmaking-shared-ts/game-state';
import {
  DecideMultiplayerGame,
  decideMatchIntent,
  multiplayerGameFromRoom,
} from '@libs/game-matchmaking-shared-ts/match-intent';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { ROOM_ERROR_TYPE } from '@pkgs/room-root-shared-ts/types';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { countingRules } from './counting-rules';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const GAMES = createTurnGames([
  { rules: countingRules('count'), capabilities: {} },
]);
const GAME_ID = 'live-game';

function matchRoom(started: MatchRoomGame) {
  let game = started;
  const state = () => ({ [MATCH_GAME_KEY]: game });
  const rooms: RoomServicePort = {
    read: async () => state(),
    send: async (_topic, _id, message) => {
      if (!DecideMultiplayerGame.is(message))
        return { ok: true, state: state() };
      try {
        const live = multiplayerGameFromRoom(game);
        game = decideMatchIntent(live, message.payload, {
          started: bothHaveMoved(live),
          nowMs: CASE_NOW_MS,
          rules: GAMES,
        });
        return { ok: true, state: state() };
      } catch (error) {
        if (!(error instanceof MutationError)) throw error;
        return {
          ok: false,
          error: {
            type: ROOM_ERROR_TYPE.conflict,
            code: error.code,
            reason: error.message,
          },
        };
      }
    },
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: state() }),
    hasAuthority: async () => true,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
  return { rooms, outcome: () => game.outcome };
}

async function deleteAccountDuring(live: { readonly moves: number }) {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  try {
    await reconcileOutbox(db);
    const env = mutationEnvFor('free account', CASE_NOW_MS);
    const saved = {
      id: GAME_ID,
      white_id: env.actorId,
      black_id: 'bob',
      fen: 'count:0',
      pgn: '',
      revision: 0,
      turn: env.actorId,
      outcome: 'ongoing',
    } as const;
    await seedMultiplayerGame(db, saved);
    const room = matchRoom({
      ...saved,
      fen: 'count:1',
      revision: live.moves,
      reason: null,
      paused_at_ms: null,
    });
    await db.transaction((tx) =>
      withdrawMultiplayer({
        tx,
        env: {
          ...env,
          serverNow: () => new Date(CASE_NOW_MS),
          turnGames: GAMES,
          rooms: room.rooms,
        },
      })
    );
    const rows = await db.query(
      sql<
        Pick<MultiplayerGame, 'outcome' | 'reason' | 'revision'>
      >`SELECT outcome, reason, revision FROM chess_multiplayer_games WHERE id = ${GAME_ID}`
    );
    return { saved: present(rows[0], 'saved game'), room: room.outcome() };
  } finally {
    await db.disconnect();
  }
}

// regression: account-deletion-leaves-live-game-running
test('deleting an account gives the opponent the win in a live game further on than its saved copy', async () => {
  expect(await deleteAccountDuring({ moves: 5 })).toEqual({
    saved: { outcome: 'black', reason: 'account deletion', revision: 5 },
    room: 'black',
  });
});

test('deleting an account before both people moved ends the live game without a winner', async () => {
  const ended = await deleteAccountDuring({ moves: 1 });
  expect(ended.saved.outcome).toBe('aborted');
  expect(ended.room).toBe('aborted');
});
