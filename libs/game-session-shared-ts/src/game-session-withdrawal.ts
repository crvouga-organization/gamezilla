import { GAME_PLATFORM_NAMESPACE } from '@libs/game-matchmaking-shared-ts/durable-names';
import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { createAttrNamespace } from '@pkgs/attribute-shared-ts/attribute';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import { GAME_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import * as z from 'zod';
import { withArenaResignation } from './arena-fixture';
import type { GameSessionOperation } from './game-session-choice';
import { gameSessionEvtNs } from './game-session-commands';
import {
  type GameSession,
  type GameSessionSide,
  GameSessionsAttr,
  gameSessionPersonSide,
  gameSessionPlayingSide,
} from './game-session-state';

export const PARTICIPANT_WITHDREW = 'participant withdrew';

const withdrawalSchema = z
  .object({
    gameId: z.string().min(1),
    side: z.enum(GAME_SIDES),
    how: z.enum(['resigned', 'left', 'removed']),
  })
  .strict();
export type GameSessionWithdrawal = z.infer<typeof withdrawalSchema>;
const withdrawalsSchema = z
  .object({ games: z.array(withdrawalSchema) })
  .strict();
type GameSessionWithdrawals = z.infer<typeof withdrawalsSchema>;

function readWithdrawals(value: unknown): GameSessionWithdrawals {
  const parsed = withdrawalsSchema.safeParse(value);
  return parsed.success ? parsed.data : { games: [] };
}

export const GameSessionWithdrawalsAttr = createAttrNamespace(
  GAME_PLATFORM_NAMESPACE,
  'custom'
).json('withdrawals', readWithdrawals);

export const GameSessionWithdrew = gameSessionEvtNs(
  'withdrew',
  (p): p is GameSessionWithdrawal => withdrawalSchema.safeParse(p).success
);

export function reduceGameSessionWithdrawal(
  state: RoomState,
  withdrawal: GameSessionWithdrawal
): RoomState {
  const { current, history } = GameSessionsAttr.from(state);
  const recorded = new Set([...history, current].map((game) => game?.id));
  return {
    ...state,
    ...GameSessionWithdrawalsAttr({
      games: [
        ...GameSessionWithdrawalsAttr.from(state).games.filter(
          (each) =>
            each.gameId !== withdrawal.gameId && recorded.has(each.gameId)
        ),
        withdrawal,
      ],
    }),
  };
}

function withWithdrawal(
  result: HandleResult,
  ended: GameSession,
  who: GameSessionSide | null,
  how: GameSessionWithdrawal['how']
): HandleResult {
  if (!result.ok || ended.outcomeReason !== PARTICIPANT_WITHDREW) return result;
  const side = present(who, 'the side that withdrew');
  assert.ok(
    ended.sides.includes(side),
    'a withdrawal names a side of its game'
  );
  return {
    ...result,
    events: [
      GameSessionWithdrew({ gameId: ended.id, side, how }),
      ...result.events,
    ],
  };
}

export function withResignation(
  decision: { state: RoomState; ctx: GameCommandContext; game: GameSession },
  operation: GameSessionOperation,
  ended: GameSession,
  result: HandleResult
): HandleResult {
  const settled = withArenaResignation(decision, operation, ended, result);
  const { game, ctx } = decision;
  return operation === 'resign'
    ? withWithdrawal(
        settled,
        ended,
        gameSessionPlayingSide(game, ctx.identity),
        'resigned'
      )
    : settled;
}

export function withDeparture(
  result: HandleResult,
  ended: GameSession,
  departure: {
    readonly memberId: string;
    readonly by?: string | undefined;
  } | null
): HandleResult {
  if (departure === null) return result;
  const { memberId, by } = departure;
  return withWithdrawal(
    result,
    ended,
    gameSessionPersonSide(ended, memberId),
    by === undefined || by === memberId ? 'left' : 'removed'
  );
}

export type GameSessionEarlyEnd = {
  readonly side: GameSessionSide | null;
  readonly how: GameSessionWithdrawal['how'] | 'timeout' | 'withdrew';
};

export function gameSessionEarlyEndOf(
  game: GameSession | null,
  withdrawal: GameSessionWithdrawal | null
): GameSessionEarlyEnd | null {
  if (game === null || game.status !== 'completed' || game.outcome !== 'draw')
    return null;
  if (game.outcomeReason === 'timeout' && game.sides.length > 2)
    return { side: game.turn, how: 'timeout' };
  if (game.outcomeReason !== PARTICIPANT_WITHDREW) return null;
  if (
    withdrawal === null ||
    withdrawal.gameId !== game.id ||
    !game.sides.includes(withdrawal.side)
  )
    return { side: null, how: 'withdrew' };
  return { side: withdrawal.side, how: withdrawal.how };
}

export function gameSessionEarlyEnd(
  state: RoomState,
  game: GameSession | null
): GameSessionEarlyEnd | null {
  const withdrawal = GameSessionWithdrawalsAttr.from(state).games.find(
    (each) => each.gameId === game?.id
  );
  return gameSessionEarlyEndOf(game, withdrawal ?? null);
}
