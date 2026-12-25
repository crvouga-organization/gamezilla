import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { openEdge } from './numberlink-terrain';
import {
  type Cell,
  type NumberlinkDefinition,
  neighbors,
} from './numberlink-types';

export type Grid = {
  readonly definition: NumberlinkDefinition;
  readonly from: Int32Array;
  readonly to: Int32Array;
  readonly incident: readonly (readonly number[])[];
  readonly target: Int8Array;
  readonly endpoints: readonly (readonly [number, number])[];
};

function indexOf(definition: NumberlinkDefinition, cell: Cell): number {
  return cell.y * definition.width + cell.x;
}

export function cellOf(definition: NumberlinkDefinition, index: number): Cell {
  assert.positiveInteger(
    definition.width,
    'solver grid width must be a positive integer'
  );
  return {
    x: index % definition.width,
    y: Math.floor(index / definition.width),
  };
}

function edgesFrom(
  definition: NumberlinkDefinition,
  blocked: ReadonlySet<number>,
  index: number
): [number, number][] {
  const cell = cellOf(definition, index);
  return neighbors(definition, cell)
    .filter((next) => openEdge(definition, cell, next))
    .map((next) => indexOf(definition, next))
    .filter((other) => other > index && !blocked.has(other))
    .map((other) => [index, other]);
}

function edgesOf(
  definition: NumberlinkDefinition,
  blocked: ReadonlySet<number>
): [number, number][] {
  const size = definition.width * definition.height;
  const pairs: [number, number][] = [];
  for (let index = 0; index < size; index++)
    if (!blocked.has(index))
      pairs.push(...edgesFrom(definition, blocked, index));
  return pairs;
}

function targets(
  size: number,
  blocked: ReadonlySet<number>,
  endpoints: readonly (readonly [number, number])[]
): Int8Array {
  const target = new Int8Array(size).fill(2);
  for (const cell of blocked) target[cell] = 0;
  for (const [a, b] of endpoints) {
    target[a] = 1;
    target[b] = 1;
  }
  return target;
}

export function createGrid(definition: NumberlinkDefinition): Grid {
  const size = definition.width * definition.height;
  assert.inRange(size, 0, 10_000, 'solver grid size out of bounds');
  const blocked = new Set(
    (definition.holes ?? []).map((cell) => indexOf(definition, cell))
  );
  const edges = edgesOf(definition, blocked);
  const incident: number[][] = Array.from({ length: size }, () => []);
  edges.forEach(([a, b], index) => {
    incident[a]?.push(index);
    incident[b]?.push(index);
  });
  const endpoints = definition.pairs.map((pair): readonly [number, number] => [
    indexOf(definition, pair.endpoints[0]),
    indexOf(definition, pair.endpoints[1]),
  ]);
  return {
    definition,
    from: Int32Array.from(edges.map(([a]) => a)),
    to: Int32Array.from(edges.map(([, b]) => b)),
    incident,
    target: targets(size, blocked, endpoints),
    endpoints,
  };
}
