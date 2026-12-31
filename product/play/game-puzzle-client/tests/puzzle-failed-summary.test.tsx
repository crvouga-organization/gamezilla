import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { PuzzleFeedStageScreenViewProps } from '@product/game-puzzle-client/puzzle-feed-play-screen-model';
import { PuzzleResultAnnouncement } from '@product/game-puzzle-client/puzzle-result-announcement';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  filledCommands,
  mountPlay,
  region,
} from './puzzle-practice/puzzle-feed/puzzle-feed-play-view-fixture';

afterEach(cleanup);

const COMPLETION: PuzzleCompletion = {
  outcome: 'failed',
  ratingBefore: 1500,
  ratingAfter: 1500,
  delta: 0,
  streak: 0,
  puzzleRating: 1702,
  rated: true,
};

const SOLVED_AFTER_A_WRONG_MOVE: Partial<PuzzleFeedStageScreenViewProps> = {
  statusKind: 'solved',
  status: 'solved',
  ratingChange: 0,
  result: {
    completion: COMPLETION,
    displayRating: 1500,
    provisional: true,
    puzzleRating: 1702,
    themes: ['mate'],
  },
};

const hidden = (node: Element): boolean =>
  node.closest('[data-component="VisuallyHidden"]') !== null;

// regression: puzzle-failed-summary-contradicts-itself
test('result: a line finished after a wrong move says failed, and the companion says why over the board', () => {
  mountPlay(SOLVED_AFTER_A_WRONG_MOVE);
  expect(screen.getByTestId('puzzle-feed-status-label').textContent).toBe(
    'Failed'
  );
  const why = screen.getByText(/this one counts as failed/);
  expect(hidden(why)).toBe(false);
  expect(region('PuzzleHeader').contains(why)).toBe(true);
  const summary = screen.getByText(/already counts as failed/);
  expect(hidden(summary)).toBe(true);
  expect(summary.textContent).toContain('unrated');
  expect(why.textContent).toContain('Another try is unrated');
});

// regression: puzzle-failed-summary-contradicts-itself
test('result: a failed attempt says its rating stood still, and leads with an unrated second try', () => {
  mountPlay(SOLVED_AFTER_A_WRONG_MOVE);
  const change = screen.getByTestId('puzzle-feed-summary-delta');
  expect(change.textContent).toBe('Same rating');
  expect(change.className).not.toContain('text-success');
  expect(region('PuzzleHeader').textContent).not.toContain('Solved');
  expect(filledCommands()).toEqual(['Try again']);
  expect(
    screen.getByRole('button', { name: 'Try again, unrated' })
  ).toBeVisible();
});

test('result: a clean solve that raised the rating keeps the success paint', () => {
  mountPlay({
    ...SOLVED_AFTER_A_WRONG_MOVE,
    result: {
      ...present(
        SOLVED_AFTER_A_WRONG_MOVE.result,
        'SOLVED_AFTER_A_WRONG_MOVE.result'
      ),
      completion: {
        ...COMPLETION,
        outcome: 'solved',
        ratingAfter: 1501,
        delta: 1,
      },
    },
  });
  expect(screen.getByTestId('puzzle-feed-summary-delta').className).toContain(
    'text-success'
  );
  expect(screen.queryByText(/already counts as failed/)).toBeNull();
});

// regression: puzzle-failed-summary-contradicts-itself
test('a listener hears that a line finished after a wrong move counts as failed', () => {
  renderWithI18n(() => (
    <PuzzleResultAnnouncement
      attempt={{
        status: () => 'solved',
        statusKind: () => 'solved',
        completion: () => COMPLETION,
      }}
    />
  ));
  expect(screen.getByTestId('puzzle-result-announcement').textContent).toBe(
    'You finished the line. The attempt already counts as failed. Your puzzle rating stayed at 1500.'
  );
});

test('the live region announces the recorded miss before the rating arrives', () => {
  const [completion, setCompletion] = createSignal<PuzzleCompletion | null>(
    null
  );
  renderWithI18n(() => (
    <PuzzleResultAnnouncement
      attempt={{
        status: () => 'solved',
        statusKind: () => 'failed',
        completion,
      }}
    />
  ));
  const announcement = screen.getByTestId('puzzle-result-announcement');
  expect(announcement).toHaveAttribute('aria-live', 'polite');
  const finish = 'You finished the line. The attempt already counts as failed.';
  expect(announcement.textContent).toBe(finish);
  setCompletion(COMPLETION);
  flush();
  expect(announcement.textContent).toBe(
    `${finish} Your puzzle rating stayed at 1500.`
  );
});

test('a hinted solve is never described as finding every move', () => {
  const solved: Partial<PuzzleFeedStageScreenViewProps> = {
    ...SOLVED_AFTER_A_WRONG_MOVE,
    result: {
      ...present(SOLVED_AFTER_A_WRONG_MOVE.result, 'result'),
      completion: { ...COMPLETION, outcome: 'solved' },
    },
  };
  mountPlay(solved);
  expect(
    screen.queryByText('You found every move of the line.')
  ).not.toBeNull();
  cleanup();
  mountPlay({ ...solved, helped: true });
  expect(screen.queryByText('You found every move of the line.')).toBeNull();
  expect(
    screen.queryByText('You finished the line with a hint.')
  ).not.toBeNull();
});

// regression: puzzle-unchanged-rating-said-nothing
test('a miss that leaves the rating where it was says so at once', () => {
  mountPlay({
    statusKind: 'failed',
    status: 'wrong',
    ratingChange: 0,
  });
  expect(screen.getByTestId('puzzle-feed-rating-change').textContent).toContain(
    'Same rating'
  );
});

// regression: rating-blinks-in-the-status-row-on-a-solve
test.each(['solved', 'revealed'] as const)(
  'a puzzle that is %s leaves its rating change to the result, also while that loads',
  (status) => {
    mountPlay({
      statusKind: 'solved',
      status,
      ratingChange: 8,
      result: {
        ...present(
          SOLVED_AFTER_A_WRONG_MOVE.result,
          'SOLVED_AFTER_A_WRONG_MOVE.result'
        ),
        completion: null,
      },
    });
    expect(screen.queryByTestId('puzzle-feed-rating-change')).toBeNull();
  }
);

test('someone who watches still sees the rating change of a solve', () => {
  mountPlay({
    statusKind: 'solved',
    status: 'solved',
    spectator: true,
    ratingChange: 8,
  });
  expect(screen.getByTestId('puzzle-feed-rating-change').textContent).toContain(
    '8'
  );
});
