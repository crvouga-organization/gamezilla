import { afterEach, expect, test } from 'bun:test';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { mountBoard } from './board-fixture';

afterEach(cleanup);

test('holding a piece draws instead of moving it, and a second hold adds a circle', () => {
  const board = mountBoard({ enableUserArrows: true });
  board.down({ pointerType: 'touch', square: 'e2' });
  board.clock.advance(500);
  board.move({ pointerType: 'touch', square: 'e4' });
  board.up({ pointerType: 'touch', square: 'e4' });
  board.down({ pointerType: 'touch', square: 'd5' });
  board.clock.advance(500);
  board.up({ pointerType: 'touch', square: 'd5' });
  flush();
  expect(board.moves).toEqual([]);
  expect(board.layer('arrows')).toContain('arrow:primary@e2-e4');
  expect(board.layer('shapes')).toContain('circle:primary@d5');
});

test('starting a drag before the hold threshold keeps it a move', () => {
  const board = mountBoard({ enableUserArrows: true });
  board.down({ pointerType: 'touch', square: 'e2' });
  board.move({ pointerType: 'touch', square: 'e3' });
  board.clock.advance(600);
  board.up({ pointerType: 'touch', square: 'e4' });
  flush();
  expect(board.moves).toEqual(['e2e4']);
  expect(board.layer('arrows')).toEqual([]);
});

test('M marks the focused squares, announces the result and Escape abandons a stroke', () => {
  const board = mountBoard({ enableUserArrows: true });
  const key = (at: string, key: string) => {
    board.host
      .querySelector(`[data-square="${at}"]`)
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      );
    flush();
  };
  key('e2', 'm');
  expect(board.host.textContent).toContain('Mark from e2');
  key('e4', 'm');
  expect(board.layer('arrows')).toContain('arrow:primary@e2-e4');
  expect(board.host.textContent).toContain('Arrow from e2 to e4');
  key('d5', 'm');
  key('d5', 'Escape');
  key('e4', 'm');
  key('e4', 'm');
  expect(board.layer('shapes')).toContain('circle:primary@e4');
  expect(board.moves).toEqual([]);
});
