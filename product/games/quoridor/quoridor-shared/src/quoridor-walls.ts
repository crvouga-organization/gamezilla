import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  type Quoridor,
  type QuoridorBoardSize,
  type QuoridorWall,
  quoridorDistance,
  quoridorWall,
} from './quoridor-geometry';

export type QuoridorWallRefusal =
  | 'finished'
  | 'outside'
  | 'no-walls'
  | 'overlap'
  | 'crossing'
  | 'blocks-path';

function sameLineOverlap(wall: QuoridorWall, other: QuoridorWall): boolean {
  if (wall.direction === 'h')
    return wall.y === other.y && Math.abs(wall.x - other.x) < 2;
  return wall.x === other.x && Math.abs(wall.y - other.y) < 2;
}

function conflictWith(
  wall: QuoridorWall,
  action: string,
  size: QuoridorBoardSize
): QuoridorWallRefusal | null {
  const other = present(quoridorWall(action, size), 'quoridorWall(action)');
  if (wall.direction !== other.direction)
    return wall.x === other.x && wall.y === other.y ? 'crossing' : null;
  return sameLineOverlap(wall, other) ? 'overlap' : null;
}

function wallConflict(
  game: Quoridor,
  wall: QuoridorWall
): QuoridorWallRefusal | null {
  for (const action of game.walls) {
    const refusal = conflictWith(wall, action, game.size);
    if (refusal !== null) return refusal;
  }
  return null;
}

export function blockedQuoridorPlayers(
  game: Quoridor,
  action: string
): readonly number[] {
  const wall = quoridorWall(action, game.size);
  if (wall === null) return [];
  const next = { ...game, walls: [...game.walls, action] };
  return game.pawns.flatMap((_, player) =>
    Number.isFinite(quoridorDistance(next, player)) ? [] : [player]
  );
}

export function wallRefusal(
  game: Quoridor,
  action: string
): QuoridorWallRefusal | null {
  if (game.winner !== null) return 'finished';
  const wall = quoridorWall(action, game.size);
  if (wall === null) return 'outside';
  if (game.remaining[game.turn] === 0) return 'no-walls';
  const conflict = wallConflict(game, wall);
  if (conflict !== null) return conflict;
  return blockedQuoridorPlayers(game, action).length === 0
    ? null
    : 'blocks-path';
}

function buildWallCandidates(size: QuoridorBoardSize): readonly string[] {
  const span = size - 1;
  assert.inRange(span, 1, 16, 'Quoridor wall candidate span must be bounded');
  const candidates: string[] = [];
  for (let row = 0; row < span; row += 1) {
    const y = row + 1;
    for (let x = 0; x < span; x += 1) {
      const col = String.fromCharCode(97 + x);
      candidates.push(`${col}${y}h`, `${col}${y}v`);
    }
  }
  return candidates;
}

const WALL_CANDIDATES_BY_SIZE: Readonly<
  Record<QuoridorBoardSize, readonly string[]>
> = {
  5: buildWallCandidates(5),
  7: buildWallCandidates(7),
  9: buildWallCandidates(9),
};

export function legalQuoridorWalls(game: Quoridor): readonly string[] {
  if (game.winner !== null || game.remaining[game.turn] === 0) return [];
  return WALL_CANDIDATES_BY_SIZE[game.size].filter(
    (action) => wallRefusal(game, action) === null
  );
}
