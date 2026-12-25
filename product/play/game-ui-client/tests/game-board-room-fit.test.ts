import { expect, test } from 'bun:test';
import {
  boardRoomFit,
  boardRoomLimit,
  createBoardRoomFitter,
} from '../src/game-board-stage/room-fit';
import { compositeScale } from '../src/game-board-stage/viewport-fit';

// regression: chess-fixed-stage-board-below-playable
test('a chess board in a 320 x 640 room stays large enough to take moves', () => {
  expect(
    boardRoomLimit({
      width: 320,
      height: 393,
      chrome: 120,
      boardWidth: 320,
      boardHeight: 456,
    })
  ).toBeGreaterThanOrEqual(196 + 2 * 2);
});

// regression: quoridor-fixed-stage-narrows-precision-board
test('a board whose tools wrap when narrowed keeps its width', () => {
  const quoridor = {
    width: 390,
    height: 589,
    chrome: 160,
    boardWidth: 390,
    boardHeight: 477,
  };
  const measured = new Map([
    [350, 464],
    [323, 485],
  ]);
  const heightAt = (width: number) => {
    const height = measured.get(width);
    if (height === undefined) throw new Error(`unmeasured ${width}`);
    return height;
  };
  expect(boardRoomLimit(quoridor)).toBe(350);
  expect(boardRoomFit({ ...quoridor, heightAt })).toBeUndefined();
});

test('a board that redraws in the same room is not laid out again', () => {
  const fit = createBoardRoomFitter();
  const room = {
    width: 320,
    height: 360,
    chrome: 51,
    boardWidth: 320,
    boardHeight: 431,
  };
  let tries = 0;
  const heightAt = (width: number) => {
    tries++;
    return Math.round(width * 1.21 + 44);
  };
  const first = fit({ ...room, heightAt });
  const measured = tries;
  expect(measured).toBeGreaterThan(0);
  expect(fit({ ...room, heightAt })).toBe(first);
  expect(tries).toBe(measured);
  fit({ ...room, height: 340, heightAt });
  expect(tries).toBeGreaterThan(measured);
});

test('a square board with fixed guidance converges after a sample and a verification', () => {
  const probes: number[] = [];
  const room = {
    width: 480,
    height: 360,
    chrome: 0,
    boardWidth: 480,
    boardHeight: 600,
    allowWrappedChrome: true,
  };
  const fit = boardRoomFit({
    ...room,
    heightAt: (width) => {
      probes.push(width);
      return width + 120;
    },
  });
  expect(fit).toBe(240);
  expect(probes).toEqual([288, 240]);

  const wrapped = boardRoomFit({
    ...room,
    heightAt: (width) => width + (width < 250 ? 144 : 120),
  });
  expect(wrapped).toBe(216);
});

// regression: full-disc-board-fit-gives-up
test('a board a pixel narrower at the same height still narrows to fit', () => {
  const room = {
    width: 390,
    height: 504,
    chrome: 160,
    boardWidth: 390,
    boardHeight: 399,
    smallest: 128,
  };
  const measured = new Map([
    [336, 353],
    [327, 345],
    [326, 345],
    [322, 341],
  ]);
  const heightAt = (width: number) => {
    const height = measured.get(width);
    if (height === undefined) throw new Error(`unmeasured ${width}`);
    return height;
  };
  expect(boardRoomFit({ ...room, heightAt })).toBe(322);
});

// regression: square-board-a-pixel-short-is-clipped
test('a square board a pixel short of its room takes the pixel, so centring leaves no half', () => {
  expect(
    boardRoomLimit({
      width: 879,
      height: 730,
      chrome: 0,
      boardWidth: 729,
      boardHeight: 729,
    })
  ).toBe(730);
});

test('a composite board fits its rack and hand without enlarging a smaller board', () => {
  expect(compositeScale(382, 372, 382, 515)).toBeCloseTo(371 / 515);
  expect(compositeScale(382, 372, 460, 320)).toBeCloseTo(381 / 460);
  expect(compositeScale(382, 372, 330, 350)).toBe(1);
  expect(compositeScale(0, 0, 382, 515)).toBe(1);
});
