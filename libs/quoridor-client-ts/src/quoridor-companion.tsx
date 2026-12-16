import {
  decodeQuoridor,
  pawnMoves,
  type Quoridor,
  quoridorCellName,
  quoridorDistance,
  quoridorGoal,
  quoridorMustPass,
} from '@libs/quoridor-shared-ts/quoridor';
import { quoridorConnected } from '@libs/quoridor-shared-ts/quoridor-geometry';
import { QUORIDOR_SIDES } from '@libs/quoridor-shared-ts/quoridor-rules';
import { t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

function race(
  game: Quoridor,
  moves: readonly number[],
  start: number
): GameCompanionTip {
  const seat = game.turn;
  const own = quoridorDistance(game, seat);
  const jump = moves.find(
    (cell) =>
      !quoridorConnected(game.walls, start, cell) &&
      quoridorDistance(game, seat, cell) < own
  );
  if (jump !== undefined) {
    const landing = quoridorCellName(jump);
    return {
      topic: 'pathJump',
      mood: 'curious',
      message: t`You can jump to ${landing}. Does that shorten your route?`,
      cells: [landing],
    };
  }
  const rival = Math.min(
    ...game.pawns.map((_, i) =>
      i === seat ? Infinity : quoridorDistance(game, i)
    )
  );
  if ((game.remaining[seat] ?? 0) > 0 && (rival < own || !moves.length))
    return {
      topic: 'pathWalls',
      mood: 'thinking',
      quiet: true,
      message: moves.length
        ? t`Your route is ${own} steps while theirs is ${rival}. Check if a wall slows them more.`
        : t`No pawn step is open. Find the wall that slows them most.`,
    };
  return {
    topic: own < rival ? 'pathAhead' : own > rival ? 'pathBehind' : 'pathRace',
    mood: own < rival ? 'pleased' : 'calm',
    quiet: true,
    message: t`You're ${own} steps from the goal; closest rival is ${rival} steps away.`,
  };
}

export function quoridorCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  let game: Quoridor;
  try {
    game = decodeQuoridor(position);
  } catch {
    return null;
  }
  const seat = game.turn;
  const start = game.pawns[seat];
  if (
    game.winner !== null ||
    start === undefined ||
    QUORIDOR_SIDES[seat] !== viewer ||
    quoridorMustPass(game)
  )
    return null;
  const moves = pawnMoves(game);
  if (moves.some((cell) => quoridorGoal(game, seat, cell)))
    return {
      topic: 'pathWin',
      mood: 'delighted',
      urgent: true,
      message:
        game.mode === 'hill'
          ? t`You can reach the hill this turn. Check the route to e5.`
          : t`The far row is within reach. Which move wins the race?`,
      ...(game.mode === 'hill' ? { cells: ['e5'] } : {}),
    };
  const danger = game.pawns.find(
    (_, i) =>
      i !== seat &&
      pawnMoves(game, i).some((cell) => quoridorGoal(game, i, cell))
  );
  if (danger !== undefined) {
    const pawn = quoridorCellName(danger);
    return {
      topic: 'pathBlock',
      mood: 'alarmed',
      urgent: true,
      message: t`The pawn on ${pawn} has a winning move. Can you close that route?`,
      cells: [pawn],
    };
  }
  return race(game, moves, start);
}
