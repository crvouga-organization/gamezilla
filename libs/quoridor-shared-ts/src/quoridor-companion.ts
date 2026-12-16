import { present } from '@pkgs/assert-root-shared-ts/present';
import type { MoveGrade } from '@pkgs/turn-game-shared-ts/game-companion';
import {
  legalQuoridorActions,
  pawnMoves,
  playQuoridor,
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorDistance,
  quoridorGoal,
  quoridorWall,
} from './quoridor';
import type { QuoridorEvaluation } from './quoridor-bot';
import { quoridorConnected } from './quoridor-geometry';

export type QuoridorTopic =
  | 'pathRace'
  | 'pathAhead'
  | 'pathBehind'
  | 'pathWin'
  | 'pathBlock'
  | 'pathJump'
  | 'pathWalls';

export function closestRivalDistance(game: Quoridor, seat: number): number {
  return Math.min(
    ...game.pawns.map((_, i) =>
      i === seat ? Infinity : quoridorDistance(game, i)
    )
  );
}

export function quoridorFirstSeatShare(
  game: Quoridor,
  played: QuoridorEvaluation
): number {
  if (played.win) return game.turn === 0 ? 1 : 0;
  if (played.winningReply !== null) return played.winningSeat === 0 ? 1 : 0;
  const next = (game.turn + 1) % game.pawns.length;
  const weights = played.routes.map((distance, player) => {
    const order = (player - next + game.pawns.length) % game.pawns.length;
    return Math.exp(-(distance + order / game.pawns.length) / 2);
  });
  return (
    present(weights[0], 'first weight') /
    weights.reduce((sum, weight) => sum + weight, 0)
  );
}

export function quoridorMoveGrade(
  best: QuoridorEvaluation,
  played: QuoridorEvaluation,
  loss: number
): MoveGrade {
  if (best.win) return played.win ? 'great' : 'miss';
  if (played.winningReply !== null && best.winningReply === null)
    return 'blunder';
  if (loss === 0) return 'best';
  if (loss >= 2) return 'mistake';
  if (loss >= 1) return 'inaccuracy';
  return loss <= 0.5 ? 'excellent' : 'good';
}

export function quoridorWinningThreatCell(game: Quoridor): number | undefined {
  for (let offset = 1; offset < game.pawns.length; offset++) {
    const seat = (game.turn + offset) % game.pawns.length;
    const cell = pawnMoves(game, seat).find((target) =>
      quoridorGoal(game, seat, target)
    );
    if (cell !== undefined) return cell;
  }
  return undefined;
}

function isJumpAction(game: Quoridor, action: string): boolean {
  const cell = quoridorCell(action);
  const start = game.pawns[game.turn];
  return (
    cell !== null &&
    start !== undefined &&
    !quoridorConnected(game.walls, start, cell)
  );
}

function isBlockReview(
  game: Quoridor,
  best: QuoridorEvaluation,
  played: QuoridorEvaluation
): boolean {
  if (played.winningReply !== null && best.winningReply === null) return true;
  return (
    quoridorWinningThreatCell(game) !== undefined &&
    played.winningReply === null
  );
}

function isWallOrJump(action: string, game: Quoridor): 'wall' | 'jump' | null {
  if (quoridorWall(action) !== null) return 'wall';
  return isJumpAction(game, action) ? 'jump' : null;
}

export function quoridorReviewTopic(
  game: Quoridor,
  best: QuoridorEvaluation,
  played: QuoridorEvaluation
): QuoridorTopic {
  if (played.win || best.win) return 'pathWin';
  if (isBlockReview(game, best, played)) return 'pathBlock';
  const kind =
    isWallOrJump(played.action, game) ?? isWallOrJump(best.action, game);
  if (kind === 'wall') return 'pathWalls';
  if (kind === 'jump') return 'pathJump';
  const own = played.routes[game.turn] ?? 0;
  const rival = Math.min(
    ...played.routes.map((d, seat) => (seat === game.turn ? Infinity : d))
  );
  return own < rival ? 'pathAhead' : own > rival ? 'pathBehind' : 'pathRace';
}

export function quoridorFallbackSuggest(game: Quoridor): string | null {
  const moves = pawnMoves(game);
  const win = moves.find((cell) => quoridorGoal(game, game.turn, cell));
  if (win !== undefined) return quoridorCellName(win);
  const actions = legalQuoridorActions(game);
  if (quoridorWinningThreatCell(game) !== undefined) {
    const safe = actions.find((candidate) => {
      const next = playQuoridor(game, candidate);
      return next !== null && quoridorWinningThreatCell(next) === undefined;
    });
    if (safe !== undefined) return safe;
  }
  const best = moves.reduce<number | undefined>((bestCell, cell) => {
    if (bestCell === undefined) return cell;
    return quoridorDistance(game, game.turn, cell) <
      quoridorDistance(game, game.turn, bestCell)
      ? cell
      : bestCell;
  }, undefined);
  return best === undefined ? (actions[0] ?? null) : quoridorCellName(best);
}
