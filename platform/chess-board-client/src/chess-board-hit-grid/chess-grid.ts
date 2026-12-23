import { isSquare } from '@platform/chess-board-core-shared/geometry';
import type { Square } from '@platform/chess-board-core-shared/types';
import { definePrimitive } from '@ui-sdk/core';
import { createParts } from '@ui-sdk/solid/primitive';

type GridOptions = {
  disabled: boolean;
  onSquareActivate: (square: Square) => void;
};

function availability(options: GridOptions) {
  return { disabled: options.disabled };
}

function squareButtons(root: HTMLElement | undefined) {
  if (root === undefined) return [];
  const items: { value: string; label: string }[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-square]')) {
    const value = el.dataset['square'];
    if (value !== undefined) {
      items.push({ value, label: el.getAttribute('aria-label') ?? value });
    }
  }
  return items;
}

const chessGrid = definePrimitive({
  name: 'chess-grid',
  options: { disabled: 'boolean', onSquareActivate: 'callback' },
  state: availability,
  sync: availability,
  api: (context) => ({
    squares: () => squareButtons(context.element('root')),
    activateSquare(value: unknown) {
      if (typeof value !== 'string' || !isSquare(value))
        throw new Error('Choose a chess square from a1 through h8.');
      const options = context.options();
      if (options.disabled) throw new Error('This board is read-only.');
      options.onSquareActivate(value);
    },
  }),
  slots: (slot) => ({
    root: slot({ attrs: () => ({ role: 'group' }) }),
  }),
  agent: { actions: ['activateSquare'], items: (api) => api.squares() },
});

export const { Root: ChessGrid } = createParts(chessGrid, {
  root: 'div',
});
