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
import { MULTISEAT_RULES } from './multiseat-fixture';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const GAMES = createTurnGames([
  { rules: countingRules('count'), capabilities: {} },
  { rules: MULTISEAT_RULES, capabilities: {} },
]);
const GAME_ID = 'live-game';

type Live = Partial<MatchRoomGame> & {
  readonly moves: number;
  readonly answers?: 'nothing' | 'only a refusal';
};

function refusal(code: string, reason: string) {
  return {
    ok: false,
    error: { type: ROOM_ERROR_TYPE.conflict, code, reason },
  } as const;
}

function matchRoom(started: MatchRoomGame, answers: Live['answers']) {
  let game = started;
  const state = () => ({ [MATCH_GAME_KEY]: game });
  const rooms: RoomServicePort = {
    read: async () => state(),
    send: async (_topic, _id, message) => {
      if (answers === 'nothing') throw new Error('the room is out of reach');
      if (!DecideMultiplayerGame.is(message))
        return { ok: true, state: state() };
      if (answers === 'only a refusal')
        return refusal('GAME_BUSY', 'try again');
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
        return refusal(error.code, error.message);
      }
    },
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: state() }),
    hasAuthority: async () => true,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
  return { rooms, ended: () => [game.outcome, game.reason] };
}

async function deleteAccountDuring({ moves, answers, ...live }: Live) {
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
      red_id: live.red_id ?? null,
      blue_id: live.blue_id ?? null,
      fen: live.fen ?? 'count:0',
      pgn: '',
      revision: 0,
      turn: env.actorId,
      outcome: 'ongoing',
    } as const;
    await seedMultiplayerGame(db, saved);
    const room = matchRoom(
      {
        ...saved,
        fen: 'count:1',
        reason: null,
        paused_at_ms: null,
        ...live,
        revision: moves,
      },
      answers
    );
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
    return { saved: present(rows[0], 'saved game'), room: room.ended() };
  } finally {
    await db.disconnect();
  }
}

// regression: account-deletion-leaves-live-game-running
test('deleting an account gives the opponent the win in a live game further on than its saved copy', async () => {
  expect(await deleteAccountDuring({ moves: 5 })).toEqual({
    saved: { outcome: 'black', reason: 'account deletion', revision: 5 },
    room: ['black', 'account deletion'],
  });
});

// regression: account-deletion-shown-as-resignation
test('deleting an account before both people moved ends the live game without a winner', async () => {
  const ended = await deleteAccountDuring({ moves: 1 });
  expect(ended.saved.outcome).toBe('aborted');
  expect(ended.room).toEqual(['aborted', 'account deletion']);
});

test('a live game that is already decided keeps its result when an account goes', async () => {
  const ended = await deleteAccountDuring({
    moves: 6,
    outcome: 'white',
    reason: 'finished counting',
  });
  expect(ended.saved).toEqual({
    outcome: 'white',
    reason: 'finished counting',
    revision: 6,
  });
});

test('leaving a live game of four ends it for everyone without a winner', async () => {
  const ended = await deleteAccountDuring({
    moves: 5,
    fen: 'four-seat-reference:5',
    red_id: 'carol',
    blue_id: 'dave',
  });
  expect(ended.saved.outcome).toBe('draw');
  expect(ended.room).toEqual(['draw', 'participant withdrew']);
});

test.each(['nothing', 'only a refusal'] as const)(
  'an account goes and its saved game ends although the room answers %s',
  async (answers) => {
    const ended = await deleteAccountDuring({ moves: 5, answers });
    expect(ended.saved).toEqual({
      outcome: 'aborted',
      reason: 'account deletion',
      revision: 0,
    });
  }
);
