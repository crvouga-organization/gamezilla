import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { lockOwner } from './numberlink-special-tiles';
import { hasCell } from './numberlink-terrain';
import {
  type Cell,
  inBounds,
  type NumberlinkAction,
  type NumberlinkDefinition,
  neighbors,
  sameCell,
  wrapsX,
  wrapsY,
} from './numberlink-types';

export const BRIDGE_INF = 0x3fffffff;

export type MinHeap = {
  readonly size: () => number;
  readonly push: (key: number, val: number) => void;
  readonly pop: () => number;
};

export function cellIndex(width: number, cell: Cell): number {
  return cell.y * width + cell.x;
}

export function cellFromIndex(width: number, index: number): Cell {
  assert.positive(width, 'numberlink board width');
  return { x: index % width, y: Math.floor(index / width) };
}

export function matchingEndpoint(
  definition: NumberlinkDefinition,
  drawing: NumberlinkAction
): Cell | undefined {
  const start = drawing.cells[0];
  if (!start) return undefined;
  const pair = definition.pairs.find((entry) => entry.id === drawing.pairId);
  if (!pair) return undefined;
  return sameCell(pair.endpoints[0], start)
    ? pair.endpoints[1]
    : pair.endpoints[0];
}

export function isHardBlockedCell(
  definition: NumberlinkDefinition,
  pairId: string,
  cell: Cell
): boolean {
  if (!inBounds(definition, cell) || hasCell(definition.holes, cell))
    return true;
  const owner = lockOwner(definition, cell);
  if (owner !== undefined && owner !== pairId) return true;
  return definition.pairs.some(
    (pair) =>
      pair.id !== pairId &&
      (sameCell(pair.endpoints[0], cell) || sameCell(pair.endpoints[1], cell))
  );
}

function hexDistance(a: Cell, b: Cell): number {
  const aq = a.x - ((a.y - (a.y & 1)) >> 1);
  const bq = b.x - ((b.y - (b.y & 1)) >> 1);
  const dq = aq - bq;
  const dr = a.y - b.y;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

function axisDistance(delta: number, limit: number, wrapped: boolean): number {
  const abs = Math.abs(delta);
  return wrapped ? Math.min(abs, limit - abs) : abs;
}

export function gridDistance(
  definition: NumberlinkDefinition,
  a: Cell,
  b: Cell
): number {
  if (definition.hex && !definition.wrap) return hexDistance(a, b);
  const dx = axisDistance(a.x - b.x, definition.width, wrapsX(definition));
  const dy = axisDistance(a.y - b.y, definition.height, wrapsY(definition));
  return definition.hex ? Math.max(dx, dy) : dx + dy;
}

function wrappedUnitDelta(
  delta: number,
  limit: number,
  wrapped: boolean
): number {
  if (!wrapped) return delta;
  if (delta > 1) return delta - limit;
  if (delta < -1) return delta + limit;
  return delta;
}

function squareDirection(
  definition: NumberlinkDefinition,
  from: Cell,
  to: Cell
): number {
  const dx = wrappedUnitDelta(
    to.x - from.x,
    definition.width,
    wrapsX(definition)
  );
  const dy = wrappedUnitDelta(
    to.y - from.y,
    definition.height,
    wrapsY(definition)
  );
  if (dy === 0) return dx === 1 ? 0 : dx === -1 ? 1 : -1;
  if (dx === 0) return dy === 1 ? 2 : dy === -1 ? 3 : -1;
  return -1;
}

export function stepDirection(
  definition: NumberlinkDefinition,
  from: Cell,
  to: Cell
): number {
  if (!definition.hex) return squareDirection(definition, from, to);
  return neighbors(definition, from).findIndex((candidate) =>
    sameCell(candidate, to)
  );
}

function smallestChild(keys: Int32Array, length: number, left: number): number {
  const right = left + 1;
  return right < length &&
    (keys[right] ?? BRIDGE_INF) < (keys[left] ?? BRIDGE_INF)
    ? right
    : left;
}

function siftDown(keys: Int32Array, vals: Int32Array, length: number): void {
  const lastKey = keys[length] ?? BRIDGE_INF;
  const lastVal = vals[length] ?? 0;
  let i = 0;
  for (let depth = 0; depth < 32; depth++) {
    const left = i * 2 + 1;
    if (left >= length) break;
    const child = smallestChild(keys, length, left);
    if ((keys[child] ?? BRIDGE_INF) >= lastKey) break;
    keys[i] = keys[child] ?? BRIDGE_INF;
    vals[i] = vals[child] ?? 0;
    i = child;
  }
  keys[i] = lastKey;
  vals[i] = lastVal;
}

export function createMinHeap(capacity: number): MinHeap {
  const keys = new Int32Array(capacity);
  const vals = new Int32Array(capacity);
  let length = 0;
  return {
    size: () => length,
    push(key: number, val: number): void {
      if (length >= keys.length) return;
      let i = length++;
      for (let depth = 0; depth < 32 && i > 0; depth++) {
        const parent = (i - 1) >> 1;
        const pKey = keys[parent] ?? BRIDGE_INF;
        if (pKey <= key) break;
        keys[i] = pKey;
        vals[i] = vals[parent] ?? 0;
        i = parent;
      }
      keys[i] = key;
      vals[i] = val;
    },
    pop(): number {
      const top = vals[0] ?? -1;
      length--;
      if (length > 0) siftDown(keys, vals, length);
      return top;
    },
  };
}
