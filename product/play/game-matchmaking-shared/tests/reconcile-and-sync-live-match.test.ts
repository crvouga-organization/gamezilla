import { expect, test } from 'bun:test';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { RoomState } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  MATCH_GAME_KEY,
  MatchMoveApplied,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { matchGameIdOf } from '@product/game-matchmaking-shared/profile-match-standings';
import { reconcileLiveGames } from '@product/game-matchmaking-shared/reconcile-live-games';
import {
  synchronizeLiveMatchMutation,
  synchronizeLockedLiveMatch,
} from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const OPEN_RULES: GameRules = {
  id: 'open-reconcile',
  recognizes: (fen) => fen.startsWith('open:') || fen === 'ambiguous',
  initial: () => 'open:0',
  play: () => null,
  replay: () => 'open:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: OPEN_RULES, capabilities: {} }]);

function roomServiceFor(
  readState: () => RoomState,
  sendState?: () => RoomState,
  onSend?: () => void
): RoomServicePort {
  return {
    read: async () => readState(),
    send: async () => {
      onSend?.();
      return { ok: true, state: (sendState ?? readState)() };
    },
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    eraseIdentity: async () => undefined,
  };
}

async function openFixture() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const baseEnv = mutationEnvFor('account without a subscription', CASE_NOW_MS);
  const actorId = baseEnv.actorId;
  await seedMultiplayerGame(db, {
    id: 'live-game-1',
    white_id: actorId,
    black_id: 'bob',
    fen: 'open:0',
    pgn: '',
    revision: 1,
    turn: actorId,
    outcome: 'ongoing',
  });
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  const storedGame: MatchRoomGame = {
    id: 'live-game-1',
    white_id: actorId,
    black_id: 'bob',
    fen: 'open:0',
    pgn: '',
    revision: 1,
    turn: actorId,
    outcome: 'ongoing',
    reason: null,
    paused_at_ms: null,
  };
  return { db, baseEnv, actorId, storedGame };
}

test('MULTIPLAYER_MUTATIONS includes synchronizeLiveMatchMutation', () => {
  expect(MULTIPLAYER_MUTATIONS).toContain(synchronizeLiveMatchMutation);
});

test('reconcileLiveGames skips when rooms are absent, empty, or mismatched', async () => {
  const { db, baseEnv, storedGame } = await openFixture();
  try {
    const ongoing = [
      { id: 'live-game-1', fen: 'open:0', revision: 1, setup_ready: null },
    ];
    const withoutRooms: MutationCtx = {
      tx: db,
      env: {
        ...baseEnv,
        serverNow: () => new Date(CASE_NOW_MS),
        turnGames: GAMES,
      },
    };
    expect(
      await reconcileLiveGames(withoutRooms, 'req-no-rooms', ongoing)
    ).toBe(false);

    let sendCalls = 0;
    const countSend = () => {
      sendCalls += 1;
    };
    await reconcileLiveGames(
      {
        tx: db,
        env: {
          ...withoutRooms.env,
          rooms: roomServiceFor(() => ({}), undefined, countSend),
        },
      },
      'req-empty',
      ongoing
    );
    expect(
      await reconcileLiveGames(
        {
          tx: db,
          env: {
            ...withoutRooms.env,
            rooms: roomServiceFor(
              () => ({ [MATCH_GAME_KEY]: { ...storedGame, id: 'other-game' } }),
              undefined,
              countSend
            ),
          },
        },
        'req-mismatch',
        ongoing
      )
    ).toBe(false);
    expect(sendCalls).toBe(0);
  } finally {
    await db.disconnect();
  }
});

const mixedGames = createTurnGames([
  {
    rules: OPEN_RULES,
    retainedRules: [
      {
        ...OPEN_RULES,
        edition: 'prior',
        initial: () => '@rules/open-reconcile/prior:0',
        recognizes: (fen) =>
          fen.startsWith('@rules/open-reconcile/prior:') || fen === 'ambiguous',
      },
    ],
    capabilities: {},
  },
  {
    rules: {
      ...OPEN_RULES,
      id: 'another',
      initial: () => 'other:0',
      recognizes: (fen) => fen.startsWith('other:') || fen === 'ambiguous',
    },
    capabilities: {},
  },
]);

test('prior positions keep their identity and an unavailable or ambiguous position has no attributed game', () => {
  const identify = matchGameIdOf(mixedGames);
  for (const fen of ['@rules/open-reconcile/prior:1', 'open:2'])
    expect(identify({ time_control: null, fen })).toBe('open-reconcile');
  for (const fen of ['unknown:1', 'ambiguous'])
    expect(identify({ time_control: null, fen })).toBeNull();
});

