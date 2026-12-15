import { createEffect } from 'solid-js';
import type { PathGridBoardProps, PathGridLine } from '../path-grid-pointer';
import { center, extent, runs } from './geometry';

function activePair(root: Element) {
  const endpoints = root.querySelectorAll(
    '[data-shape="ring"][data-tracing="true"]'
  );
  const cells = Array.from(endpoints, (node) =>
    node.closest('[data-cell]')?.getAttribute('data-cell')
  );
  return cells.length === 2 && cells.every((cell) => cell != null)
    ? cells.join(',')
    : undefined;
}

function restoreStroke(path: SVGPolylineElement, tip: SVGCircleElement) {
  const vertices = path.getAttribute('data-vertices');
  if (!vertices) return;
  const [x, y] = vertices.slice(vertices.lastIndexOf(' ') + 1).split(',');
  if (!x || !y) return;
  path.setAttribute('points', vertices);
  tip.setAttribute('cx', x);
  tip.setAttribute('cy', y);
  path.removeAttribute('data-vertices');
}

function strokeBuffer(
  board: PathGridBoardProps,
  path: SVGPolylineElement,
  tip: SVGCircleElement,
  port: LiveStroke
) {
  const svg = path.ownerSVGElement;
  const root = svg?.closest('[data-native-stroke]');
  if (!svg || !root || board.terrain?.hex) return undefined;
  const { width, height } = extent(board);
  const color = getComputedStyle(path).stroke;
  const border = getComputedStyle(tip).stroke;
  function send(vertices: string) {
    return !root?.dispatchEvent(
      new CustomEvent('drawingstroke', {
        bubbles: true,
        cancelable: true,
        detail: { width, height, color, border, vertices },
      })
    );
  }
  const restore = () => restoreStroke(path, tip);
  svg.addEventListener('drawingrestore', restore);
  const pair = activePair(root);
  const cells = port.straightCells ?? [];
  const plan = cells.length > 1 ? '|' + cells.join(',') : '';
  if (pair && send('pair,' + pair + plan)) {
    root.setAttribute('data-native-pair', '');
    if (path.points.numberOfItems === 1) svg.setAttribute('data-buffered', '');
  }
  function reset() {
    if (!svg || !root) return;
    if (
      !svg.hasAttribute('data-buffered') &&
      !root.hasAttribute('data-native-pair')
    )
      return;
    path.removeAttribute('data-vertices');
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
      path.setAttribute('data-vertices', vertices);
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
  touch?: boolean;
  native?: boolean;
  started?: number;
  offset?: number;
  straightCells?: readonly number[];
  paint?: (pair: string, cells: readonly Cell[]) => boolean;
  reset?: () => void;
};

function renderer(
  board: PathGridBoardProps,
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
  const buffer = port.touch ? strokeBuffer(board, path, tip, port) : undefined;
  function draw(indices: readonly number[], live = true) {
    const last = indices.at(-1);
    if (last === undefined || !path || !tip) return false;
    const points = runs(board, indices, true);
    const vertices = points[0];
    if (vertices === undefined || points.length !== 1) return false;
    if (live && buffer?.draw(vertices)) return true;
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
