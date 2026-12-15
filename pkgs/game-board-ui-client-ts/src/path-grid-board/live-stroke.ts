import { PATH_ART } from '@pkgs/game-ui-client-ts/game-tile/board-art';
import { createEffect } from 'solid-js';
import type { PathGridBoardProps, PathGridLine } from '../path-grid-pointer';
import { center, extent, runs } from './geometry';

const buffers = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();

export function prepareCanvas(node: HTMLCanvasElement) {
  createEffect(
    () => node,
    (canvas) => {
      if (
        typeof Path2D === 'undefined' ||
        !canvas.clientWidth ||
        !canvas.clientHeight
      )
        return;
      const scale = Math.min(
        2,
        2048 / Math.max(canvas.clientWidth, canvas.clientHeight)
      );
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      const ctx = canvas.getContext('2d', { desynchronized: true });
      if (ctx) buffers.set(canvas, ctx);
    }
  );
}

function strokeBuffer(
  board: PathGridBoardProps,
  path: SVGPolylineElement,
  tip: SVGCircleElement
) {
  const svg = path.ownerSVGElement;
  const canvas = svg?.parentElement?.querySelector<HTMLCanvasElement>(
    'canvas[data-stroke]'
  );
  const ctx = canvas && buffers.get(canvas);
  if (!svg || !canvas || !ctx || getComputedStyle(svg).visibility !== 'visible')
    return undefined;
  const { width, height } = extent(board);
  const color = getComputedStyle(path).stroke;
  const border = getComputedStyle(tip).stroke;
  ctx.setTransform(
    canvas.width / (100 * width),
    0,
    0,
    canvas.height / (100 * height),
    0,
    0
  );
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const clear = () => ctx.clearRect(0, 0, width * 100, height * 100);
  function reset() {
    clear();
    svg?.removeAttribute('data-buffered');
  }
  canvas.addEventListener('contextlost', reset);
  return {
    draw(vertices: string, x: number, y: number) {
      if (ctx.isContextLost?.()) return;
      clear();
      ctx.strokeStyle = color;
      ctx.lineWidth = PATH_ART.width;
      ctx.stroke(new Path2D('M' + vertices));
      ctx.beginPath();
      ctx.arc(x, y, 26, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = 4;
      ctx.stroke();
      if (!svg.hasAttribute('data-buffered'))
        svg.setAttribute('data-buffered', '');
    },
    reset,
    dispose() {
      canvas.removeEventListener('contextlost', reset);
      reset();
    },
  };
}

type Cell = { readonly x: number; readonly y: number };

export type LiveStroke = {
  paint?: (pair: string, cells: readonly Cell[]) => boolean;
  reset?: () => void;
};

function renderer(
  board: PathGridBoardProps,
  group: SVGGElement,
  line: PathGridLine
) {
  if (board.terrain?.bridges.size || board.terrain?.portals.length)
    return undefined;
  const path = group.querySelector<SVGPolylineElement>('[data-path]');
  const tip = group.querySelector<SVGCircleElement>('[data-loose-end]');
  if (!path || !tip) return undefined;
  const columns = board.columns;
  const buffer = strokeBuffer(board, path, tip);
  function draw(indices: readonly number[], live = true) {
    const last = indices.at(-1);
    if (last === undefined || !path || !tip) return false;
    const points = runs(board, indices, true);
    const vertices = points[0];
    if (vertices === undefined || points.length !== 1) return false;
    if (path.getAttribute('points') !== vertices)
      path.setAttribute('points', vertices);
    const { x, y } = center(board, last);
    tip.setAttribute('cx', String(x));
    tip.setAttribute('cy', String(y));
    if (live) buffer?.draw(vertices, x, y);
    return true;
  }
  if (buffer) draw(line.cells);
  return {
    dispose: () => buffer?.dispose(),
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
      buffer?.reset();
      draw(line.cells, false);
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
      port.paint = stroke.paint;
      port.reset = stroke.reset;
      return () => {
        stroke.dispose();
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
