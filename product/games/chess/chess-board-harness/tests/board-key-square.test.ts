import { expect, test } from 'bun:test';
import { createBoardKeyHandler } from '@product/chess-board-client/testing';
import type { PointerSession } from '@product/chess-board-client/testing/evidence';
import type { Square } from '@product/chess-board-core-shared/types';

function pressOn(square: Square, key: string, cursor: Square) {
  const host = document.createElement('div');
  const button = document.createElement('button');
  button.setAttribute('data-square', square);
  host.append(button);
  document.body.append(host);
  const pressed: Square[] = [];
  const moved: Square[] = [];
  const session: PointerSession = {
    state: () => ({ kind: 'idle' }),
    down: (at) => {
      if (at !== null) pressed.push(at);
    },
    move: () => false,
    up: (at) => {
      if (at !== null) pressed.push(at);
    },
    cancel: () => {},
  };
  const onKeyDown = createBoardKeyHandler({
    host: () => host,
    orientation: () => 'white',
    session,
    cursor: () => cursor,
    setCursor: (next) => moved.push(next),
    mark: (at) => moved.push(at),
    clearAnnotations: () => {},
    cancel: () => {},
  });
  host.addEventListener('keydown', onKeyDown);
  button.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  );
  host.remove();
  return { pressed, moved };
}

// regression: board-key-in-the-same-turn-as-focus
test('Enter acts on the square holding focus, before the cursor has followed it there', () => {
  expect(pressOn('f3', 'Enter', 'e1').pressed).toEqual(['f3', 'f3']);
});

test('an arrow key walks from the square holding focus', () => {
  expect(pressOn('f3', 'ArrowUp', 'e1').moved).toEqual(['f4']);
});

test('a keyboard mark starts on the focused square', () => {
  expect(pressOn('e4', 'm', 'c3').moved).toEqual(['e4']);
});
