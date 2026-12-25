import { defineAction } from '@platform/test-runtime-shared/define-action';
import { isSquare } from '@product/chess-board-core-shared/geometry';
import type { Square } from '@product/chess-board-core-shared/types';
import type { BoardWorld } from './board-world';
import {
  readFirstKeyboardSquare,
  readFocusedBoardSquare,
} from './keyboard-model';
import { sendBoardKey } from './options-actions';

export const focusBoardSquare = defineAction({
  name: 'focusBoardSquare',
  pool: false,
  act: (w: BoardWorld, square: Square) => {
    w.app.focusSquare(square);
  },
});
const enterBoardKeyboard = defineAction({
  name: 'enterBoardKeyboard',
  pool: false,
  act(w: BoardWorld) {
    const square = readFirstKeyboardSquare(w);
    if (square === null || !isSquare(square))
      throw new Error('Board has no keyboard entry square');
    w.app.focusSquare(square);
  },
});
export const selectSquareWithKeyboard = defineAction({
  name: 'selectSquareWithKeyboard',
  pool: false,
  act: (w: BoardWorld, square: Square) => w.app.key(square),
});
export const chooseKeyboardSquare = defineAction({
  name: 'chooseKeyboardSquare',
  pool: false,
  act: (w: BoardWorld, key: 'Space' | 'Enter') =>
    sendBoardKey(w, key === 'Space' ? ' ' : key),
});
const tapKeyboardCoordinates = defineAction({
  name: 'tapKeyboardCoordinates',
  pool: false,
  act: (w: BoardWorld, file: number, rank: number) =>
    w.app.tap(coordinateSquare(file, rank)),
});
function coordinateSquare(file: number, rank: number): Square {
  const square = `${String.fromCharCode(97 + file)}${rank + 1}`;
  if (!isSquare(square)) throw new RangeError(`No square at ${square}`);
  return square;
}
export type KeyboardDirection = 'up' | 'down' | 'left' | 'right';
const ARROW_KEYS = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};
export const moveKeyboard = defineAction({
  name: 'moveKeyboard',
  pool: false,
  act(w: BoardWorld, direction: KeyboardDirection) {
    const key = ARROW_KEYS[direction];
    w.app.recordKeyboardInput(key, readFocusedBoardSquare(w));
    sendBoardKey(w, key);
  },
});
export const keyboardActions = [
  focusBoardSquare,
  enterBoardKeyboard,
  selectSquareWithKeyboard,
  chooseKeyboardSquare,
  tapKeyboardCoordinates,
  moveKeyboard,
];
