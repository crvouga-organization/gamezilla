import type { PathTone } from '@pkgs/game-ui-client-ts/game-tile/board-art';
import { createEffect, untrack } from 'solid-js';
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

function strokeSender(
  board: PathGridBoardProps,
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
  board: PathGridBoardProps,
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

export type LiveStrokeStyle = {
  readonly tone: PathTone;
  readonly stitch: number;
  readonly endpoints: readonly number[];
};

export type LiveStrokeFrame = {
  readonly pairId: string;
  readonly active: readonly Cell[];
  readonly paths: readonly {
    readonly pairId: string;
    readonly cells: readonly Cell[];
  }[];
  readonly severed: readonly {
    readonly pairId: string;
    readonly cells: readonly Cell[];
  }[];
  readonly connected: ReadonlySet<string>;
  readonly styles: ReadonlyMap<string, LiveStrokeStyle>;
  readonly showSevered: boolean;
};

export type LiveStroke = {
  openings?: Map<string, () => boolean>;
  restore?: () => void;
  syncLabels?: () => void;
  deferLabels?: boolean;
  touch?: boolean;
  native?: boolean;
  pointer?: boolean;
  box?: DOMRect | undefined;
  started?: number;
  offset?: number;
  straightCells?: readonly number[];
  paint?: (pair: string, cells: readonly Cell[]) => boolean;
  paintFrame?: (frame: LiveStrokeFrame) => boolean;
  clearFrame?: () => void;
  reset?: () => void;
};

function isStraightMiddle(cells: readonly Cell[], index: number): boolean {
  const before = cells[index - 1];
  const cell = cells[index];
  const after = cells[index + 1];
  if (!before || !cell || !after) return false;
  return (
    cell.x - before.x === after.x - cell.x &&
    cell.y - before.y === after.y - cell.y
  );
}

function liveCellPoints(cells: readonly Cell[]): string {
  let out = '';
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (!cell || isStraightMiddle(cells, i)) continue;
    const coord = `${cell.x * 100 + 50},${cell.y * 100 + 50}`;
    out = out ? `${out} ${coord}` : coord;
  }
  return out;
}

type StrokeMeta = {
  readonly id: string;
  readonly reserved: readonly number[] | undefined;
  readonly readCells: () => readonly number[];
};

function createVertexApplier(
  path: SVGPolylineElement,
  tip: SVGCircleElement,
  buffer: ReturnType<typeof strokeBuffer>,
  reserved: readonly number[] | undefined
) {
  let lastVertices = '';
  let lastTipX = '';
  let lastTipY = '';
  return {
    clearCache() {
      lastVertices = '';
      lastTipX = '';
      lastTipY = '';
    },
    apply(vertices: string, x: number, y: number, live: boolean) {
      if (live) {
        if (buffer?.draw(vertices)) return true;
        if (reserved) return false;
      }
      if (lastVertices !== vertices) {
        lastVertices = vertices;
        if (path.getAttribute('points') !== vertices)
          path.setAttribute('points', vertices);
      }
      const sx = String(x);
      const sy = String(y);
      if (lastTipX !== sx) {
        lastTipX = sx;
        tip.setAttribute('cx', sx);
      }
      if (lastTipY !== sy) {
        lastTipY = sy;
        tip.setAttribute('cy', sy);
      }
      return true;
    },
  };
}

function isSimpleGrid(board: PathGridBoardProps): boolean {
  return (
    !board.terrain?.hex &&
    !board.terrain?.portals.length &&
    !board.terrain?.wrap
  );
}

function renderer(
  board: PathGridBoardProps,
  group: SVGGElement,
  meta: StrokeMeta,
  port: LiveStroke
) {
  if (board.terrain?.bridges.size || board.terrain?.portals.length)
    return undefined;
  const path = group.querySelector<SVGPolylineElement>('[data-path]');
  const tip = group.querySelector<SVGCircleElement>('[data-loose-end]');
  if (!path || !tip) return undefined;
  const buffer = port.touch
    ? strokeBuffer(board, path, tip, { port, reserved: meta.reserved })
    : undefined;
  if (meta.reserved && !buffer) return undefined;
  const simple = isSimpleGrid(board);
  const applier = createVertexApplier(path, tip, buffer, meta.reserved);
  function drawIndices(indices: readonly number[], live = true) {
    const last = indices.at(-1);
    if (last === undefined) return false;
    const points = runs(board, indices, true);
    if (points[0] === undefined || points.length !== 1) return false;
    const { x, y } = center(board, last);
    return applier.apply(points[0], x, y, live);
  }
  function drawCells(cells: readonly Cell[]) {
    const last = cells.at(-1);
    if (last === undefined) return false;
    if (simple)
      return applier.apply(
        liveCellPoints(cells),
        last.x * 100 + 50,
        last.y * 100 + 50,
        true
      );
    return drawIndices(
      cells.map(({ x, y }) => y * board.columns + x),
      true
    );
  }
  return {
    dispose: () => buffer?.dispose(),
    paint(pair: string, cells: readonly Cell[]) {
      if (pair !== meta.id || !group.isConnected || !drawCells(cells))
        return false;
      if (!path.hasAttribute('data-direct'))
        path.setAttribute('data-direct', '');
      return true;
    },
    reset() {
      if (!path.hasAttribute('data-direct')) return;
      path.removeAttribute('data-direct');
      applier.clearCache();
      buffer?.reset();
      drawIndices(untrack(meta.readCells), false);
    },
  };
}

function reserveStroke(
  grid: PathGridBoardProps,
  node: SVGGElement,
  meta: {
    readonly id: string;
    readonly reserved: readonly number[] | undefined;
    readonly readCells: () => readonly number[];
  },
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
    active = renderer(grid, node, meta, port);
    if (!active) return false;
    port.paint = active.paint;
    port.reset = close;
    return true;
  }
  openings.set(meta.id, open);
  return () => {
    close();
    if (openings.get(meta.id) === open) openings.delete(meta.id);
  };
}

export function createStrokeRef(props: {
  board: PathGridBoardProps;
  line: PathGridLine;
}) {
  let node: SVGGElement | undefined;
  const readCells = () => props.line.cells;
  createEffect(
    () =>
      [
        props.board,
        props.board.liveStroke,
        props.line.id,
        props.line.connected,
        props.line.ghost,
        props.line.reserved,
        props.line.provisional,
      ] as const,
    ([grid, port, id, connected, ghost, reserved, provisional]) => {
      if (!port || !node || connected || ghost) return undefined;
      const meta = { id, reserved, readCells };
      if (reserved) return reserveStroke(grid, node, meta, port);
      if (!provisional) return undefined;
      const stroke = renderer(grid, node, meta, port);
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
