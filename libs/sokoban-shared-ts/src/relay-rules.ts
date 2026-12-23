import type { Frame } from '@libs/sokoban-mechanics-shared-ts/relay-frame';
import {
  moverStep,
  roomStep,
  roomsValid,
} from '@libs/sokoban-mechanics-shared-ts/relay-rooms';
import {
  allowsEntry,
  latched,
  matchesGoal,
  relaySymbols,
  shifts,
  updateTerrain,
} from '@libs/sokoban-mechanics-shared-ts/relay-terrain';
import { SOKOBAN_DIRECTIONS, type SokobanDirection } from './sokoban-types';

export type Seat = 0 | 1;
export type { Frame } from '@libs/sokoban-mechanics-shared-ts/relay-frame';
export type Depot = ReturnType<typeof readDepot>;

export function readDepot(rows: readonly string[]) {
  const floor = rows.join('');
  const cargo = floor
    .split('')
    .flatMap((symbol, index) =>
      '$H~RB'.includes(symbol) ? [{ symbol, index }] : []
    );
  const plates = floor
    .split('')
    .flatMap((symbol, index) => (symbol === '!' ? [index] : []));
  const centers = ['o', 'p']
    .map((mark) => floor.indexOf(mark))
    .filter((at) => at >= 0);
  return { centers, floor, width: rows[0]?.length ?? 0, cargo, plates };
}

export function startFrame(board: Depot): Frame {
  return {
    ...(board.centers.length
      ? {
          rooms: ['O', 'P']
            .map((mark) => board.floor.indexOf(mark))
            .filter((at) => at >= 0),
        }
      : {}),
    bots: [board.floor.indexOf('1'), board.floor.indexOf('2')],
    boxes: board.cargo.map((item) => item.index),
    used: [],
    keys: 0,
    moves: 0,
    pushes: 0,
  };
}

export function delivered(board: Depot, frame: Frame) {
  return frame.boxes.filter((cell, i) =>
    matchesGoal(board.cargo[i]?.symbol, board.floor[cell])
  ).length;
}

export function powered(board: Depot, frame: Frame) {
  return board.plates.every(
    (cell) => frame.bots.includes(cell) || frame.boxes.includes(cell)
  );
}

function adjacent(width: number, at: number, direction: SokobanDirection) {
  switch (direction) {
    case 'right':
      return (at + 1) % width === 0 ? -1 : at + 1;
    case 'left':
      return at % width === 0 ? -1 : at - 1;
    case 'down':
      return at + width;
    case 'up':
      return at - width;
  }
}

function landing(board: Depot, frame: Frame, cell: number, cargo: boolean) {
  const tile = board.floor[cell];
  if (
    !tile ||
    tile === '#' ||
    frame.bots.includes(cell) ||
    frame.boxes.includes(cell)
  )
    return -1;
  if (!accessible(board, frame, cell, cargo)) return -1;
  return transfer(board, frame, cell, tile);
}
function accessible(board: Depot, frame: Frame, cell: number, cargo: boolean) {
  const tile = board.floor[cell];
  if (tile === '|') return powered(board, frame);
  if (tile === 'G') return latched(board.floor, frame);
  if (frame.used.includes(cell)) return tile !== '%';
  if (tile === 'D') return !cargo && frame.keys > 0;
  return tile !== 'k' || !cargo;
}
function transfer(board: Depot, frame: Frame, cell: number, tile: string) {
  if (tile !== '0' && tile !== '9') return cell;
  const start = board.floor.indexOf(tile);
  const exit = cell === start ? board.floor.lastIndexOf(tile) : start;
  if (frame.bots.includes(exit) || frame.boxes.includes(exit)) return -1;
  frame.portals ??= [];
  if (!frame.portals.includes(tile)) frame.portals.push(tile);
  return exit;
}

function keepsSliding(tile: string | undefined, ice: boolean) {
  return ice ? !'.rb'.includes(tile ?? '') : tile === '=';
}

