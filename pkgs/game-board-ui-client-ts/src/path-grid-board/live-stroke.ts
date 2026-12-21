import { createEffect } from 'solid-js';
import type { PathGridBoardProps, PathGridLine } from '../path-grid-pointer';
import { center, extent, runs } from './geometry';

function activePair(
  root: Element,
  cells: readonly number[],
  reserved?: readonly number[]
) {
  const plan = cells.length > 1 ? '|' + cells.join(',') : '';
  if (reserved)
    return reserved.length === 2
      ? 'pair,' + reserved.join(',') + plan
      : undefined;
  const endpoints = root.querySelectorAll(
    '[data-shape="ring"][data-tracing="true"]'
  );
  const positions = Array.from(endpoints, (node) =>
    node.closest('[data-cell]')?.getAttribute('data-cell')
  );
  return positions.length === 2 && positions.every((cell) => cell != null)
    ? 'pair,' + positions.join(',') + plan
    : undefined;
}

function restoreStroke(
  path: SVGPolylineElement,
  tip: SVGCircleElement,
  vertices: string
) {
  if (!vertices) return;
  const [x, y] = vertices.slice(vertices.lastIndexOf(' ') + 1).split(',');
  if (!x || !y) return;
  path.setAttribute('points', vertices);
  tip.setAttribute('cx', x);
  tip.setAttribute('cy', y);
}

type StrokeGrid = Pick<PathGridBoardProps, 'columns' | 'rows' | 'terrain'>;

function strokeSender(
  board: StrokeGrid,
  root: Element,
  path: SVGPolylineElement,
  outline: Element
) {
  const { width, height } = extent(board);
  const color = getComputedStyle(path).stroke;
  const border =
    outline === root
      ? getComputedStyle(root).color
      : getComputedStyle(outline).stroke;
  return (vertices: string) => {
    return !root.dispatchEvent(
      new CustomEvent('drawingstroke', {
        bubbles: true,
        cancelable: true,
        detail: { width, height, color, border, vertices },
      })
    );
  };
}

function restorePreview(root: Element, port: LiveStroke) {
  if (!root.hasAttribute('data-native-stroke')) port.restore?.();
  else if (!root.hasAttribute('data-defer-labels')) port.syncLabels?.();
}

function strokeBuffer(
  board: StrokeGrid,
  path: SVGPolylineElement,
  tip: SVGCircleElement,
  {
    port,
    reserved,
  }: { port: LiveStroke; reserved: readonly number[] | undefined }
) {
  const svg = path.ownerSVGElement;
  const root = svg?.closest('[data-native-stroke]');
  if (!svg || !root || board.terrain?.hex) return undefined;
  const send = strokeSender(board, root, path, reserved ? root : tip);
  let latest = '';
  const restore = () => {
    restoreStroke(path, tip, latest);
    if (reserved) restorePreview(root, port);
  };
  svg.addEventListener('drawingrestore', restore);
  const pair = activePair(root, port.straightCells ?? [], reserved);
  if (pair && send(pair)) {
    root.setAttribute('data-native-pair', '');
    if (path.points.numberOfItems === 1) svg.setAttribute('data-buffered', '');
  } else if (reserved) {
    svg.removeEventListener('drawingrestore', restore);
    return undefined;
  }
  function reset() {
    if (!svg || !root) return;
    if (
      !svg.hasAttribute('data-buffered') &&
      !root.hasAttribute('data-native-pair')
    )
      return;
    latest = '';
    root.removeAttribute('data-native-pair');
    svg.removeAttribute('data-buffered');
    send('');
  }
  return {
    draw(vertices: string) {
      if (!send(String(port.offset ?? 0) + ':' + vertices)) {
        reset();
        return false;
      }
      if (!svg.hasAttribute('data-buffered'))
        svg.setAttribute('data-buffered', '');
      port.deferLabels = !!reserved && root.hasAttribute('data-defer-labels');
      latest = vertices;
      return true;
    },
    dispose() {
      svg.removeEventListener('drawingrestore', restore);
      reset();
    },
    reset,
  };
}

