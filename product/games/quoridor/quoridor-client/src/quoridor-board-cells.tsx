import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Boundary, Square } from '@product/quoridor-board-client/position';
import {
  type QuoridorBoardSize,
  quoridorGoalDirection,
} from '@product/quoridor-shared/quoridor-config';
import {
  type Quoridor,
  type QuoridorWall,
  quoridorCellName,
  quoridorGoal,
  quoridorWall,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';
import {
  type QuoridorWallRefusal,
  wallRefusal,
} from '@product/quoridor-shared/quoridor-walls';

export type QuoridorTool = 'move' | 'h' | 'v';

export function quoridorWallMessage(
  reason: QuoridorWallRefusal | null,
  mode: Quoridor['mode'] = 'hill',
  size: QuoridorBoardSize = 9
): string {
  if (reason === 'no-walls' && mode === 'classic')
    return t`You have no walls left. Move your pawn.`;
  if (reason === null) return t`Preview only. Place wall to confirm.`;
  const maxAnchor = `${String.fromCharCode(96 + size - 1)}${size - 1}`;
  const messages: Readonly<Record<QuoridorWallRefusal, string>> = {
    outside: t`Walls must fit between four squares. Choose a starting square from a1 to ${maxAnchor}.`,
    overlap: t`Overlaps another wall. Try another spot.`,
    crossing: t`Crosses another wall. Try another spot.`,
    'no-walls': t`You have no walls left. Move your pawn, or choose Pass turn when no move is available.`,
    'blocks-path': t`This wall would close a player's last path to the goal. Choose another starting square.`,
    finished: t`This game has finished. Choose a rematch to play again.`,
  };
  return messages[reason];
}

function gridAxes(
  cell: number,
  size: QuoridorBoardSize,
  horizontal: boolean
): { readonly cross: number; readonly along: number } {
  assert.positiveInteger(size, 'quoridor board size must be positive');
  const column = cell % size;
  const row = Math.floor(cell / size);
  return horizontal
    ? { cross: column, along: row }
    : { cross: row, along: column };
}

function wallSideEdge(
  along: number,
  line: number,
  horizontal: boolean
): Boundary | null {
  if (along === line) return horizontal ? 'top' : 'right';
  if (along === line + 1) return horizontal ? 'bottom' : 'left';
  return null;
}

function wallEdge(
  wall: string,
  cell: number,
  size: QuoridorBoardSize
): Boundary | null {
  const horizontal = wall[2] === 'h';
  const wx = wall.charCodeAt(0) - 97;
  const wy = Number(wall[1]) - 1;
  const { cross, along } = gridAxes(cell, size, horizontal);
  const anchor = horizontal ? wx : wy;
  if (cross !== anchor && cross !== anchor + 1) return null;
  return wallSideEdge(along, horizontal ? wy : wx, horizontal);
}

function edgesAt(
  walls: readonly string[],
  cell: number,
  size: QuoridorBoardSize
): readonly Boundary[] {
  return walls.flatMap((wall) => {
    const edge = wallEdge(wall, cell, size);
    return edge === null ? [] : [edge];
  });
}

function wallFrom(walls: readonly string[], id: string): 'h' | 'v' | undefined {
  const wall = walls.find((each) => each.startsWith(id));
  return wall === undefined ? undefined : wall[2] === 'h' ? 'h' : 'v';
}

function anchorEnabled(
  cell: number,
  size: QuoridorBoardSize,
  tool: QuoridorTool,
  legalMove: boolean
): boolean {
  assert.positiveInteger(size, 'quoridor board size must be positive');
  const limit = size - 1;
  return tool === 'move'
    ? legalMove
    : cell % size < limit && Math.floor(cell / size) < limit;
}

export type QuoridorCellMarks = {
  readonly legalMoves: boolean;
  readonly goalPlayer?: number;
};

const ALL_MARKS: QuoridorCellMarks = { legalMoves: true };

function moveState(
  legalMove: boolean,
  tool: QuoridorTool,
  active: boolean,
  assisted: boolean
): Square['move'] {
  if (!legalMove || !active || tool !== 'move') return 'none';
  return assisted ? 'assisted' : 'legal';
}

function jumpKind(game: Quoridor, cell: number): Square['jump'] {
  const start = game.pawns[game.turn];
  if (start === undefined) return undefined;
  const distance = Math.abs(cell - start);
  if (distance === 1 || distance === game.size) return undefined;
  return distance === 2 || distance === 2 * game.size ? 'straight' : 'diagonal';
}

function wallChoiceLabel(game: Quoridor, id: string, tool: 'h' | 'v'): string {
  const direction = tool === 'h' ? t`Horizontal wall` : t`Vertical wall`;
  const refusal = wallRefusal(game, id + tool);
  if (refusal === null) return t`${direction} allowed`;
  if (refusal === 'overlap') return t`${direction} overlaps another wall`;
  if (refusal === 'crossing') return t`${direction} crosses another wall`;
  if (refusal === 'blocks-path')
    return t`${direction} would block a player's last path`;
  if (refusal === 'no-walls') return t`${direction} unavailable, no walls left`;
  return t`${direction} unavailable`;
}

function boardCell(
  game: Quoridor,
  cell: number,
  context: {
    readonly legal: readonly number[];
    readonly tool: QuoridorTool;
    readonly interactive: boolean;
    readonly marks: QuoridorCellMarks;
    readonly goalPlayer: number;
  }
): Square {
  const { legal, tool, interactive, marks } = context;
  const id = quoridorCellName(cell, game.size);
  const legalMove = legal.includes(cell);
  const active = interactive && game.winner === null;
  const enabled = active && anchorEnabled(cell, game.size, tool, legalMove);
  const player = game.pawns.indexOf(cell);
  const goal = quoridorGoal(game, context.goalPlayer, cell);
  return {
    mode: game.mode,
    player: player >= 0 ? player : null,
    id,
    recent:
      game.actions.at(-1)?.slice(0, 2) === id ? game.actions.at(-1) : undefined,
    goal,
    goalDirection: goal
      ? quoridorGoalDirection(game.mode, context.goalPlayer)
      : undefined,
    jump: legalMove ? jumpKind(game, cell) : undefined,
    move: moveState(legalMove, tool, active, marks.legalMoves),
    enabled,
    edges: edgesAt(game.walls, cell, game.size),
    previewEdges: [],
    wall: wallFrom(game.walls, id),
    wallChoice:
      enabled && tool !== 'move' ? wallChoiceLabel(game, id, tool) : undefined,
  };
}

export function quoridorBoardCells(
  game: Quoridor,
  tool: QuoridorTool,
  interactive: boolean,
  marks: QuoridorCellMarks = ALL_MARKS
): readonly Square[] {
  const context = {
    legal: pawnMoves(game),
    tool,
    interactive,
    marks,
    goalPlayer: marks.goalPlayer ?? game.winner ?? game.turn,
  };
  const size = game.size;
  assert.positiveInteger(size, 'quoridor board size must be positive');
  const cellCount = size * size;
  assert.inRange(
    cellCount,
    1,
    256,
    'quoridor board cell count must fit within board limits'
  );
  const cells: Square[] = [];
  for (let index = 0; index < cellCount; index += 1) {
    cells.push(
      boardCell(
        game,
        (size - 1 - Math.floor(index / size)) * size + (index % size),
        context
      )
    );
  }
  return cells;
}

function previewEdge(
  offset: number,
  horizontal: boolean,
  upRight: number
): Boundary {
  if (horizontal) return offset < 0 ? 'bottom' : 'top';
  return offset === 1 || offset === upRight ? 'left' : 'right';
}

export function withWallPreview(
  cells: readonly Square[],
  action: string | null,
  proposal: NonNullable<Square['proposal']>,
  size: QuoridorBoardSize = 9
): readonly Square[] {
  const wall = action === null ? null : quoridorWall(action, size);
  if (!wall) return cells;
  const next = [...cells];
  const anchor = (size - 1 - wall.y) * size + wall.x;
  const horizontal = wall.direction === 'h';
  const upRight = -(size - 1);
  for (const offset of [0, 1, -size, upRight]) {
    const index = anchor + offset;
    const cell = cells[index];
    const edge = previewEdge(offset, horizontal, upRight);
    if (!cell) continue;
    const walled = cell.edges.includes(edge);
    if (!walled || offset === 0)
      next[index] = {
        ...cell,
        previewEdges: walled ? [] : [edge],
        previewWall: offset === 0 ? wall.direction : undefined,
        proposal,
      };
  }
  return next;
}

export function quoridorBoundary(action: string): string {
  const anchor = action.slice(0, 2);
  return action[2] === 'h'
    ? t`Wall starts above ${anchor}`
    : t`Wall starts to the right of ${anchor}`;
}

export function quoridorWallCorners(
  wall: QuoridorWall,
  size: QuoridorBoardSize
) {
  const corner = wall.y * size + wall.x;
  return [corner, corner + 1, corner + size, corner + size + 1] as const;
}

export function quoridorWallSquares(
  wall: QuoridorWall,
  size: QuoridorBoardSize
) {
  const [sw, se, nw, ne] = quoridorWallCorners(wall, size);
  return [
    quoridorCellName(sw, size),
    quoridorCellName(se, size),
    quoridorCellName(nw, size),
    quoridorCellName(ne, size),
  ] as const;
}

export function quoridorBlockedCrossings(
  action: string,
  size: QuoridorBoardSize
): string {
  const wall = present(
    quoridorWall(action, size),
    'a legal wall preview fits the board'
  );
  const [sw, se, nw, ne] = quoridorWallSquares(wall, size);
  return wall.direction === 'h'
    ? t`Blocks ${sw} to ${nw} and ${se} to ${ne}.`
    : t`Blocks ${sw} to ${se} and ${nw} to ${ne}.`;
}
