import { describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { hasComeTrue } from '@product/game-matchmaking-shared/game-decisions';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  DRAWN_BY_ABSENCE,
  STAYED_AWAY,
} from '@product/game-matchmaking-shared/match-presence';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import { acceptMultiplayerDrawMutation } from '@product/game-matchmaking-shared/multiplayer-draw-mutations';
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

const TURN_RULES: GameRules = {
  id: 'turn-stub',
  recognizes: (position) => position.startsWith('turn:'),
  initial: () => 'turn:0',
  play: () => null,
  replay: () => 'turn:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);

const ONGOING: MultiplayerGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'turn:2',
  pgn: '',
  revision: 2,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: 0,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

const DRAWN_BY_AGREEMENT = { outcome: 'draw', reason: 'agreement' } as const;
const RESIGNED = { outcome: 'black', reason: 'resignation' } as const;

type Ending = typeof DRAWN_BY_AGREEMENT | typeof RESIGNED;

async function openEndedTurnGame(ending: Ending) {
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
    fen: 'turn:0',
    revision: 2,
    turn: '',
    ...ending,
    time_control: '5+0',
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (
      id, game_id, owner_id, created_at, updated_at, deleted_at
    ) VALUES (
      ${'player-1'}, ${'game-1'}, ${env.actorId}, ${nowIso}, ${nowIso}, ${null}
    )
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

function roomStateFor(
  actorId: string,
  room: Partial<MatchRoomGame> | null
): Record<string, unknown> {
  if (room === null) return {};
  return {
    [MATCH_GAME_KEY]: {
      id: 'game-1',
      white_id: actorId,
      black_id: 'bob',
      red_id: null,
      blue_id: null,
      fen: 'turn:0',
      pgn: '',
      revision: 2,
      turn: '',
      outcome: 'draw',
      reason: 'agreement',
      time_control: '5+0',
      white_ms: null,
      black_ms: null,
      red_ms: null,
      blue_ms: null,
      clock_at_ms: null,
      paused_at_ms: null,
      draw_offer_by: '',
      rematch_offer_by: '',
      rematch_of: null,
      setup_ready: null,
      draw_votes: null,
      rematch_votes: null,
      ...room,
    } satisfies MatchRoomGame,
  };
}

function makeRoomService(args: {
  readonly actorId: string;
  readonly room: Partial<MatchRoomGame> | null;
  readonly committedRequestIds: readonly string[];
  readonly sentCommandIds: string[];
}): RoomServicePort {
  const state = roomStateFor(args.actorId, args.room);
  const committed = new Set(
    args.committedRequestIds.map(
      (id) => `match-command:${JSON.stringify([args.actorId, id])}`
    )
  );
  return {
    read: async () => state,
    hasAuthority: async () => false,
    send: async (_topic, commandId) => {
      args.sentCommandIds.push(commandId);
      if (committed.has(commandId)) return { ok: true, state };
      return {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.conflict,
          code: 'CHESS_GAME_OVER',
          reason: 'The multiplayer game is over.',
        },
      };
    },
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

async function acceptDrawOnEndedTurnGame(args: {
  readonly room: Partial<MatchRoomGame> | null;
  readonly committedRequestIds: readonly string[];
  readonly requestId: string;
  readonly ending?: Ending;
}) {
  const { db, env } = await openEndedTurnGame(
    args.ending ?? DRAWN_BY_AGREEMENT
  );
  try {
    const sentCommandIds: string[] = [];
    const rooms = makeRoomService({
      actorId: env.actorId,
      room: args.room,
      committedRequestIds: args.committedRequestIds,
      sentCommandIds,
    });
    const result = await acceptMultiplayerDrawMutation
      .run(
        { tx: db, env: { ...env, rooms } },
        { spaceId: 'space-1', gameId: 'game-1', requestId: args.requestId }
      )
      .then(
        () => 'accepted',
        (error: { readonly code?: string }) => error.code
      );
    const receipts = await db.query(
      sql<{
        kind: string;
      }>`SELECT kind FROM chess_multiplayer_commands WHERE request_id = ${args.requestId}`
    );
    return {
      result,
      receipts: receipts.map((row) => row.kind),
      sentCommandIds,
    };
  } finally {
    await db.disconnect();
  }
}

test('retrying a draw acceptance whose room end was already stored remembers the receipt without rejecting as game over', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await acceptDrawOnEndedTurnGame({
      room: { outcome: 'draw', reason: 'agreement', revision: 2 },
      committedRequestIds: ['req-draw'],
      requestId: 'req-draw',
    })
  ).toEqual({
    result: 'accepted',
    receipts: ['accept-draw'],
    sentCommandIds: [`match-command:${JSON.stringify([actorId, 'req-draw'])}`],
  });
});

test('a fresh draw acceptance after a DO-authoritative turn game ended in the room is still refused as game over', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await acceptDrawOnEndedTurnGame({
      room: { outcome: 'draw', reason: 'agreement', revision: 2 },
      committedRequestIds: ['req-draw'],
      requestId: 'req-draw-late',
    })
  ).toEqual({
    result: 'CHESS_GAME_OVER',
    receipts: [],
    sentCommandIds: [
      `match-command:${JSON.stringify([actorId, 'req-draw-late'])}`,
    ],
  });
});