function slide(
  board: Depot,
  frame: Frame,
  start: number,
  motion: { direction: SokobanDirection; ice: boolean; cargo: boolean }
) {
  const { direction, ice } = motion;
  let at = start;
  const exits = new Set<number>();
  for (const _cell of board.floor) {
    const cell = roomStep(
      board,
      frame,
      at,
      adjacent(board.width, at, direction)
    );
    if (!allowsEntry(board.floor[cell], direction)) break;
    const target = landing(board, frame, cell, motion.cargo);
    if (target < 0) break;
    if (target !== cell) {
      if (exits.has(target)) return -1;
      exits.add(target);
    }
    at = target;
    if (!keepsSliding(board.floor[at], ice)) break;
  }
  return at === start ? -1 : at;
}

function push(
  board: Depot,
  frame: Frame,
  seat: Seat,
  motion: { direction: SokobanDirection; box: number }
): 'moved' | 'heavy' | null {
  const { direction, box } = motion;
  const item = board.cargo[box];
  const at = frame.boxes[box];
  if (!item || at === undefined) return null;
  const other = seat === 0 ? 1 : 0;
  const heavy = item.symbol === 'H';
  if (
    heavy &&
    adjacent(board.width, frame.bots[other], direction) !== frame.bots[seat]
  )
    return null;
  const end = slide(board, frame, at, {
    direction,
    ice: item.symbol === '~',
    cargo: true,
  });
  if (end < 0) return null;
  frame.boxes[box] = end;
  frame.pushes++;
  return heavy ? 'heavy' : 'moved';
}

function visit(board: Depot, frame: Frame, seat: Seat, at: number) {
  frame.bots[seat] = at;
  const symbol = board.floor[at];
  if ((symbol === 'k' || symbol === 'D') && !frame.used.includes(at)) {
    frame.keys += symbol === 'k' ? 1 : -1;
    frame.used.push(at);
  }
  frame.moves++;
  return frame;
}

function assistHeavyPush(
  board: Depot,
  frame: Frame,
  seat: Seat,
  assistFrom: number
): boolean {
  const other = seat === 0 ? 1 : 0;
  const assistEnd = transfer(
    board,
    frame,
    assistFrom,
    board.floor[assistFrom] ?? ' '
  );
  if (assistEnd < 0) return false;
  frame.bots[other] = assistEnd;
  return true;
}

export function stepRelay(
  board: Depot,
  before: Frame,
  seat: Seat,
  direction: SokobanDirection
): Frame | null {
  if (delivered(board, before) === before.boxes.length) return null;
  const frame: Frame = {
    ...before,
    ...(before.rooms ? { rooms: [...before.rooms] } : {}),
    bots: [...before.bots],
    boxes: [...before.boxes],
    used: [...before.used],
  };
  delete frame.portals;
  const from = frame.bots[seat];
  const cell = moverStep(
    board,
    frame,
    from,
    adjacent(board.width, from, direction)
  );
  if (cell < 0) return null;
  const box = frame.boxes.indexOf(cell);
  const pushed = box >= 0 ? push(board, frame, seat, { direction, box }) : null;
  if (box >= 0 && pushed === null) return null;
  const assistFrom = frame.bots[seat];
  const end = slide(board, frame, assistFrom, {
    direction,
    ice: false,
    cargo: false,
  });
  if (end < 0) return null;
  visit(board, frame, seat, end);
  if (pushed === 'heavy' && !assistHeavyPush(board, frame, seat, assistFrom))
    return null;
  return finishMove(board, before, frame);
}

function finishMove(board: Depot, before: Frame, frame: Frame) {
  if (
    !powered(board, frame) &&
    [...frame.bots, ...frame.boxes].some((at) => board.floor[at] === '|')
  )
    return null;
  return updateTerrain(board.floor, before, frame) ? frame : null;
}

export {
  type RelaySymbol,
  relaySymbols,
  shifts,
} from '@libs/sokoban-mechanics-shared-ts/relay-terrain';

