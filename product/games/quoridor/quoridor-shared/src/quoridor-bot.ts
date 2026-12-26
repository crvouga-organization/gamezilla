import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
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
  if (game.pawns.length > 2) {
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

function wallCost(game: Quoridor): number {
  if (game.mode !== 'classic') return 0.35;
  const own = present(game.remaining[game.turn], 'own walls');
  const rival = present(game.remaining[1 - game.turn], 'rival walls');
  return own < rival ? 1.6 : 0.35;
}

function evaluate(
  game: Quoridor,
  action: string,
  deep: boolean
): QuoridorEvaluation {
  const next = present(playQuoridor(game, action), 'legal action');
  const routes = next.pawns.map((_, player) => quoridorDistance(next, player));
  const win = next.winner === game.turn;
  const reply = pawnMoves(next).find((cell) =>
    quoridorGoal(next, next.turn, cell)
  );
  const reserve =
    quoridorWall(action, game.size) === null ? 0 : deep ? wallCost(game) : 1.25;
  const score = win
    ? 100
    : reply !== undefined
      ? -100
      : raceMargin(next, game.turn, routes, deep) - reserve;
  return {
    action,
    win,
    score,
    routes,
    winningReply:
      reply === undefined ? null : quoridorCellName(reply, game.size),
  };
}

export function evaluateQuoridor(
  game: Quoridor,
  deep = true
): readonly QuoridorEvaluation[] {
  return legalQuoridorActions(game)
    .map((action) => evaluate(game, action, deep))
    .sort((a, b) => b.score - a.score);
}

export function pickQuoridorAction(
  actions: readonly string[],
  random: () => number
): string | null {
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
  return pickQuoridorAction(
    moves
      .filter((cell) => distance(cell) === best)
      .map((cell) => quoridorCellName(cell, game.size)),
    random
  );
}

function counterReplies(game: Quoridor, x: number, y: number) {
  const replies = pawnMoves(game).map((cell) =>
    quoridorCellName(cell, game.size)
  );
  if (game.remaining[game.turn] === 0) return replies;
  for (const row of [y - 1, y]) {
    for (const column of [x - 1, x]) {
      if (
        row < 0 ||
        column < 0 ||
        row >= game.size - 1 ||
        column >= game.size - 1
      )
        continue;
      const anchor = quoridorCellName(row * game.size + column, game.size);
      replies.push(anchor + 'h', anchor + 'v');
    }
  }
  return replies;
}

function counterplay(
  game: Quoridor,
  choice: QuoridorEvaluation,
  alpha: number
) {
  assert.positiveInteger(
    game.size,
    'Quoridor board size must be a positive integer'
  );
  const next = present(playQuoridor(game, choice.action), 'candidate');
  const cell = present(next.pawns[game.turn], 'runner');
  const x = cell % game.size;
  const y = Math.floor(cell / game.size);
  const cost = wallCost(game);
  let worst = choice.score;
  for (const reply of counterReplies(next, x, y)) {
    const wall = quoridorWall(reply, game.size);
    const after = wall
      ? playQuoridor(next, reply)
      : present(playQuoridor(next, reply), 'legal pawn reply');
    if (after === null) continue;
    if (after.winner !== null) return -100;
    const margin =
      quoridorDistance(after, next.turn) - routeAfterStep(after, game.turn);
    const reserve = (wall ? cost : 0) - (choice.action.length === 3 ? cost : 0);
    worst = Math.min(worst, margin + reserve);
    if (worst < alpha) break;
  }
  return worst;
}

function searchClassic(game: Quoridor, choices: readonly QuoridorEvaluation[]) {
  let alpha = -Infinity;
  let best: string[] = [];
  for (const choice of choices.slice(0, 8)) {
    if (choice.score < alpha) break;
    const value = counterplay(game, choice, alpha);
    if (value > alpha) {
      alpha = value;
      best = [];
    }
    if (value === alpha) best.push(choice.action);
  }
  return best;
}

export function chooseQuoridorAction(
  game: Quoridor,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  if (difficulty === 'easy') return race(game, random);
  const options = quoridorReplies(game, difficulty);
  return typeof options === 'string'
    ? options
    : pickQuoridorAction(options, random);
}

export function quoridorReplies(game: Quoridor, difficulty: 'medium' | 'hard') {
  const finish = pawnMoves(game).find((cell) =>
    quoridorGoal(game, game.turn, cell)
  );
  if (finish !== undefined) return quoridorCellName(finish, game.size);
  const choices = evaluateQuoridor(game, difficulty === 'hard');
  if (difficulty === 'hard' && game.mode === 'classic')
    return searchClassic(game, choices);
  const best = choices[0];
  if (best === undefined) return [];
  const tied = choices.filter((choice) => choice.score === best.score);
  return tied.map((choice) => choice.action);
}
