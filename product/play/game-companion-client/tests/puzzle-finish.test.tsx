import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { PuzzleFinish } from '../src/puzzle-finish';

const FINISH_CSS = readFileSync(
  join(import.meta.dirname, '../src/puzzle-finish/puzzle-finish.module.css'),
  'utf8'
);

afterEach(cleanup);

test('PuzzleFinish marks the board wrapper only while flashing', () => {
  const { unmount } = render(() => (
    <PuzzleFinish flashing={false}>
      <div data-testid="board" data-game-surface="sokoban" />
    </PuzzleFinish>
  ));
  expect(screen.getByTestId('board').closest('[data-puzzle-flash]')).toBeNull();
  unmount();

  render(() => (
    <PuzzleFinish flashing>
      <div data-testid="board" data-game-surface="sokoban" />
    </PuzzleFinish>
  ));
  expect(
    screen.getByTestId('board').closest('[data-puzzle-flash]')
  ).not.toBeNull();
});

test('the puzzle completion checkmark scales consistently with the board while preserving its 1:1 aspect ratio', () => {
  const match =
    /\.puzzle\[data-puzzle-flash\][\s\S]*?::before\s*\{([\s\S]*?)\n\}/.exec(
      FINISH_CSS
    );
  expect(match).not.toBeNull();
  const block = match?.[1] ?? '';

  expect(block).not.toContain('clip-path:');

  expect(block).toContain('position: absolute;');
  expect(block).toContain('inset: 0;');
  expect(block).toContain('margin: auto;');
  expect(block).not.toMatch(/width:\s*min\([^;]+rem/);
  expect(block).not.toMatch(/height:\s*min\([^;]+rem/);
  expect(block).toMatch(/width:\s*82%;/);
  expect(block).toMatch(/height:\s*82%;/);

  expect(block).toContain("viewBox='0 0 100 100'");
  expect(block).toContain('mask-size: contain;');
  expect(block).toContain('-webkit-mask-size: contain;');
  expect(block).toContain('mask-position: center;');
  expect(block).toContain('-webkit-mask-position: center;');
  expect(block).toContain('mask-repeat: no-repeat;');
  expect(block).toContain('-webkit-mask-repeat: no-repeat;');
});
