import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  isQuoridorBoardSize,
  QUORIDOR_MODES,
  QUORIDOR_SIZE,
  type QuoridorBoardSize,
  type QuoridorMode,
  quoridorDefaultWalls,
  quoridorMaxWalls,
  quoridorStarts,
} from './quoridor-config';
import {
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorGoal,
} from './quoridor-geometry';
import { pawnMoves } from './quoridor-movement';
import { legalQuoridorWalls, wallRefusal } from './quoridor-walls';

export {
  isQuoridorBoardSize,
  QUORIDOR_BOARD_SIZES,
  QUORIDOR_MODES,
  QUORIDOR_SIZE,
  type QuoridorBoardSize,
  type QuoridorGoalDirection,
  type QuoridorMode,
  quoridorCenter,
  quoridorDefaultWalls,
  quoridorGoalDirection,
  quoridorMaxWalls,
  quoridorStarts,
} from './quoridor-config';
export {
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorDistance,
  quoridorGoal,
  quoridorWall,
} from './quoridor-geometry';
export { pawnMoves } from './quoridor-movement';
export {
  blockedQuoridorPlayers,
  type QuoridorWallRefusal,
  wallRefusal,
} from './quoridor-walls';

export type QuoridorSetupOptions = {
  readonly size?: QuoridorBoardSize | undefined;
  readonly walls?: number | undefined;
};

export function newQuoridor(
  mode: QuoridorMode,
  options: QuoridorSetupOptions = {}
): Quoridor {
  const config = QUORIDOR_MODES[mode];
  if (config === undefined) throw new Error('Unknown Quoridor mode');
  const size = options.size ?? QUORIDOR_SIZE;
  if (!isQuoridorBoardSize(size))
    throw new Error('Invalid Quoridor board size');
  const walls = options.walls ?? config.walls;
  if (!Number.isInteger(walls) || walls < 0 || walls > quoridorMaxWalls(mode))
    throw new Error('Invalid Quoridor wall count');
  const starts = quoridorStarts(mode, size);
  return {
    mode,
    size,
    startingWalls: walls,
    pawns: [...starts],
    remaining: starts.map(() => walls),
    walls: [],
    turn: 0,
    winner: null,
    actions: [],
  };
}

function quoridorPass(game: Quoridor, player: number): Quoridor | null {
  assert.positiveInteger(
    game.pawns.length,
    'Quoridor game must have at least one pawn'
  );
  if (!quoridorMustPass(game)) return null;
  return {
    ...game,
    turn: (player + 1) % game.pawns.length,
    actions: [...game.actions, 'pass'],
  };
}

function quoridorActionRefused(
  game: Quoridor,
  action: string,
  target: number | null
): boolean {
  return target === null
    ? wallRefusal(game, action) !== null
    : !pawnMoves(game).includes(target);
}

function quoridorWinner(
  game: Quoridor,
  player: number,
  target: number | null
): number | null {
  return target !== null && quoridorGoal(game, player, target) ? player : null;
}

export function playQuoridor(
  game: Quoridor,
  action: string,
  player = game.turn
): Quoridor | null {
  if (game.winner !== null || player !== game.turn) return null;
  if (action === 'pass') return quoridorPass(game, player);
  const target = quoridorCell(action, game.size);
  if (quoridorActionRefused(game, action, target)) return null;
  const pawns = [...game.pawns];
  assert.positiveInteger(
    pawns.length,
    'Quoridor game must have at least one pawn'
  );
  const remaining = [...game.remaining];
  if (target !== null) pawns[player] = target;
  else remaining[player] = present(remaining[player], 'remaining[player]') - 1;
  return {
    ...game,
    pawns,
    remaining,
    walls: target === null ? [...game.walls, action] : game.walls,
    turn: (player + 1) % pawns.length,
    winner: quoridorWinner(game, player, target),
    actions: [...game.actions, action],
  };
}

