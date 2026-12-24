import type { Square } from '@product/chess-board-core-shared/types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { BoardWorld } from './board-world';

export const setAvailableWidth = defineAction({
  name: 'setAvailableWidth',
  pool: false,
  act: (w: BoardWorld, width: number) => w.app.setAvailableWidth(width),
});
export const setFixedWidth = defineAction({
  name: 'setFixedWidth',
  pool: false,
  act: (w: BoardWorld, width?: number) => w.app.configure({ size: width }),
});
export const pressBoardKey = defineAction({
  name: 'pressBoardKey',
  pool: false,
  act: sendBoardKey,
});
const beginPreparedDrag = defineAction({
  name: 'beginPreparedDrag',
  pool: false,
  act(w: BoardWorld, source: Square) {
    w.app.pointer('pointerdown', source);
    if (!w.app.view().holding) w.app.pointer('pointerup', source);
  },
});
export const clearBoardEvidence = defineAction({
  name: 'clearBoardEvidence',
  pool: false,
  act: (w: BoardWorld) => w.app.clearEvidence(),
});
export const optionsActions = [
  setAvailableWidth,
  setFixedWidth,
  pressBoardKey,
  beginPreparedDrag,
  clearBoardEvidence,
];

export function sendBoardKey(w: BoardWorld, key: string) {
  const active = document.activeElement;
  const target =
    active instanceof HTMLElement && w.app.host.contains(active)
      ? active
      : w.app.host.querySelector<HTMLElement>('[data-square]');
  if (target === null) throw new Error('No keyboard destination on board');
  target.focus();
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }));
}
