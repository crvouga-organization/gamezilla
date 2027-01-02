import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import {
  boardRoomFit,
  boardRoomLimit,
  createBoardRoomFitter,
} from '../src/game-board-stage/room-fit';

const SMALLEST = 200;
const FILLED_WITHIN = 2;
const ARITHMETIC_SLACK = 1e-6;
const room = fc.record({
  width: fc.integer({ min: 240, max: 1200 }),
  height: fc.integer({ min: 200, max: 1400 }),
  chrome: fc.integer({ min: 0, max: 400 }),
  boardWidth: fc.integer({ min: 100, max: 1200 }),
  boardHeight: fc.integer({ min: 100, max: 1400 }),
});

describe('boardRoomLimit', () => {
  test('never wider than the room, never under the smallest board', () => {
    assertProperty(
      'the limit stays between the smallest board and the room',
      fc.property(room, (given) => {
        const limit = boardRoomLimit(given);
        expect(limit).toBeDefined();
        expect(limit).toBeGreaterThanOrEqual(SMALLEST);
        expect(limit).toBeLessThanOrEqual(Math.max(SMALLEST, given.width));
      })
    );
  });

  test('a board over the smallest fits the room with its chrome', () => {
    assertProperty(
      'a larger board fits its room',
      fc.property(room, (given) => {
        const limit = boardRoomLimit(given) ?? 0;
        fc.pre(limit > SMALLEST);
        const tall = (limit * given.boardHeight) / given.boardWidth;
        expect(tall + given.chrome).toBeLessThanOrEqual(given.height);
      })
    );
  });

  test('a taller room never narrows the board', () => {
    assertProperty(
      'a taller room never narrows',
      fc.property(room, fc.integer({ min: 0, max: 400 }), (given, more) => {
        const before = boardRoomLimit(given) ?? 0;
        const after =
          boardRoomLimit({ ...given, height: given.height + more }) ?? 0;
        expect(after).toBeGreaterThanOrEqual(before);
      })
    );
  });

  test('an unmeasured board has no limit', () => {
    expect(
      boardRoomLimit({
        width: 390,
        height: 600,
        chrome: 120,
        boardWidth: 0,
        boardHeight: 0,
      })
    ).toBeUndefined();
  });
});

describe('boardRoomFit', () => {
  test('a board that keeps its shape narrowed takes the limit', () => {
    assertProperty(
      'a board of one shape narrows to its limit',
      fc.property(room, (given) => {
        const shape = given.boardHeight / given.boardWidth;
        expect(
          boardRoomFit({ ...given, heightAt: (width) => width * shape })
        ).toBe(boardRoomLimit(given));
      })
    );
  });

  test('a board with a caption of a set height settles before it is shown', () => {
    const connectFour = {
      width: 320,
      height: 360,
      chrome: 51,
      boardWidth: 320,
      boardHeight: 386,
    };
    const shown: number[] = [];
    const heightAt = (width: number) => {
      shown.push(width);
      return Math.round(width * 1.21 + 44);
    };
    const limit = boardRoomFit({ ...connectFour, heightAt });
    expect(limit).toBeDefined();
    expect(heightAt(limit ?? 0) + connectFour.chrome).toBeLessThanOrEqual(
      connectFour.height
    );
    expect(shown.length).toBeGreaterThan(2);
  });
});

function widestThatFits(
  heightAt: (width: number) => number,
  height: number,
  widest: number
): number {
  let width = widest;
  while (width > 0 && heightAt(width) > height + ARITHMETIC_SLACK) width--;
  return width;
}

// regression: both fit exactly, but arithmetic puts them 0.00000000000003 off
test.each([
  { width: 315, height: 129, edge: 6, around: 17, widest: 265 },
  { width: 356, height: 135, edge: 25, around: 0, widest: 275 },
])(
  'a board $width wide whose widest fit is exact takes it',
  ({ width, height, edge, around, widest }) => {
    const slope = 0.400_000_000_000_000_1;
    const heightAt = (tried: number) => edge + around + slope * tried;
    expect(widestThatFits(heightAt, height, width)).toBe(widest);
    const fitted = createBoardRoomFitter()(
      {
        width,
        height,
        chrome: 0,
        boardWidth: width,
        boardHeight: heightAt(width),
        smallest: 1,
        heightAt,
        aroundDrawing: () => around,
      },
      2
    );
    expect(fitted).toEqual({ limit: widest, settled: true });
  }
);

test('a board that is at most half fixed edges settles in two tries, whatever is around it, at most a pixel under its widest', () => {
  const board = fc.record({
    width: fc.integer({ min: 240, max: 1200 }),
    share: fc.double({ min: 0.35, max: 0.99, noNaN: true }),
    edge: fc.integer({ min: 0, max: 160 }),
    around: fc.integer({ min: 0, max: 160 }),
    slope: fc.double({ min: 0.4, max: 2.5, noNaN: true }),
  });
  assertProperty(
    'fixed edges never cost a third try',
    fc.property(board, ({ width, share, edge, around, slope }) => {
      const fixed = edge + around;
      const boardHeight = fixed + slope * width;
      const height = Math.floor(fixed + slope * width * share);
      const heightAt = (tried: number) => fixed + slope * tried;
      const widest = widestThatFits(heightAt, height, width);
      fc.pre(widest >= 1 && boardHeight > height + FILLED_WITHIN);
      fc.pre(edge <= slope * widest);
      const fitted = createBoardRoomFitter()(
        {
          width,
          height,
          chrome: 0,
          boardWidth: width,
          boardHeight,
          smallest: 1,
          heightAt,
          aroundDrawing: () => around,
        },
        2
      );
      expect(fitted.settled).toBe(true);
      expect(fitted.limit).toBeGreaterThanOrEqual(widest - 1);
      expect(fitted.limit).toBeLessThanOrEqual(widest);
    })
  );
});