type Cell = { readonly x: number; readonly y: number };

export type LiveStroke = {
  openings?: Map<string, () => boolean>;
  restore?: () => void;
  syncLabels?: () => void;
  deferLabels?: boolean;
  touch?: boolean;
  native?: boolean;
  started?: number;
  offset?: number;
  straightCells?: readonly number[];
  paint?: (pair: string, cells: readonly Cell[]) => boolean;
  reset?: () => void;
};

function renderer(
  board: StrokeGrid,
  group: SVGGElement,
  line: PathGridLine,
  port: LiveStroke
) {
  if (board.terrain?.bridges.size || board.terrain?.portals.length)
    return undefined;
  const path = group.querySelector<SVGPolylineElement>('[data-path]');
  const tip = group.querySelector<SVGCircleElement>('[data-loose-end]');
  if (!path || !tip) return undefined;
  const columns = board.columns;
  const buffer = port.touch
    ? strokeBuffer(board, path, tip, { port, reserved: line.reserved })
    : undefined;
  if (line.reserved && !buffer) return undefined;
  function draw(indices: readonly number[], live = true) {
    const last = indices.at(-1);
    if (last === undefined || !path || !tip) return false;
    const points = runs(board, indices, true);
    const vertices = points[0];
    if (vertices === undefined || points.length !== 1) return false;
    if (live) {
      if (buffer?.draw(vertices)) return true;
      if (line.reserved) return false;
    }
    if (path.getAttribute('points') !== vertices)
      path.setAttribute('points', vertices);
    const { x, y } = center(board, last);
    tip.setAttribute('cx', String(x));
    tip.setAttribute('cy', String(y));
    return true;
  }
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

function reserveStroke(
  grid: StrokeGrid,
  node: SVGGElement,
  line: PathGridLine,
  port: LiveStroke
) {
  const openings = (port.openings ??= new Map());
  let active: ReturnType<typeof renderer>;
  function close() {
    if (!active) return;
    active.reset();
    active.dispose();
    if (port.paint === active.paint) {
      delete port.deferLabels;
      delete port.paint;
      delete port.reset;
    }
    active = undefined;
  }
  function open() {
    active = renderer(grid, node, line, port);
    if (!active) return false;
    port.paint = active.paint;
    port.reset = close;
    return true;
  }
  openings.set(line.id, open);
  return () => {
    close();
    if (openings.get(line.id) === open) openings.delete(line.id);
  };
}

function reconcileStroke(
  node: SVGGElement,
  grid: StrokeGrid,
  line: PathGridLine
) {
  const path = node.querySelector<SVGPolylineElement>('[data-direct]');
  if (!path) return;
  path.removeAttribute('data-direct');
  const [points] = runs(grid, line.cells, line.provisional);
  if (points !== undefined) path.setAttribute('points', points);
  const last = line.cells.at(-1);
  const tip = node.querySelector<SVGCircleElement>('[data-loose-end]');
  if (!tip || last === undefined) return;
  const { x, y } = center(grid, last);
  tip.setAttribute('cx', String(x));
  tip.setAttribute('cy', String(y));
}

export function createStrokeRef(props: {
  board: PathGridBoardProps;
  line: PathGridLine;
}) {
  let node: SVGGElement | undefined;
  createEffect(
    () => {
      const { columns, rows, terrain, liveStroke } = props.board;
      return [{ columns, rows, terrain }, liveStroke, props.line] as const;
    },
    ([grid, port, line]) => {
      if (!node) return undefined;
      reconcileStroke(node, grid, line);
      if (!port || line.connected || line.ghost) return undefined;
      if (line.reserved) return reserveStroke(grid, node, line, port);
      if (!line.provisional) return undefined;
      const stroke = renderer(grid, node, line, port);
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
