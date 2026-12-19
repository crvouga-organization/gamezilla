import type { Frame } from '@libs/sokoban-mechanics-shared-ts/relay-frame';
import { walkingRoute } from './sokoban-position';
import { SOKOBAN_DIRECTIONS, type SokobanDirection } from './sokoban-types';

export type Seat = 0 | 1;
export type { Frame } from '@libs/sokoban-mechanics-shared-ts/relay-frame';
export type Depot = ReturnType<typeof readDepot>;

export function readDepot(rows: readonly string[]) {
  const floor = rows.join('');
  const cargo = [...floor].flatMap((symbol, index) =>
    '$H~'.includes(symbol) ? [{ symbol, index }] : []
  );
  const plates = [...floor].flatMap((symbol, index) =>
    symbol === '!' ? [index] : []
  );
  return { floor, width: rows[0]?.length ?? 0, cargo, plates };
}

export function startFrame(board: Depot): Frame {
  return {
    bots: [board.floor.indexOf('1'), board.floor.indexOf('2')],
    boxes: board.cargo.map((item) => item.index),
    used: [],
    keys: 0,
    moves: 0,
    pushes: 0,
  };
}

export function delivered(board: Depot, frame: Frame) {
  return frame.boxes.filter((cell) => board.floor[cell] === '.').length;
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
  if (frame.used.includes(cell)) return true;
  if (tile === 'D') return !cargo && frame.keys > 0;
  return tile !== 'k' || !cargo;
}
function transfer(board: Depot, frame: Frame, cell: number, tile: string) {
  if (tile !== '0' && tile !== '9') return cell;
  const start = board.floor.indexOf(tile);
  const exit = cell === start ? board.floor.lastIndexOf(tile) : start;
  return frame.bots.includes(exit) || frame.boxes.includes(exit) ? -1 : exit;
}

function slide(
  board: Depot,
  frame: Frame,
  start: number,
  motion: { direction: SokobanDirection; ice: boolean }
) {
  const { direction, ice } = motion;
  let at = start;
  for (
    let step = 0;
    step < board.width + board.floor.length / board.width;
    step++
  ) {
    const cell = adjacent(board.width, at, direction);
    const target = landing(board, frame, cell, true);
    if (target < 0) break;
    at = target;
    if (!ice || cell !== target || board.floor[at] === '.') break;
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
  const end = slide(board, frame, at, { direction, ice: item.symbol === '~' });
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
    bots: [...before.bots],
    boxes: [...before.boxes],
    used: [...before.used],
  };
  const cell = adjacent(board.width, frame.bots[seat], direction);
  const box = frame.boxes.indexOf(cell);
  const pushed = box >= 0 ? push(board, frame, seat, { direction, box }) : null;
  if (box >= 0 && pushed === null) return null;
  const assistFrom = frame.bots[seat];
  const end = landing(board, frame, cell, false);
  if (end < 0) return null;
  visit(board, frame, seat, end);
  if (pushed === 'heavy' && !assistHeavyPush(board, frame, seat, assistFrom))
    return null;
  if (
    !powered(board, frame) &&
    [...frame.bots, ...frame.boxes].some((at) => board.floor[at] === '|')
  )
    return null;
  return frame;
}

export const shifts = [
  ['#######', '#1 $ .#', '#######', '#2 $ .#', '#######'],
  ['########', '#1 $| .#', '########', '#2!    #', '########'],
  ['#########', '#1D $  .#', '#########', '#2 k    #', '#########'],
  ['###########', '#1$0##2 0.#', '###########'],
  ['##########', '#1 ~    .#', '#        #', '#2 ~   . #', '##########'],
  ['########', '#2 1H .#', '########'],
  [
    '############',
    '#1|D ~    .#',
    '############',
    '#2k! $0#####',
    '#####   0. #',
    '############',
  ],
  [
    '#########',
    '#  .#   #',
    '# $ #   #',
    '#  1| $ #',
    '#2 !#  .#',
    '#########',
  ],
  [
    '##########',
    '#2  #  . #',
    '# ! #  $ #',
    '#   | 0  #',
    '# # #    #',
    '#1$0#  . #',
    '##########',
  ],
  [
    '###########',
    '#   k #  .#',
    '# 2 #   $ #',
    '# # # #   #',
    '#   # #####',
    '# 1 H D  .#',
    '#   #     #',
    '###########',
  ],
] as const;

export const relaySymbols = [
  ' ',
  '#',
  '1',
  '2',
  '$',
  'H',
  '~',
  '.',
  '0',
  '9',
  '!',
  '|',
  'k',
  'D',
] as const;
export type RelaySymbol = (typeof relaySymbols)[number];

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
  const cells = [...rows.join('')];
  if (cells.some((cell) => !relaySymbols.some((symbol) => symbol === cell)))
    return 'symbol';
  const count = (symbol: string) =>
    cells.filter((cell) => cell === symbol).length;
  if (count('1') !== 1 || count('2') !== 1) return 'workers';
  const crates = count('$') + count('~') + count('H');
  if (crates === 0 || crates !== count('.')) return 'cargo';
  return mechanismIssue(count);
}
function mechanismIssue(count: (symbol: string) => number) {
  if (![0, 2].includes(count('0')) || ![0, 2].includes(count('9')))
    return 'portal';
  if ((count('!') === 0) !== (count('|') === 0)) return 'switch';
  if (count('D') !== count('k')) return 'key';
  return null;
}

export function relayWalk(
  board: Depot,
  frame: Frame,
  seat: Seat,
  target: number
) {
  const blocked = new Set([...frame.bots, ...frame.boxes]);
  const path = walkingRoute(board.width, frame.bots[seat], target, (index) => {
    const tile = board.floor[index];
    if (!tile || tile === '#' || blocked.has(index)) return false;
    if (
      '09kD'.includes(tile) &&
      index !== target &&
      !frame.used.includes(index)
    )
      return false;
    return accessible(board, frame, index, false);
  });
  if (!path.length) return null;
  let current = frame;
  for (const direction of path) {
    const next = stepRelay(board, current, seat, direction);
    if (!next || next.pushes !== frame.pushes) return null;
    current = next;
  }
  return current;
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
    frame.bots.join(','),
    frame.boxes.join(','),
    [...frame.used].sort((a, b) => a - b).join(','),
  ].join('/');
}

const inputs = ([0, 1] as const).flatMap((seat) =>
  SOKOBAN_DIRECTIONS.map((direction) => ({ seat, direction }))
);
export function solveRelay(
  board: Depot,
  limit = 12000
): Frame[] | 'limit' | 'impossible' {
  const frame = startFrame(board);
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
      if (seen.size >= limit) return 'limit';
      queue.push(node);
      seen.add(id);
    }
  }
  return 'impossible';
}
