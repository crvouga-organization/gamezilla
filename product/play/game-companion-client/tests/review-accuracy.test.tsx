import { expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  type MoveVerdict,
  sideReview,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { ReviewReport } from '../src/review-report/index';
import {
  EXAMPLE_VERDICTS,
  exampleSides,
} from '../storybook/fixtures/review-example-data';

test('an unreviewed seat has no accuracy score, even when its opponent scored 100', () => {
  const verdicts: MoveVerdict[] = [
    {
      ply: 1,
      side: 'white',
      label: '4',
      grade: 'best',
      firstSeatShare: 0.5,
      score: '0',
      accuracy: 100,
      better: null,
      message: '',
      mood: 'calm',
      remarks: [],
    },
  ];
  const sides = (['white', 'black'] as const).map((side) => ({
    ...sideReview(verdicts, side),
    name: side,
  }));
  expect(sides[1]?.accuracy).toBeNull();
  const view = renderWithI18n(() => (
    <ThemeProvider>
      <ReviewReport sides={sides} />
    </ThemeProvider>
  ));
  expect(view.getByTestId('review-accuracy-white').textContent).toBe('100.0%');
  expect(view.getByTestId('review-accuracy-black').textContent).toBe('—');
  expect(view.queryByRole('button')).toBeNull();
  view.unmount();
});

test('grade totals offer native buttons only for reviewed moves of the selected player', () => {
  const jump = mock();
  const [enabled, setEnabled] = createSignal(true);
  const sides = [
    ...exampleSides(),
    { ...sideReview([], 'red'), name: 'Rose' },
    {
      ...sideReview(
        EXAMPLE_VERDICTS.slice(0, 2).map((move) => ({
          ...move,
          side: 'blue' as const,
        })),
        'blue'
      ),
      name: 'Sky',
    },
  ];
  const view = renderWithI18n(() => (
    <ThemeProvider>
      <ReviewReport
        sides={sides}
        grades="all"
        jump={enabled() ? jump : undefined}
      />
    </ThemeProvider>
  ));
  const target = view.getByRole('button', {
    name: 'Go to the next move graded Book for Sky (2 total)',
  });
  expect(target).toBe(view.getByTestId('review-grade-blue-book'));
  expect(target).toHaveAttribute('type', 'button');
  expect(target.tabIndex).toBe(0);
  target.focus();
  expect(document.activeElement).toBe(target);
  fireEvent.click(target, { detail: 0 });
  fireEvent.click(view.getByTestId('review-grade-white-book'));
  fireEvent.click(view.getByTestId('review-grade-black-blunder'));
  expect(jump.mock.calls).toEqual([
    ['blue', 'book'],
    ['white', 'book'],
    ['black', 'blunder'],
  ]);
  expect(view.queryByTestId('review-grade-red-book')).toBeNull();
  expect(target.closest('tr')?.cells[3]?.textContent).toBe('0');

  setEnabled(false);
  flush();
  expect(view.queryByRole('button')).toBeNull();
  expect(view.getByText('Book').closest('tr')?.cells[4]?.textContent).toBe('2');
  view.unmount();
});

test('a grade button keeps keyboard focus as more moves are reviewed', () => {
  const [count, update] = createSignal(1);
  const sides = () =>
    exampleSides().map(({ name, side }) => ({
      ...sideReview(EXAMPLE_VERDICTS.slice(0, count()), side),
      name,
    }));
  const jump = mock();
  const view = renderWithI18n(() => (
    <ThemeProvider>
      <ReviewReport sides={sides()} grades="all" jump={jump} />
    </ThemeProvider>
  ));
  const button = view.getByTestId('review-grade-white-book');
  expect(button.textContent).toBe('1');
  button.focus();
  update(3);
  flush();
  expect(document.activeElement).toBe(button);
  expect(button.textContent).toBe('2');
  expect(button.getAttribute('aria-label')).toContain('2 total');
  expect(jump).not.toHaveBeenCalled();
  view.unmount();
});
