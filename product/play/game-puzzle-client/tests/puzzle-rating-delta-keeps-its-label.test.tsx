import { afterEach, expect, test } from 'bun:test';
import { PuzzleRatingDelta } from '@product/game-puzzle-client/puzzle-rating-delta';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

// regression: puzzle-rating-wraps-inside-one-line-info-row
test('the rating caption sits in a box that does not shrink, so it never wraps inside the one-line info row', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 757 }}>
      <PuzzleRatingDelta
        ratingBefore={1500}
        ratingAfter={1516}
        delta={16}
        displayRating={1516}
        rated
        provisional={false}
        failed={false}
      />
    </TaskContext>
  ));
  const caption = screen.getByText('Your rating');
  expect(caption.parentElement?.className).not.toContain('shrink');
});
