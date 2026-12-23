import { expect, test } from 'bun:test';
import { permittedBoardImport } from './board-import-contract';

// regression: public-chess-board-frame-rejected
test('puzzle board composition and deterministic story motion use public contracts', () => {
  expect(
    permittedBoardImport(
      'chess-puzzle-board.tsx',
      false,
      '@platform/chess-board-client/position'
    )
  ).toBe(true);
  expect(
    permittedBoardImport(
      'chess-puzzle-story.example.tsx',
      false,
      '@platform/chess-board-client/testing'
    )
  ).toBe(true);
});

test('internal board modules and production motion overrides stay forbidden', () => {
  expect(
    permittedBoardImport(
      'chess-puzzle-board.tsx',
      true,
      '@platform/chess-board-shared/chess-board-types'
    )
  ).toBe(false);
  for (const part of [
    'chess-board',
    'chess-board-frame',
    'chess-board-sounds',
    'board-motion-context',
  ]) {
    expect(
      permittedBoardImport(
        'chess-puzzle-board.tsx',
        false,
        '@platform/chess-board-client/' + part
      )
    ).toBe(false);
  }
  expect(
    permittedBoardImport(
      'chess-puzzle-board.tsx',
      false,
      '@platform/chess-board-client/testing'
    )
  ).toBe(false);
  expect(
    permittedBoardImport(
      'chess-puzzle-story.example.tsx',
      false,
      '@platform/chess-board-client/chess-board-pointer'
    )
  ).toBe(false);
  expect(
    permittedBoardImport(
      'chess-puzzle-board.tsx',
      false,
      '@platform/chess-board-core-shared/types'
    )
  ).toBe(false);
  expect(
    permittedBoardImport(
      'chess-puzzle-board.tsx',
      true,
      '@platform/chess-board-core-shared/types'
    )
  ).toBe(true);
});
