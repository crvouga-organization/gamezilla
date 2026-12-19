import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  type MoveVerdict,
  sideReview,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { ReviewReport } from '../src/review-report/index';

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
  expect(view.getByTestId('review-accuracy-white').textContent).toBe('100.0');
  expect(view.getByTestId('review-accuracy-black').textContent).toBe('—');
  view.unmount();
});
