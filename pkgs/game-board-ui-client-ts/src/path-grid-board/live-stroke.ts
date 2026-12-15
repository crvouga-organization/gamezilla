import { createEffect } from 'solid-js';
import type { PathGridBoardProps, PathGridLine } from '../path-grid-pointer';
import { center, runs } from './geometry';

type Cell = { readonly x: number; readonly y: number };

export function tipTransform(board: PathGridBoardProps, index: number) {
  const { x, y } = center(board, index);
  return `translate(${x}px, ${y}px)`;
}
export type LiveStroke = {
  paint?: (pair: string, cells: readonly Cell[]) => boolean;
  reset?: () => void;
};

function renderer(
  board: PathGridBoardProps,
  group: SVGGElement,
  line: PathGridLine
) {
  const path = group.querySelector<SVGPolylineElement>('[data-path]');
  const tip = group.querySelector<SVGCircleElement>('[data-loose-end]');
  if (!path || !tip) return undefined;
  const columns = board.columns;
  function draw(indices: readonly number[]) {
    const last = indices.at(-1);
    if (last === undefined || !path || !tip) return false;
    const { points, transform } = runs(board, indices, true);
    const vertices = points[0];
    if (vertices === undefined || points.length !== 1) return false;
    if (path.getAttribute('points') !== vertices)
      path.setAttribute('points', vertices);
    path.toggleAttribute('data-stretched', !!transform);
    path.style.transform = transform ?? '';
    tip.style.transform = tipTransform(board, last);
    return true;
  }
  return {
    paint(pair: string, cells: readonly Cell[]) {
      if (pair !== line.id || !group.isConnected) return false;
      if (!draw(cells.map(({ x, y }) => y * columns + x))) return false;
      if (!path.hasAttribute('data-direct'))
        path.setAttribute('data-direct', '');
      return true;
    },
    reset() {
      if (!path.hasAttribute('data-direct')) return;
      path.removeAttribute('data-direct');
      draw(line.cells);
    },
  };
}

export function createStrokeRef(props: {
  board: PathGridBoardProps;
  line: PathGridLine;
}) {
  let node: SVGGElement | undefined;
  createEffect(
    () => [props.board, props.board.liveStroke, props.line] as const,
    ([grid, port, line]) => {
      if (!port || !node || !line.provisional || line.connected || line.ghost)
        return undefined;
      const stroke = renderer(grid, node, line);
      if (!stroke) return undefined;
      Object.assign(port, stroke);
      return () => {
        if (port.paint !== stroke.paint) return;
        delete port.paint;
        delete port.reset;
      };
    }
  );
  return (element: SVGGElement) => {
    node = element;
  };
}
