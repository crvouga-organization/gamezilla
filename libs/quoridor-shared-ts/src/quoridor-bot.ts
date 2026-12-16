import { present } from '@pkgs/assert-root-shared-ts/present';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { legalQuoridorActions, playQuoridor } from './quoridor';
import {
  type Quoridor,
  quoridorCellName,
  quoridorDistance,
  quoridorGoal,
  quoridorWall,
} from './quoridor-geometry';
import { pawnMoves } from './quoridor-movement';

export type QuoridorEvaluation = {
  readonly action: string;
  readonly score: number;
  readonly win: boolean;
  readonly winningReply: string | null;
  readonly winningSeat: number | null;
  readonly routes: readonly number[];
};

function routeAfterStep(game: Quoridor, seat: number): number {
  const targets = pawnMoves(game, seat);
  if (!targets.length) return quoridorDistance(game, seat) + 1;
  return (
    1 + Math.min(...targets.map((cell) => quoridorDistance(game, seat, cell)))
  );
}

function classicReplyMargin(game: Quoridor, seat: number): number {
  const opponent = game.turn;
  let margin = Infinity;
  for (const cell of pawnMoves(game)) {
    const pawns = [...game.pawns];
    pawns[opponent] = cell;
    const returnTrip = routeAfterStep({ ...game, pawns }, seat);
    margin = Math.min(
      margin,
      1 + quoridorDistance(game, opponent, cell) - returnTrip
    );
  }
  return margin;
}

function raceMargin(
  game: Quoridor,
  seat: number,
  routes: readonly number[],
  deep: boolean
): number {
  const own = present(routes[seat], 'own route');
  const rivals = routes.map((distance, player) =>
    player === seat ? Infinity : distance
  );
  const baseline = Math.min(...rivals) - own;
  if (game.mode === 'hill') {
    const nearest = Math.min(
      ...rivals.map((distance, player) =>
        player === seat || (distance > 2 && !deep)
          ? distance
          : routeAfterStep(game, player)
      )
    );
    return nearest - own - (nearest === 1 ? 5 : 0);
  }
  if (!deep) return baseline;
  const replies = classicReplyMargin(game, seat);
  return Number.isFinite(replies) ? replies * 0.8 + baseline * 0.2 : baseline;
}

type WinningThreat = {
  readonly seat: number;
  readonly offset: number;
  readonly cell: number;
};

function findWinningThreat(
  next: Quoridor,
  actorSeat: number
): WinningThreat | null {
  for (let offset = 1; offset < next.pawns.length; offset++) {
    const seat = (actorSeat + offset) % next.pawns.length;
    const cell = pawnMoves(next, seat).find((target) =>
      quoridorGoal(next, seat, target)
    );
    if (cell !== undefined) return { seat, offset, cell };
  }
  return null;
}

function evaluate(
  game: Quoridor,
  action: string,
  deep: boolean
): QuoridorEvaluation {
  const next = present(playQuoridor(game, action), 'legal action');
  const routes = next.pawns.map((_, player) => quoridorDistance(next, player));
  const win = next.winner === game.turn;
  const threat = findWinningThreat(next, game.turn);
  const reserve = quoridorWall(action) === null ? 0 : deep ? 0.35 : 1.25;
  const score = win
    ? 100
    : threat !== null
      ? -100 + (threat.offset - 1)
      : raceMargin(next, game.turn, routes, deep) - reserve;
  return {
    action,
    win,
    score,
    routes,
    winningReply: threat === null ? null : quoridorCellName(threat.cell),
    winningSeat: threat === null ? null : threat.seat,
  };
}

export function evaluateQuoridorAction(
  game: Quoridor,
  action: string,
  mode: 'quick' | 'deep' = 'deep'
): QuoridorEvaluation {
  return evaluate(game, action, mode === 'deep');
}

export function evaluateQuoridor(
  game: Quoridor,
  deep = true
): readonly QuoridorEvaluation[] {
  return legalQuoridorActions(game)
    .map((action) => evaluate(game, action, deep))
    .sort((a, b) => b.score - a.score);
}

function pick(actions: readonly string[], random: () => number): string | null {
  if (actions.length === 0) return null;
  const index = Math.min(
    actions.length - 1,
    Math.max(0, Math.floor(random() * actions.length))
  );
  return present(actions[index], 'actions[index]');
}

function race(game: Quoridor, random: () => number): string | null {
  const moves = pawnMoves(game);
  if (moves.length === 0) return legalQuoridorActions(game)[0] ?? null;
  const distance = (cell: number) => quoridorDistance(game, game.turn, cell);
  const best = Math.min(...moves.map(distance));
  return pick(
    moves.filter((cell) => distance(cell) === best).map(quoridorCellName),
    random
  );
}

export function chooseQuoridorAction(
  game: Quoridor,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  if (difficulty === 'easy') return race(game, random);
  const finish = pawnMoves(game).find((cell) =>
    quoridorGoal(game, game.turn, cell)
  );
  if (finish !== undefined) return quoridorCellName(finish);
  const choices = evaluateQuoridor(game, difficulty === 'hard');
  const best = choices[0];
  if (best === undefined) return null;
  const tied = choices.filter((choice) => choice.score === best.score);
  return pick(
    tied.map((choice) => choice.action),
    random
  );
}