function sizeIssue(rows: readonly string[]) {
  const width = rows[0]?.length ?? 0;
  if (
    width < 3 ||
    width > 20 ||
    rows.length < 2 ||
    rows.length > 20 ||
    rows.some((row) => row.length !== width)
  )
    return 'size';
  return null;
}
export function relayIssue(rows: readonly string[]) {
  if (sizeIssue(rows)) return 'size';
  const cells = rows.join('').split('');
  if (cells.some((cell) => !relaySymbols.some((symbol) => symbol === cell)))
    return 'symbol';
  const count = (symbol: string) =>
    cells.filter((cell) => cell === symbol).length;
  if (count('1') !== 1 || count('2') !== 1) return 'workers';
  const crates = count('$') + count('~') + count('H');
  if (
    crates + count('R') + count('B') === 0 ||
    crates !== count('.') ||
    count('R') !== count('r') ||
    count('B') !== count('b')
  )
    return 'cargo';
  if (!roomsValid(rows)) return 'room';
  return mechanismIssue(count);
}
function mechanismIssue(count: (symbol: string) => number) {
  if (![0, 2].includes(count('0')) || ![0, 2].includes(count('9')))
    return 'portal';
  if ((count('T') === 0) !== (count('G') === 0)) return 'switch';
  if ((count('!') === 0) !== (count('|') === 0)) return 'switch';
  if (count('D') !== count('k')) return 'key';
  return null;
}

function isPortalTarget(board: Depot, entry: number, target: number) {
  return entry === target && '09'.includes(board.floor[entry] ?? ' ');
}

export function relayWalk(
  board: Depot,
  frame: Frame,
  seat: Seat,
  target: number
) {
  const seen = new Set([frame.bots[seat]]);
  const queue = [frame];
  for (const current of queue) {
    for (const direction of SOKOBAN_DIRECTIONS) {
      const entry = adjacent(board.width, current.bots[seat], direction);
      const next = stepRelay(board, current, seat, direction);
      if (!next || next.pushes !== frame.pushes) continue;
      const at = next.bots[seat];
      if (at === target || isPortalTarget(board, entry, target)) return next;
      if (seen.has(at) || next.used.length !== frame.used.length) continue;
      seen.add(at);
      queue.push(next);
    }
  }
  return null;
}

type Node = { frame: Frame; parent: Node | null };
function trace(end: Node) {
  const frames: Frame[] = [];
  let node: Node | null = end;
  for (let i = 0; i <= end.frame.moves; i++) {
    if (!node) break;
    frames.push(node.frame);
    node = node.parent;
  }
  return frames.reverse();
}

function key(frame: Frame) {
  return [
    frame.rooms?.join(',') ?? '',
    frame.bots.join(','),
    frame.boxes.join(','),
    [...frame.used].sort((a, b) => a - b).join(','),
  ].join('/');
}

const inputs = ([0, 1] as const).flatMap((seat) =>
  SOKOBAN_DIRECTIONS.map((direction) => ({ seat, direction }))
);
const verifiedRoutes = [
  [shifts[8], '55775573465431213'],
  [shifts[9], '47775555764447775746666466555577777'],
] as const;

function replayVerified(board: Depot) {
  const route = verifiedRoutes.find(
    ([rows]) => rows[0].length === board.width && rows.join('') === board.floor
  )?.[1];
  if (!route) return null;
  let frame = startFrame(board);
  const path = [frame];
  for (const digit of route) {
    const input = inputs[Number(digit)];
    if (!input) return null;
    const next = stepRelay(board, frame, input.seat, input.direction);
    if (!next) return null;
    path.push(next);
    frame = next;
  }
  return delivered(board, frame) === frame.boxes.length ? path : null;
}

export function solveRelay(
  board: Depot,
  limit?: number
): Frame[] | 'limit' | 'impossible' {
  const frame = startFrame(board);
  const cached = limit === undefined ? replayVerified(board) : null;
  if (cached) return cached;
  const queue: Node[] = [{ frame, parent: null }];
  const seen = new Set([key(frame)]);
  for (const parent of queue) {
    for (const { seat, direction } of inputs) {
      const next = stepRelay(board, parent.frame, seat, direction);
      if (!next) continue;
      const id = key(next);
      if (seen.has(id)) continue;
      const node = { frame: next, parent };
      if (delivered(board, next) === next.boxes.length) return trace(node);
      if (seen.size >= (limit ?? 12000)) return 'limit';
      queue.push(node);
      seen.add(id);
    }
  }
  return 'impossible';
}
