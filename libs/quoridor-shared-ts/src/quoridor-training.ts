import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  decodeQuoridor,
  encodeQuoridor,
  playQuoridor,
  replayQuoridor,
  wallRefusal,
} from './quoridor';
import { chooseQuoridorAction } from './quoridor-bot';
import {
  QUORIDOR_DIRECTIONS,
  type Quoridor,
  type QuoridorMode,
  quoridorConnected,
  quoridorDistance,
  quoridorNeighbor,
} from './quoridor-geometry';

export type RouteTrial = 'detour' | 'defense' | 'race' | 'jump';

const STARTS = {
  classic: {
    detour: 'e2 e8 d2 e7 c2 d6v',
    defense: 'd1 e8 d2 e7 d3 e6 d4 e5 d5 e4 d6 e3 d7 e2 d1v a1h',
    race: '',
    jump: 'd1 e7v d2 c8h d3 e8 d4 e9 d5 e8 d6 e9 d7 a1h',
  },
  hill: {
    detour: 'e2 b5 e8 h5 e3 c5 e7 g5 d5v c6 e6 g4 a1h d6 e7 g3',
    defense: 'e2 b5 e8 h5 e3 c5 e7 g5 d1h d5 e8 h5',
    race: 'e5h d5v e4v e3h',
    jump: 'e2 b5 e8 i4 d2 c5 e7 h4 d3 b5 f4h g4 d5h c5 a1h f4',
  },
} as const;

export function trialStart(mode: QuoridorMode, trial: RouteTrial): Quoridor {
  const line = STARTS[mode][trial];
  return replayQuoridor(mode, line ? line.split(' ') : []);
}

export function routeSquares(
  game: Quoridor,
  player: number
): ReadonlySet<number> {
  const start = present(game.pawns[player], 'route origin');
  const path = new Set([start]);
  for (const cell of path) {
    const remaining = quoridorDistance(game, player, cell);
    if (remaining === 0) continue;
    for (const [dx, dy] of QUORIDOR_DIRECTIONS) {
      const next = quoridorNeighbor(cell, dx, dy);
      if (
        next !== null &&
        !path.has(next) &&
        quoridorConnected(game.walls, cell, next) &&
        quoridorDistance(game, player, next) === remaining - 1
      )
        path.add(next);
    }
  }
  return path;
}

export function routePreview(game: Quoridor, wall: string | null): Quoridor {
  return wall && wallRefusal(game, wall) === null
    ? { ...game, walls: [...game.walls, wall] }
    : game;
}

type TrialResult =
  | { kind: 'accepted'; game: Quoridor }
  | { kind: 'illegal' | 'need-wall' | 'timeout' }
  | { kind: 'runner'; seat: number; landing: string }
  | { kind: 'collateral'; seat: number; before: number; after: number }
  | { kind: 'short'; delay: number; target: number };

function checkDetour(before: Quoridor, after: Quoridor): TrialResult {
  if (after.walls.length !== before.walls.length + 1)
    return { kind: 'need-wall' };
  const north = before.mode === 'hill' ? 2 : 1;
  const target = before.mode === 'hill' ? 4 : 2;
  for (const seat of before.pawns.keys()) {
    if (seat === north) continue;
    const from = quoridorDistance(before, seat);
    const to = quoridorDistance(after, seat);
    if (from !== to)
      return { kind: 'collateral', seat, before: from, after: to };
  }
  const delay =
    quoridorDistance(after, north) - quoridorDistance(before, north);
  return delay < target
    ? { kind: 'short', delay, target }
    : { kind: 'accepted', game: after };
}

export function detourSolved(before: Quoridor, after: Quoridor): boolean {
  return checkDetour(before, after).kind === 'accepted';
}

export function raceLimit(mode: QuoridorMode, trial: RouteTrial): number {
  if (trial === 'jump') return 2;
  if (trial === 'defense') return 3;
  return mode === 'hill' ? 5 : 9;
}

export function trialRounds(game: Quoridor, start: Quoridor): number {
  return Math.ceil(
    (game.actions.length - start.actions.length) / game.pawns.length
  );
}

function replyRound(game: Quoridor): Quoridor | null {
  let next = game;
  for (let seat = 1; seat < game.pawns.length && next.winner === null; seat++) {
    const action = chooseQuoridorAction(next, 'easy', () => 0);
    if (action === null) return null;
    const reply = playQuoridor(next, action);
    if (!reply) return null;
    next = reply;
  }
  return next;
}

function validTurn(start: Quoridor, game: Quoridor, trial: RouteTrial) {
  return (
    game.mode === start.mode &&
    game.turn === 0 &&
    game.winner === null &&
    start.actions.every((move, i) => game.actions[i] === move) &&
    trialRounds(game, start) <
      (trial === 'detour' ? 1 : raceLimit(game.mode, trial))
  );
}

export function trialAction(
  start: Quoridor,
  trial: RouteTrial,
  position: string,
  action: string
): string | null {
  const result = evaluateTrial(start, trial, position, action);
  return result.kind === 'accepted' ? encodeQuoridor(result.game) : null;
}

export function evaluateTrial(
  start: Quoridor,
  trial: RouteTrial,
  position: string,
  action: string
): TrialResult {
  const game = decodeQuoridor(position);
  if (!validTurn(start, game, trial)) return { kind: 'illegal' };
  const rounds = trialRounds(game, start);
  if (action === 'undo' && rounds > 0 && trial !== 'detour')
    return {
      kind: 'accepted',
      game: replayQuoridor(
        game.mode,
        game.actions,
        game.actions.length - game.pawns.length
      ),
    };
  const next = playQuoridor(game, action);
  if (!next) return { kind: 'illegal' };
  if (trial === 'detour') return checkDetour(game, next);
  if (next.winner === 0) return { kind: 'accepted', game: next };
  if (rounds + 1 >= raceLimit(game.mode, trial)) return { kind: 'timeout' };
  return resolveReplies(next);
}

function resolveReplies(next: Quoridor): TrialResult {
  const replied = replyRound(next);
  if (!replied) return { kind: 'illegal' };
  if (replied.winner !== null)
    return {
      kind: 'runner',
      seat: replied.winner,
      landing: present(replied.actions.at(-1), 'winning reply'),
    };
  return { kind: 'accepted', game: replied };
}

const EXAMPLES = {
  classic: {
    detour: 'e5h',
    defense: 'e1h d8 d9',
    race: 'e2 e3 e4 d1h e6 e7 e8 e9',
    jump: 'd8 e9',
  },
  hill: {
    detour: 'e5h',
    defense: 'd5v e4 e5',
    race: 'e2 e3 d3 d4 e5',
    jump: 'd4 e5',
  },
} as const;

export function trialExample(
  start: Quoridor,
  trial: RouteTrial
): readonly Quoridor[] {
  const frames = [start];
  let current = start;
  for (const action of EXAMPLES[start.mode][trial].split(' ')) {
    const round = evaluateTrial(start, trial, encodeQuoridor(current), action);
    if (round.kind !== 'accepted') throw new Error('Invalid trial example');
    for (const move of round.game.actions.slice(current.actions.length)) {
      current = present(playQuoridor(current, move), 'trial example move');
      frames.push(current);
    }
  }
  if (trial !== 'detour' && current.winner !== 0)
    throw new Error('Unfinished trial example');
  return frames;
}