test('reconcileLiveGames syncs when the live room is ahead of SQL', async () => {
  const { db, baseEnv, storedGame } = await openFixture();
  try {
    const ongoing = [
      { id: 'future', fen: 'unknown:1' },
      { id: 'overlap', fen: 'ambiguous' },
      { id: 'live-game-1', fen: 'open:0', revision: 1, setup_ready: null },
    ];
    const aheadGame: MatchRoomGame = {
      ...storedGame,
      revision: 2,
      fen: 'open:1',
      pgn: '1. e4',
      turn: 'bob',
    };
    let sendCalls = 0;
    expect(
      await reconcileLiveGames(
        {
          tx: db,
          env: {
            ...baseEnv,
            serverNow: () => new Date(CASE_NOW_MS),
            turnGames: mixedGames,
            rooms: roomServiceFor(
              () => ({ [MATCH_GAME_KEY]: aheadGame }),
              () => ({ [MATCH_GAME_KEY]: aheadGame }),
              () => {
                sendCalls += 1;
              }
            ),
          },
        },
        'req-ahead',
        ongoing
      )
    ).toBe(true);
    expect(sendCalls).toBe(1);
    const saved = await new MultiplayerGameRepository(db).byId('live-game-1');
    expect(saved?.revision).toBe(2);
    expect(saved?.fen).toBe('open:1');
  } finally {
    await db.disconnect();
  }
});

test('synchronizeLiveMatchMutation returns early without serverNow and skips saving when room has no progress', async () => {
  const { db, baseEnv, actorId, storedGame } = await openFixture();
  try {
    const { serverNow, ...clientBaseEnv } = baseEnv;
    expect(serverNow).toBeDefined();
    const clientCtx: MutationCtx = {
      tx: db,
      env: { ...clientBaseEnv, turnGames: GAMES },
    };
    await synchronizeLiveMatchMutation.run(clientCtx, {
      gameId: 'live-game-1',
      requestId: 'req-client',
    });

    const repository = new MultiplayerGameRepository(db);
    const stored = await repository.owned('live-game-1', actorId, CASE_NOW_MS);
    const unchangedEnv = {
      ...baseEnv,
      serverNow: () => new Date(CASE_NOW_MS),
      turnGames: GAMES,
      rooms: roomServiceFor(() => ({ [MATCH_GAME_KEY]: storedGame })),
    };
    const result = await synchronizeLockedLiveMatch(
      repository,
      stored,
      unchangedEnv,
      { nowMs: CASE_NOW_MS, requestId: 'req-unchanged' }
    );
    expect(result).toBe(stored);
  } finally {
    await db.disconnect();
  }
});

test('a delayed terminal receipt or a different position format cannot replace the saved match', async () => {
  const { db, baseEnv, actorId, storedGame } = await openFixture();
  try {
    const repository = new MultiplayerGameRepository(db);
    const stored = await repository.owned(storedGame.id, actorId, CASE_NOW_MS);
    for (const [revision, fen] of [
      [0, 'open:0'],
      [2, 'other:1'],
      [2, '@rules/open-reconcile/prior:1'],
      [2, 'unknown:1'],
      [2, 'ambiguous'],
    ] as const) {
      const receipt = {
        ...storedGame,
        revision,
        fen,
        outcome: 'white' as const,
        reason: 'resignation',
      };
      const env = {
        ...baseEnv,
        turnGames: mixedGames,
        rooms: roomServiceFor(() => ({ [MATCH_GAME_KEY]: receipt })),
      };
      const result = await synchronizeLockedLiveMatch(repository, stored, env, {
        nowMs: CASE_NOW_MS,
        requestId: fen,
      });
      expect(result).toBe(stored);
    }
    expect(await repository.byId(storedGame.id)).toEqual(stored);
  } finally {
    await db.disconnect();
  }
});

test('repository and room replay both reject replacing a saved edition', async () => {
  const { db, storedGame, actorId } = await openFixture();
  try {
    const repo = new MultiplayerGameRepository(db);
    const stored = await repo.owned(storedGame.id, actorId, CASE_NOW_MS);
    const changed = {
      ...stored,
      revision: 2,
      fen: '@rules/open-reconcile/prior:2',
    };
    const state = { [MATCH_GAME_KEY]: storedGame };
    expect(matchRoomModule.reduce(state, MultiplayerGameChanged(changed))).toBe(
      state
    );
    expect(
      matchRoomModule.reduce(
        state,
        MatchMoveApplied({ ...changed, pgnDelta: 'step' })
      )
    ).toBe(state);
    await expect(
      repo.save(stored, changed, CASE_NOW_MS, { server: false })
    ).rejects.toMatchObject({ code: 'CHESS_GAME_CONFLICT' });
    expect(await repo.byId(stored.id)).toEqual(stored);
    await db.run(
      sql`UPDATE chess_multiplayer_games SET fen='open:2' WHERE id=${stored.id}`
    );
    await expect(
      repo.save(stored, { ...stored, revision: 2 }, CASE_NOW_MS, {
        server: false,
      })
    ).rejects.toMatchObject({ code: 'CHESS_GAME_CONFLICT' });
    expect((await repo.byId(stored.id))?.fen).toBe('open:2');
  } finally {
    await db.disconnect();
  }
});
