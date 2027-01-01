import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  PackPuzzleGrid,
  PuzzlePackOverviewView,
  type ShownPackPuzzle,
} from '@product/game-puzzle-client/puzzle-pack-overview';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

function item(
  title: string,
  status: ShownPackPuzzle['status']
): ShownPackPuzzle {
  return {
    puzzleId: `puzzle-${title}`,
    revisionId: `revision-${title}`,
    title,
    status,
    attemptId: null,
  };
}

const DOCKS = [
  item('Dock 01', 'completed'),
  item('Dock 02', 'completed'),
  item('Dock 03', 'in-progress'),
  item('Dock 04', 'unplayed'),
];

function mount(content: () => JSX.Element): void {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      {content()}
    </TaskContext>
  ));
}

test('a numbered pack is a grid: a check on solved puzzles, the next one current', () => {
  const opened: string[] = [];
  mount(() => (
    <PackPuzzleGrid
      items={DOCKS}
      next={DOCKS[2] ?? null}
      onOpen={(id) => opened.push(id)}
    />
  ));
  const grid = screen.getByTestId('content-pack-puzzles');
  expect(grid.getAttribute('data-component')).toBe('PuzzleGrid');
  const tiles = [...grid.querySelectorAll('button')];
  expect(tiles.map((tile) => tile.textContent)).toEqual(['1', '2', '3', '4']);
  expect(tiles.map((tile) => tile.getAttribute('data-state'))).toEqual([
    'solved',
    'solved',
    'current',
    'open',
  ]);
  expect(tiles.map((tile) => tile.querySelector('svg') !== null)).toEqual([
    true,
    true,
    false,
    false,
  ]);
  expect(tiles[0]?.getAttribute('aria-label')).toBe('1. Dock 01, Completed');
  expect(tiles[3]?.getAttribute('aria-label')).toBe(
    '4. Dock 04, Unplayed, final puzzle'
  );
  fireEvent.click(screen.getByTestId('content-pack-puzzle-revision-Dock 04'));
  expect(opened).toEqual(['revision-Dock 04']);
});

test('a finished numbered pack has no current tile', () => {
  const done = DOCKS.map((entry) => ({
    ...entry,
    status: 'completed' as const,
  }));
  mount(() => (
    <PackPuzzleGrid items={done} next={null} onOpen={() => undefined} />
  ));
  expect(document.querySelectorAll('[data-state="current"]')).toHaveLength(0);
  expect(document.querySelectorAll('[data-state="solved"]')).toHaveLength(4);
});

test('named puzzles are tiles too, each heard by its name and where it stands', () => {
  const named = [
    item('Count to five', 'completed'),
    item('Count to seven', 'in-progress'),
  ];
  const opened: string[] = [];
  mount(() => (
    <PackPuzzleGrid
      items={named}
      next={named[1] ?? null}
      onOpen={(id) => opened.push(id)}
    />
  ));
  const grid = screen.getByTestId('content-pack-puzzles');
  expect(grid.getAttribute('data-component')).toBe('PuzzleGrid');
  const tiles = [...grid.querySelectorAll('button')];
  expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
    '1. Count to five, Completed',
    '2. Count to seven, In progress, final puzzle',
  ]);
  fireEvent.click(
    screen.getByTestId('content-pack-puzzle-revision-Count to seven')
  );
  expect(opened).toEqual(['revision-Count to seven']);
});

test('a completed tile shows and announces the best stars earned', () => {
  mount(() => (
    <PackPuzzleGrid
      items={[{ ...item('Dock 01', 'completed'), stars: 2 }]}
      next={null}
      onOpen={() => undefined}
    />
  ));
  const tile = screen.getByRole('button', {
    name: '1. Dock 01, Completed, 2 of 3 stars',
  });
  expect(tile.querySelectorAll('[data-earned="true"]')).toHaveLength(2);
});

test('pack progress totals stars separately from puzzle completions', () => {
  mount(() => (
    <PuzzlePackOverviewView
      pack={{
        items: [
          { ...item('A', 'completed'), stars: 3 },
          { ...item('B', 'completed'), stars: 1 },
          item('C', 'unplayed'),
        ],
        steps: ['A', 'B', 'C'].map((name) => ({
          revisionId: `revision-${name}`,
          completed: name !== 'C',
        })),
        current: 'revision-C',
        completedCount: 2,
        total: 3,
        complete: false,
        next: item('C', 'unplayed'),
      }}
      loading={false}
      failure={null}
      onRetry={() => undefined}
      onReturnToLibrary={() => undefined}
      onOpen={() => undefined}
    />
  ));
  expect(screen.getByTestId('content-pack-stars').textContent).toBe(
    '4 of 9 stars'
  );
  expect(screen.getByTestId('content-pack-progress').textContent).toBe(
    '2 of 3 solved'
  );
});
