import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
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
  type QuoridorBoardSize,
  type QuoridorMode,
  quoridorCenter,
  quoridorDefaultWalls,
  quoridorGoalDirection,
  quoridorMaxWalls,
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

type QuoridorText = {
  readonly mode: QuoridorMode;
  readonly setup: QuoridorSetupOptions;
  readonly actions: readonly string[];
};

function readQuoridorText(position: string): QuoridorText {
  const v1 = V1_PATTERN.exec(position);
  if (v1 !== null)
    return {
      mode: quoridorModeOf(v1[1]),
      setup: {},
      actions: quoridorActions(present(v1[2], 'v1[2]')),
    };
  const v2 = V2_PATTERN.exec(position);
  if (v2 === null) throw new Error('Invalid Quoridor position');
  const size = Number(v2[2]);
  if (!isQuoridorBoardSize(size)) throw new Error('Invalid Quoridor position');
  return {
    mode: quoridorModeOf(v2[1]),
    setup: { size, walls: Number(v2[3]) },
    actions: quoridorActions(present(v2[4], 'v2[4]')),
  };
}

function quoridorActions(text: string): readonly string[] {
  return text === '' ? [] : text.split(',');
}

export function quoridorSetup(position: string): QuoridorSetupOptions {
  return readQuoridorText(position).setup;
}

const RECENT_POSITIONS = 8;
const recentPositions = new Map<string, Quoridor>();

function rememberPosition(position: string, game: Quoridor): Quoridor {
  recentPositions.delete(position);
  recentPositions.set(position, game);
  for (const oldest of recentPositions.keys()) {
    if (recentPositions.size <= RECENT_POSITIONS) break;
    recentPositions.delete(oldest);
  }
  return game;
}

function oneMoveBefore(position: string): string {
  const comma = position.lastIndexOf(',');
  return comma === -1
    ? position.slice(0, position.lastIndexOf(':') + 1)
    : position.slice(0, comma);
}

function playedFromRecent(
  position: string,
  actions: readonly string[]
): Quoridor | null {
  const last = actions.at(-1);
  const before = recentPositions.get(oneMoveBefore(position));
  if (last === undefined || before === undefined) return null;
  const game = playQuoridor(before, last);
  if (game === null) throw new Error('Invalid Quoridor action history');
  return game;
}

export function decodeQuoridor(position: string): Quoridor {
  const known = recentPositions.get(position);
  if (known !== undefined) return rememberPosition(position, known);
  const { mode, setup, actions } = readQuoridorText(position);
  const game =
    playedFromRecent(position, actions) ??
    replayQuoridor(mode, actions, undefined, setup);
  assert.ok(
    game.actions.length === actions.length,
    'a decoded position holds every action it names'
  );
  return rememberPosition(position, game);
}
