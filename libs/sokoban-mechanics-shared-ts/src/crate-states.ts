import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { cellAt } from './packed-cells';
import type { CrateGrid } from './sokoban-grid';

const HASH = 0;
const MARK = 1;
const HEADER = 2;
const FIRST_ROWS = 1024;
const FIRST_SLOTS = 4096;
const MAX_SQUARES = 4096;
const MAX_STRIDE = 4096;

export type CrateStates = {
  readonly occupied: Uint8Array;
  readonly crateCount: number;
  readonly firstCrate: number;
  readonly stride: number;
  readonly squareKeys: Int32Array;
  cells: Int32Array;
  slots: Int32Array;
  count: number;
};

export type CrateMove = {
  readonly parent: number;
  readonly index: number;
  readonly from: number;
  readonly to: number;
};

function squareKeysOf(grid: CrateGrid): Int32Array {
  let key = 0x9e3779b9;
  return Int32Array.from(grid.walkable, () => {
    key ^= key << 13;
    key ^= key >>> 17;
    key ^= key << 5;
    return key;
  });
}

export function createCrateStates(input: {
  readonly grid: CrateGrid;
  readonly crates: readonly number[];
  readonly mark: number;
  readonly facts: readonly number[];
}): CrateStates {
  const { grid, crates, mark, facts } = input;
  const squares = grid.size + 1;
  assert.inRange(squares, 2, MAX_SQUARES, 'crates need a board to stand on');
  const squareKeys = squareKeysOf(grid);
  const hash = crates.reduce(
    (mixed, square) => mixed ^ cellAt(squareKeys, square),
    0
  );
  const first = [hash, mark, ...facts, ...crates];
  const stride = first.length;
  assert.inRange(stride, HEADER, MAX_STRIDE, 'a crate state must fit its row');
  const states: CrateStates = {
    occupied: new Uint8Array(squares),
    crateCount: crates.length,
    firstCrate: HEADER + facts.length,
    stride,
    squareKeys,
    cells: new Int32Array(stride * FIRST_ROWS),
    slots: new Int32Array(FIRST_SLOTS).fill(-1),
    count: 1,
  };
  states.cells.set(first);
  claimSlot(states, 0);
  placeCrates(states, 0);
  return states;
}

export function placeCrates(states: CrateStates, row: number): void {
  states.occupied.fill(0);
  for (let index = 0; index < states.crateCount; index += 1)
    states.occupied[crateAt(states, row, index)] = 1;
}

export function crateAt(
  states: CrateStates,
  row: number,
  index: number
): number {
  return cellAt(states.cells, row * states.stride + states.firstCrate + index);
}

export function cratesOf(states: CrateStates, row: number): readonly number[] {
  const first = row * states.stride + states.firstCrate;
  return [...states.cells.subarray(first, first + states.crateCount)];
}

export function markOf(states: CrateStates, row: number): number {
  return cellAt(states.cells, row * states.stride + MARK);
}

export function factOf(states: CrateStates, row: number, fact: number): number {
  return cellAt(states.cells, row * states.stride + HEADER + fact);
}

export function setFact(
  states: CrateStates,
  row: number,
  fact: number,
  value: number
): void {
  states.cells[row * states.stride + HEADER + fact] = value;
}

function slotOf(hash: number, mark: number, mask: number): number {
  const mixed = Math.imul(hash ^ Math.imul(mark + 1, 0x9e3779b1), 0x85ebca6b);
  return (mixed >>> 8) & mask;
}

function claimSlot(states: CrateStates, row: number): void {
  const { slots, cells, stride } = states;
  const mask = slots.length - 1;
  const hash = cellAt(cells, row * stride + HASH);
  let slot = slotOf(hash, markOf(states, row), mask);
  for (let probe = 0; probe < slots.length && slots[slot] !== -1; probe += 1)
    slot = (slot + 1) & mask;
  slots[slot] = row;
}

function holdsPlacedCrates(states: CrateStates, row: number): boolean {
  for (let index = 0; index < states.crateCount; index += 1)
    if (states.occupied[crateAt(states, row, index)] !== 1) return false;
  return true;
}

function hashAfter(states: CrateStates, move: CrateMove): number {
  return (
    cellAt(states.cells, move.parent * states.stride + HASH) ^
    cellAt(states.squareKeys, move.from) ^
    cellAt(states.squareKeys, move.to)
  );
}

export function findCrateState(
  states: CrateStates,
  move: CrateMove,
  mark: number
): number {
  const { slots, cells, stride } = states;
  const hash = hashAfter(states, move);
  const mask = slots.length - 1;
  let slot = slotOf(hash, mark, mask);
  for (let probe = 0; probe < slots.length; probe += 1) {
    const row = cellAt(slots, slot);
    if (row === -1) return -1;
    if (
      cells[row * stride + HASH] === hash &&
      markOf(states, row) === mark &&
      holdsPlacedCrates(states, row)
    )
      return row;
    slot = (slot + 1) & mask;
  }
  return -1;
}

function makeRoom(states: CrateStates): void {
  if ((states.count + 1) * states.stride > states.cells.length) {
    const cells = new Int32Array(states.cells.length * 2);
    cells.set(states.cells);
    states.cells = cells;
  }
  if ((states.count + 1) * 2 <= states.slots.length) return;
  states.slots = new Int32Array(states.slots.length * 2).fill(-1);
  for (let row = 0; row < states.count; row += 1) claimSlot(states, row);
}

export function addCrateState(
  states: CrateStates,
  move: CrateMove,
  mark: number
): number {
  makeRoom(states);
  const { cells, stride, firstCrate } = states;
  const row = states.count;
  const to = row * stride;
  const from = move.parent * stride;
  for (let cell = firstCrate; cell < stride; cell += 1)
    cells[to + cell] = cellAt(cells, from + cell);
  cells[to + firstCrate + move.index] = move.to;
  cells[to + HASH] = hashAfter(states, move);
  cells[to + MARK] = mark;
  states.count += 1;
  claimSlot(states, row);
  return row;
}

function swapCells(cells: Int32Array, a: number, b: number): void {
  const held = cellAt(cells, a);
  cells[a] = cellAt(cells, b);
  cells[b] = held;
}

export function sortMovedCrate(
  states: CrateStates,
  row: number,
  index: number
): void {
  const { cells, stride, firstCrate, crateCount } = states;
  const first = row * stride + firstCrate;
  const square = cellAt(cells, first + index);
  for (let at = first + index; at > first; at -= 1) {
    if (cellAt(cells, at - 1) <= square) break;
    swapCells(cells, at - 1, at);
  }
  for (let at = first + index; at < first + crateCount - 1; at += 1) {
    if (cellAt(cells, at + 1) >= square) break;
    swapCells(cells, at, at + 1);
  }
}