test('a repeated draw acceptance is taken as done once the drawn game has no room left to remember it', async () => {
  expect(
    await acceptDrawOnEndedTurnGame({
      room: null,
      committedRequestIds: [],
      requestId: 'req-draw-no-room',
    })
  ).toEqual({
    result: 'accepted',
    receipts: ['accept-draw'],
    sentCommandIds: [],
  });
});

test('a draw acceptance after a turn game without a room ended another way is refused without seeding a room', async () => {
  expect(
    await acceptDrawOnEndedTurnGame({
      room: null,
      committedRequestIds: [],
      requestId: 'req-draw-too-late',
      ending: RESIGNED,
    })
  ).toEqual({
    result: 'CHESS_GAME_OVER',
    receipts: [],
    sentCommandIds: [],
  });
});

describe('what somebody asked for has already come true', () => {
  const over = (
    outcome: MultiplayerGame['outcome'],
    reason: string
  ): MultiplayerGame => ({ ...ONGOING, outcome, reason, turn: '' });
  const aborted = over('aborted', 'abort');
  const agreed = over('draw', 'agreement');
  const claimed = over('white', STAYED_AWAY);
  const drawnByAbsence = over('draw', DRAWN_BY_ABSENCE);

  test.each([
    ['abort', aborted],
    ['offer-draw', agreed],
    ['accept-draw', agreed],
    ['claim-win', claimed],
    ['claim-draw', drawnByAbsence],
  ])('%s, by a game that ended just that way', (kind, game) => {
    expect(hasComeTrue(kind, game, 'alice')).toBe(true);
    expect(hasComeTrue(kind, ONGOING, 'alice')).toBe(false);
  });

  test.each([
    ['abort', over('aborted', 'account deletion')],
    ['offer-draw', over('draw', 'stalemate')],
    ['accept-draw', over('draw', 'stalemate')],
    ['claim-win', over('white', 'checkmate')],
    ['claim-draw', agreed],
    ['decline-draw', agreed],
    ['resign', over('white', 'resignation')],
    ['move', over('white', 'checkmate')],
  ])('but not %s, by a game that ended in another way', (kind, game) => {
    expect(hasComeTrue(kind, game, 'alice')).toBe(false);
  });

  test('but not a win that went to the opponent, or to nobody who asks', () => {
    expect(hasComeTrue('claim-win', claimed, 'bob')).toBe(false);
    expect(hasComeTrue('claim-win', claimed, 'carol')).toBe(false);
  });

  test('either claim can result in an absence draw for a player, never a spectator', () => {
    for (const kind of ['claim-win', 'claim-draw']) {
      expect(hasComeTrue(kind, drawnByAbsence, 'alice')).toBe(true);
      expect(hasComeTrue(kind, drawnByAbsence, 'carol')).toBe(false);
    }
    expect(hasComeTrue('accept-draw', drawnByAbsence, 'alice')).toBe(false);
  });
});
