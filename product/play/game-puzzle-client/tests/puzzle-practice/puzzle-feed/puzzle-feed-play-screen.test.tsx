import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  filledCommands,
  mountPlay,
  region,
  SOLVED,
  shownIds,
  VIEW,
} from './puzzle-feed-play-view-fixture';

afterEach(cleanup);

test('spectators see the allowance and badge below the board without solver controls', () => {
  mountPlay({
    spectator: true,
    allowanceLabel: '3 rated puzzles remaining today',
  });
  const footer = region('PuzzleActions');
  expect(footer.contains(screen.getByTestId('spectator-indicator'))).toBe(true);
  expect(
    footer.contains(screen.getByTestId('puzzle-feed-remaining-today'))
  ).toBe(true);
  expect(footer.querySelector('button')).toBeNull();
  expect(screen.queryByTestId('puzzle-feed-move-slot')).toBeNull();
});

test('the solver allowance stays with the puzzle facts clear of the companion', () => {
  mountPlay({ allowanceLabel: '0 rated puzzles remaining today' });
  const allowance = screen.getByTestId('puzzle-feed-remaining-today');
  expect(region('PuzzleInfo').contains(allowance)).toBe(true);
  expect(screen.queryByTestId('spectator-indicator')).toBeNull();
  expect(screen.getByTestId('puzzle-feed-move-slot')).toBeVisible();
});

test('the chess board flashes only for a newly solved line', () => {
  const [status, setStatus] = createSignal(VIEW.status);
  mountPlay({
    get status() {
      return status();
    },
  });
  const board = screen.getByTestId('board');
  expect(board.closest('[data-puzzle-flash]')).toBeNull();
  setStatus('revealed');
  flush();
  expect(board.closest('[data-puzzle-flash]')).toBeNull();
  setStatus('solving');
  flush();
  setStatus('solved');
  flush();
  expect(board.closest('[data-puzzle-flash]')).not.toBeNull();
});

// regression: chess-puzzle-reveal-headline-failed
test('once the solution is shown it says so, never Failed, and keeps retry and next', () => {
  mountPlay({
    statusKind: 'failed',
    status: 'revealed',
    hintStage: 'solution',
  });
  expect(screen.getByTestId('puzzle-feed-status-label').textContent).toBe(
    'Solution shown'
  );
  expect(screen.queryByText('Failed')).toBeNull();
  expect(screen.queryByTestId('puzzle-feed-action-retry')).not.toBeNull();
  expect(filledCommands()).toEqual(['Next puzzle']);
});

// regression: puzzle-desktop-resize-clears-selection
test('a desktop puzzle retains its board when the column is measured again', () => {
  mountPlay({}, 1280);
  const board = screen.getByTestId('board');
  const frame = board.parentElement;
  if (!frame) throw new Error('Missing puzzle board frame');
  frame.getBoundingClientRect = () => new DOMRect(0, 0, 462, 462);
  frame.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  expect(screen.getByTestId('board') === board).toBe(true);
});

// regression: puzzle-earlier-position-cue
test('a board on an earlier move says so over the board and offers the way back', () => {
  const asked: string[] = [];
  mountPlay({
    canGoForward: true,
    line: {
      ...VIEW.line,
      nav: {
        canGoBack: true,
        canGoForward: true,
        onNavigate: (intent) => asked.push(intent),
      },
    },
  });
  const cue = screen.getByText('The board shows an earlier move.');
  expect(region('PuzzleHeader').contains(cue)).toBe(true);
  const resume = screen.getByRole('button', {
    name: 'Back to the latest move',
  });
  expect(region('PuzzleActions').contains(resume)).toBe(true);
  fireEvent.click(resume);
  expect(asked).toEqual(['end']);
});

// regression: puzzle-phone-board-pushed-down
test('no feed settings sit over the board, on a phone as on a desktop', () => {
  for (const width of [390, 1440]) {
    mountPlay({}, width);
    expect(
      shownIds().filter((id) =>
        /^puzzle-feed-(mode|history|theme|auto-advance|target|offset|custom-rating|pool|locked)/.test(
          id
        )
      )
    ).toEqual([]);
    expect(
      region('PuzzleHeader').contains(
        screen.getByTestId('puzzle-feed-status-row')
      )
    ).toBe(true);
    cleanup();
  }
});

// regression: puzzle-result-facts-scrollbar
test('a long list of themes wraps under the puzzle rating', () => {
  mountPlay({
    ...SOLVED,
    result: {
      ...VIEW.result,
      puzzleRating: 1702,
      themes: ['mate', 'mate', 'mate', 'mate', 'mate', 'mate', 'mate', 'mate'],
    },
  });
  const themes = screen.getByTestId('puzzle-feed-puzzle-themes');
  expect(themes.parentElement?.className).toContain('flex-wrap');
});

test('only a solved line shows stars alongside the rating', () => {
  mountPlay(SOLVED);
  expect(screen.getByRole('img', { name: '3 of 3 stars' })).toBeVisible();
  cleanup();
  mountPlay({
    ...SOLVED,
    status: 'revealed',
    statusKind: 'failed',
    hintStage: 'solution',
  });
  expect(screen.queryByRole('img', { name: /of 3 stars/ })).toBeNull();
});

test("a finished puzzle's rating change sits on the title's line, not in the scrolling row of moves", () => {
  mountPlay(SOLVED);
  const title = region('PuzzleTitle');
  const change = screen.getByTestId('puzzle-feed-summary-delta');
  expect(change.textContent).toBe('+16');
  expect(title.contains(change)).toBe(true);
  expect(title.contains(screen.getByTestId('puzzle-feed-summary-rating'))).toBe(
    true
  );
  expect(region('PuzzleInfo').contains(change)).toBe(false);
});

test('while solving, the title carries no rating', () => {
  mountPlay();
  expect(screen.queryByTestId('puzzle-feed-summary-rating')).toBeNull();
});

test('when solved, the allowance stays ahead of the puzzle rating inside PuzzleInfo so it never shifts right', () => {
  mountPlay({
    ...SOLVED,
    allowanceLabel: '4 rated puzzles remaining today',
    result: {
      ...VIEW.result,
      puzzleRating: 1520,
    },
  });
  const allowance = screen.getByTestId('puzzle-feed-remaining-today');
  const rating = screen.getByTestId('puzzle-feed-board-elo');
  expect(
    allowance.compareDocumentPosition(rating) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});
