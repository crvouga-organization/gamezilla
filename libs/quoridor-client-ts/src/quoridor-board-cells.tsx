import {
  pawnMoves,
  type Quoridor,
  type QuoridorWallRefusal,
  quoridorCell,
  quoridorCellName,
  quoridorWall,
} from '@libs/quoridor-shared-ts/quoridor';
import { t } from '@lingui/core/macro';
import type { Boundary, Square } from '@pkgs/quoridor-board-client-ts/position';

export type QuoridorTool = 'move' | 'h' | 'v';
export function quoridorWallMessage(
  reason: QuoridorWallRefusal | null,
  mode: Quoridor['mode'] = 'hill'
): string {
  if (reason === 'no-walls' && mode === 'classic')
    return t`You have no walls left. Move your pawn.`;
  if (reason === null) return t`Preview only. Place wall to confirm.`;
  const messages: Readonly<Record<QuoridorWallRefusal, string>> = {
    outside: t`Walls must fit between four squares. Choose a starting square from a1 to h8.`,
    overlap: t`This wall overlaps another wall. Choose a different starting square.`,
    crossing: t`This wall crosses another wall. Choose a different starting square or orientation.`,
    'no-walls': t`You have no walls left. Move your pawn, or choose Pass turn when no move is available.`,
    'blocks-path': t`This wall would close a player's last path to the goal. Choose another starting square.`,
    finished: t`This game has finished. Choose a rematch to play again.`,
  };
  return messages[reason];
}

function gridAxes(
  cell: number,
  horizontal: boolean
): { readonly cross: number; readonly along: number } {
  const column = cell % 9;
  const row = Math.floor(cell / 9);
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

function wallEdge(wall: string, cell: number): Boundary | null {
  const horizontal = wall[2] === 'h';
  const wx = wall.charCodeAt(0) - 97;
  const wy = Number(wall[1]) - 1;
  const { cross, along } = gridAxes(cell, horizontal);
  const anchor = horizontal ? wx : wy;
  if (cross !== anchor && cross !== anchor + 1) return null;
  return wallSideEdge(along, horizontal ? wy : wx, horizontal);
}

function edgesAt(walls: readonly string[], cell: number): readonly Boundary[] {
  return walls.flatMap((wall) => {
    const edge = wallEdge(wall, cell);
    return edge === null ? [] : [edge];
  });
}

function wallFrom(walls: readonly string[], id: string): 'h' | 'v' | undefined {
  const wall = walls.find((each) => each.startsWith(id));
  return wall === undefined ? undefined : wall[2] === 'h' ? 'h' : 'v';
}

function anchorEnabled(
  cell: number,
  tool: QuoridorTool,
  legalMove: boolean
): boolean {
  return tool === 'move' ? legalMove : cell % 9 < 8 && Math.floor(cell / 9) < 8;
}

function isGoal(game: Quoridor, cell: number): boolean {
  const player = game.winner ?? game.turn;
  return game.mode === 'hill'
    ? cell === 40
    : Math.floor(cell / 9) === (player === 0 ? 8 : 0);
}

export type QuoridorCellMarks = {
  readonly legalMoves: boolean;
};

const ALL_MARKS: QuoridorCellMarks = { legalMoves: true };

function boardCell(
  game: Quoridor,
  cell: number,
  context: {
    readonly legal: readonly number[];
    readonly tool: QuoridorTool;
    readonly interactive: boolean;
    readonly marks: QuoridorCellMarks;
  }
): Square {
  const { legal, tool, interactive, marks } = context;
  const id = quoridorCellName(cell);
  const move = legal.includes(cell);
  const moving = move && tool === 'move' && interactive && game.winner === null;
  const marked = moving && marks.legalMoves;
  const player = game.pawns.indexOf(cell);
  const goal = isGoal(game, cell);
  const edges = edgesAt(game.walls, cell);
  return {
    mode: game.mode,
    player: player >= 0 ? player : null,
    id,
    goal,
    move: marked ? 'assisted' : moving ? 'legal' : 'none',
    enabled:
      interactive && game.winner === null && anchorEnabled(cell, tool, move),
    edges,
    previewEdges: [],
    wall: wallFrom(game.walls, id),
  };
}

export function quoridorBoardCells(
  game: Quoridor,
  tool: QuoridorTool,
  interactive: boolean,
  marks: QuoridorCellMarks = ALL_MARKS
): readonly Square[] {
  const context = { legal: pawnMoves(game), tool, interactive, marks };
  return Array.from({ length: 81 }, (_, index) =>
    boardCell(game, (8 - Math.floor(index / 9)) * 9 + (index % 9), context)
  );
}

function previewEdge(offset: number, horizontal: boolean): Boundary {
  if (horizontal) return offset < 0 ? 'bottom' : 'top';
  return offset === 1 || offset === -8 ? 'left' : 'right';
}

function applyWallOverlay(
  cells: readonly Square[],
  action: string | null,
  kind: 'allowed' | 'refused' | 'suggested'
): readonly Square[] {
  const wall = action === null ? null : quoridorWall(action);
  if (!wall) return cells;
  const next = [...cells];
  const anchor = (8 - wall.y) * 9 + wall.x;
  const horizontal = wall.direction === 'h';
  for (const offset of [0, 1, -9, -8]) {
    const index = anchor + offset;
    const cell = cells[index];
    const edge = previewEdge(offset, horizontal);
    if (!cell) continue;
    const walled = cell.edges.includes(edge);
    if (!walled || offset === 0)
      next[index] = {
        ...cell,
        previewEdges: walled ? [] : [edge],
        previewWall: offset === 0 ? wall.direction : undefined,
        ...(kind === 'suggested'
          ? { suggested: 'wall' as const }
          : { proposal: kind, suggested: undefined }),
      };
  }
  return next;
}

export function withWallPreview(
  cells: readonly Square[],
  action: string | null,
  refused: boolean
): readonly Square[] {
  return applyWallOverlay(cells, action, refused ? 'refused' : 'allowed');
}

export function withSuggestedAction(
  cells: readonly Square[],
  suggested: string | null | undefined
): readonly Square[] {
  if (!suggested || suggested === 'pass') return cells;
  if (quoridorWall(suggested) !== null)
    return applyWallOverlay(cells, suggested, 'suggested');
  if (quoridorCell(suggested) === null) return cells;
  return cells.map((cell) =>
    cell.id === suggested ? { ...cell, suggested: 'pawn' } : cell
  );
}

export function quoridorBoundary(action: string): string {
  const anchor = action.slice(0, 2);
  return action[2] === 'h'
    ? t`Wall starts above ${anchor}`
    : t`Wall starts to the right of ${anchor}`;
}
