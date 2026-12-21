import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Frame } from './relay-frame';

type Plan = { width: number; floor: string; centers: number[] };
function inner(width: number, center: number, at: number) {
  if (width <= 0) return false;
  return (
    Math.abs((at % width) - (center % width)) <= 1 &&
    Math.abs(Math.floor(at / width) - Math.floor(center / width)) <= 1
  );
}
function enclosed(rows: readonly string[], center: number) {
  const width = rows[0]?.length ?? 0;
  if (width <= 0) return false;
  const x = center % width;
  const y = Math.floor(center / width);
  for (let d = -2; d <= 2; d++) {
    if (rows[y - 2]?.[x + d] !== '#' || rows[y + 2]?.[x + d] !== '#')
      return false;
    if (rows[y + d]?.[x - 2] !== '#' || rows[y + d]?.[x + 2] !== '#')
      return false;
  }
  return true;
}
function uniquePair(floor: string, mark: string) {
  return [mark, mark.toLowerCase()].every(
    (tile) =>
      floor.includes(tile) && floor.indexOf(tile) === floor.lastIndexOf(tile)
  );
}
function validNesting(floor: string, width: number) {
  const mint = floor.indexOf('p');
  if (mint < 0) return true;
  const amber = floor.indexOf('O');
  const center = floor.indexOf('o');
  return (
    amber >= 0 && !inner(width, mint, amber) && !inner(width, mint, center)
  );
}
export function roomsValid(rows: readonly string[]) {
  const floor = rows.join('');
  const width = rows[0]?.length ?? 0;
  if (!validNesting(floor, width)) return false;
  for (const mark of ['O', 'P']) {
    const room = floor.indexOf(mark);
    const center = floor.indexOf(mark.toLowerCase());
    if (room < 0 && center < 0) continue;
    if (!uniquePair(floor, mark)) return false;
    if (!enclosed(rows, center) || inner(width, center, room)) return false;
  }
  return true;
}

function offset(board: Plan, at: number, dx: number) {
  assert.positiveInteger(
    board.width,
    'sokoban relay board width must be a positive integer'
  );
  const x = (at % board.width) + dx;
  return x < 0 || x >= board.width ? -1 : at + dx;
}
function horizontal(board: Plan, rooms: number[], at: number, dx: number) {
  let from = at;
  for (let i = rooms.length - 1; i >= 0; i--) {
    const center = board.centers[i];
    if (center !== undefined && from === center + dx) from = rooms[i] ?? -1;
  }
  let next = offset(board, from, dx);
  for (const [i, room] of rooms.entries()) {
    if (next === room) next = (board.centers[i] ?? -1) - dx;
  }
  return next;
}
export function roomStep(board: Plan, frame: Frame, at: number, next: number) {
  const rooms = frame.rooms;
  if (!rooms || next < 0) return next;
  if (Math.abs(at - next) === 1) return horizontal(board, rooms, at, next - at);
  return rooms.includes(next) ? -1 : next;
}

export function moverStep(board: Plan, frame: Frame, at: number, next: number) {
  const rooms = frame.rooms;
  if (!rooms || Math.abs(at - next) === 1)
    return roomStep(board, frame, at, next);
  const index = rooms.indexOf(next);
  if (index < 0) return next;
  const target = next + next - at;
  if (
    rooms.includes(target) ||
    frame.bots.includes(target) ||
    frame.boxes.includes(target)
  )
    return -1;
  if (!' 12$OPop'.includes(board.floor[target] ?? '#')) return -1;
  rooms[index] = target;
  frame.pushes++;
  return next;
}
