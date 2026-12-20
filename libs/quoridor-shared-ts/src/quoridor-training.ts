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

export type RouteTrial =
  | 'detour'
  | 'defense'
  | 'race'
  | 'jump'
  | 'finish'
  | 'parity'
  | 'trap';

const STARTS = {
  classic: {
    parity: 'd1 e8 d2 e7 d3 e6 d4 e5 d5 e4 d6 f4 d7 f3',
    trap: 'e2 e8 d2 e7 c2 d6v b2 f6v',
    finish: 'e2 a1h e3 e8 e4 d8 e5 c8 e6 d8 e7 e8',
    detour: 'e2 e8 d2 e7 c2 d6v',
    defense: 'd1 e8 d2 e7 d3 e6 d4 e5 d5 e4 d6 e3 d7 e2 d1v a1h',
    race: '',
    jump: 'd1 e7v d2 c8h d3 e8 d4 e9 d5 e8 d6 e9 d7 a1h',
  },
  four: {
    jump: 'd1 a4 e7v i4 d2 a3 c8h i3 d3 a2 e8 i2 d4 a1 e9 i1 d5 a2 e8 i2 d6 a1 e9 i1 d7 a2 a1h i2',
    parity:
      'd1 a4 e8 i4 d2 a3 e7 i3 d3 a2 e6 i2 d4 a1 e5 i1 d5 a2 e4 i2 d6 a1 f4 i1 d7 a2 f3 i2',
    trap: 'e2 b5 e8 h5 d2 c5 e7 g5 c2 d5 d6v f5 b2 d4 f6v f4',
    finish:
      'e2 a4 h7h i4 e3 a3 e8 i3 e4 a2 d8 i2 e5 b2 c8 i1 e6 b1 d8 h1 e7 c1 e8 g1',
    detour: 'e2 b5 e8 h5 d2 c5 e7 g5 c2 d5 d6v f5',
    defense:
      'd1 a4 e8 i4 d2 a3 e7 i3 d3 a2 e6 i2 d4 a1 e5 i1 d5 a2 e4 i2 d6 a1 e3 i1 d7 a2 e2 i2 d1v a1 a1h i1',
    race: '',
  },
  hill: {
    parity: 'e2 b5 e8 h5 e3 c5 e7 g5',
    trap: 'e2 b5 e8 h5 e3 c5 e7 g5 d5v c6 e6 g4 a1h d6 e7 g3',
    finish: 'e2 b5 e8 h5 e3 c5 e7 g5 d3 d5 d5h f5 d4 a1h e6 g5',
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
      const next = quoridorNeighbor(cell, dx, dy, game.size);
      if (
        next !== null &&
        !path.has(next) &&
        quoridorConnected(game.walls, cell, next, game.size) &&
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
  | { kind: 'illegal' | 'need-wall' }
  | { kind: 'timeout'; game: Quoridor }
  | { kind: 'runner'; seat: number; landing: string }
  | { kind: 'collateral'; seat: number; before: number; after: number }
  | { kind: 'short'; delay: number; target: number };

function checkDetour(
  before: Quoridor,
  after: Quoridor,
  trial: 'detour' | 'trap'
): TrialResult {
  if (after.walls.length !== before.walls.length + 1)
    return { kind: 'need-wall' };
  const north = before.mode === 'classic' ? 1 : 2;
  const target = trial === 'trap' ? 3 : before.mode === 'hill' ? 4 : 2;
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

export function raceLimit(mode: QuoridorMode, trial: RouteTrial): number {
  if (trial === 'detour' || trial === 'trap') return 1;
  if (trial === 'jump' || trial === 'parity') return 2;
  if (trial === 'finish') return 1;
  if (trial === 'defense') return 3;
  return mode === 'hill' ? 5 : 9;
}

export function trialRounds(game: Quoridor, start: Quoridor): number {
  return Math.ceil(
    (game.actions.length - start.actions.length) / game.pawns.length
  );
}

function replyRound(game: Quoridor, frames?: Quoridor[]): Quoridor | null {
  let next = game;
  for (let seat = 1; seat < game.pawns.length && next.winner === null; seat++) {
    const action = chooseQuoridorAction(next, 'easy', () => 0);
    if (action === null) return null;
    const reply = playQuoridor(next, action);
    if (!reply) return null;
    frames?.push(reply);
    next = reply;
  }
  return next;
}

function validTurn(start: Quoridor, game: Quoridor, trial: RouteTrial) {
  return (
    game.mode === start.mode &&
    game.size === start.size &&
    game.startingWalls === start.startingWalls &&
    game.turn === 0 &&
    game.winner === null &&
    start.actions.every((move, i) => game.actions[i] === move) &&
    trialRounds(game, start) < raceLimit(game.mode, trial)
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
  return playTrialRound({ start, trial }, decodeQuoridor(position), action);
}

function playTrialRound(
  { start, trial }: { start: Quoridor; trial: RouteTrial },
  game: Quoridor,
  action: string,
  frames?: Quoridor[]
): TrialResult {
  if (!validTurn(start, game, trial)) return { kind: 'illegal' };
  const rounds = trialRounds(game, start);
  if (action === 'undo' && rounds > 0)
    return {
      kind: 'accepted',
      game: replayQuoridor(
        game.mode,
        game.actions,
        game.actions.length - game.pawns.length,
        { size: game.size, walls: game.startingWalls }
      ),
    };
  const next = playQuoridor(game, action);
  if (!next) return { kind: 'illegal' };
  frames?.push(next);
  if (trial === 'detour' || trial === 'trap')
    return checkDetour(game, next, trial);
  if (next.winner === 0) return { kind: 'accepted', game: next };
  if (rounds + 1 >= raceLimit(game.mode, trial))
    return { kind: 'timeout', game };
  return resolveReplies(next, frames);
}

function resolveReplies(next: Quoridor, frames?: Quoridor[]): TrialResult {
  const replied = replyRound(next, frames);
  if (!replied) return { kind: 'illegal' };
  if (replied.winner !== null)
    return {
      kind: 'runner',
      seat: replied.winner,
      landing: present(replied.actions.at(-1), 'winning reply'),
    };
  return { kind: 'accepted', game: replied };
}

const EDGE_EXAMPLES = {
  finish: 'e9',
  parity: 'd8 d9',
  trap: 'e5h',
  detour: 'e5h',
  defense: 'e1h d8 d9',
  race: 'e2 e3 e4 d1h e6 e7 e8 e9',
  jump: 'd8 e9',
} as const;

const EXAMPLES = {
  classic: EDGE_EXAMPLES,
  four: { ...EDGE_EXAMPLES, race: 'e2 e3 e4 e5 e7 e8 e9' },
  hill: {
    finish: 'e5',
    parity: 'e4 e5',
    trap: 'e5h',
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
    const round = playTrialRound({ start, trial }, current, action, frames);
    if (round.kind !== 'accepted') throw new Error('Invalid trial example');
    current = round.game;
  }
  if (trial !== 'detour' && trial !== 'trap' && current.winner !== 0)
    throw new Error('Unfinished trial example');
  return frames;
}

export function routeMargins(game: Quoridor): number[] {
  let current = replayQuoridor(game.mode, [], 0, {
    size: game.size,
    walls: game.startingWalls,
  });
  const margins = [0];
  for (const action of game.actions) {
    current = present(playQuoridor(current, action), 'recorded move');
    const rivals = current.pawns
      .slice(1)
      .map((_, i) => quoridorDistance(current, i + 1));
    margins.push(Math.min(...rivals) - quoridorDistance(current, 0));
  }
  return margins;
}