export function legalQuoridorActions(game: Quoridor): readonly string[] {
  const actions = [
    ...pawnMoves(game).map((cell) => quoridorCellName(cell, game.size)),
    ...legalQuoridorWalls(game),
  ];
  return actions.length === 0 && game.pawns.length > 2 && game.winner === null
    ? ['pass']
    : actions;
}

export function quoridorMustPass(game: Quoridor): boolean {
  return (
    game.pawns.length > 2 &&
    game.winner === null &&
    pawnMoves(game).length === 0 &&
    legalQuoridorWalls(game).length === 0
  );
}

export function replayQuoridor(
  mode: QuoridorMode,
  actions: readonly string[],
  ply = actions.length,
  options: QuoridorSetupOptions = {}
): Quoridor {
  if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
    throw new Error('Invalid Quoridor replay position');
  let game = newQuoridor(mode, options);
  for (const action of actions.slice(0, ply)) {
    const next = playQuoridor(game, action);
    if (next === null) throw new Error('Invalid Quoridor action history');
    game = next;
  }
  return game;
}

export function encodeQuoridor(game: Quoridor): string {
  const isDefault =
    game.size === QUORIDOR_SIZE &&
    game.startingWalls === quoridorDefaultWalls(game.mode);
  if (isDefault) return `quoridor:1:${game.mode}:${game.actions.join(',')}`;
  return `quoridor:2:${game.mode}:${game.size}:${game.startingWalls}:${game.actions.join(',')}`;
}

function quoridorModeOf(text: string | undefined): QuoridorMode {
  if (text === 'classic' || text === 'four' || text === 'hill') return text;
  throw new Error('Invalid Quoridor position');
}

export function configureQuoridor(
  position: string,
  choice: string
): string | null {
  let game: Quoridor;
  try {
    game = decodeQuoridor(position);
  } catch {
    return null;
  }
  if (game.actions.length > 0) return null;
  const sizeMatch = /^size:(\d+)$/.exec(choice);
  if (sizeMatch !== null) {
    const parsed = Number(sizeMatch[1]);
    if (!isQuoridorBoardSize(parsed)) return null;
    return encodeQuoridor(
      newQuoridor(game.mode, { size: parsed, walls: game.startingWalls })
    );
  }
  const wallsMatch = /^walls:(\d+)$/.exec(choice);
  if (wallsMatch !== null) {
    const parsed = Number(wallsMatch[1]);
    if (
      !Number.isInteger(parsed) ||
      parsed < 0 ||
      parsed > quoridorMaxWalls(game.mode)
    )
      return null;
    return encodeQuoridor(
      newQuoridor(game.mode, { size: game.size, walls: parsed })
    );
  }
  return null;
}

const ACTIONS_PATTERN =
  '(?:(?:[a-i][1-9][hv]?|pass)(?:,(?:[a-i][1-9][hv]?|pass))*)?';
const V1_PATTERN = new RegExp(
  `^quoridor:1:(classic|four|hill):(${ACTIONS_PATTERN})$`
);
const V2_PATTERN = new RegExp(
  `^quoridor:2:(classic|four|hill):(5|7|9):(\\d{1,2}):(${ACTIONS_PATTERN})$`
);

export function decodeQuoridor(position: string): Quoridor {
  const v1 = V1_PATTERN.exec(position);
  if (v1 !== null) {
    const raw = present(v1[2], 'v1[2]');
    return replayQuoridor(
      quoridorModeOf(v1[1]),
      raw === '' ? [] : raw.split(',')
    );
  }
  const v2 = V2_PATTERN.exec(position);
  if (v2 === null) throw new Error('Invalid Quoridor position');
  const mode = quoridorModeOf(v2[1]);
  const size = Number(v2[2]);
  const walls = Number(v2[3]);
  if (!isQuoridorBoardSize(size)) throw new Error('Invalid Quoridor position');
  const raw = present(v2[4], 'v2[4]');
  return replayQuoridor(mode, raw === '' ? [] : raw.split(','), undefined, {
    size,
    walls,
  });
}
