import { expect, test } from 'bun:test';
import type { Frame } from '../src/relay-frame';
import { moverStep, roomStep, roomsValid } from '../src/relay-rooms';

const VALID_SINGLE = [
  '#########',
  '#   #####',
  '# O #   #',
  '#   # o #',
  '#   #   #',
  '#########',
];

const VALID_NESTED = [
  '###############',
  '#   ##### #####',
  '# O # P # #   #',
  '#   # o # # p #',
  '#   #   # #   #',
  '###############',
];

function makeFrame(rooms?: number[]): Frame {
  return {
    ...(rooms ? { rooms } : {}),
    bots: [10, 12],
    boxes: [15],
    used: [],
    keys: 0,
    moves: 0,
    pushes: 0,
  };
}

test('roomsValid accepts enclosed rooms and rejects malformed, unenclosed, and zero-width layouts', () => {
  expect(roomsValid(VALID_SINGLE)).toBe(true);
  expect(roomsValid(VALID_NESTED)).toBe(true);
  expect(roomsValid(['#####', '#   #', '#####'])).toBe(true);
  expect(roomsValid(['', 'pO'])).toBe(false);
  expect(roomsValid(['', 'Oo'])).toBe(false);
  expect(roomsValid(['#####', '# O #', '#####'])).toBe(false);
  expect(roomsValid(['#####', '#   #', '# o #', '# O #', '#####'])).toBe(false);
  expect(roomsValid(['#####', '# o #', '#   #', '# O #', '#####'])).toBe(false);
});

test('roomStep and moverStep warp horizontally and push rooms vertically', () => {
  const rows = [
    '#########',
    '#       #',
    '# O     #',
    '#       #',
    '### o ###',
    '#########',
  ];
  const width = 9;
  const floor = rows.join('');
  const roomIndex = floor.indexOf('O');
  const centerIndex = floor.indexOf('o');
  const board = { width, floor, centers: [centerIndex] };

  const enter = makeFrame([roomIndex]);
  expect(roomStep(board, enter, roomIndex - 1, roomIndex)).toBe(
    centerIndex - 1
  );
  expect(roomStep(board, enter, centerIndex + 1, centerIndex + 2)).toBe(
    roomIndex + 1
  );
  expect(roomStep(board, enter, roomIndex - width, roomIndex)).toBe(-1);
  expect(roomStep(board, makeFrame(), 10, 11)).toBe(11);

  const pushFrame = makeFrame([roomIndex]);
  expect(moverStep(board, pushFrame, roomIndex - width, roomIndex)).toBe(
    roomIndex
  );
  expect(pushFrame.rooms).toEqual([roomIndex + width]);
  expect(pushFrame.pushes).toBe(1);

  const blocked = makeFrame([roomIndex + width]);
  expect(moverStep(board, blocked, roomIndex, roomIndex + width)).toBe(-1);
});
