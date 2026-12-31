import type { BoardWorld } from './board-world';
export const readFirstKeyboardSquare = (w: BoardWorld) =>
  w.app.host
    .querySelector('[data-square][tabindex="0"]')
    ?.getAttribute('data-square') ?? null;
export const readFocusedBoardSquare = (w: BoardWorld) =>
  w.app.host.contains(document.activeElement)
    ? (document.activeElement?.getAttribute('data-square') ?? null)
    : null;
export const readKeyboardInput = (w: BoardWorld) => ({
  before: w.app.keyboardInput(),
  after: readFocusedBoardSquare(w),
});
