import type { Cell, SokobanBoard } from '@libs/sokoban-shared-ts/sokoban-types';
export function cellOf(board: SokobanBoard, index: number): Cell {
  return { x: index % board.width, y: Math.floor(index / board.width) };
}
