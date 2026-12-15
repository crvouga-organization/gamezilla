import { PATH_ART } from '@pkgs/game-ui-client-ts/game-tile/board-art';
import { createEffect } from 'solid-js';
import type { PathGridBoardProps, PathGridLine } from '../path-grid-pointer';
import { center, extent, runs } from './geometry';

function strokeArea(
  board: PathGridBoardProps,
  ctx: CanvasRenderingContext2D,
  host: HTMLElement
) {
  const { width, height } = extent(board);
  const { canvas } = ctx;
  const scale = Math.min(
    2,
    2048 / Math.max(host.clientWidth, host.clientHeight)
  );
  const pixelWidth = (scale * host.clientWidth) / width;
  const pixelHeight = (scale * host.clientHeight) / height;
  let left = width,
    top = height,
    right = 0,
    bottom = 0;
  return (indices: readonly number[]) => {
    const oldWidth = right - left,
      oldHeight = bottom - top;
    for (const index of indices) {
      const { x, y } = center(board, index);
      const col = Math.floor((x - 30) / 400) * 4;
      const row = Math.floor((y - 30) / 400) * 4;
      left = Math.min(left, col);
      top = Math.min(top, row);
      right = Math.min(width, Math.max(right, Math.ceil((x + 30) / 400) * 4));
      bottom = Math.min(
        height,
        Math.max(bottom, Math.ceil((y + 30) / 400) * 4)
      );
    }
    const w = right - left,
      h = bottom - top;
    if (oldWidth === w && oldHeight === h) return;
    canvas.style.right = 'auto';
    canvas.style.left = String((100 * left) / width) + '%';
    canvas.style.top = String((100 * top) / height) + '%';
    canvas.style.width = String((100 * w) / width) + '%';
    canvas.style.height = String((100 * h) / height) + '%';
    canvas.width = Math.ceil(w * pixelWidth);
    canvas.height = Math.ceil(h * pixelHeight);
    ctx.setTransform(
      canvas.width / (100 * w),
      0,
      0,
      canvas.height / (100 * h),
      (-left * canvas.width) / w,
      (-top * canvas.height) / h
    );
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };
}

function prepareCanvas(canvas: HTMLCanvasElement) {
  const host = canvas.parentElement;
  if (typeof Path2D === 'undefined' || !host?.clientWidth || !host.clientHeight)
    return undefined;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) return { ctx, host };
  return undefined;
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
  const buffer = canvas && prepareCanvas(canvas);
  if (
    !svg ||
    !canvas ||
    !buffer ||
    getComputedStyle(svg).visibility !== 'visible'
  )
    return undefined;
  const { width, height } = extent(board);
  const color = getComputedStyle(path).stroke;
  const border = getComputedStyle(tip).stroke;
  const { ctx, host } = buffer;
  const fit = strokeArea(board, ctx, host);
  const clear = () => ctx.clearRect(0, 0, width * 100, height * 100);
  function reset() {
    clear();
    svg?.removeAttribute('data-buffered');
  }
  let lost = false;
  function fallback() {
    lost = true;
    reset();
  }
  canvas.addEventListener('contextlost', fallback);
  return {
    draw(indices: readonly number[], vertices: string, x: number, y: number) {
      if (lost) return;
      fit(indices);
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
      canvas.removeEventListener('contextlost', fallback);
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
    if (live) buffer?.draw(indices, vertices, x, y);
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
